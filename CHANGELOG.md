# Changelog

All notable changes to **VoltDM** are documented in this file.

## [1.8.3] - 2026-12-28

### Branding
- **Unified Solid-Black App Icon (No Outer Glow):** Regenerated `icon.ico` and all Windows/Tauri app icons from the clean solid-black squircle variant (`window-icon.png`), unifying the desktop shortcut, Start Menu, taskbar, window preview, and browser extension icons (while keeping the minimalist transparent white glyph in the system tray).

## [1.8.2] - 2026-12-28

### Fixed & Improved
- **Native Win32 Clipboard Reader (`read_clipboard_text`):** Replaced WebView2 `navigator.clipboard.readText()` with a native Win32 clipboard API command so enabling **Clipboard Watcher** or clicking **Paste** works immediately with **zero browser permission popups**.
- **Taskbar & Desktop Icon Reliability:** Re-applies the solid-black `window-icon.png` right after the main window becomes visible (`show_main_window_if_ready`) for reliable taskbar & hover-preview rendering, and automatically runs `ie4uinit.exe -show` after auto-updates so Windows refreshes desktop shortcut icons out of the Explorer icon cache.

## [1.8.1] - 2026-12-27

### Polish & Branding
- **Author Credit (`Settings → Info`):** Added clickable `Project by 1911Frost` link (`https://github.com/1911Frost`) alongside `Arc theme by horst3180`.
- **Browser Extension Solid-Black Icons:** Updated all extension icons (`icon16.png`, `icon48.png`, `icon128.png`, popup logo, and the floating video downloader pill icon) to the solid-black squircle variant without outer glow, matching the Windows taskbar/window icon.

## [1.8.0] - 2026-12-27

### Added & Security
- **SHA-256 Auto-Updater Integrity Verification (`updater.rs`, `sha2`):**
  - Automatically downloads `SHA256SUMS.txt` from the official GitHub Release, computes the installer's SHA-256 hash in pure Rust (`sha2`), and **aborts + deletes the installer** if the hash does not match before execution.
  - Replaced external `certutil` spawning in `compute_file_sha256` with pure-Rust streaming `sha2::Sha256` hashing.
  - Release packages now include `SHA256SUMS.txt` for all installers and extension bundles.
- **Backup & Restore (`.json` — `Settings → Info`):**
  - Export and import versioned JSON backups (`schema_version: 1`) with granular toggles for **Settings** (themes, folders, hotkeys, proxy, scheduler, domain rules) and **Downloads list** (safely skipping duplicates and keeping imported items paused).

## [1.7.0] - 2026-12-27

### Added
- **Download Scheduler & Time-of-Day Speed Limit (`Settings → Network & Auto`):**
  - Schedule automatic queue start and pause windows (supports overnight ranges such as `23:00 → 07:00`).
  - Schedule an automatic bandwidth cap window (e.g., `5 MB/s` during daytime hours) that restores your default speed limit outside the window.
- **Network Proxy (HTTP / HTTPS / SOCKS5) & HTTP Basic Auth:**
  - Global proxy configuration (`System`, `Direct / None`, or `Manual` HTTP/SOCKS5 with optional authentication) applied live to the download engine.
  - Collapsible **HTTP Basic Auth** (username & password) fields in the **Add URL** modal for protected servers.
- **Per-Domain Rules (`Domain Rules`):**
  - Define custom save directories, fixed max connections, and proxy bypass (`Direct`) rules per domain/subdomain.
- **Optional Clipboard Watcher (Disabled by Default):**
  - When enabled in **Settings → Network & Auto**, detects copied direct file URLs and displays a non-intrusive top banner with 1-click **Download** or **Dismiss**.

## [1.6.0] - 2026-12-27

### Added & Improved
- **Refresh Download Address:** Right-click any paused or errored download to update an expired temporary URL (`HTTP 403/410`) and resume seamlessly while preserving 100% of already-downloaded bytes.
- **Batch URLs & `.txt` Import:** Enhanced **Add URL** modal with `.txt` file import (ignoring comments `#` and deduplicating URLs) and dynamic textarea sizing for batch queuing.
- **Native Windows Taskbar Progress:** The VoltDM taskbar icon now displays live aggregate progress for active downloads using Win32/Tauri `ProgressBarState`.
- **Native Windows 11 Toast Notifications:** Shows a native completion toast when a download finishes (`notify_on_complete` enabled by default; `sound_on_complete` **disabled by default** for silent notifications, both configurable in **Settings → Download Engine**).
- **Solid-Black Taskbar & Window Icon (`window-icon.png`):** Distinct solid-black squircle icon without outer rim glow for the Windows taskbar and window preview, while keeping the rim-glow icon for desktop shortcuts and the transparent minimalist glyph for the system tray.

## [1.5.0] - 2026-12-27

### Added
- **Native In-App Auto-Updater (`updater.rs`, `UpdateModal.tsx`):**
  - Checks GitHub Releases (`1911Frost/volt-download-manager`) automatically on startup (configurable toggle in **Settings → Info**) or manually on demand via **Check for Updates**.
  - Displays a clean notification modal with version comparison (`vCurrent → vLatest`), release notes, installer size, and a subtle badge on the Settings icon when an update is available.
  - Downloads the official installer from GitHub with live progress bar (percentage, bytes, speed), pauses active downloads safely, installs silently in place, and automatically relaunches VoltDM on the new version.
  - Strictly validates installer download URLs against GitHub's official release hosts before downloading.
