//! Removing the folders a merge leaves behind.
//!
//! Consolidating three code folders into one is half the job; the other half is
//! not leaving two empty directories called `Codes` and `Code_New` behind. This
//! command only ever touches a directory that is **empty**, and sending it to the
//! Recycle Bin (rather than deleting it) keeps Ctrl+Z-style recovery possible from
//! Explorer.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PruneOutcome {
    /// Directories removed (or that would be, in a dry run).
    pub removed: Vec<String>,
    /// Directories that still hold files, so they stay.
    pub kept: Vec<String>,
}

fn is_empty_dir(path: &Path) -> bool {
    match std::fs::read_dir(path) {
        Ok(mut entries) => entries.next().is_none(),
        Err(_) => false,
    }
}

/// `candidates` are paths relative to `root` (forward or back slashes both work).
#[tauri::command]
pub async fn prune_empty_folders(
    root: String,
    candidates: Vec<String>,
    dry_run: bool,
) -> Result<PruneOutcome, String> {
    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("Not a folder: {root}"));
    }

    let mut outcome = PruneOutcome::default();
    // Deepest first, so removing a leaf empties its parent for the next pass.
    let mut ordered = candidates;
    ordered.sort_by_key(|rel| std::cmp::Reverse(rel.matches(['/', '\\']).count()));

    for rel in ordered {
        let cleaned = rel.trim_matches(['/', '\\']);
        if cleaned.is_empty() || cleaned.contains("..") {
            continue;
        }
        let target = root_path.join(cleaned);
        if !target.is_dir() {
            continue;
        }
        if !is_empty_dir(&target) {
            outcome.kept.push(cleaned.to_string());
            continue;
        }
        if dry_run {
            outcome.removed.push(cleaned.to_string());
            continue;
        }
        let binned = trash::delete(&target).is_ok();
        let direct = !binned && std::fs::remove_dir(&target).is_ok();
        if binned || direct {
            outcome.removed.push(cleaned.to_string());
        } else {
            outcome.kept.push(cleaned.to_string());
        }
    }

    Ok(outcome)
}
