<div align="center">
  <img src="src-tauri/icons/icon.svg" alt="VoltDM Logo" width="96" height="96" />
  <h1>VoltDM</h1>
  <p><strong>Fast, lightweight, multi-connection download manager for Windows 11 — built with Rust, Tauri v2, SQLite (WAL), and React.</strong></p>

  <p>
    <img src="https://img.shields.io/badge/version-1.8.3-0078D4?style=flat-square" alt="Version 1.8.3" />
    <img src="https://img.shields.io/badge/platform-Windows%2011%20x64-0ea5e9?style=flat-square" alt="Windows 11 x64" />
    <img src="https://img.shields.io/badge/stack-Rust%20%2B%20Tauri%20v2%20%2B%20React-f97316?style=flat-square" alt="Rust + Tauri v2 + React" />
    <img src="https://img.shields.io/badge/themes-24%20Light%20%26%20Dark-8b5cf6?style=flat-square" alt="24 Themes" />
    <img src="https://img.shields.io/badge/languages-51%20with%20RTL-10b981?style=flat-square" alt="51 Languages" />
    <img src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square" alt="MIT License" />
  </p>
</div>

---

## Overview

**VoltDM** is a modern, high-performance Windows 11 download manager inspired by classic multi-segment accelerators like Internet Download Manager (IDM), engineered from the ground up with a **lock-free Rust engine**, **256 KB buffered direct-offset disk I/O**, **SQLite WAL persistence**, and a **60fps virtualized React UI**.

---

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/main-light.png" alt="VoltDM Main Interface" /></td>
    <td><img src="docs/screenshots/segments-inspector.png" alt="Dynamic Segmentation & Rust Engine Log" /></td>
  </tr>
  <tr>
    <td align="center"><sub><strong>Main Interface</strong> — Clean Windows 11 layout with Phosphor Duotone icons & 60fps speed visualizer</sub></td>
    <td align="center"><sub><strong>Live Inspector</strong> — Dynamic Segmentation map & real-time Rust Engine Log</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/capture-modal.png" alt="Smart Capture Modal" /></td>
    <td><img src="docs/screenshots/settings-info.png" alt="Settings & Info" /></td>
  </tr>
  <tr>
    <td align="center"><sub><strong>Smart Capture Modal</strong> — Drive free space, category folder memory & Add to Queue</sub></td>
    <td align="center"><sub><strong>Settings & Info</strong> — Dedicated Engine, Speed Limit, Folders, Hotkeys, 24 Themes & 51 Languages</sub></td>
  </tr>
</table>

---

## Key Features

### High-Performance Rust Download Engine
- **Dynamic Multi-Segment Acceleration (up to 32 connections):** Probes HTTP Range support in a single round-trip and uses lock-free `AtomicU64` *work stealing* to dynamically split the largest active segment when a connection finishes early.
- **Direct Offset Disk Writes (`BufWriter` 256 KB):** Pre-allocates files and writes chunks directly to their exact byte offsets with per-segment buffering — zero post-download merge freeze and ~95% fewer disk syscalls.
- **Smart Auto Mode (AIMD Anti-429):** Starts gently with staggered connections, smoothly ramps up while healthy, automatically steps down on `HTTP 429` / `503` respecting `Retry-After` + exponential backoff, and **persists safe per-domain connection ceilings in SQLite** across restarts.
- **Shared Token-Bucket Speed Limiter:** Accurate global bandwidth cap across all active connections, with a 1-click toolbar toggle and quick-preset popover in the status bar.
- **Crash-Safe Resume (SQLite WAL):** Checkpoints segment progress every 2 seconds in WAL mode so paused or interrupted downloads resume seamlessly.

### Queue, Productivity & Integrity
- **Automatic Concurrent Queue + Sequential Queue Mode:** Set max concurrent downloads (default: 3) or click **Download as Queue** to process paused/errored/missing-file items 1-by-1 in exact visual order.
- **Single & Multi-Item Drag-and-Drop Reordering:** Select one or multiple downloads (`Ctrl+Click`, `Shift+Click`, `Ctrl+A`) and drag them together smoothly to reorder your queue.
- **Smart Capture Modal:** Shows file icon by extension, category badge, file size, live free space on the target drive, 1-click URL copy, custom "Save to" folder picker, *Remember folder for category*, *Open file when finished*, and *Add to Queue*.
- **Per-Category Folders:** Dedicated **Folders** settings tab to configure custom save directories for `Programs`, `Archives`, `Videos`, `Music`, `Images`, `Documents`, and `Other` (plus 1-click *Apply default to all*).
- **SHA-256 Checksum Verifier:** Verify file integrity asynchronously right inside the **Details & Headers** inspector tab with expected-hash comparison.
- **Post-Queue Actions:** Automatically *Do nothing*, *Close VoltDM*, *Sleep Windows*, or *Shutdown Windows* when the queue completes.
- **Download Scheduler, Proxy (HTTP/SOCKS5), Domain Rules & Basic Auth:** Schedule automatic queue start/pause and daytime speed caps, configure HTTP/SOCKS5 proxies with per-domain bypass/folder/connection rules, and optional Clipboard Watcher (off by default).
- **Refresh Download Address & Batch `.txt` Import:** Right-click paused/errored downloads to swap an expired URL without losing progress, or import `.txt` lists of URLs directly in **Add URL**.
- **Native Windows 11 Taskbar Progress & Silent Toast Notifications:** Live aggregate progress bar on the taskbar icon plus native completion toasts (silent by default, sound optional in Settings).
- **Deleted File Detection & Redownload:** Automatically detects if a completed file was moved/deleted on disk and offers 1-click **Redownload**.

