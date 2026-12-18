//! Scanning is split into three passes so the UI is usable immediately:
//!
//!   1. `scan_folder`   — paths + size + mtime only. No file is opened. This is
//!                        what makes a 50 000-file folder appear in well under a second.
//!   2. `inspect_file`  — dimensions / duration / text preview for the one file the
//!                        user is actually looking at.
//!   3. `compute_hashes` / `image_signatures` — expensive work, run on demand (and only
//!                        for the files that could possibly match) when the duplicate
//!                        finder is invoked.
//!
//! Rayon drives the parallel loops; every command stays off the UI thread.

use crate::model::{ext_of, kind_for_ext, AppFile};
use crate::paths;
use rayon::prelude::*;
use serde::Serialize;
use tauri::Emitter;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

const MAX_FILES: usize = 100_000;
const MAX_HASH_BYTES: u64 = 512 * 1024 * 1024;
const MAX_PREVIEW_BYTES: u64 = 256 * 1024;
/// Anything bigger is not worth decoding just to compare it visually.
const MAX_SIGNATURE_BYTES: u64 = 48 * 1024 * 1024;
/// Skip absurd resolutions — decoding a 300 MP panorama to 9×8 is a waste of seconds.
const MAX_SIGNATURE_PIXELS: u64 = 80_000_000;
/// Counting files inside each subfolder is only a hint for the folder tiles.
const MAX_FOLDER_SAMPLE: usize = 4000;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub files: Vec<AppFile>,
    pub root: String,
    pub truncated: bool,
    /// Every directory under the root, relative and forward-slashed. Empty
    /// folders are included: they are exactly the duplicates worth merging.
    pub dirs: Vec<String>,
}

/// Emitted while a scan runs, so the UI can show real progress instead of a
/// spinner. `total == 0` means "still counting" — the percentage is only shown
/// once it is honest.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgress {
    pub stage: &'static str,
    pub done: usize,
    pub total: usize,
    pub current: String,
}

