# VoltDM v1.3.0 — Modern Multi-Connection Download Manager for Windows 11

VoltDM is a lightweight, high-speed download manager for **Windows 11**, inspired by Internet Download Manager (IDM) and built with **Rust + Tauri v2 + SQLite + React/TypeScript**.

## What's New in v1.3.0
- **All v1.0 build fixes included:** `default-run = "voltdm"`, native app icons (`icon.ico` + PNGs), fixed JSON escaping in Rust IPC/Native Host, and full browser download interception via `onDeterminingFilename`.
- **Default Download Folder:** Saves directly to the user's `Downloads` folder (`C:\Users\<User>\Downloads`) with a dedicated **Save Location** tab in Settings (with native Windows folder picker).
- **24 Theme Variations:** Light Mode (12 variations, including Arc-Light) and Dark Mode (12 variations, including Arc-Dark) selectable cleanly inside Settings → Themes.
- **Music Category:** Dedicated **Music** category with icon for `.mp3`, `.flac`, `.wav`, `.ogg`, `.aac`, `.m4a`, `.opus`, etc.

## Build Final Executables (Release)
```powershell
cd voltdm
npm install
cargo build --release --bin voltdm-native-host --manifest-path src-tauri\Cargo.toml
npm run tauri build
```
Output binaries & installers:
- `src-tauri\target\release\voltdm.exe`
- `src-tauri\target\release\voltdm-native-host.exe`
- `src-tauri\target\release\bundle\msi\VoltDM_1.3.0_x64_en-US.msi`
- `src-tauri\target\release\bundle\nsis\VoltDM_1.3.0_x64-setup.exe`


## Fixed Browser Extension ID
- Extension ID: `pmcfhhcdpoleahlapmoonlgfglpkkgfe`
- VoltDM automatically registers the Native Messaging Host on Windows startup when `voltdm-native-host.exe` is present.
