//! ArrangeIt native core.
//!
//! Every command that touches the disk is `async` so a slow drive can never block
//! the webview thread, and every one of them is read-only unless the caller
//! explicitly passes `dryRun: false`. That invariant is what makes the UI's
//! preview trustworthy.

mod commands;
mod model;
mod paths;

use commands::{
    apply_folder_style, compute_hashes, delete_duplicates, execute_arrange, image_signatures, inspect_file,
    list_folders, move_folders, paths_exist, prune_empty_folders, refresh_shell, remember_launch_folder, rename_files, reset_folder_style, reveal_in_explorer,
    scan_folder, startup_folder, toggle_desktop_ini, revert_files, write_text_file,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            remember_launch_folder(app.handle());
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
            prune_empty_folders,
            move_folders,
            paths_exist,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ArrangeIt");
}
