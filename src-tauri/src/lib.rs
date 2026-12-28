mod db;
mod engine;
mod media;
mod models;
mod updater;

use db::Database;
use engine::{DownloadManager, DuplicateInfo};
use media::{CapturedMedia, MediaToolsStatus};
use models::{default_downloads_path, AppSettings, CapturedDownload, DownloadItem};
use parking_lot::Mutex;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;

const FIXED_EXTENSION_ID: &str = "pmcfhhcdpoleahlapmoonlgfglpkkgfe";
const EXT_TIMEOUT_SECS: u64 = 35;

fn load_or_create_bridge_token() -> String {
    let mut dir = dirs::data_local_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
    dir.push("VoltDM");
    let _ = std::fs::create_dir_all(&dir);
    let token_path = dir.join("bridge.token");
    if let Ok(existing) = std::fs::read_to_string(&token_path) {
        let trimmed = existing.trim().to_string();
        if !trimmed.is_empty() {
            return trimmed;
        }
    }
    let token = uuid::Uuid::new_v4().to_string();
    let _ = std::fs::write(&token_path, &token);
    token
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub struct AppState {
    pub manager: Arc<DownloadManager>,
    pub last_ext_ping: Arc<AtomicU64>,
    pub tray_autostart_item: Mutex<Option<CheckMenuItem<tauri::Wry>>>,
    pub start_minimized: bool,
}

impl AppState {
    pub fn is_ext_connected(&self) -> bool {
        let last = self.last_ext_ping.load(Ordering::Relaxed);
        if last == 0 {
            return false;
        }
        now_secs().saturating_sub(last) <= EXT_TIMEOUT_SECS
    }
}

/// Enables or disables launching VoltDM minimized to the system tray on Windows startup
#[cfg(target_os = "windows")]
fn apply_windows_autostart(enabled: bool) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

    std::thread::spawn(move || {
        if enabled {
            if let Ok(exe_path) = std::env::current_exe() {
                let cmd_val = format!("\"{}\" --minimized", exe_path.to_string_lossy());
                let _ = std::process::Command::new("reg")
                    .args(["add", RUN_KEY, "/v", "VoltDM", "/t", "REG_SZ", "/d", &cmd_val, "/f"])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output();
            }
        } else {
            let _ = std::process::Command::new("reg")
                .args(["delete", RUN_KEY, "/v", "VoltDM", "/f"])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn apply_windows_autostart(_enabled: bool) {}

#[tauri::command]
fn get_downloads(state: State<'_, AppState>) -> Vec<DownloadItem> {
    state.manager.downloads.read().clone()
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.manager.settings.read().clone()
}

#[tauri::command]
fn save_settings(app: AppHandle, state: State<'_, AppState>, settings: AppSettings) {
    let prev_autostart = state.manager.settings.read().start_with_windows;
    state.manager.update_speed_limit(settings.speed_limit_mbps);
    state.manager.rebuild_client(&settings.proxy);
    *state.manager.settings.write() = settings.clone();
    state.manager.db.save_settings(&settings);

    if prev_autostart != settings.start_with_windows {
        apply_windows_autostart(settings.start_with_windows);
    }
    if let Some(ref item) = *state.tray_autostart_item.lock() {
        let _ = item.set_checked(settings.start_with_windows);
    }
    state.manager.pump_queue(app);
}

#[tauri::command]
fn get_default_download_dir() -> String {
    default_downloads_path()
}

#[tauri::command]
fn pick_download_folder() -> Option<String> {
    rfd::FileDialog::new()
        .pick_folder()
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
fn get_extension_status(state: State<'_, AppState>) -> bool {
    state.is_ext_connected()
}

#[tauri::command]
fn refresh_extension_status(app: AppHandle, state: State<'_, AppState>) -> bool {
    let connected = state.is_ext_connected();
    let _ = app.emit("extension-status", connected);
    connected
}

#[tauri::command]
fn show_main_window_if_ready(app: AppHandle, state: State<'_, AppState>) {
    if state.start_minimized {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        if let Ok(win_icon) =
            tauri::image::Image::from_bytes(include_bytes!("../icons/window-icon.png"))
        {
            let _ = win.set_icon(win_icon);
        }
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn quit_app(app: AppHandle, state: State<'_, AppState>) {
    state.manager.pause_all(&app);
    app.exit(0);
}

#[tauri::command]
fn check_duplicate(
    state: State<'_, AppState>,
    url: String,
    filename: Option<String>,
) -> Option<DuplicateInfo> {
    state.manager.check_duplicate(&url, filename.as_deref())
}

#[tauri::command]
fn add_download(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    connections: usize,
    filename: Option<String>,
    referrer: Option<String>,
    user_agent: Option<String>,
    cookies: Option<String>,
    known_size: Option<u64>,
    duplicate_action: Option<String>,
    start_queued: Option<bool>,
    save_dir_override: Option<String>,
    open_when_done: Option<bool>,
    auth_header: Option<String>,
) -> Result<DownloadItem, String> {
    state.manager.add_download_fast(
        app,
        url,
        connections,
        filename,
        referrer,
        user_agent,
        cookies,
        known_size,
        duplicate_action,
        start_queued,
        save_dir_override,
        open_when_done,
        auth_header,
    )
}

#[tauri::command]
fn resume_with_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    url: Option<String>,
    referrer: Option<String>,
    user_agent: Option<String>,
    cookies: Option<String>,
) {
    state
        .manager
        .resume_with_refresh(app, id, url, referrer, user_agent, cookies);
}

#[tauri::command]
fn pause_download(app: AppHandle, state: State<'_, AppState>, id: String) {
    state.manager.pause_download(&app, &id);
    state.manager.pump_queue(app);
}

#[tauri::command]
fn resume_download(app: AppHandle, state: State<'_, AppState>, id: String) {
    state.manager.resume_download(app, id);
}

#[tauri::command]
fn remove_download(app: AppHandle, state: State<'_, AppState>, id: String) {
    state.manager.remove_download(&app, &id);
    state.manager.pump_queue(app);
}

#[tauri::command]
fn remove_downloads(
    app: AppHandle,
    state: State<'_, AppState>,
    ids: Vec<String>,
    delete_files: bool,
) {
    state.manager.remove_downloads(&app, &ids, delete_files);
    state.manager.pump_queue(app);
}

#[tauri::command]
fn redownload_item(app: AppHandle, state: State<'_, AppState>, id: String) {
    state.manager.redownload_item(app, id);
}

#[tauri::command]
fn check_missing_files(app: AppHandle, state: State<'_, AppState>) {
    state.manager.check_missing_files(&app);
}

#[tauri::command]
fn pause_all(app: AppHandle, state: State<'_, AppState>) {
    state.manager.pause_all(&app);
}

#[tauri::command]
fn resume_all(app: AppHandle, state: State<'_, AppState>) {
    state.manager.resume_all(app);
}

#[tauri::command]
fn start_queue_mode(app: AppHandle, state: State<'_, AppState>) {
    state.manager.start_queue_mode(app);
}

#[tauri::command]
fn reorder_downloads(app: AppHandle, state: State<'_, AppState>, from_ids: Vec<String>, to_id: String) {
    state.manager.reorder_downloads_batch(&app, &from_ids, &to_id);
}

#[tauri::command]
fn get_media_tools_status() -> MediaToolsStatus {
    media::get_media_tools_status()
}

#[tauri::command]
fn add_media_download(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
    preset: String,
    title: Option<String>,
) -> Result<DownloadItem, String> {
    media::start_media_download(Arc::clone(&state.manager), app, url, preset, title)
}

#[tauri::command]
async fn compute_file_sha256(path: String) -> Result<String, String> {
    if !std::path::Path::new(&path).exists() {
        return Err("File not found on disk.".into());
    }
    tokio::task::spawn_blocking(move || updater::compute_sha256_hex(std::path::Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetDiskFreeSpaceExW(
        lp_directory_name: *const u16,
        lp_free_bytes_available_to_caller: *mut u64,
        lp_total_number_of_bytes: *mut u64,
        lp_total_number_of_free_bytes: *mut u64,
    ) -> i32;
    fn OpenClipboard(hwnd_new_owner: *mut core::ffi::c_void) -> i32;
    fn CloseClipboard() -> i32;
    fn GetClipboardData(u_format: u32) -> *mut core::ffi::c_void;
    fn GlobalLock(h_mem: *mut core::ffi::c_void) -> *const u16;
    fn GlobalUnlock(h_mem: *mut core::ffi::c_void) -> i32;
}

#[tauri::command]
fn read_clipboard_text() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        const CF_UNICODETEXT: u32 = 13;
        unsafe {
            if OpenClipboard(core::ptr::null_mut()) == 0 {
                return None;
            }
            let result = (|| {
                let handle = GetClipboardData(CF_UNICODETEXT);
                if handle.is_null() {
                    return None;
                }
                let ptr = GlobalLock(handle);
                if ptr.is_null() {
                    return None;
                }
                let mut len = 0usize;
                // Cap at 64K chars for safety
                while len < 65536 && *ptr.add(len) != 0 {
                    len += 1;
                }
                let slice = core::slice::from_raw_parts(ptr, len);
                let text = String::from_utf16_lossy(slice);
                GlobalUnlock(handle);
                Some(text)
            })();
            CloseClipboard();
            result
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[tauri::command]
async fn get_disk_free_space(path: String) -> Option<u64> {
    #[cfg(target_os = "windows")]
    {
        let drive = path
            .chars()
            .next()
            .filter(|c| c.is_ascii_alphabetic())
            .unwrap_or('C');
        let root = format!("{}:\\\0", drive);
        let wide: Vec<u16> = root.encode_utf16().collect();
        let mut free_available: u64 = 0;
        let mut total_bytes: u64 = 0;
        let mut total_free: u64 = 0;
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                wide.as_ptr(),
                &mut free_available,
                &mut total_bytes,
                &mut total_free,
            )
        };
        if ok != 0 {
            Some(free_available)
        } else {
            None
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = path;
        None
    }
}

#[tauri::command]
fn open_in_explorer(app: AppHandle, state: State<'_, AppState>, path: String) -> bool {
    if !std::path::Path::new(&path).exists() {
        state.manager.check_missing_files(&app);
        return false;
    }
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .args(["/select,", &path])
            .spawn();
    }
    true
}

#[tauri::command]
fn open_directory(path: String) {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .arg(&path)
            .spawn();
    }
}

#[tauri::command]
fn open_this_pc() {
    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer")
            .arg("shell:MyComputerFolder")
            .spawn();
    }
}

#[tauri::command]
fn open_file(path: String) -> bool {
    if !std::path::Path::new(&path).exists() {
        return false;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", &path])
            .creation_flags(0x08000000)
            .spawn();
    }
    true
}

#[tauri::command]
fn open_external_url(url: String) {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("cmd")
            .args(["/C", "start", "", &url])
            .creation_flags(0x08000000)
            .spawn();
    }
}

#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Result<updater::UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    updater::check_for_updates(&current).await
}

#[tauri::command]
async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
    checksum_url: Option<String>,
) -> Result<(), String> {
    updater::download_and_launch_installer(app.clone(), download_url, asset_name, checksum_url)
        .await?;
    state.manager.pause_all(&app);
    let app_exit = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;
        app_exit.exit(0);
    });
    Ok(())
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct VoltBackup {
    schema_version: u32,
    app_version: String,
    exported_at: String,
    settings: Option<AppSettings>,
    downloads: Option<Vec<DownloadItem>>,
}

#[derive(Debug, Clone, serde::Serialize)]
struct ImportBackupSummary {
    settings_imported: bool,
    downloads_imported: usize,
    downloads_skipped: usize,
}

#[tauri::command]
fn export_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    include_settings: bool,
    include_downloads: bool,
) -> Result<Option<String>, String> {
    if !include_settings && !include_downloads {
        return Err("Select at least settings or downloads to export.".into());
    }
    let Some(path) = rfd::FileDialog::new()
        .set_file_name("voltdm-backup.json")
        .add_filter("VoltDM Backup", &["json"])
        .save_file()
    else {
        return Ok(None);
    };

    let backup = VoltBackup {
        schema_version: 1,
        app_version: app.package_info().version.to_string(),
        exported_at: chrono::Local::now().to_rfc3339(),
        settings: if include_settings {
            Some(state.manager.settings.read().clone())
        } else {
            None
        },
        downloads: if include_downloads {
            Some(state.manager.downloads.read().clone())
        } else {
            None
        },
    };

    let json = serde_json::to_string_pretty(&backup).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| format!("Failed to write backup file: {}", e))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn import_backup(
    app: AppHandle,
    state: State<'_, AppState>,
    import_settings: bool,
    import_downloads: bool,
) -> Result<Option<ImportBackupSummary>, String> {
    if !import_settings && !import_downloads {
        return Err("Select at least settings or downloads to import.".into());
    }
    let Some(path) = rfd::FileDialog::new()
        .add_filter("VoltDM Backup", &["json"])
        .pick_file()
    else {
        return Ok(None);
    };

    let raw = std::fs::read_to_string(&path)
        .map_err(|e| format!("Failed to read backup file: {}", e))?;
    let backup: VoltBackup = serde_json::from_str(&raw)
        .map_err(|e| format!("Invalid VoltDM backup file: {}", e))?;

    if backup.schema_version != 1 {
        return Err(format!(
            "Unsupported backup schema version: {}",
            backup.schema_version
        ));
    }

    let mut settings_imported = false;
    if import_settings {
        if let Some(new_settings) = backup.settings {
            let prev_autostart = state.manager.settings.read().start_with_windows;
            state.manager.update_speed_limit(new_settings.speed_limit_mbps);
            state.manager.rebuild_client(&new_settings.proxy);
            *state.manager.settings.write() = new_settings.clone();
            state.manager.db.save_settings(&new_settings);
            if prev_autostart != new_settings.start_with_windows {
                apply_windows_autostart(new_settings.start_with_windows);
            }
            if let Some(ref item) = *state.tray_autostart_item.lock() {
                let _ = item.set_checked(new_settings.start_with_windows);
            }
            let _ = app.emit("settings-updated", new_settings);
            settings_imported = true;
        }
    }

    let mut downloads_imported = 0usize;
    let mut downloads_skipped = 0usize;
    if import_downloads {
        if let Some(items) = backup.downloads {
            let mut list = state.manager.downloads.write();
            for mut item in items {
                let exists = list.iter().any(|d| d.id == item.id || d.url == item.url);
                if exists {
                    downloads_skipped += 1;
                    continue;
                }
                // Never auto-start imported items as active without user intent
                if item.status == "downloading" {
                    item.status = "paused".into();
                    item.speed = 0;
                }
                state.manager.db.save_download(&item);
                list.push(item);
                downloads_imported += 1;
            }
            drop(list);
            state.manager.emit_state(&app);
        }
    }

    Ok(Some(ImportBackupSummary {
        settings_imported,
        downloads_imported,
        downloads_skipped,
    }))
}

