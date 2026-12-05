//! The folder ArrangeIt was launched with.
//!
//! The installer registers "Arrange with ArrangeIt" on the Explorer context menu
//! of a folder, which runs `ArrangeIt.exe "<folder>"`. This module turns that
//! argument into managed state the UI can read once, on start-up.
//!
//! It lives in `commands/` because `#[tauri::command]` emits crate-root names;
//! a command declared in the crate root collides with them.

use std::path::PathBuf;
use std::sync::Mutex;

/// Managed state: the directory handed to us on the command line, if any.
#[derive(Default)]
pub struct StartupFolder(pub Mutex<Option<String>>);

/// The first argument that is an existing directory.
fn launch_folder() -> Option<String> {
    for arg in std::env::args().skip(1) {
        let candidate = arg.trim().trim_matches('"');
        if candidate.is_empty() || candidate.starts_with('-') {
            continue;
        }
        let path = PathBuf::from(candidate);
        if path.is_dir() {
            return Some(path.to_string_lossy().into_owned());
        }
    }
    None
}

/// Stores the launch folder; called once from `setup`.
pub fn remember_launch_folder(app: &tauri::AppHandle) {
    use tauri::Manager;
    app.manage(StartupFolder(Mutex::new(launch_folder())));
}

/// The folder the UI should open on start-up (`null` when there is none).
#[tauri::command]
pub fn startup_folder(state: tauri::State<'_, StartupFolder>) -> Option<String> {
    state.0.lock().ok().and_then(|folder| folder.as_deref().map(str::to_string))
}
