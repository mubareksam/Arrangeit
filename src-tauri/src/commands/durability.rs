//! Answers the one question the frontend cannot answer alone: are these paths
//! still on disk?
//!
//! History persists across restarts, so an action recorded yesterday can be
//! offered today. Offering it without checking would produce an undo that
//! half-works, which is worse than a clear "these files have moved". The check
//! goes through `paths::existing`, so a file beyond `MAX_PATH` counts too.

use crate::paths as longpath;
use std::path::Path;

#[tauri::command]
pub async fn paths_exist(paths: Vec<String>) -> Result<Vec<bool>, String> {
    Ok(paths.iter().map(|path| longpath::existing(Path::new(path))).collect())
}