fn start_native_bridge(app: AppHandle, last_ping: Arc<AtomicU64>) {
    let bridge_token = Arc::new(load_or_create_bridge_token());
    tauri::async_runtime::spawn(async move {
        let Ok(listener) = TcpListener::bind("127.0.0.1:45892").await else {
            return;
        };

        loop {
            let Ok((stream, _)) = listener.accept().await else {
                continue;
            };
            let app_c = app.clone();
            let ping_c = Arc::clone(&last_ping);
            let token_c = Arc::clone(&bridge_token);

            tokio::spawn(async move {
                let (reader, mut writer) = stream.into_split();
                let mut lines = BufReader::new(reader).lines();

                while let Ok(Some(line)) = lines.next_line().await {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&line) {
                        let provided = val.get("token").and_then(|v| v.as_str());
                        if provided != Some(token_c.as_str()) {
                            let _ = writer.write_all(b"{\"status\":\"unauthorized\"}\n").await;
                            continue;
                        }

                        ping_c.store(now_secs(), Ordering::Relaxed);
                        let _ = app_c.emit("extension-status", true);

                        if val.get("type").and_then(|v| v.as_str()) == Some("ping") {
                            let _ = writer.write_all(b"{\"status\":\"ok\"}\n").await;
                            continue;
                        }
                        if val.get("type").and_then(|v| v.as_str()) == Some("media_capture") {
                            let enabled = app_c
                                .state::<AppState>()
                                .manager
                                .settings
                                .read()
                                .enable_video_downloads;
                            if enabled {
                                if let Ok(captured) = serde_json::from_value::<CapturedMedia>(val) {
                                    if let Some(win) = app_c.get_webview_window("main") {
                                        let _ = win.show();
                                        let _ = win.unminimize();
                                        let _ = win.set_focus();
                                    }
                                    if let Some(preset) = captured.preset.clone().filter(|p| !p.is_empty()) {
                                        let mgr = Arc::clone(&app_c.state::<AppState>().manager);
                                        let _ = media::start_media_download(
                                            mgr,
                                            app_c.clone(),
                                            captured.url,
                                            preset,
                                            captured.title,
                                        );
                                    } else {
                                        let _ = app_c.emit("media-download-captured", captured);
                                    }
                                    let _ = writer.write_all(b"{\"status\":\"captured\"}\n").await;
                                    continue;
                                }
                            }
                            let _ = writer.write_all(b"{\"status\":\"disabled\"}\n").await;
                            continue;
                        }
                        if let Ok(captured) = serde_json::from_value::<CapturedDownload>(val) {
                            if let Some(win) = app_c.get_webview_window("main") {
                                let _ = win.show();
                                let _ = win.unminimize();
                                let _ = win.set_focus();
                            }
                            let _ = app_c.emit("browser-download-captured", captured);
                            let _ = writer.write_all(b"{\"status\":\"captured\"}\n").await;
                        }
                    }
                }
            });
        }
    });
}

