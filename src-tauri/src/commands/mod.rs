pub mod arrange;
pub mod duplicates;
pub mod durability;
pub mod folders;
pub mod prune;
pub mod rename;
pub mod scan;
pub mod shell;
pub mod startup;
pub mod style;

pub use arrange::{execute_arrange, revert_files, ArrangeItem, ArrangeOutcome, RevertOutcome};
pub use duplicates::{delete_duplicates, DeleteOutcome};
pub use durability::paths_exist;
pub use folders::{move_folders, FolderMove, FolderOutcome};
pub use prune::{prune_empty_folders, PruneOutcome};
pub use rename::{rename_files, RenameOutcome, RenamePair};
pub use scan::{
    compute_hashes, image_signatures, inspect_file, list_folders, scan_folder, FileInfo, FolderEntry,
    HashEntry, ScanResult, Signature,
};
pub use shell::{refresh_shell, reveal_in_explorer, write_text_file};
pub use startup::{remember_launch_folder, startup_folder};
pub use style::{apply_folder_style, reset_folder_style, toggle_desktop_ini, StyleOutcome};
