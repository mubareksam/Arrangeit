//! ArrangeIt native core.
//!
//! Every command is `async` so a slow disk can never block the webview thread, and
//! every one of them is read-only unless the caller explicitly passes
//! `dryRun: false`. That invariant is what makes the UI's preview trustworthy.

mod commands;
mod model;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

use commands::{
    apply_folder_style, compute_hashes, delete_duplicates, execute_arrange, image_signatures, inspect_file,
    list_folders, refresh_shell, rename_files, reset_folder_style, reveal_in_explorer, toggle_desktop_ini, revert_files, scan_folder,
    write_text_file,
};

/// Folder handed to us on the command line, set by the Explorer context menu:
/// `ArrangeIt.exe "C:\Users\Sam\Downloads"`.
#[derive(Default)]
pub struct StartupFolder(Mutex<Option<String>>);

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

/// The launch folder for the UI to open on start-up (null when there is none).
#[tauri::command]
pub fn startup_folder(state: tauri::State<'_, StartupFolder>) -> Option<String> {
    state.0.lock().ok().and_then(|folder| folder.as_deref().map(str::to_string))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.manage(StartupFolder(Mutex::new(launch_folder())));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            startup_folder,
            scan_folder,
            execute_arrange,
            delete_duplicates,
            rename_files,
            apply_folder_style,
            reveal_in_explorer,
            revert_files,
            list_folders,
            reset_folder_style,
            toggle_desktop_ini,
            refresh_shell,
            write_text_file,
            inspect_file,
            compute_hashes,
            image_signatures,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ArrangeIt");
}