### Browser Integration & Optional Video/MP3 Support
- **Chromium Extension (Manifest V3 — Chrome, Edge, Brave):** Automatically intercepts HTTP/HTTPS downloads (forwarding cookies, User-Agent, and Referer) via a token-authenticated local bridge (`bridge.token`) and reliable `chrome.alarms` heartbeat.
- **Optional Video & MP3 Engine (`yt-dlp` on-demand):** Floating overlay button on web video players with `Best MP4`, `1080p`, `720p`, and `MP3` presets — **100% optional and toggleable in 1 click** in both the extension popup and VoltDM Settings (downloads nothing if disabled).

### Modern Windows 11 Interface
- **60fps Smooth Bézier Speed Visualizer:** Live throughput card with `requestAnimationFrame` cubic Bézier curve, Peak, and Average speed readouts.
- **Virtualized Download List (`@tanstack/react-virtual`):** Stays fluid at 60fps even with thousands of downloads in history, powered by throttled Delta IPC (`downloads-progress`).
- **24 Built-in Themes (12 Light + 12 Dark):** Including `Win11 Light/Dark`, `OLED Black` (`#000000`), `Catppuccin Mocha`, `Tokyo Night`, `Dracula Dusk`, `Arc Dark / Arc Light` (credit: [horst3180](https://github.com/horst3180/arc-theme)), and more — with automatic WCAG contrast (`accentFg`) and a theme-adaptive logo.
- **51 Languages with RTL Support** & **Customizable Global Hotkeys**.
- **Zero-Flash Startup, System Tray, SHA-256 Auto-Updater & JSON Backup:** Instant native Win32 disk-space checks (`GetDiskFreeSpaceExW`), zero white flash on launch, minimalist transparent tray icon, built-in GitHub Releases auto-updater with automatic `SHA256SUMS.txt` cryptographic verification, and granular `.json` Backup & Restore in **Settings → Info**.

---

## Installation (Windows 11 x64)

1. Download the latest installer from the [Releases](https://github.com/1911Frost/volt-download-manager/releases) page:
   - **`VoltDM_1.8.3_x64-setup.exe`** (NSIS Installer — recommended)
   - **`VoltDM_1.8.3_x64_en-US.msi`** (MSI Package)
2. Run the installer and launch **VoltDM** from the Start Menu.
3. *(Optional — Browser Extension)*:
   - Open `edge://extensions` or `chrome://extensions`
   - Enable **Developer Mode**
   - Click **Load unpacked** and select the `browser-extension` folder (or unzip `voltdm-extension-v1.8.3.zip` from Releases).
   - VoltDM automatically registers the Native Messaging Host (`com.voltdm.native`) on startup.

---

## Building from Source

### Prerequisites
- [Node.js](https://nodejs.org/) (v20+)
- [Rust & Cargo](https://rustup.rs/) (stable MSVC toolchain)
- Visual Studio Build Tools (C++ workload for Windows)

### Commands
```powershell
git clone https://github.com/1911Frost/volt-download-manager.git
cd volt-download-manager
npm install

# Build Native Messaging Host
cargo build --release --bin voltdm-native-host --manifest-path src-tauri\Cargo.toml

# Build VoltDM + Windows Installers (.exe & .msi)
npm run tauri build
```

### Development & Tests
```powershell
# Run with hot-reload UI
npm run tauri dev

# Run Rust engine unit tests
cargo test --manifest-path src-tauri\Cargo.toml
```

---

## Keyboard Shortcuts (Customizable)

| Action | Default Shortcut |
| :--- | :--- |
| Add URL | `Ctrl+N` |
| Pause / Resume Selected | `Space` |
| Pause All | `Ctrl+Shift+P` |
| Resume All | `Ctrl+Shift+R` |
| Select All | `Ctrl+A` |
| Focus Search | `Ctrl+F` |
| Open Settings | `Ctrl+,` |
| Remove Selected | `Delete` |
| Remove & Delete Files | `Shift+Delete` |

---

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for the full version history.

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](./LICENSE) file for details.