- **Minimalist System Tray Icon (`tray-icon.png`):** Pure-white transparent segmented-arrow glyph in the Windows 11 system tray hidden icons area, matching native Windows 11 tray aesthetics while preserving the obsidian squircle icon for the desktop and taskbar.

## [1.4.1] - 2026-12-27

### Added & Improved
- **Redesigned Floating Video/Audio Picker (`browser-extension/content-video.js`):** Rebuilt inside a Shadow DOM widget matching VoltDM's dark UI with an integrated quality dropdown for **Video** (`Best/4K MP4`, `1080p`, `720p`, `480p`) and **Audio** (`MP3 320 kbps`, `MP3 192 kbps`, `M4A Original`), plus live feedback toasts.
- **Direct Media Preset Execution (`media.rs`, `lib.rs`):** Selecting a video or audio quality directly from the browser overlay immediately starts the `yt-dlp` download in VoltDM.
- **Unified Full-Bleed Desktop & README Icon:** Official VoltDM segmented arrow inside a full-bleed obsidian squircle with specular white rim glow, with clean Windows icon cache refresh (`ie4uinit.exe -show`).
- **README Screenshots Gallery:** Added full UI screenshots (`docs/screenshots/`) showcasing the main view, live segment inspector, capture modal, and settings.

## [1.4.0] - 2026-12-27

### Added
- **Lock-Free Multi-Segment Engine (`AtomicU64`):** Eliminated `RwLock` contention in the hot download loop and fixed dynamic segment-split race conditions.
- **256 KB Buffered Direct-Offset I/O (`BufWriter`):** Cut disk write syscalls by ~95% per segment.
- **SQLite WAL Mode + Persistent Anti-429 Domain Limits:** Enabled `PRAGMA journal_mode=WAL` and persisted learned per-domain connection ceilings across app restarts.
- **Accurate Shared Token-Bucket Speed Limiter:** Replaced fixed per-connection math with a shared token bucket, 1-click toolbar toggle, dedicated **Speed Limit** settings tab, and upward quick-preset popover in the status bar.
- **Delta IPC (`downloads-progress`) & Virtualized List (`@tanstack/react-virtual`):** Smooth 60fps UI even with thousands of downloads.
- **60fps Smooth Bézier Speed Visualizer (`TotalSpeedCard`):** Live cubic Bézier throughput graph with Peak and Average speed readouts.
- **Automatic Concurrent Queue + Sequential `Download as Queue` Mode:** Processes paused/errored/missing-file downloads 1-by-1 in exact visual order while skipping intact completed files.
- **Single & Multi-Item Drag-and-Drop Reordering:** Select one or multiple items and drag them smoothly to reorder your queue.
- **Redesigned Capture Modal & Add URL Modal:** Shows extension-aware category icon, file size, target drive free space, 1-click URL copy, custom "Save to" folder, *Remember folder for category*, *Open file when finished*, and *Add to Queue*.
- **Per-Category Folders (`Folders` tab):** Individual save paths for `Programs`, `Archives`, `Videos`, `Music`, `Images`, `Documents`, and `Other`, plus 1-click *Apply default to all*.
- **Optional Video & MP3 Support (`yt-dlp` on-demand):** Toggleable floating video button in the extension popup and master switch in VoltDM Settings.
- **SHA-256 Checksum Verifier & Post-Queue Actions:** Verify file hashes asynchronously in `Details & Headers`, and auto-close/sleep/shutdown Windows when the queue finishes.
- **Zero-Flash Startup & Native Win32 Disk Check (`GetDiskFreeSpaceExW`):** Eliminated PowerShell spawning and startup white flashes.
- **Security:** Per-install secret token (`bridge.token`) authenticating the local Native Messaging TCP bridge (`127.0.0.1:45892`), plus reliable MV3 `chrome.alarms` heartbeat.
- **Branding & Themes:** Theme-adaptive `<VoltLogo />`, automatic WCAG `accentFg` button contrast across all 24 themes, `OLED Black` (`#000000`), `Arc Dark / Arc Light` (credited to `horst3180`), Phosphor Duotone category icons, and monochrome rim-glow Windows desktop icon.
- **Settings → Info Tab:** Displays dynamic app version, engine specs, clickable GitHub repository link, and theme credits.

## [1.3.0] - 2026-12-27
- Rebranded from FluxDM to **VoltDM**.
- Added customizable hotkeys tab, click-empty-area deselection, and 51 languages with RTL support.

## [1.2.0 - 1.2.2] - 2026-12-26
- Added Smart Auto AIMD anti-429 mode, multi-selection (`Ctrl`/`Shift`/`Ctrl+A`), context menu with *Remove & Delete Files*, duplicate detection, and deleted file watcher.

## [1.0.0 - 1.1.4] - 2026-12-24
- Initial release with Rust + Tauri v2 + SQLite + React/TypeScript + Manifest V3 browser extension, 24 Light/Dark themes, and Windows System Tray integration.