/// Directories the scanner never walks into. Kept in step with
/// `src/lib/organizer/protected.ts` — belt, braces, and a fast scan.
fn skip_dir(name: &str) -> bool {
    const SKIP: [&str; 24] = [
        "windows",
        "winnt",
        "program files",
        "program files (x86)",
        "programdata",
        "appdata",
        "application data",
        "recovery",
        "boot",
        "perflogs",
        "config.msi",
        "msocache",
        "$windows.~bt",
        "$windows.~ws",
        "$recycle.bin",
        "system volume information",
        "$sysreset",
        "windows.old",
        ".git",
        ".svn",
        ".hg",
        "node_modules",
        "__pycache__",
        ".venv",
    ];
    let lower = name.to_ascii_lowercase();
    SKIP.contains(&lower.as_str()) || lower == ".tox" || lower == ".gradle" || lower == ".idea"
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub name: String,
    pub path: String,
    pub files: usize,
    pub bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HashEntry {
    pub path: String,
    pub hash: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Signature {
    pub path: String,
    /// 64-bit difference hash, hex encoded.
    pub hash: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration: Option<f64>,
    pub text_preview: Option<String>,
    pub audio_bitrate: Option<u32>,
}

fn timestamp(meta: &std::fs::Metadata) -> String {
    meta.modified()
        .ok()
        .map(|t| chrono::DateTime::<chrono::Utc>::from(t).to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_else(|| chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
}

fn sha256_prefix(path: &Path) -> Option<String> {
    let size = path.metadata().ok()?.len();
    if size == 0 || size > MAX_HASH_BYTES {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 128 * 1024];
    loop {
        let read = file.read(&mut buffer).ok()?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Some(format!("{:x}", hasher.finalize())[..24].to_string())
}

fn audio_info(path: &Path) -> (Option<f64>, Option<u32>) {
    use lofty::file::AudioFile;
    use lofty::probe::Probe;

    let mut probe = match Probe::open(path) {
        Ok(probe) => probe,
        Err(_) => return (None, None),
    };
    let tagged = match probe.read() {
        Ok(tagged) => tagged,
        Err(_) => return (None, None),
    };
    let duration = tagged.properties().duration().as_secs_f64();
    if duration <= 0.0 {
        return (None, None);
    }
    // Derived rather than read from the tag: every container reports it, and it
    // keeps this free of version-specific property accessors.
    let size = path.metadata().map(|meta| meta.len()).unwrap_or(0);
    let bitrate = ((size as f64 * 8.0 / duration) / 1000.0).round() as u32;
    (Some(duration), if bitrate > 0 { Some(bitrate) } else { None })
}

fn text_preview(path: &Path, size: u64) -> Option<String> {
    if size == 0 || size > MAX_PREVIEW_BYTES {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    if bytes.iter().take(4096).any(|b| *b == 0) {
        return None;
    }
    let text = String::from_utf8_lossy(&bytes);
    Some(text.chars().take(1200).collect::<String>().replace("\r\n", "\n"))
}

/// OS metadata files — never user content.
///
/// `desktop.ini` matters most: the folder-style feature writes one per styled
/// folder, so listing it would make the app's own "Hide desktop.ini" switch look
/// broken. Office lock files (`~$report.docx`) are noise too.
pub fn is_metadata_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(lower.as_str(), "desktop.ini" | "thumbs.db" | "ehthumbs.db" | ".ds_store" | "icon")
        || lower.starts_with("~$")
}

/// Cheap pass: metadata only, nothing opened.
fn build_file(path: &PathBuf) -> Option<AppFile> {
    let meta = paths::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let name = path.file_name()?.to_string_lossy().to_string();
    if is_metadata_name(&name) {
        return None;
    }
    let ext = ext_of(&name);
    let kind = kind_for_ext(&ext);

    Some(AppFile {
        id: format!("f-{}", &blake3::hash(path.to_string_lossy().as_bytes()).to_hex()[..12]),
        path: path.to_string_lossy().to_string(),
        folder: path
            .parent()
            .and_then(|p| p.file_name())
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| String::from(".")),
        ext,
        size: meta.len(),
        kind: kind.to_string(),
        modified: timestamp(&meta),
        hash: None,
        width: None,
        height: None,
        duration: None,
        text_preview: None,
        name,
    })
}

/// Pass 1: paths, sizes and timestamps — plus two progress events per chunk so
/// the UI can show a real percentage, and the directory list the planner needs.
#[tauri::command]
pub async fn scan_folder(
    app: tauri::AppHandle,
    path: String,
    recursive: bool,
    hash: bool,
) -> Result<ScanResult, String> {
    let root = PathBuf::from(&path);
    if !paths::existing(&root) {
        return Err(format!("Folder not found: {path}"));
    }
    if !paths::metadata(&root).map(|meta| meta.is_dir()).unwrap_or(false) {
        return Err(format!("Not a folder: {path}"));
    }

    let max_depth = if recursive { usize::MAX } else { 1 };

    // ---- indexing: names only, no metadata, no file opened -----------------
    // Walk the verbatim form so folders past MAX_PATH are read like any other,
    // but keep `root` itself for display: the UI must never show `\\?\`.
    let walk_root = paths::extended(&root);
    let walker = WalkDir::new(&walk_root)
        .max_depth(max_depth)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| !entry.file_type().is_dir() || !skip_dir(&entry.file_name().to_string_lossy()));

    let mut paths: Vec<PathBuf> = Vec::new();
    let mut dirs: Vec<String> = Vec::new();
    let mut truncated = false;
    let mut indexed = 0usize;
    for entry in walker.filter_map(Result::ok) {
        if entry.depth() == 0 {
            continue;
        }
        if entry.file_type().is_dir() {
            if let Ok(rel) = entry.path().strip_prefix(&walk_root) {
                dirs.push(rel.to_string_lossy().replace('\\', "/"));
            }
            continue;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        if is_metadata_name(&entry.file_name().to_string_lossy()) {
            continue;
        }
        // Re-anchor under the clean root: the walker's paths carry `\\?\`,
        // and that must not reach the UI (or the undo records).
        let relative = entry.path().strip_prefix(&walk_root).map(|rel| rel.to_path_buf());
        paths.push(match relative {
            Ok(rel) => root.join(rel),
            Err(_) => entry.into_path(),
        });
        indexed += 1;
        if indexed % 500 == 0 {
            let _ = app.emit(
                "scan:progress",
                ScanProgress { stage: "indexing", done: indexed, total: 0, current: String::new() },
            );
        }
        if paths.len() >= MAX_FILES {
            truncated = true;
            break;
        }
    }

    // ---- reading: metadata in chunks, so progress is reportable ------------
    let total = paths.len();
    let mut files: Vec<AppFile> = Vec::with_capacity(total);
    let mut done = 0usize;
    for chunk in paths.chunks(256) {
        let mut part: Vec<AppFile> = chunk.par_iter().filter_map(build_file).collect();
        files.append(&mut part);
        done += chunk.len();
        let current = chunk
            .last()
            .and_then(|path| path.parent())
            .and_then(|path| path.file_name())
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_default();
        let _ = app.emit(
            "scan:progress",
            ScanProgress { stage: "reading", done, total, current },
        );
    }

    if hash {
        let mut hashed = 0usize;
        for chunk in files.chunks_mut(256) {
            chunk.par_iter_mut().for_each(|file| {
                file.hash = sha256_prefix(Path::new(&file.path));
            });
            hashed += chunk.len();
            let _ = app.emit(
                "scan:progress",
                ScanProgress { stage: "hashing", done: hashed, total, current: String::new() },
            );
        }
    }

    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    let _ = app.emit(
        "scan:progress",
        ScanProgress { stage: "done", done: files.len(), total, current: String::new() },
    );

    Ok(ScanResult { files, root: root.to_string_lossy().to_string(), truncated, dirs })
}

/// Expensive details for a single file — called by the preview pane.
#[tauri::command]
pub async fn inspect_file(path: String) -> Result<FileInfo, String> {
    let target = PathBuf::from(&path);
    if !target.is_file() {
        return Err(format!("Not a file: {path}"));
    }
    let size = target.metadata().map(|m| m.len()).unwrap_or(0);
    let kind = kind_for_ext(&ext_of(&path));

    let mut info = FileInfo::default();
    match kind {
        "image" => {
            if let Ok((w, h)) = image::image_dimensions(&target) {
                info.width = Some(w);
                info.height = Some(h);
            }
        }
        "audio" => {
            let (duration, bitrate) = audio_info(&target);
            info.duration = duration;
            info.audio_bitrate = bitrate;
        }
        "video" => {
            info.duration = audio_info(&target).0;
        }
        "document" | "code" => info.text_preview = text_preview(&target, size),
        _ => {}
    }
    Ok(info)
}

#[tauri::command]
pub async fn compute_hashes(paths: Vec<String>) -> Result<Vec<HashEntry>, String> {
    let entries: Vec<HashEntry> = paths
        .par_iter()
        .filter_map(|p| sha256_prefix(Path::new(p)).map(|hash| HashEntry { path: p.clone(), hash }))
        .collect();
    Ok(entries)
}

/// dHash: resize to 9×8 grayscale and compare horizontal neighbours. Two photos of the
/// same scene score a small Hamming distance even when resized, re-encoded or renamed.
#[tauri::command]
pub async fn image_signatures(paths: Vec<String>) -> Result<Vec<Signature>, String> {
    let signatures: Vec<Signature> = paths
        .par_iter()
        .filter_map(|p| {
            let path = Path::new(p);
            // Cheap rejects first: no point decoding a 4 GB video or a 200 MP scan.
            let size = path.metadata().ok()?.len();
            if size == 0 || size > MAX_SIGNATURE_BYTES {
                return None;
            }
            if let Ok((w, h)) = image::image_dimensions(path) {
                if u64::from(w) * u64::from(h) > MAX_SIGNATURE_PIXELS {
                    return None;
                }
            }
            let image = image::open(path).ok()?;
            let luma = image.to_luma8();
            let small = image::imageops::resize(&luma, 9, 8, image::imageops::FilterType::Triangle);
            let mut bits: u64 = 0;
            let mut index = 0;
            for y in 0..8u32 {
                for x in 0..8u32 {
                    let left = small.get_pixel(x, y)[0];
                    let right = small.get_pixel(x + 1, y)[0];
                    if left > right {
                        bits |= 1 << index;
                    }
                    index += 1;
                }
            }
            Some(Signature { path: p.clone(), hash: format!("{bits:016x}") })
        })
        .collect();
    Ok(signatures)
}

/// Immediate sub-folders of `path`, including empty ones.
#[tauri::command]
pub async fn list_folders(path: String) -> Result<Vec<FolderEntry>, String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(format!("Folder not found: {path}"));
    }

    let mut out: Vec<FolderEntry> = Vec::new();
    let entries = std::fs::read_dir(&root).map_err(|e| format!("Cannot read {}: {e}", root.display()))?;
    for entry in entries.filter_map(Result::ok) {
        let file_type = match entry.file_type() {
            Ok(t) => t,
            Err(_) => continue,
        };
        if !file_type.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let mut files = 0usize;
        let mut bytes = 0u64;
        if let Ok(children) = std::fs::read_dir(entry.path()) {
            for child in children.filter_map(Result::ok).take(MAX_FOLDER_SAMPLE) {
                if is_metadata_name(&child.file_name().to_string_lossy()) {
                    continue;
                }
                if let Ok(meta) = child.metadata() {
                    if meta.is_file() {
                        files += 1;
                        bytes += meta.len();
                    }
                }
            }
        }
        out.push(FolderEntry { name, path: entry.path().to_string_lossy().to_string(), files, bytes });
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(out)
}
