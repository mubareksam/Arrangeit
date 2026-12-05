fn main() {
    // The taskbar, desktop and installer icons are compiled into the Windows
    // resource by tauri-build. Cargo only re-runs this script when a tracked
    // input changes, and the icon files are not tracked by default — so with a
    // cached `target/` (CI, or a local rebuild after a rebrand) the executable
    // can keep the *previous* artwork, which looks exactly like the new logo
    // never shipped. Track them explicitly.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    println!("cargo:rerun-if-changed=icons/icon.png");
    println!("cargo:rerun-if-changed=tauri.conf.json");

    tauri_build::build()
}
