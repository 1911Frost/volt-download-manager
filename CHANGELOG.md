# Changelog

All notable changes to **VoltDM** are documented in this file.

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
