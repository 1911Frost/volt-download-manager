use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Segment {
    pub id: usize,
    pub start: u64,
    pub end: u64,
    pub current: u64,
    pub speed: u64,
    pub active: bool,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LogEntry {
    pub time: String,
    pub msg: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DownloadItem {
    pub id: String,
    pub name: String,
    pub url: String,
    pub domain: String,
    pub save_path: String,
    pub category: String,
    pub total_size: u64,
    pub downloaded: u64,
    pub speed: u64,
    pub connections: usize,
    pub max_connections: usize,
    pub status: String, // downloading | paused | completed | error | queued
    pub supports_range: bool,
    pub etag: Option<String>,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub cookies: Option<String>,
    #[serde(default)]
    pub auth_header: Option<String>,
    pub segments: Vec<Segment>,
    pub speed_history: Vec<u64>,
    pub logs: Vec<LogEntry>,
    pub created_at: String,
    #[serde(default)]
    pub file_missing: bool,
    #[serde(default)]
    pub open_when_done: bool,
}

fn hk_remove() -> String { "Delete".into() }
fn hk_remove_and_delete() -> String { "Shift+Delete".into() }
fn hk_select_all() -> String { "Ctrl+A".into() }
fn hk_add_url() -> String { "Ctrl+N".into() }
fn hk_toggle_pause() -> String { "Space".into() }
fn hk_pause_all() -> String { "Ctrl+Shift+P".into() }
fn hk_resume_all() -> String { "Ctrl+Shift+R".into() }
fn hk_open_settings() -> String { "Ctrl+,".into() }
fn hk_focus_search() -> String { "Ctrl+F".into() }

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HotkeysConfig {
    #[serde(default = "hk_remove")]
    pub remove: String,
    #[serde(default = "hk_remove_and_delete")]
    pub remove_and_delete: String,
    #[serde(default = "hk_select_all")]
    pub select_all: String,
    #[serde(default = "hk_add_url")]
    pub add_url: String,
    #[serde(default = "hk_toggle_pause")]
    pub toggle_pause: String,
    #[serde(default = "hk_pause_all")]
    pub pause_all: String,
    #[serde(default = "hk_resume_all")]
    pub resume_all: String,
    #[serde(default = "hk_open_settings")]
    pub open_settings: String,
    #[serde(default = "hk_focus_search")]
    pub focus_search: String,
}

impl Default for HotkeysConfig {
    fn default() -> Self {
        Self {
            remove: hk_remove(),
            remove_and_delete: hk_remove_and_delete(),
            select_all: hk_select_all(),
            add_url: hk_add_url(),
            toggle_pause: hk_toggle_pause(),
            pause_all: hk_pause_all(),
            resume_all: hk_resume_all(),
            open_settings: hk_open_settings(),
            focus_search: hk_focus_search(),
        }
    }
}

fn default_close_action() -> String {
    "ask".into()
}

fn default_auto_connections() -> bool {
    true
}

fn default_max_concurrent() -> usize {
    3
}

fn default_enable_video() -> bool {
    true
}

fn default_on_queue_complete() -> String {
    "none".into()
}

fn default_auto_check_updates() -> bool {
    true
}

fn default_notify_on_complete() -> bool {
    true
}

fn default_sound_on_complete() -> bool {
    false
}

fn default_proxy_mode() -> String {
    "system".into()
}

fn default_proxy_protocol() -> String {
    "http".into()
}

fn default_proxy_port() -> u16 {
    8080
}

fn default_sched_start() -> String {
    "02:00".into()
}

fn default_sched_stop() -> String {
    "07:00".into()
}

fn default_speed_sched_start() -> String {
    "08:00".into()
}

fn default_speed_sched_end() -> String {
    "23:00".into()
}

fn default_sched_speed_mbps() -> u64 {
    5
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProxyConfig {
    #[serde(default = "default_proxy_mode")]
    pub mode: String, // "none" | "system" | "manual"
    #[serde(default = "default_proxy_protocol")]
    pub protocol: String, // "http" | "socks5"
    #[serde(default)]
    pub host: String,
    #[serde(default = "default_proxy_port")]
    pub port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub password: String,
}

impl Default for ProxyConfig {
    fn default() -> Self {
        Self {
            mode: default_proxy_mode(),
            protocol: default_proxy_protocol(),
            host: String::new(),
            port: default_proxy_port(),
            username: String::new(),
            password: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScheduleConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_sched_start")]
    pub start_time: String, // "HH:MM"
    #[serde(default = "default_sched_stop")]
    pub stop_time: String, // "HH:MM"
    #[serde(default)]
    pub speed_schedule_enabled: bool,
    #[serde(default = "default_speed_sched_start")]
    pub speed_start_time: String, // "HH:MM"
    #[serde(default = "default_speed_sched_end")]
    pub speed_end_time: String, // "HH:MM"
    #[serde(default = "default_sched_speed_mbps")]
    pub scheduled_speed_limit_mbps: u64,
}

impl Default for ScheduleConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            start_time: default_sched_start(),
            stop_time: default_sched_stop(),
            speed_schedule_enabled: false,
            speed_start_time: default_speed_sched_start(),
            speed_end_time: default_speed_sched_end(),
            scheduled_speed_limit_mbps: default_sched_speed_mbps(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DomainRule {
    pub domain: String,
    #[serde(default)]
    pub save_directory: String,
    #[serde(default)]
    pub max_connections: usize, // 0 = auto/default
    #[serde(default)]
    pub bypass_proxy: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub theme: String,
    pub language: String,
    pub default_connections: usize,
    pub speed_limit_mbps: u64,
    pub save_directory: String,
    pub dynamic_segmentation: bool,
    pub auto_capture_browser: bool,
    pub monitored_extensions: String,
    #[serde(default = "default_close_action")]
    pub close_action: String, // "ask" | "tray" | "quit"
    #[serde(default)]
    pub start_with_windows: bool,
    #[serde(default = "default_auto_connections")]
    pub auto_connections: bool,
    #[serde(default = "default_max_concurrent")]
    pub max_concurrent_downloads: usize, // 0 = unlimited
    #[serde(default = "default_enable_video")]
    pub enable_video_downloads: bool,
    #[serde(default = "default_on_queue_complete")]
    pub on_queue_complete: String, // "none" | "close" | "sleep" | "shutdown"
    #[serde(default = "default_auto_check_updates")]
    pub auto_check_updates: bool,
    #[serde(default = "default_notify_on_complete")]
    pub notify_on_complete: bool,
    #[serde(default = "default_sound_on_complete")]
    pub sound_on_complete: bool,
    #[serde(default)]
    pub clipboard_watcher: bool,
    #[serde(default)]
    pub proxy: ProxyConfig,
    #[serde(default)]
    pub schedule: ScheduleConfig,
    #[serde(default)]
    pub domain_rules: Vec<DomainRule>,
    #[serde(default)]
    pub category_folders: HashMap<String, String>,
    #[serde(default)]
    pub hotkeys: HotkeysConfig,
}

pub fn default_downloads_path() -> String {
    dirs::download_dir()
        .unwrap_or_else(|| PathBuf::from("C:\\Downloads"))
        .to_string_lossy()
        .to_string()
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "win11_light".into(),
            language: "en".into(),
            default_connections: 16,
            speed_limit_mbps: 0,
            save_directory: default_downloads_path(),
            dynamic_segmentation: true,
            auto_capture_browser: true,
            monitored_extensions: "*".into(),
            close_action: "ask".into(),
            start_with_windows: false,
            auto_connections: true,
            max_concurrent_downloads: 3,
            enable_video_downloads: true,
            on_queue_complete: "none".into(),
            auto_check_updates: true,
            notify_on_complete: true,
            sound_on_complete: false,
            clipboard_watcher: false,
            proxy: ProxyConfig::default(),
            schedule: ScheduleConfig::default(),
            domain_rules: Vec::new(),
            category_folders: HashMap::new(),
            hotkeys: HotkeysConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapturedDownload {
    pub url: String,
    pub filename: String,
    pub referrer: Option<String>,
    pub user_agent: Option<String>,
    pub cookies: Option<String>,
    pub file_size: Option<u64>,
    pub browser: Option<String>,
}

pub fn categorize_filename(filename: &str) -> String {
    let ext = filename
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_lowercase();

    match ext.as_str() {
        "exe" | "msi" | "msix" | "iso" | "dmg" | "appimage" | "deb" => "programs".into(),
        "zip" | "rar" | "7z" | "tar" | "gz" | "xz" | "bz2" => "archives".into(),
        "mp4" | "mkv" | "webm" | "avi" | "mov" | "wmv" | "flv" => "videos".into(),
        "mp3" | "flac" | "wav" | "ogg" | "aac" | "m4a" | "wma" | "opus" | "aiff" | "alac" => "music".into(),
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg" | "bmp" | "ico" | "avif" | "tiff" | "heic" => "images".into(),
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "csv" | "epub" => "documents".into(),
        _ => "other".into(),
    }
}
