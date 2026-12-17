use std::{env, fs, path::PathBuf};

fn main() {
    // Tauri's Windows resource compiler requires an ICO file. Generate a tiny
    // valid 1x1 32-bit icon at build time so the source repository stays text-only.
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("manifest dir"));
    let icon_dir = manifest_dir.join("icons");
    fs::create_dir_all(&icon_dir).expect("create icon directory");

    let mut ico = Vec::with_capacity(70);
    // ICONDIR
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]);
    // ICONDIRENTRY: 1x1, 32-bit, image starts at byte 22.
    ico.extend_from_slice(&[1, 1, 0, 0, 1, 0, 32, 0]);
    ico.extend_from_slice(&48u32.to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes());
    // BITMAPINFOHEADER (height is doubled for XOR + AND masks).
    ico.extend_from_slice(&40u32.to_le_bytes());
    ico.extend_from_slice(&1i32.to_le_bytes());
    ico.extend_from_slice(&2i32.to_le_bytes());
    ico.extend_from_slice(&1u16.to_le_bytes());
    ico.extend_from_slice(&32u16.to_le_bytes());
    ico.extend_from_slice(&0u32.to_le_bytes());
    ico.extend_from_slice(&4u32.to_le_bytes());
    ico.extend_from_slice(&0i32.to_le_bytes());
    ico.extend_from_slice(&0i32.to_le_bytes());
    ico.extend_from_slice(&0u32.to_le_bytes());
    ico.extend_from_slice(&0u32.to_le_bytes());
    // One opaque blue/gold pixel in BGRA order, followed by a transparent AND mask.
    ico.extend_from_slice(&[0x20, 0x80, 0xC8, 0xFF, 0, 0, 0, 0]);
    fs::write(icon_dir.join("icon.ico"), ico).expect("write Windows icon");

    tauri_build::build()
}