#[cfg(target_os = "windows")]
fn auto_register_native_host_async() {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    std::thread::spawn(move || {
        let Ok(current_exe) = std::env::current_exe() else {
            return;
        };
        let Some(exe_dir) = current_exe.parent() else {
            return;
        };

        let candidate_same_dir = exe_dir.join("voltdm-native-host.exe");
        let candidate_release = exe_dir
            .parent()
            .map(|p| p.join("release").join("voltdm-native-host.exe"));

        let host_exe = if candidate_same_dir.exists() {
            candidate_same_dir
        } else if let Some(ref rel) = candidate_release {
            if rel.exists() {
                rel.clone()
            } else {
                return;
            }
        } else {
            return;
        };

        let mut data_dir = dirs::data_local_dir().unwrap_or_else(|| exe_dir.to_path_buf());
        data_dir.push("VoltDM");
        let _ = std::fs::create_dir_all(&data_dir);
        let manifest_path = data_dir.join("com.voltdm.native.json");

        let manifest = serde_json::json!({
            "name": "com.voltdm.native",
            "description": "VoltDM Native Messaging Host",
            "path": host_exe.to_string_lossy(),
            "type": "stdio",
            "allowed_origins": [format!("chrome-extension://{}/", FIXED_EXTENSION_ID)]
        });

        if let Ok(json_str) = serde_json::to_string_pretty(&manifest) {
            let already_same = std::fs::read_to_string(&manifest_path)
                .map(|existing| existing == json_str)
                .unwrap_or(false);

            if !already_same && std::fs::write(&manifest_path, json_str).is_ok() {
                let manifest_str = manifest_path.to_string_lossy().to_string();
                let reg_keys = [
                    r"HKCU\Software\Google\Chrome\NativeMessagingHosts\com.voltdm.native",
                    r"HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.voltdm.native",
                    r"HKCU\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.voltdm.native",
                ];
                for key in reg_keys {
                    let _ = std::process::Command::new("reg")
                        .args(["add", key, "/ve", "/t", "REG_SZ", "/d", &manifest_str, "/f"])
                        .creation_flags(CREATE_NO_WINDOW)
                        .output();
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let db = Arc::new(Database::open().expect("Failed to open SQLite database"));
    let manager = Arc::new(DownloadManager::new(db));
    let initial_autostart = manager.settings.read().start_with_windows;
    let last_ping = Arc::new(AtomicU64::new(0));
    let bridge_ping = Arc::clone(&last_ping);

    let start_minimized = std::env::args().any(|a| a == "--minimized");

    tauri::Builder::default()
        .manage(AppState {
            manager,
            last_ext_ping: last_ping,
            tray_autostart_item: Mutex::new(None),
            start_minimized,
        })
        .setup(move |app| {
            // Set solid-black window/taskbar icon (distinct from rim-glow desktop shortcut icon)
            if let Some(win) = app.get_webview_window("main") {
                if let Ok(win_icon) =
                    tauri::image::Image::from_bytes(include_bytes!("../icons/window-icon.png"))
                {
                    let _ = win.set_icon(win_icon);
                }
            }

            // Window stays hidden until React mounts & applies saved theme (zero white flash!),
            // with a safety fallback in case frontend doesn't invoke show_main_window_if_ready.
            if !start_minimized {
                let fallback_app = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(900)).await;
                    if let Some(win) = fallback_app.get_webview_window("main") {
                        if !win.is_visible().unwrap_or(true) {
                            let _ = win.show();
                        }
                    }
                });
            }

            #[cfg(target_os = "windows")]
            auto_register_native_host_async();

            start_native_bridge(app.handle().clone(), bridge_ping);

            // Background watcher: detects if completed files were deleted or moved on disk
            let watch_app = app.handle().clone();
            let watch_mgr = Arc::clone(&app.state::<AppState>().manager);
            tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(3));
                loop {
                    interval.tick().await;
                    watch_mgr.check_missing_files(&watch_app);
                }
            });

            // Background Scheduler: handles timed queue start/stop and time-of-day speed limit windows
            let sched_app = app.handle().clone();
            let sched_mgr = Arc::clone(&app.state::<AppState>().manager);
            tauri::async_runtime::spawn(async move {
                use chrono::Timelike;
                let mut interval = tokio::time::interval(std::time::Duration::from_secs(20));
                let mut prev_dl_active: Option<bool> = None;
                let mut prev_speed_active: Option<bool> = None;
                loop {
                    interval.tick().await;
                    let now = chrono::Local::now();
                    let now_min = now.hour() * 60 + now.minute();
                    let (sched, base_limit) = {
                        let s = sched_mgr.settings.read();
                        (s.schedule.clone(), s.speed_limit_mbps)
                    };

                    if sched.enabled {
                        let in_win = engine::is_time_in_window(now_min, &sched.start_time, &sched.stop_time);
                        if prev_dl_active != Some(in_win) {
                            if in_win {
                                sched_mgr.resume_all(sched_app.clone());
                            } else if prev_dl_active == Some(true) {
                                sched_mgr.pause_all(&sched_app);
                            }
                            prev_dl_active = Some(in_win);
                        }
                    } else {
                        prev_dl_active = None;
                    }

                    if sched.speed_schedule_enabled {
                        let in_speed = engine::is_time_in_window(
                            now_min,
                            &sched.speed_start_time,
                            &sched.speed_end_time,
                        );
                        if prev_speed_active != Some(in_speed) {
                            if in_speed {
                                sched_mgr.update_speed_limit(sched.scheduled_speed_limit_mbps);
                            } else {
                                sched_mgr.update_speed_limit(base_limit);
                            }
                            prev_speed_active = Some(in_speed);
                        }
                    } else if prev_speed_active == Some(true) {
                        sched_mgr.update_speed_limit(base_limit);
                        prev_speed_active = None;
                    } else {
                        prev_speed_active = None;
                    }
                }
            });

            // System Tray Icon & Menu (with Start with Windows checkbox)
            let show_item = MenuItem::with_id(app, "show", "Open VoltDM", true, None::<&str>)?;
            let autostart_item = CheckMenuItem::with_id(
                app,
                "autostart",
                "Start with Windows (Tray)",
                true,
                initial_autostart,
                None::<&str>,
            )?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit VoltDM", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &autostart_item, &sep, &quit_item])?;

            // Save reference so Settings UI can keep tray checkmark in sync
            *app.state::<AppState>().tray_autostart_item.lock() = Some(autostart_item.clone());

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("VoltDM")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "autostart" => {
                        let state = app.state::<AppState>();
                        let updated = {
                            let mut s = state.manager.settings.write();
                            s.start_with_windows = !s.start_with_windows;
                            s.clone()
                        };
                        state.manager.db.save_settings(&updated);
                        apply_windows_autostart(updated.start_with_windows);
                        if let Some(ref item) = *state.tray_autostart_item.lock() {
                            let _ = item.set_checked(updated.start_with_windows);
                        }
                        let _ = app.emit("settings-updated", updated);
                    }
                    "quit" => {
                        let state = app.state::<AppState>();
                        state.manager.pause_all(app);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Ok(tray_img) = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-icon.png")) {
                tray_builder = tray_builder.icon(tray_img);
            } else if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_downloads,
            get_settings,
            save_settings,
            get_default_download_dir,
            pick_download_folder,
            get_extension_status,
            refresh_extension_status,
            show_main_window_if_ready,
            hide_to_tray,
            quit_app,
            check_duplicate,
            add_download,
            resume_with_refresh,
            pause_download,
            resume_download,
            remove_download,
            remove_downloads,
            redownload_item,
            check_missing_files,
            pause_all,
            resume_all,
            start_queue_mode,
            reorder_downloads,
            get_media_tools_status,
            add_media_download,
            compute_file_sha256,
            get_disk_free_space,
            open_in_explorer,
            open_directory,
            open_this_pc,
            open_file,
            open_external_url,
            read_clipboard_text,
            check_for_updates,
            download_and_install_update,
            export_backup,
            import_backup
        ])
        .run(tauri::generate_context!())
        .expect("error while running VoltDM");
}
