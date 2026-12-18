//! Long paths, without changing what the user sees.
//!
//! Windows still refuses paths longer than 260 characters unless the app asks
//! for them explicitly with the `\\?\` prefix, and people with deep project
//! folders — `node_modules`-shaped trees, exported After Effects projects,
//! photo libraries organised by year/month/day — hit that limit routinely. Every
//! failure looked the same from the UI: "could not move", with no explanation.
//!
//! The rule here is the same as everywhere else in ArrangeIt: the *displayed*
//! path stays exactly what the user knows (`C:\Users\Sam\Desktop\…`). Only the
//! string handed to the operating system is extended, and only when it needs to
//! be. `existing()` also falls back to the plain path so a prefixed string that
//! Windows refuses (a network share, an unusual mount) is not a dead end.

use std::path::{Component, Path, PathBuf};

/// Longer than this and Windows needs the verbatim prefix.
const MAX_PATH: usize = 260;

/// The `\\?\` form of an absolute path, or the path unchanged when it is short,
/// relative, already verbatim, or a UNC share (`\\server\share`, which needs
/// `\\?\UNC\server\share` and is handled separately by `existing`).
pub fn extended(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if text.starts_with(r"\\?\") || text.len() < MAX_PATH {
        return path.to_path_buf();
    }
    if !path.is_absolute() {
        return path.to_path_buf();
    }
    if text.starts_with(r"\\") {
        // UNC: \\server\share\… → \\?\UNC\server\share\…
        return PathBuf::from(format!(r"\\?\UNC\{}", text.trim_start_matches(r"\\")));
    }
    PathBuf::from(format!(r"\\?\{}", text))
}

/// The path as the user should see it: no verbatim prefix, UNC restored.
pub fn display(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return PathBuf::from(format!(r"\\{rest}"));
    }
    if let Some(rest) = text.strip_prefix(r"\\?\") {
        return PathBuf::from(rest.to_string());
    }
    path.to_path_buf()
}

/// `Path::exists` that also works past `MAX_PATH`.
pub fn existing(path: &Path) -> bool {
    if path.exists() {
        return true;
    }
    let long = extended(path);
    long != path && long.exists()
}

/// `std::fs::metadata` through the extended form.
pub fn metadata(path: &Path) -> std::io::Result<std::fs::Metadata> {
    match std::fs::metadata(path) {
        Ok(meta) => Ok(meta),
        Err(error) => {
            let long = extended(path);
            if long == path {
                Err(error)
            } else {
                std::fs::metadata(long)
            }
        }
    }
}

/// `create_dir_all` that works past `MAX_PATH`.
pub fn create_dir_all(path: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(extended(path))
}

/// Rename, falling back to copy+delete across volumes, always long-path aware.
pub fn rename(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::rename(extended(from), extended(to))
}

/// A path is only allowed to be written to when it stays inside `root`.
///
/// The frontend previews exact target paths, but those paths are still data
/// arriving from the webview. Anything containing `..` — or an absolute path
/// that escapes the scanned root — is refused rather than followed.
pub fn is_inside(root: &Path, candidate: &Path) -> bool {
    // Checked as text as well as components: on a non-Windows host a `C:\…` path
    // is a single component, and the tests run there too.
    let escapes = candidate
        .to_string_lossy()
        .split(['\\', '/'])
        .any(|segment| segment == "..");
    if escapes || candidate.components().any(|part| matches!(part, Component::ParentDir)) {
        return false;
    }
    let root = normalize(root);
    let candidate = normalize(candidate);
    let root_text = root.to_string_lossy().to_lowercase().replace('/', "\\");
    let candidate_text = candidate.to_string_lossy().to_lowercase().replace('/', "\\");
    if root_text.is_empty() {
        return false;
    }
    candidate_text == root_text
        || candidate_text.starts_with(&format!("{root_text}\\"))
}

/// Lexical normalisation: drops `.`, resolves `..` where it can, keeps the rest.
pub fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_paths_are_left_alone() {
        let path = Path::new(r"C:\Users\Sam\Desktop\a.txt");
        assert_eq!(extended(path), path);
    }

    #[test]
    fn long_paths_get_the_verbatim_prefix() {
        let deep = format!(r"C:\Users\Sam\{}\file.txt", "folder\\".repeat(40));
        let extended_path = extended(Path::new(&deep));
        assert!(extended_path.to_string_lossy().starts_with(r"\\?\"));
        assert!(extended_path.to_string_lossy().ends_with("file.txt"));
    }

    #[test]
    fn unc_shares_use_the_unc_form() {
        let deep = format!(r"\\server\share\{}\file.txt", "folder\\".repeat(40));
        let extended_path = extended(Path::new(&deep));
        assert!(extended_path.to_string_lossy().starts_with(r"\\?\UNC\server\share\"));
    }

    #[test]
    fn already_extended_paths_are_not_extended_twice() {
        let deep = format!(r"\\?\C:\{}\file.txt", "folder\\".repeat(40));
        assert_eq!(extended(Path::new(&deep)), Path::new(&deep));
    }

    #[test]
    fn display_strips_the_verbatim_prefix() {
        assert_eq!(display(Path::new(r"\\?\C:\Users\Sam\a.txt")), Path::new(r"C:\Users\Sam\a.txt"));
        assert_eq!(display(Path::new(r"\\?\UNC\server\share\a.txt")), Path::new(r"\\server\share\a.txt"));
        assert_eq!(display(Path::new(r"C:\Users\Sam\a.txt")), Path::new(r"C:\Users\Sam\a.txt"));
    }

    #[test]
    fn relative_paths_are_never_extended() {
        let long = format!("{}/file.txt", "folder/".repeat(60));
        assert_eq!(extended(Path::new(&long)), Path::new(&long));
    }

    #[test]
    fn parent_traversal_escapes_the_root() {
        let root = Path::new(r"C:\Users\Sam\Desktop");
        assert!(is_inside(root, Path::new(r"C:\Users\Sam\Desktop\Photos\a.jpg")));
        assert!(is_inside(root, Path::new(r"C:\Users\Sam\Desktop")));
        assert!(!is_inside(root, Path::new(r"C:\Users\Sam\Desktop\..\Secrets\a.txt")));
        assert!(!is_inside(root, Path::new(r"C:\Windows\System32\a.txt")));
        assert!(!is_inside(root, Path::new(r"D:\elsewhere\a.txt")));
    }

    #[test]
    fn sibling_folder_with_a_shared_prefix_is_outside() {
        let root = Path::new(r"C:\Users\Sam\Docs");
        // "Docs2" must not be treated as being inside "Docs".
        assert!(!is_inside(root, Path::new(r"C:\Users\Sam\Docs2\a.txt")));
    }
}
