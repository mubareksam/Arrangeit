//! Organising the folders themselves.
//!
//! Arranging files fixes what is *in* a folder; this moves the folders. A
//! `Downloads` that has collected `2024 Photos`, `Scans` and `Old renders` is
//! still a flat pile, so those become `Images/2024 Photos`, `Images/Scans`,
//! `Videos/Old renders`.
//!
//! What is planned in TypeScript (categories, years, protected names, "never
//! move a folder the file plan writes into") arrives here as a plain list of
//! relative moves. This side only does the file-system part, with the same undo
//! record shape as `execute_arrange`, so Ctrl+Z works through `revert_files`.

use crate::model::{sanitize_segment, uniquify, UndoOp, UndoRecord};
use serde::{Deserialize, Serialize};
use crate::paths;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderMove {
    /// Source folder, relative to the root: `2024 Photos`.
    pub from: String,
    /// New parent, relative to the root: `""` for the top level, `Images` inside it.
    pub to: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderOutcome {
    pub performed: usize,
    pub failures: usize,
    pub entries: Vec<String>,
    pub undo: Option<UndoRecord>,
}

/// Joins a relative path without rewriting any segment — used for the *source*,
/// which is a real name from disk.
fn join_raw(base: &Path, rel: &str) -> Option<PathBuf> {
    let mut path = base.to_path_buf();
    for segment in rel.split(['/', '\\']).filter(|part| !part.trim().is_empty()) {
        if segment == ".." || segment == "." {
            return None;
        }
        path = path.join(segment);
    }
    Some(path)
}

/// Joins a *target* path, sanitising each segment so a category name with a slash
/// or a reserved character cannot escape the root.
fn join_safe(base: &Path, rel: &str) -> Option<PathBuf> {
    let mut path = base.to_path_buf();
    for segment in rel.split(['/', '\\']).filter(|part| !part.trim().is_empty()) {
        if segment == ".." || segment == "." {
            return None;
        }
        path = path.join(sanitize_segment(segment));
    }
    Some(path)
}

fn remove_if_empty(dir: &Path) {
    let empty = fs::read_dir(dir).map(|mut entries| entries.next().is_none()).unwrap_or(false);
    if empty {
        let _ = std::fs::remove_dir(paths::extended(dir));
    }
}

#[tauri::command]
pub async fn move_folders(
    root: String,
    moves: Vec<FolderMove>,
    dry_run: bool,
) -> Result<FolderOutcome, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("Not a folder: {root}"));
    }

    let mut performed = 0usize;
    let mut failures = 0usize;
    let mut entries = Vec::new();
    let mut undo_entries = Vec::new();
    let mut undo_ops: Vec<UndoOp> = Vec::new();
    let mut created: Vec<PathBuf> = Vec::new();

    for mv in &moves {
        let Some(source) = join_raw(&root_path, &mv.from) else {
            failures += 1;
            continue;
        };
        if !source.is_dir() {
            failures += 1;
            continue;
        }
        let Some(dest_dir) = join_safe(&root_path, &mv.to) else {
            failures += 1;
            continue;
        };
        let name = source
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_default();
        if name.is_empty() {
            failures += 1;
            continue;
        }
        // A folder cannot be moved inside itself.
        if dest_dir == source || dest_dir.starts_with(&source) {
            failures += 1;
            continue;
        }
        let dest = uniquify(&dest_dir, &name);
        let target_label = match mv.to.trim_matches(['/', '\\']) {
            "" => name.clone(),
            parent => format!("{parent}\\{name}"),
        };
        entries.push(format!("{}  →  {}", mv.from, target_label));
        undo_entries.push(format!("{}  ⟵  {}", target_label, mv.from));
        undo_ops.push(UndoOp {
            from: source.to_string_lossy().to_string(),
            to: dest.to_string_lossy().to_string(),
        });

        if dry_run {
            continue;
        }

        if !paths::existing(&dest_dir) {
            if let Err(error) = paths::create_dir_all(&dest_dir) {
                failures += 1;
                eprintln!("folders: cannot create {}: {error}", dest_dir.display());
                continue;
            }
            created.push(dest_dir.clone());
        }

        match paths::rename(&source, &dest) {
            Ok(()) => performed += 1,
            Err(error) => {
                failures += 1;
                eprintln!(
                    "folders: {} -> {} failed: {error}",
                    source.display(),
                    dest.display()
                );
            }
        }
    }

    if performed == 0 {
        // A move that never happened must not leave its container behind.
        for dir in created.iter().rev() {
            remove_if_empty(dir);
        }
    }

    let undo = if dry_run || performed == 0 {
        None
    } else {
        Some(UndoRecord {
            id: format!("undo-{}", chrono::Utc::now().timestamp_millis()),
            kind: String::from("arrange"),
            label: format!(
                "Moved {} folder{}",
                performed,
                if performed == 1 { "" } else { "s" }
            ),
            entries: undo_entries,
            ops: undo_ops,
        })
    };

    Ok(FolderOutcome { performed, failures, entries, undo })
}
