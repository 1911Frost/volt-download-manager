use crate::db::Database;
use crate::models::{categorize_filename, AppSettings, DomainRule, DownloadItem, LogEntry, ProxyConfig, Segment};
use chrono::Local;
use futures_util::StreamExt;
use parking_lot::{Mutex, RwLock};
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, COOKIE, RANGE, REFERER, USER_AGENT};
use std::collections::HashMap;
use std::fs::OpenOptions;
use std::io::{BufWriter, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::{AppHandle, Emitter, Manager};
use tokio_util::sync::CancellationToken;
use url::Url;
use uuid::Uuid;

const MIN_SPLIT_BYTES: u64 = 512 * 1024; // 512 KB minimum remaining to dynamically split
const MAX_SEGMENT_RETRIES: usize = 8;
const DISK_BUFFER_BYTES: usize = 256 * 1024; // 256 KB per-segment write buffer

/// Lock-free hot state for an active segment, eliminating RwLock contention and dynamic-split races
struct LiveSegment {
    cursor: AtomicU64,
    end: AtomicU64,
    speed: AtomicU64,
}

impl LiveSegment {
    fn new(cursor: u64, end: u64) -> Self {
        Self {
            cursor: AtomicU64::new(cursor),
            end: AtomicU64::new(end),
            speed: AtomicU64::new(0),
        }
    }
}

/// Shared token-bucket rate limiter across all active workers of a download
struct SharedRateLimiter {
    limit_bps: Arc<AtomicU64>,
    state: Mutex<(f64, Instant)>,
}

impl SharedRateLimiter {
    fn new(limit_bps: Arc<AtomicU64>) -> Self {
        Self {
            limit_bps,
            state: Mutex::new((0.0, Instant::now())),
        }
    }

    async fn acquire(&self, bytes: u64, token: &CancellationToken) {
        let rate = self.limit_bps.load(Ordering::Relaxed);
        if rate == 0 || bytes == 0 {
            return;
        }
        let rate_f = rate as f64;
        let wait_secs = {
            let mut st = self.state.lock();
            let now = Instant::now();
            let elapsed = now.duration_since(st.1).as_secs_f64();
            st.1 = now;
            // Allow up to 0.25s burst
            st.0 = (st.0 + elapsed * rate_f).min(rate_f * 0.25);
            st.0 -= bytes as f64;
            if st.0 < 0.0 {
                (-st.0) / rate_f
            } else {
                0.0
            }
        };
        if wait_secs > 0.001 {
            tokio::select! {
                _ = token.cancelled() => {}
                _ = tokio::time::sleep(Duration::from_secs_f64(wait_secs.min(2.0))) => {}
            }
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

enum SegmentErr {
    RateLimited { retry_after_ms: u64, msg: String },
    Other(String),
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DownloadProgressDelta {
    pub id: String,
    pub downloaded: u64,
    pub total_size: u64,
    pub speed: u64,
    pub connections: usize,
    pub status: String,
    pub segments: Vec<Segment>,
    pub speed_history: Vec<u64>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct DuplicateInfo {
    pub kind: String, // "existing_download" | "file_on_disk"
    pub existing_id: Option<String>,
    pub existing_status: Option<String>,
    pub existing_progress: f64,
    pub existing_name: String,
    pub existing_path: String,
    pub suggested_name: String,
}

pub struct DownloadManager {
    pub db: Arc<Database>,
    pub downloads: Arc<RwLock<Vec<DownloadItem>>>,
    pub settings: Arc<RwLock<AppSettings>>,
    pub tokens: Arc<RwLock<HashMap<String, CancellationToken>>>,
    pub domain_limits: Arc<RwLock<HashMap<String, usize>>>,
    pub speed_limit_bps: Arc<AtomicU64>,
    pub last_emit_ms: AtomicU64,
    pub sequential_queue_active: AtomicBool,
    pub client: RwLock<reqwest::Client>,
    pub direct_client: reqwest::Client,
}

pub fn build_http_client(proxy: &ProxyConfig, bypass_proxy: bool) -> reqwest::Client {
    let mut builder = reqwest::Client::builder()
        .pool_max_idle_per_host(64)
        .tcp_nodelay(true)
        .connect_timeout(Duration::from_secs(15));

    if bypass_proxy || proxy.mode == "none" {
        builder = builder.no_proxy();
    } else if proxy.mode == "manual" && !proxy.host.trim().is_empty() && proxy.port > 0 {
        let scheme = if proxy.protocol == "socks5" {
            "socks5h"
        } else {
            "http"
        };
        let url_str = format!("{}://{}:{}", scheme, proxy.host.trim(), proxy.port);
        if let Ok(mut p) = reqwest::Proxy::all(&url_str) {
            if !proxy.username.trim().is_empty() {
                p = p.basic_auth(proxy.username.trim(), &proxy.password);
            }
            builder = builder.proxy(p);
        }
    }
    // mode == "system" uses reqwest default system proxy detection

    builder.build().unwrap_or_else(|_| reqwest::Client::new())
}

pub fn match_domain_rule(domain: &str, rules: &[DomainRule]) -> Option<DomainRule> {
    let host = domain.trim().to_lowercase();
    let mut best: Option<&DomainRule> = None;
    for r in rules {
        let pat = r.domain.trim().trim_start_matches("*.").to_lowercase();
        if pat.is_empty() {
            continue;
        }
        let matched = host == pat || host.ends_with(&format!(".{}", pat));
        if matched {
            if best.map(|b| pat.len() > b.domain.len()).unwrap_or(true) {
                best = Some(r);
            }
        }
    }
    best.cloned()
}

pub fn parse_hhmm_minutes(s: &str) -> Option<u32> {
    let mut parts = s.trim().split(':');
    let h: u32 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    if h < 24 && m < 60 {
        Some(h * 60 + m)
    } else {
        None
    }
}

pub fn is_time_in_window(now_min: u32, start: &str, end: &str) -> bool {
    let (Some(s), Some(e)) = (parse_hhmm_minutes(start), parse_hhmm_minutes(end)) else {
        return false;
    };
    if s == e {
        return false;
    }
    if s < e {
        now_min >= s && now_min < e
    } else {
        // Overnight window (e.g. 23:00 -> 07:00)
        now_min >= s || now_min < e
    }
}

impl DownloadManager {
    pub fn new(db: Arc<Database>) -> Self {
        let initial_downloads = db.load_downloads();
        let initial_settings = db.load_settings();
        let initial_domain_limits = db.load_domain_limits();
        let initial_limit_bps = initial_settings.speed_limit_mbps.saturating_mul(1024 * 1024);

        let client = build_http_client(&initial_settings.proxy, false);
        let direct_client = build_http_client(&ProxyConfig::default(), true);

        Self {
            db,
            downloads: Arc::new(RwLock::new(initial_downloads)),
            settings: Arc::new(RwLock::new(initial_settings)),
            tokens: Arc::new(RwLock::new(HashMap::new())),
            domain_limits: Arc::new(RwLock::new(initial_domain_limits)),
            speed_limit_bps: Arc::new(AtomicU64::new(initial_limit_bps)),
            last_emit_ms: AtomicU64::new(0),
            sequential_queue_active: AtomicBool::new(false),
            client: RwLock::new(client),
            direct_client,
        }
    }

    pub fn rebuild_client(&self, proxy: &ProxyConfig) {
        *self.client.write() = build_http_client(proxy, false);
    }

    pub fn default_client(&self) -> reqwest::Client {
        self.client.read().clone()
    }

    pub fn client_for_domain(&self, domain: &str) -> reqwest::Client {
        let bypass = {
            let s = self.settings.read();
            match_domain_rule(domain, &s.domain_rules)
                .map(|r| r.bypass_proxy)
                .unwrap_or(false)
        };
        if bypass {
            self.direct_client.clone()
        } else {
            self.client.read().clone()
        }
    }

    pub fn update_speed_limit(&self, limit_mbps: u64) {
        self.speed_limit_bps
            .store(limit_mbps.saturating_mul(1024 * 1024), Ordering::Relaxed);
    }

    fn has_free_slot(&self) -> bool {
        let max_c = if self.sequential_queue_active.load(Ordering::Relaxed) {
            1
        } else {
            self.settings.read().max_concurrent_downloads
        };
        if max_c == 0 {
            return true;
        }
        let active = self
            .downloads
            .read()
            .iter()
            .filter(|d| d.status == "downloading")
            .count();
        active < max_c
    }

    /// Promotes queued downloads to active whenever concurrent slots are available
    pub fn pump_queue(self: &Arc<Self>, app: AppHandle) {
        let seq_mode = self.sequential_queue_active.load(Ordering::Relaxed);
        loop {
            if !self.has_free_slot() {
                break;
            }
            // In sequential queue mode, strictly follow top-to-bottom visual order; otherwise FIFO
            let next_id = {
                let list = self.downloads.read();
                if seq_mode {
                    list.iter()
                        .find(|d| d.status == "queued")
                        .map(|d| d.id.clone())
                } else {
                    list.iter()
                        .rev()
                        .find(|d| d.status == "queued")
                        .map(|d| d.id.clone())
                }
            };
            match next_id {
                Some(id) => self.resume_download(app.clone(), id),
                None => {
                    // Turn off temporary sequential mode once queue is drained
                    if seq_mode {
                        let any_active = self
                            .downloads
                            .read()
                            .iter()
                            .any(|d| d.status == "downloading");
                        if !any_active {
                            self.sequential_queue_active.store(false, Ordering::Relaxed);
                        }
                    }
                    break;
                }
            }
        }
    }

    pub fn update_taskbar_progress(&self, app: &AppHandle) {
        let Some(win) = app.get_webview_window("main") else {
            return;
        };
        let (active_count, total_dl, total_sz) = {
            let list = self.downloads.read();
            let mut count = 0usize;
            let mut dl = 0u64;
            let mut sz = 0u64;
            for d in list.iter() {
                if d.status == "downloading" {
                    count += 1;
                    dl = dl.saturating_add(d.downloaded);
                    sz = sz.saturating_add(d.total_size);
                }
            }
            (count, dl, sz)
        };

        let state = if active_count == 0 {
            ProgressBarState {
                status: Some(ProgressBarStatus::None),
                progress: None,
            }
        } else if total_sz > 0 {
            let pct = ((total_dl as f64 / total_sz as f64) * 100.0)
                .round()
                .clamp(0.0, 100.0) as u64;
            ProgressBarState {
                status: Some(ProgressBarStatus::Normal),
                progress: Some(pct),
            }
        } else {
            ProgressBarState {
                status: Some(ProgressBarStatus::Indeterminate),
                progress: None,
            }
        };
        let _ = win.set_progress_bar(state);
    }

    pub fn notify_download_completed(&self, filename: &str) {
        let (notify, play_sound) = {
            let s = self.settings.read();
            (s.notify_on_complete, s.sound_on_complete)
        };
        if !notify {
            return;
        }
        send_windows_toast("VoltDM — Download Completed", filename, play_sound);
    }

    pub fn emit_state(&self, app: &AppHandle) {
        self.last_emit_ms.store(now_ms(), Ordering::Relaxed);
        let snapshot = self.downloads.read().clone();
        let _ = app.emit("downloads-updated", snapshot);
        self.update_taskbar_progress(app);
    }

    /// Global Delta IPC throttle: sends ONLY active downloading items without logs/static metadata (max ~4.5/sec)
    pub fn emit_progress_throttled(&self, app: &AppHandle) {
        let now = now_ms();
        let prev = self.last_emit_ms.load(Ordering::Relaxed);
        if now.saturating_sub(prev) < 220 {
            return;
        }
        if self
            .last_emit_ms
            .compare_exchange(prev, now, Ordering::SeqCst, Ordering::Relaxed)
            .is_ok()
        {
            let deltas: Vec<DownloadProgressDelta> = self
                .downloads
                .read()
                .iter()
                .filter(|d| d.status == "downloading")
                .map(|d| DownloadProgressDelta {
                    id: d.id.clone(),
                    downloaded: d.downloaded,
                    total_size: d.total_size,
                    speed: d.speed,
                    connections: d.connections,
                    status: d.status.clone(),
                    segments: d.segments.clone(),
                    speed_history: d.speed_history.clone(),
                })
                .collect();
            if !deltas.is_empty() {
                let _ = app.emit("downloads-progress", deltas);
            }
            self.update_taskbar_progress(app);
        }
    }

    fn push_log(item: &mut DownloadItem, msg: impl Into<String>) {
        item.logs.insert(
            0,
            LogEntry {
                time: Local::now().format("%H:%M:%S").to_string(),
                msg: msg.into(),
            },
        );
        if item.logs.len() > 60 {
            item.logs.truncate(60);
        }
    }

    fn extract_filename_from_url(url_str: &str, filename_override: Option<&str>) -> String {
        if let Some(name) = filename_override {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return sanitize_filename(trimmed);
            }
        }
        if let Ok(parsed) = Url::parse(url_str) {
            if let Some(last) = parsed.path_segments().and_then(|s| s.last()) {
                let decoded = last.split('?').next().unwrap_or(last).trim();
                if !decoded.is_empty() {
                    return sanitize_filename(decoded);
                }
            }
        }
        "download.bin".to_string()
    }

    fn make_unique_filename(&self, save_dir: &Path, filename: &str) -> String {
        let path = Path::new(filename);
        let stem = path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("download");
        let ext = path.extension().and_then(|s| s.to_str());

        let existing_paths: Vec<String> = self
            .downloads
            .read()
            .iter()
            .map(|d| d.save_path.to_lowercase())
            .collect();

        for i in 1..1000 {
            let candidate = match ext {
                Some(e) if !e.is_empty() => format!("{} ({}).{}", stem, i, e),
                _ => format!("{} ({})", stem, i),
            };
            let full = save_dir.join(&candidate);
            let full_lower = full.to_string_lossy().to_lowercase();
            if !full.exists() && !existing_paths.contains(&full_lower) {
                return candidate;
            }
        }
        format!("{}_{}", stem, Uuid::new_v4().simple())
    }

    /// Checks whether a URL or target filename duplicates an existing download or file on disk (IDM-style)
    pub fn check_duplicate(
        &self,
        url_str: &str,
        filename_override: Option<&str>,
    ) -> Option<DuplicateInfo> {
        let filename = Self::extract_filename_from_url(url_str, filename_override);
        let save_dir = PathBuf::from(&self.settings.read().save_directory);
        let target_path = save_dir.join(&filename);
        let target_path_str = target_path.to_string_lossy().to_string();
        let target_path_lower = target_path_str.to_lowercase();

        let list = self.downloads.read();
        // 1. Match by exact URL or same destination path in existing downloads
        if let Some(existing) = list.iter().find(|d| {
            d.url == url_str
                || d.save_path.to_lowercase() == target_path_lower
                || d.name.eq_ignore_ascii_case(&filename)
        }) {
            let pct = if existing.total_size > 0 {
                ((existing.downloaded as f64 / existing.total_size as f64) * 100.0).min(100.0)
            } else if existing.status == "completed" {
                100.0
            } else {
                0.0
            };
            let existing_clone = existing.clone();
            drop(list);
            let suggested = self.make_unique_filename(&save_dir, &filename);
            let effective_status = if existing_clone.status == "completed"
                && !Path::new(&existing_clone.save_path).exists()
            {
                "file_missing".to_string()
            } else {
                existing_clone.status.clone()
            };
            return Some(DuplicateInfo {
                kind: "existing_download".into(),
                existing_id: Some(existing_clone.id),
                existing_status: Some(effective_status),
                existing_progress: pct,
                existing_name: existing_clone.name,
                existing_path: existing_clone.save_path,
                suggested_name: suggested,
            });
        }
        drop(list);

        // 2. Match by file already existing on disk
        if target_path.exists() {
            let suggested = self.make_unique_filename(&save_dir, &filename);
            return Some(DuplicateInfo {
                kind: "file_on_disk".into(),
                existing_id: None,
                existing_status: Some("on_disk".into()),
                existing_progress: 100.0,
                existing_name: filename,
                existing_path: target_path_str,
                suggested_name: suggested,
            });
        }

        None
    }

    /// Instantly creates the download record and spawns background probe + transfer (zero UI wait!)
    pub fn add_download_fast(
        self: &Arc<Self>,
        app: AppHandle,
        url_str: String,
        connections: usize,
        filename_override: Option<String>,
        referrer: Option<String>,
        user_agent: Option<String>,
        cookies: Option<String>,
        known_size: Option<u64>,
        duplicate_action: Option<String>, // None | "rename" | "overwrite"
        start_queued: Option<bool>,
        save_dir_override: Option<String>,
        open_when_done: Option<bool>,
        auth_header: Option<String>,
    ) -> Result<DownloadItem, String> {
        let parsed = Url::parse(&url_str).map_err(|e| format!("Invalid URL: {}", e))?;
        let domain = parsed.host_str().unwrap_or("unknown").to_string();

        let mut filename = Self::extract_filename_from_url(&url_str, filename_override.as_deref());
        let category = categorize_filename(&filename);

        let (save_dir, rule_conns) = {
            let s = self.settings.read();
            let rule = match_domain_rule(&domain, &s.domain_rules);
            let dir = if let Some(dir) = save_dir_override.as_deref().map(str::trim).filter(|d| !d.is_empty()) {
                PathBuf::from(dir)
            } else if let Some(rule_dir) = rule.as_ref().map(|r| r.save_directory.trim()).filter(|d| !d.is_empty()) {
                PathBuf::from(rule_dir)
            } else if let Some(cat_dir) = s.category_folders.get(&category).filter(|d| !d.trim().is_empty()) {
                PathBuf::from(cat_dir)
            } else {
                PathBuf::from(&s.save_directory)
            };
            let rc = rule.map(|r| r.max_connections).unwrap_or(0);
            (dir, rc)
        };
        std::fs::create_dir_all(&save_dir).map_err(|e| e.to_string())?;

        if duplicate_action.as_deref() == Some("rename") {
            filename = self.make_unique_filename(&save_dir, &filename);
        } else if duplicate_action.as_deref() == Some("overwrite") {
            // Remove any existing download entry pointing to the same path
            let target_lower = save_dir.join(&filename).to_string_lossy().to_lowercase();
            let to_remove: Vec<String> = self
                .downloads
                .read()
                .iter()
                .filter(|d| d.save_path.to_lowercase() == target_lower || d.url == url_str)
                .map(|d| d.id.clone())
                .collect();
            for rid in to_remove {
                self.remove_download(&app, &rid);
            }
            let _ = std::fs::remove_file(save_dir.join(&filename));
        }

        let save_path = save_dir.join(&filename).to_string_lossy().to_string();
        let initial_size = known_size.unwrap_or(0);
        // Domain rule max_connections overrides default if > 0; connections == 0 signals Smart Auto mode
        let desired_conns = if rule_conns > 0 {
            rule_conns.clamp(1, 32)
        } else if connections == 0 {
            0
        } else {
            connections.clamp(1, 32)
        };

        let start_now = !start_queued.unwrap_or(false) && self.has_free_slot();

        let mut item = DownloadItem {
            id: Uuid::new_v4().to_string(),
            category: categorize_filename(&filename),
            name: filename,
            url: url_str,
            domain,
            save_path,
            total_size: initial_size,
            downloaded: 0,
            speed: 0,
            connections: if desired_conns == 0 { 4 } else { desired_conns },
            max_connections: desired_conns,
            status: if start_now { "downloading".into() } else { "queued".into() },
            supports_range: false,
            etag: None,
            referrer,
            user_agent,
            cookies,
            auth_header,
            segments: vec![],
            speed_history: vec![],
            logs: vec![],
            created_at: Local::now().to_rfc3339(),
            file_missing: false,
            open_when_done: open_when_done.unwrap_or(false),
        };

        Self::push_log(
            &mut item,
            if start_now {
                "Connecting to server and probing HTTP Range support..."
            } else {
                "Queued — waiting for an active download slot..."
            },
        );

        self.db.save_download(&item);
        self.downloads.write().insert(0, item.clone());
        self.emit_state(&app);

        if start_now {
            self.spawn_download(app, item.id.clone(), true);
        }
        Ok(item)
    }

    /// Resumes an existing paused/failed download, optionally refreshing its URL & cookies (IDM-style)
    pub fn resume_with_refresh(
        self: &Arc<Self>,
        app: AppHandle,
        id: String,
        new_url: Option<String>,
        referrer: Option<String>,
        user_agent: Option<String>,
        cookies: Option<String>,
    ) {
        {
            let mut list = self.downloads.write();
            if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                if let Some(u) = new_url.filter(|s| !s.trim().is_empty()) {
                    if u != item.url {
                        item.url = u;
                        Self::push_log(item, "Updated download URL/session headers for resume.");
                    }
                }
                if referrer.is_some() {
                    item.referrer = referrer;
                }
                if user_agent.is_some() {
                    item.user_agent = user_agent;
                }
                if cookies.is_some() {
                    item.cookies = cookies;
                }
            }
        }
        self.resume_download(app, id);
    }

    pub fn pause_download(&self, app: &AppHandle, id: &str) {
        if let Some(token) = self.tokens.write().remove(id) {
            token.cancel();
        }
        let mut list = self.downloads.write();
        if let Some(item) = list.iter_mut().find(|d| d.id == id) {
            if item.status == "downloading" || item.status == "queued" {
                item.status = "paused".into();
                item.speed = 0;
                for seg in &mut item.segments {
                    seg.active = false;
                    seg.speed = 0;
                }
                Self::push_log(item, "Download paused. Progress saved to disk.");
                self.db.save_download(item);
            }
        }
        drop(list);
        self.emit_state(app);
    }

    pub fn pause_all(&self, app: &AppHandle) {
        let ids: Vec<String> = self
            .downloads
            .read()
            .iter()
            .filter(|d| d.status == "downloading")
            .map(|d| d.id.clone())
            .collect();
        for id in ids {
            self.pause_download(app, &id);
        }
    }

    pub fn resume_all(self: &Arc<Self>, app: AppHandle) {
        self.sequential_queue_active.store(false, Ordering::Relaxed);
        let ids: Vec<String> = self
            .downloads
            .read()
            .iter()
            .filter(|d| d.status == "paused" || d.status == "error")
            .map(|d| d.id.clone())
            .collect();
        for id in ids {
            self.resume_download(app.clone(), id);
        }
    }

    /// One-shot sequential queue runner: downloads paused/errored/missing-file items 1-by-1 in visual order,
    /// skipping intact completed files without permanently changing max_concurrent_downloads.
    pub fn start_queue_mode(self: &Arc<Self>, app: AppHandle) {
        self.sequential_queue_active.store(true, Ordering::Relaxed);
        {
            let mut list = self.downloads.write();
            for item in list.iter_mut() {
                if item.status == "completed" {
                    let missing = item.file_missing || !Path::new(&item.save_path).exists();
                    if missing {
                        item.segments.clear();
                        item.downloaded = 0;
                        item.speed = 0;
                        item.file_missing = false;
                        item.status = "queued".into();
                        Self::push_log(item, "File missing on disk — queued for automatic redownload.");
                        self.db.save_download(item);
                    }
                    continue;
                }
                if item.status == "paused" || item.status == "error" {
                    item.status = "queued".into();
                    item.speed = 0;
                    Self::push_log(item, "Queued for sequential download.");
                    self.db.save_download(item);
                }
            }
        }
        self.emit_state(&app);
        self.pump_queue(app);
    }

    /// Reorders one or multiple selected download items as a contiguous block to target position
    pub fn reorder_downloads_batch(&self, app: &AppHandle, from_ids: &[String], to_id: &str) {
        if from_ids.is_empty() || from_ids.iter().any(|id| id == to_id) {
            return;
        }
        let mut list = self.downloads.write();
        if !list.iter().any(|d| d.id == to_id) {
            return;
        }
        // Extract moving items in their current visual order
        let mut moving = Vec::new();
        let mut remaining = Vec::with_capacity(list.len());
        for item in list.drain(..) {
            if from_ids.contains(&item.id) {
                moving.push(item);
            } else {
                remaining.push(item);
            }
        }
        if moving.is_empty() {
            *list = remaining;
            return;
        }
        let target_idx = remaining
            .iter()
            .position(|d| d.id == to_id)
            .unwrap_or(remaining.len());
        for (offset, item) in moving.into_iter().enumerate() {
            remaining.insert(target_idx + offset, item);
        }
        *list = remaining;
        drop(list);
        self.emit_state(app);
    }

    pub fn resume_download(self: &Arc<Self>, app: AppHandle, id: String) {
        // Cancel any lingering token for this ID first
        if let Some(old_token) = self.tokens.write().remove(&id) {
            old_token.cancel();
        }

        if !self.has_free_slot() {
            let mut list = self.downloads.write();
            if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                if item.status != "completed" && item.status != "downloading" {
                    item.status = "queued".into();
                    item.speed = 0;
                    Self::push_log(item, "Queued — waiting for an active download slot...");
                    self.db.save_download(item);
                }
            }
            drop(list);
            self.emit_state(&app);
            return;
        }

        let needs_probe: bool;
        {
            let mut list = self.downloads.write();
            let Some(item) = list.iter_mut().find(|d| d.id == id) else {
                return;
            };
            if item.status == "completed" {
                return;
            }

            // Reset stale active flags so workers can claim unfinished segments
            for seg in &mut item.segments {
                seg.active = false;
                seg.speed = 0;
                if item.total_size > 0 && seg.current > seg.end {
                    seg.done = true;
                }
            }

            // Verify partial file exists on disk; if missing or server doesn't support Range, restart cleanly
            let file_exists = Path::new(&item.save_path).exists();
            if item.segments.is_empty() || !file_exists || !item.supports_range {
                item.segments.clear();
                item.downloaded = 0;
                needs_probe = true;
                Self::push_log(
                    item,
                    if !file_exists {
                        "Partial file not found on disk; restarting download..."
                    } else if !item.supports_range {
                        "Server does not support HTTP Range; restarting from byte 0..."
                    } else {
                        "Probing server to initialize segments..."
                    },
                );
            } else {
                needs_probe = false;
                Self::push_log(
                    item,
                    format!(
                        "Resuming from {} / {} bytes...",
                        item.downloaded, item.total_size
                    ),
                );
            }

            item.status = "downloading".into();
            self.db.save_download(item);
        }

        self.emit_state(&app);
        self.spawn_download(app, id, needs_probe);
    }

    pub fn remove_download(&self, app: &AppHandle, id: &str) {
        self.remove_downloads(app, &[id.to_string()], false);
    }

    pub fn remove_downloads(&self, app: &AppHandle, ids: &[String], delete_files: bool) {
        let mut paths_to_delete: Vec<String> = Vec::new();
        {
            let mut tokens = self.tokens.write();
            for id in ids {
                if let Some(token) = tokens.remove(id) {
                    token.cancel();
                }
            }
        }
        {
            let mut list = self.downloads.write();
            if delete_files {
                for item in list.iter() {
                    if ids.contains(&item.id) {
                        paths_to_delete.push(item.save_path.clone());
                    }
                }
            }
            list.retain(|d| !ids.contains(&d.id));
        }
        for id in ids {
            self.db.delete_download(id);
        }
        if delete_files {
            // Spawn background deletion with tiny retry in case a worker is flushing the handle
            std::thread::spawn(move || {
                for path in paths_to_delete {
                    if Path::new(&path).exists() {
                        if std::fs::remove_file(&path).is_err() {
                            std::thread::sleep(Duration::from_millis(200));
                            let _ = std::fs::remove_file(&path);
                        }
                    }
                }
            });
        }
        self.emit_state(app);
    }

    pub fn redownload_item(self: &Arc<Self>, app: AppHandle, id: String) {
        if let Some(old_token) = self.tokens.write().remove(&id) {
            old_token.cancel();
        }
        {
            let mut list = self.downloads.write();
            let Some(item) = list.iter_mut().find(|d| d.id == id) else {
                return;
            };
            item.segments.clear();
            item.downloaded = 0;
            item.speed = 0;
            item.file_missing = false;
            item.status = "downloading".into();
            Self::push_log(item, "Redownloading file from scratch...");
            self.db.save_download(item);
        }
        self.emit_state(&app);
        self.spawn_download(app, id, true);
    }

    /// Scans completed items and updates `file_missing` if any file was deleted (or restored) on disk
    pub fn check_missing_files(&self, app: &AppHandle) {
        let mut changed = false;
        {
            let mut list = self.downloads.write();
            for item in list.iter_mut() {
                if item.status == "completed" {
                    let missing = !Path::new(&item.save_path).exists();
                    if item.file_missing != missing {
                        item.file_missing = missing;
                        if missing {
                            Self::push_log(item, "File was deleted or moved from disk.");
                        } else {
                            Self::push_log(item, "File restored on disk.");
                        }
                        self.db.save_download(item);
                        changed = true;
                    }
                }
            }
        }
        if changed {
            self.emit_state(app);
        }
    }

    /// Always uses tauri::async_runtime::spawn so it NEVER panics even when called from sync commands!
    fn spawn_download(self: &Arc<Self>, app: AppHandle, id: String, needs_probe: bool) {
        let token = CancellationToken::new();
        self.tokens.write().insert(id.clone(), token.clone());
        let manager = Arc::clone(self);

        tauri::async_runtime::spawn(async move {
            manager.run_download_loop(app, id, token, needs_probe).await;
        });
    }

    async fn run_download_loop(
        self: Arc<Self>,
        app: AppHandle,
        id: String,
        token: CancellationToken,
        needs_probe: bool,
    ) {
        // Phase 1: Fast single-request probe in background (if needed)
        if needs_probe {
            let (url, domain_for_probe, headers, desired_conns, current_name) = {
                let list = self.downloads.read();
                let Some(item) = list.iter().find(|d| d.id == id) else {
                    return;
                };
                (
                    item.url.clone(),
                    item.domain.clone(),
                    build_headers(&item.referrer, &item.user_agent, &item.cookies, &item.auth_header),
                    item.max_connections,
                    item.name.clone(),
                )
            };

            let probe_client = self.client_for_domain(&domain_for_probe);
            let (total_size, supports_range, etag, probed_name) =
                probe_url_fast(&probe_client, &url, headers).await;

            if token.is_cancelled() {
                return;
            }

            {
                let mut list = self.downloads.write();
                let Some(item) = list.iter_mut().find(|d| d.id == id) else {
                    return;
                };

                if total_size > 0 {
                    item.total_size = total_size;
                }
                item.supports_range = supports_range;
                item.etag = etag;

                // Only update filename if we had a generic fallback name
                if current_name == "download.bin" {
                    if let Some(pname) = probed_name.filter(|s| !s.trim().is_empty()) {
                        let clean = sanitize_filename(&pname);
                        let save_dir = PathBuf::from(&self.settings.read().save_directory);
                        item.name = clean.clone();
                        item.category = categorize_filename(&clean);
                        item.save_path = save_dir.join(&clean).to_string_lossy().to_string();
                    }
                }

                let auto_mode = desired_conns == 0 || self.settings.read().auto_connections;
                let domain_cap = self
                    .domain_limits
                    .read()
                    .get(&item.domain)
                    .copied()
                    .unwrap_or(16);

                let initial_conns = if !supports_range || item.total_size <= MIN_SPLIT_BYTES {
                    1
                } else if auto_mode {
                    // Start gently to avoid triggering instant 429s on strict CDNs, then ramp smoothly
                    let by_size = if item.total_size < 4 * 1024 * 1024 {
                        2
                    } else {
                        4
                    };
                    by_size.min(domain_cap).max(1)
                } else {
                    desired_conns.clamp(1, 32)
                };

                item.connections = initial_conns;
                item.max_connections = if auto_mode { 0 } else { initial_conns };
                item.segments = create_initial_segments(item.total_size, initial_conns);

                Self::push_log(
                    item,
                    if auto_mode {
                        format!(
                            "Auto mode ready: starting with {} connections (domain ceiling: {}, Range: {}, Size: {} B)",
                            initial_conns, domain_cap, supports_range, item.total_size
                        )
                    } else {
                        format!(
                            "Ready: {} connections (Range: {}, Size: {} B)",
                            initial_conns, supports_range, item.total_size
                        )
                    },
                );
                self.db.save_download(item);
            }
            self.emit_state(&app);
        }

        let (url, domain, save_path, total_size, supports_range, headers, is_auto, initial_conns, pool_ceiling) = {
            let list = self.downloads.read();
            let Some(item) = list.iter().find(|d| d.id == id) else {
                return;
            };
            let auto_mode = item.max_connections == 0 || self.settings.read().auto_connections;
            let domain_cap = self
                .domain_limits
                .read()
                .get(&item.domain)
                .copied()
                .unwrap_or(16);
            let start_c = if !item.supports_range || item.total_size <= MIN_SPLIT_BYTES {
                1
            } else if auto_mode {
                item.connections.max(1).min(domain_cap)
            } else {
                item.max_connections.clamp(1, 32)
            };
            let ceiling = if !item.supports_range || item.total_size <= MIN_SPLIT_BYTES {
                1
            } else if auto_mode {
                domain_cap.clamp(start_c, 16)
            } else {
                start_c
            };
            (
                item.url.clone(),
                item.domain.clone(),
                item.save_path.clone(),
                item.total_size,
                item.supports_range,
                build_headers(&item.referrer, &item.user_agent, &item.cookies, &item.auth_header),
                auto_mode,
                start_c,
                ceiling,
            )
        };

        // Ensure target file exists and is pre-allocated (without truncating existing data on resume)
        if let Some(parent) = Path::new(&save_path).parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        match OpenOptions::new().create(true).write(true).open(&save_path) {
            Ok(file) => {
                if total_size > 0 {
                    let existing_len = file.metadata().map(|m| m.len()).unwrap_or(0);
                    if existing_len != total_size {
                        let _ = file.set_len(total_size);
                    }
                }
            }
            Err(e) => {
                self.mark_error(&app, &id, &format!("Failed to open file on disk: {}", e));
                return;
            }
        }

        // Initialize lock-free live segment map & shared token-bucket rate limiter
        let live_segments: Arc<RwLock<HashMap<usize, Arc<LiveSegment>>>> = {
            let mut map = HashMap::new();
            let list = self.downloads.read();
            if let Some(item) = list.iter().find(|d| d.id == id) {
                for seg in &item.segments {
                    map.insert(seg.id, Arc::new(LiveSegment::new(seg.current, seg.end)));
                }
            }
            Arc::new(RwLock::new(map))
        };
        let rate_limiter = Arc::new(SharedRateLimiter::new(Arc::clone(&self.speed_limit_bps)));

        // UI telemetry broadcaster (every 250ms) + batched SQLite persistence (every 2s)
        let ui_mgr = Arc::clone(&self);
        let ui_app = app.clone();
        let ui_id = id.clone();
        let ui_token = token.clone();
        let ui_live = Arc::clone(&live_segments);
        let ui_task = tauri::async_runtime::spawn(async move {
            let mut interval = tokio::time::interval(Duration::from_millis(250));
            let mut ticks: u32 = 0;
            loop {
                tokio::select! {
                    _ = ui_token.cancelled() => break,
                    _ = interval.tick() => {
                        ticks = ticks.wrapping_add(1);
                        let mut to_save: Option<DownloadItem> = None;
                        {
                            let live_map = ui_live.read();
                            let mut list = ui_mgr.downloads.write();
                            if let Some(item) = list.iter_mut().find(|d| d.id == ui_id) {
                                for seg in &mut item.segments {
                                    if let Some(ls) = live_map.get(&seg.id) {
                                        seg.current = ls.cursor.load(Ordering::Acquire);
                                        seg.end = ls.end.load(Ordering::Acquire);
                                        seg.speed = if seg.active {
                                            ls.speed.load(Ordering::Relaxed)
                                        } else {
                                            0
                                        };
                                    }
                                }
                                let total_spd: u64 = item.segments.iter().filter(|s| s.active).map(|s| s.speed).sum();
                                let total_dl: u64 = item.segments.iter().map(|s| s.current.saturating_sub(s.start)).sum();
                                item.speed = total_spd;
                                item.downloaded = total_dl.min(if item.total_size > 0 { item.total_size } else { total_dl });
                                item.speed_history.push(total_spd);
                                if item.speed_history.len() > 40 {
                                    item.speed_history.remove(0);
                                }
                                if ticks % 8 == 0 {
                                    to_save = Some(item.clone());
                                }
                            }
                        }
                        if let Some(snapshot) = to_save {
                            ui_mgr.db.save_download(&snapshot);
                        }
                        ui_mgr.emit_progress_throttled(&ui_app);
                    }
                }
            }
        });

        // Shared adaptive rate-limit & Auto-ramp state (AIMD)
        let allowed_workers = Arc::new(AtomicUsize::new(initial_conns));
        let cooldown_until_ms = Arc::new(AtomicU64::new(0));
        let last_stepdown_ms = Arc::new(AtomicU64::new(0));
        let hit_rate_limit = Arc::new(std::sync::atomic::AtomicBool::new(false));

        // Auto-mode gentle ramp-up task: adds +2 connections every 2.5s if zero 429s occurred
        let ramp_task = if is_auto && pool_ceiling > initial_conns {
            let r_mgr = Arc::clone(&self);
            let r_id = id.clone();
            let r_domain = domain.clone();
            let r_token = token.clone();
            let r_allowed = Arc::clone(&allowed_workers);
            let r_hit = Arc::clone(&hit_rate_limit);
            Some(tauri::async_runtime::spawn(async move {
                let mut interval = tokio::time::interval(Duration::from_millis(2500));
                interval.tick().await; // skip immediate tick
                loop {
                    tokio::select! {
                        _ = r_token.cancelled() => break,
                        _ = interval.tick() => {
                            if r_hit.load(Ordering::Relaxed) {
                                break;
                            }
                            let learned_cap = r_mgr
                                .domain_limits
                                .read()
                                .get(&r_domain)
                                .copied()
                                .unwrap_or(pool_ceiling)
                                .min(pool_ceiling);
                            let cur = r_allowed.load(Ordering::Relaxed);
                            if cur >= learned_cap {
                                break;
                            }
                            // Only ramp if enough bytes remain (> 4 MB)
                            let remaining = {
                                let list = r_mgr.downloads.read();
                                list.iter()
                                    .find(|d| d.id == r_id)
                                    .map(|d| d.total_size.saturating_sub(d.downloaded))
                                    .unwrap_or(0)
                            };
                            if remaining < 4 * 1024 * 1024 {
                                break;
                            }
                            let next = (cur + 2).min(learned_cap);
                            r_allowed.store(next, Ordering::Relaxed);
                            let mut list = r_mgr.downloads.write();
                            if let Some(item) = list.iter_mut().find(|d| d.id == r_id) {
                                item.connections = next;
                                Self::push_log(
                                    item,
                                    format!("Auto mode: smoothly ramping connections {} -> {}", cur, next),
                                );
                            }
                        }
                    }
                }
            }))
        } else {
            None
        };

        // Spawn worker pool up to pool_ceiling with stagger to prevent burst 429s
        let mut handles = Vec::new();
        for worker_idx in 0..pool_ceiling {
            let mgr = Arc::clone(&self);
            let w_id = id.clone();
            let w_domain = domain.clone();
            let w_url = url.clone();
            let w_path = save_path.clone();
            let w_headers = headers.clone();
            let w_token = token.clone();
            let w_allowed = Arc::clone(&allowed_workers);
            let w_cooldown = Arc::clone(&cooldown_until_ms);
            let w_stepdown = Arc::clone(&last_stepdown_ms);
            let w_hit = Arc::clone(&hit_rate_limit);
            let w_live = Arc::clone(&live_segments);
            let w_limiter = Arc::clone(&rate_limiter);

            handles.push(tauri::async_runtime::spawn(async move {
                // Stagger initial connection burst (150ms per active worker)
                if worker_idx > 0 && worker_idx < initial_conns {
                    tokio::select! {
                        _ = w_token.cancelled() => return,
                        _ = tokio::time::sleep(Duration::from_millis((worker_idx as u64) * 150)) => {}
                    }
                }

                // Standby workers in Auto mode wait until Auto ramps up (or download ends / 429 hits)
                while worker_idx >= w_allowed.load(Ordering::Relaxed) {
                    if w_token.is_cancelled() || w_hit.load(Ordering::Relaxed) {
                        return;
                    }
                    let all_finished = {
                        let list = mgr.downloads.read();
                        list.iter()
                            .find(|d| d.id == w_id)
                            .map(|d| !d.segments.is_empty() && d.segments.iter().all(|s| s.done))
                            .unwrap_or(true)
                    };
                    if all_finished {
                        return;
                    }
                    tokio::select! {
                        _ = w_token.cancelled() => return,
                        _ = tokio::time::sleep(Duration::from_millis(350)) => {}
                    }
                }

                loop {
                    if w_token.is_cancelled() {
                        break;
                    }
                    if worker_idx >= w_allowed.load(Ordering::Relaxed) {
                        break;
                    }

                    // Respect shared cooldown window before claiming/requesting
                    let now = now_ms();
                    let until = w_cooldown.load(Ordering::Relaxed);
                    if until > now {
                        let wait = until - now + ((worker_idx as u64 * 173) % 450);
                        tokio::select! {
                            _ = w_token.cancelled() => break,
                            _ = tokio::time::sleep(Duration::from_millis(wait)) => {}
                        }
                        if worker_idx >= w_allowed.load(Ordering::Relaxed) {
                            break;
                        }
                    }

                    let seg_id = match mgr.claim_or_split_segment(&w_id, supports_range, &w_live) {
                        Some(sid) => sid,
                        None => break,
                    };

                    let mut attempt = 0;
                    loop {
                        if w_token.is_cancelled() {
                            break;
                        }

                        let res = mgr
                            .download_segment(
                                &w_id,
                                seg_id,
                                &w_url,
                                &w_path,
                                &w_headers,
                                supports_range,
                                &w_token,
                                &w_live,
                                &w_limiter,
                            )
                            .await;

                        match res {
                            Ok(()) => break,
                            Err(SegmentErr::RateLimited { retry_after_ms, msg }) => {
                                attempt += 1;
                                let current_now = now_ms();

                                // Step down concurrency at most once every 2.5s when 429 hits
                                let prev_step = w_stepdown.load(Ordering::Relaxed);
                                if current_now.saturating_sub(prev_step) > 2500 {
                                    let prev_lim = w_allowed.load(Ordering::Relaxed);
                                    if prev_lim > 1 {
                                        let next_lim = (prev_lim / 2).max(1);
                                        if w_stepdown
                                            .compare_exchange(
                                                prev_step,
                                                current_now,
                                                Ordering::SeqCst,
                                                Ordering::Relaxed,
                                            )
                                            .is_ok()
                                        {
                                            w_hit.store(true, Ordering::Relaxed);
                                            w_allowed.store(next_lim, Ordering::Relaxed);
                                            mgr.domain_limits.write().insert(w_domain.clone(), next_lim);
                                            mgr.db.save_domain_limit(&w_domain, next_lim);
                                            let mut list = mgr.downloads.write();
                                            if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                                item.connections = next_lim;
                                                Self::push_log(
                                                    item,
                                                    format!(
                                                        "HTTP 429 rate limit detected — auto-throttling connections {} -> {}",
                                                        prev_lim, next_lim
                                                    ),
                                                );
                                            }
                                        }
                                    }
                                }

                                // Exponential backoff + jitter, respecting Retry-After
                                let exp_backoff = (1500u64 << attempt.min(4)).min(15000);
                                let jitter = ((worker_idx as u64 + attempt as u64) * 251) % 700;
                                let wait_ms = retry_after_ms.max(exp_backoff) + jitter;
                                let target_until = current_now + wait_ms;
                                let _ = w_cooldown.fetch_max(target_until, Ordering::Relaxed);

                                // If this worker is now above the reduced limit, release segment back to pool and exit!
                                if worker_idx >= w_allowed.load(Ordering::Relaxed) {
                                    let mut list = mgr.downloads.write();
                                    if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                        if let Some(s) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                                            s.active = false;
                                            s.speed = 0;
                                        }
                                    }
                                    return;
                                }

                                if attempt <= MAX_SEGMENT_RETRIES && !w_token.is_cancelled() {
                                    {
                                        let mut list = mgr.downloads.write();
                                        if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                            Self::push_log(
                                                item,
                                                format!(
                                                    "Seg #{} rate-limited ({}), backing off {:.1}s ({}/{})...",
                                                    seg_id,
                                                    msg,
                                                    wait_ms as f64 / 1000.0,
                                                    attempt,
                                                    MAX_SEGMENT_RETRIES
                                                ),
                                            );
                                        }
                                    }
                                    tokio::select! {
                                        _ = w_token.cancelled() => break,
                                        _ = tokio::time::sleep(Duration::from_millis(wait_ms)) => {}
                                    }
                                } else {
                                    let mut list = mgr.downloads.write();
                                    if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                        if let Some(s) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                                            s.active = false;
                                            s.speed = 0;
                                        }
                                        Self::push_log(item, format!("Seg #{} failed: {}", seg_id, msg));
                                    }
                                    return;
                                }
                            }
                            Err(SegmentErr::Other(err)) => {
                                attempt += 1;
                                if attempt <= MAX_SEGMENT_RETRIES && !w_token.is_cancelled() {
                                    let wait_ms = (600 * attempt as u64).min(5000);
                                    {
                                        let mut list = mgr.downloads.write();
                                        if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                            Self::push_log(
                                                item,
                                                format!(
                                                    "Seg #{} hiccup ({}), retrying {}/{}...",
                                                    seg_id, err, attempt, MAX_SEGMENT_RETRIES
                                                ),
                                            );
                                        }
                                    }
                                    tokio::select! {
                                        _ = w_token.cancelled() => break,
                                        _ = tokio::time::sleep(Duration::from_millis(wait_ms)) => {}
                                    }
                                } else {
                                    let mut list = mgr.downloads.write();
                                    if let Some(item) = list.iter_mut().find(|d| d.id == w_id) {
                                        if let Some(s) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                                            s.active = false;
                                            s.speed = 0;
                                        }
                                        Self::push_log(item, format!("Seg #{} failed: {}", seg_id, err));
                                    }
                                    return;
                                }
                            }
                        }
                    }
                }
            }));
        }

        for h in handles {
            let _ = h.await;
        }

        token.cancel();
        if let Some(rt) = ramp_task {
            let _ = rt.await;
        }
        let _ = ui_task.await;
        self.tokens.write().remove(&id);

        // Finalize status
        let mut open_path_on_done: Option<String> = None;
        let mut completed_name: Option<String> = None;
        {
            let mut list = self.downloads.write();
            if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                let all_done = !item.segments.is_empty() && item.segments.iter().all(|s| s.done);
                let total_dl: u64 = item
                    .segments
                    .iter()
                    .map(|s| s.current.saturating_sub(s.start))
                    .sum();
                item.downloaded = total_dl.min(if item.total_size > 0 {
                    item.total_size
                } else {
                    total_dl
                });

                for seg in &mut item.segments {
                    seg.active = false;
                    seg.speed = 0;
                }

                if all_done {
                    item.status = "completed".into();
                    item.file_missing = false;
                    item.speed = 0;
                    if item.total_size > 0 {
                        item.downloaded = item.total_size;
                    }
                    completed_name = Some(item.name.clone());
                    if item.open_when_done {
                        open_path_on_done = Some(item.save_path.clone());
                    }
                    Self::push_log(
                        item,
                        "Download completed! Direct offset write verified (Zero Merge Freeze).",
                    );
                } else if item.status == "downloading" {
                    item.status = "paused".into();
                    item.speed = 0;
                    Self::push_log(item, "Transfer interrupted. Click Resume to continue from where it stopped.");
                }
                self.db.save_download(item);
            }
        }
        if let Some(fname) = completed_name {
            self.notify_download_completed(&fname);
        }
        if let Some(path) = open_path_on_done {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("cmd")
                    .args(["/C", "start", "", &path])
                    .creation_flags(0x08000000)
                    .spawn();
            }
        }
        self.emit_state(&app);
        self.pump_queue(app.clone());

        // Check if all active/queued downloads are now finished to run post-queue action
        let any_pending = self
            .downloads
            .read()
            .iter()
            .any(|d| d.status == "downloading" || d.status == "queued");
        if !any_pending {
            let action = self.settings.read().on_queue_complete.clone();
            if action != "none" {
                execute_post_queue_action(app, &action);
            }
        }
    }

    fn claim_or_split_segment(
        &self,
        id: &str,
        supports_range: bool,
        live_segments: &Arc<RwLock<HashMap<usize, Arc<LiveSegment>>>>,
    ) -> Option<usize> {
        let dynamic_enabled = self.settings.read().dynamic_segmentation;
        let mut list = self.downloads.write();
        let item = list.iter_mut().find(|d| d.id == id)?;

        if let Some(seg) = item.segments.iter_mut().find(|s| !s.done && !s.active) {
            seg.active = true;
            let mut live_map = live_segments.write();
            live_map
                .entry(seg.id)
                .or_insert_with(|| Arc::new(LiveSegment::new(seg.current, seg.end)));
            return Some(seg.id);
        }

        if !supports_range || !dynamic_enabled {
            return None;
        }

        // Sync exact real-time atomic cursors before choosing split candidate (eliminates 200ms race!)
        let mut live_map = live_segments.write();
        for seg in &mut item.segments {
            if let Some(ls) = live_map.get(&seg.id) {
                seg.current = ls.cursor.load(Ordering::Acquire);
                seg.end = ls.end.load(Ordering::Acquire);
            }
        }

        let candidate_idx = item
            .segments
            .iter()
            .enumerate()
            .filter(|(_, s)| !s.done && s.end > s.current)
            .max_by_key(|(_, s)| s.end.saturating_sub(s.current))
            .map(|(i, _)| i)?;

        let cur = item.segments[candidate_idx].current;
        let old_end = item.segments[candidate_idx].end;
        let remaining = old_end.saturating_sub(cur);

        if remaining < MIN_SPLIT_BYTES * 2 {
            return None;
        }

        let mid = cur + remaining / 2;
        let stolen_from = item.segments[candidate_idx].id;
        item.segments[candidate_idx].end = mid;
        if let Some(ls) = live_map.get(&stolen_from) {
            ls.end.store(mid, Ordering::Release);
        }

        let new_id = item.segments.len() + 1;
        item.segments.push(Segment {
            id: new_id,
            start: mid + 1,
            end: old_end,
            current: mid + 1,
            speed: 0,
            active: true,
            done: false,
        });
        live_map.insert(new_id, Arc::new(LiveSegment::new(mid + 1, old_end)));

        Self::push_log(
            item,
            format!(
                "Dynamic split: Seg #{} split at byte {} -> spawned Seg #{}",
                stolen_from, mid, new_id
            ),
        );

        Some(new_id)
    }

    async fn download_segment(
        &self,
        id: &str,
        seg_id: usize,
        url: &str,
        save_path: &str,
        base_headers: &HeaderMap,
        supports_range: bool,
        token: &CancellationToken,
        live_segments: &Arc<RwLock<HashMap<usize, Arc<LiveSegment>>>>,
        rate_limiter: &Arc<SharedRateLimiter>,
    ) -> Result<(), SegmentErr> {
        let live = {
            let map = live_segments.read();
            map.get(&seg_id).cloned()
        }
        .ok_or_else(|| SegmentErr::Other("Missing live segment".into()))?;

        let start_offset = live.cursor.load(Ordering::Acquire);
        let initial_end = live.end.load(Ordering::Acquire);

        if supports_range && initial_end > 0 && start_offset > initial_end {
            live.speed.store(0, Ordering::Relaxed);
            let mut list = self.downloads.write();
            if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                if let Some(seg) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                    seg.done = true;
                    seg.active = false;
                    seg.speed = 0;
                }
            }
            return Ok(());
        }

        let mut req = self.client_for_domain(&Url::parse(url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default()).get(url).headers(base_headers.clone());
        if supports_range && initial_end > 0 {
            let range_val = format!("bytes={}-{}", start_offset, initial_end);
            req = req.header(RANGE, range_val);
        }

        let resp = req
            .send()
            .await
            .map_err(|e| SegmentErr::Other(e.to_string()))?;

        let status = resp.status();
        if status.as_u16() == 429 || status.as_u16() == 503 {
            let retry_after_ms = resp
                .headers()
                .get("retry-after")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<u64>().ok())
                .map(|secs| secs.clamp(1, 30) * 1000)
                .unwrap_or(2000);
            return Err(SegmentErr::RateLimited {
                retry_after_ms,
                msg: format!("HTTP {}", status),
            });
        }

        let resp = resp
            .error_for_status()
            .map_err(|e| SegmentErr::Other(e.to_string()))?;

        let mut raw_file = OpenOptions::new()
            .write(true)
            .open(save_path)
            .map_err(|e| SegmentErr::Other(e.to_string()))?;
        raw_file
            .seek(SeekFrom::Start(start_offset))
            .map_err(|e| SegmentErr::Other(e.to_string()))?;
        let mut file = BufWriter::with_capacity(DISK_BUFFER_BYTES, raw_file);

        let mut stream = resp.bytes_stream();
        let mut cursor = start_offset;
        let mut window_bytes: u64 = 0;
        let mut window_start = Instant::now();

        loop {
            let chunk = tokio::select! {
                _ = token.cancelled() => {
                    let _ = file.flush();
                    live.cursor.store(cursor, Ordering::Release);
                    live.speed.store(0, Ordering::Relaxed);
                    let mut list = self.downloads.write();
                    if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                        if let Some(seg) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                            seg.current = cursor;
                            seg.speed = 0;
                            seg.active = false;
                        }
                    }
                    return Ok(());
                }
                next = stream.next() => match next {
                    Some(Ok(bytes)) => bytes,
                    Some(Err(e)) => {
                        let _ = file.flush();
                        live.cursor.store(cursor, Ordering::Release);
                        live.speed.store(0, Ordering::Relaxed);
                        let mut list = self.downloads.write();
                        if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                            if let Some(seg) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                                seg.current = cursor;
                                seg.speed = 0;
                            }
                        }
                        return Err(SegmentErr::Other(e.to_string()));
                    }
                    None => break,
                }
            };

            // Lock-free atomic read of segment end (updated instantly on dynamic split)
            let current_end = live.end.load(Ordering::Acquire);

            let write_len = if supports_range && current_end > 0 {
                if cursor > current_end {
                    0
                } else {
                    let allowed = current_end.saturating_sub(cursor) + 1;
                    (chunk.len() as u64).min(allowed) as usize
                }
            } else {
                chunk.len()
            };

            if write_len > 0 {
                file.write_all(&chunk[..write_len])
                    .map_err(|e| SegmentErr::Other(e.to_string()))?;
                cursor += write_len as u64;
                window_bytes += write_len as u64;
                live.cursor.store(cursor, Ordering::Release);

                // Accurate shared token-bucket rate limiter (no-op when unlimited)
                rate_limiter.acquire(write_len as u64, token).await;
            }

            let elapsed = window_start.elapsed();
            if elapsed >= Duration::from_millis(200) {
                let speed = (window_bytes as f64 / elapsed.as_secs_f64()) as u64;
                window_bytes = 0;
                window_start = Instant::now();
                live.speed.store(speed, Ordering::Relaxed);
            }

            if supports_range && current_end > 0 && cursor > current_end {
                break;
            }
        }

        let _ = file.flush();
        live.cursor.store(cursor, Ordering::Release);
        live.speed.store(0, Ordering::Relaxed);

        // Verify segment actually reached its end (if Range-based)
        let current_end = live.end.load(Ordering::Acquire);

        if supports_range && current_end > 0 && cursor <= current_end {
            let mut list = self.downloads.write();
            if let Some(item) = list.iter_mut().find(|d| d.id == id) {
                if let Some(seg) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                    seg.current = cursor;
                    seg.speed = 0;
                }
            }
            return Err(SegmentErr::Other("Connection closed prematurely before segment end".into()));
        }

        let mut list = self.downloads.write();
        if let Some(item) = list.iter_mut().find(|d| d.id == id) {
            if let Some(seg) = item.segments.iter_mut().find(|s| s.id == seg_id) {
                seg.current = cursor;
                seg.end = current_end;
                seg.speed = 0;
                seg.active = false;
                seg.done = true;
            }
        }

        Ok(())
    }

    fn mark_error(&self, app: &AppHandle, id: &str, msg: &str) {
        let mut list = self.downloads.write();
        if let Some(item) = list.iter_mut().find(|d| d.id == id) {
            item.status = "error".into();
            item.speed = 0;
            Self::push_log(item, msg);
            self.db.save_download(item);
        }
        drop(list);
        self.emit_state(app);
    }
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn send_windows_toast(title: &str, body: &str, play_sound: bool) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let title_esc = xml_escape(title).replace('\'', "''");
        let body_esc = xml_escape(body).replace('\'', "''");
        let audio_tag = if play_sound {
            ""
        } else {
            "<audio silent=\"true\"/>"
        };

        let ps_script = format!(
            "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null; \
             [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null; \
             $xml = New-Object Windows.Data.Xml.Dom.XmlDocument; \
             $xml.LoadXml('<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual>{}</toast>'); \
             $toast = New-Object Windows.UI.Notifications.ToastNotification $xml; \
             try {{ [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('com.voltdm.app').Show($toast) }} \
             catch {{ [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast) }}",
            title_esc, body_esc, audio_tag
        );

        std::thread::spawn(move || {
            let _ = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script])
                .creation_flags(CREATE_NO_WINDOW)
                .output();
        });
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, body, play_sound);
    }
}

fn sanitize_filename(name: &str) -> String {
    let clean: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    let trimmed = clean.trim().trim_matches('.');
    if trimmed.is_empty() {
        "download.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

fn build_headers(
    referrer: &Option<String>,
    user_agent: &Option<String>,
    cookies: &Option<String>,
    auth_header: &Option<String>,
) -> HeaderMap {
    let mut headers = HeaderMap::new();
    let ua = user_agent
        .as_deref()
        .unwrap_or("Mozilla/5.0 (Windows NT 10.0; Win64; x64) VoltDM/1.7");
    if let Ok(v) = HeaderValue::from_str(ua) {
        headers.insert(USER_AGENT, v);
    }
    if let Some(r) = referrer.as_deref().filter(|s| !s.is_empty()) {
        if let Ok(v) = HeaderValue::from_str(r) {
            headers.insert(REFERER, v);
        }
    }
    if let Some(c) = cookies.as_deref().filter(|s| !s.is_empty()) {
        if let Ok(v) = HeaderValue::from_str(c) {
            headers.insert(COOKIE, v);
        }
    }
    if let Some(a) = auth_header.as_deref().filter(|s| !s.is_empty()) {
        if let Ok(v) = HeaderValue::from_str(a) {
            headers.insert(AUTHORIZATION, v);
        }
    }
    headers
}

/// Fast single-roundtrip probe using GET Range: bytes=0-0 (works even on servers that block HEAD)
async fn probe_url_fast(
    client: &reqwest::Client,
    url: &str,
    headers: HeaderMap,
) -> (u64, bool, Option<String>, Option<String>) {
    if let Ok(resp) = client
        .get(url)
        .headers(headers.clone())
        .header(RANGE, "bytes=0-0")
        .timeout(Duration::from_secs(10))
        .send()
        .await
    {
        let status = resp.status().as_u16();
        let range_ok = status == 206
            || resp
                .headers()
                .get("accept-ranges")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.to_lowercase().contains("bytes"))
                .unwrap_or(false);
        let len = resp
            .headers()
            .get("content-range")
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.rsplit('/').next())
            .and_then(|n| n.parse::<u64>().ok())
            .or_else(|| resp.content_length())
            .unwrap_or(0);
        let etag = resp
            .headers()
            .get("etag")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let name = extract_content_disposition(resp.headers());
        if len > 0 || status == 200 || status == 206 {
            return (len, range_ok, etag, name);
        }
    }

    // Fallback HEAD if GET Range failed
    if let Ok(resp) = client
        .head(url)
        .headers(headers)
        .timeout(Duration::from_secs(8))
        .send()
        .await
    {
        let len = resp.content_length().unwrap_or(0);
        let range_ok = resp
            .headers()
            .get("accept-ranges")
            .and_then(|v| v.to_str().ok())
            .map(|v| v.to_lowercase().contains("bytes"))
            .unwrap_or(false);
        let etag = resp
            .headers()
            .get("etag")
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string());
        let name = extract_content_disposition(resp.headers());
        return (len, range_ok, etag, name);
    }

    (0, false, None, None)
}

fn extract_content_disposition(headers: &HeaderMap) -> Option<String> {
    let val = headers.get("content-disposition")?.to_str().ok()?;
    for part in val.split(';') {
        let trimmed = part.trim();
        if let Some(rest) = trimmed.strip_prefix("filename=") {
            return Some(rest.trim_matches('"').to_string());
        }
    }
    None
}

fn create_initial_segments(total_size: u64, count: usize) -> Vec<Segment> {
    if total_size == 0 || count <= 1 {
        return vec![Segment {
            id: 1,
            start: 0,
            end: total_size.saturating_sub(1),
            current: 0,
            speed: 0,
            active: false,
            done: false,
        }];
    }

    let chunk = total_size / count as u64;
    let mut segs = Vec::with_capacity(count);
    for i in 0..count {
        let start = i as u64 * chunk;
        let end = if i == count - 1 {
            total_size - 1
        } else {
            (i as u64 + 1) * chunk - 1
        };
        segs.push(Segment {
            id: i + 1,
            start,
            end,
            current: start,
            speed: 0,
            active: false,
            done: false,
        });
    }
    segs
}

fn execute_post_queue_action(app: AppHandle, action: &str) {
    match action {
        "close" => {
            app.exit(0);
        }
        "sleep" => {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("rundll32.exe")
                    .args(["powrprof.dll,SetSuspendState", "0,1,0"])
                    .creation_flags(0x08000000)
                    .spawn();
            }
        }
        "shutdown" => {
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("shutdown")
                    .args(["/s", "/t", "30", "/c", "VoltDM: All downloads completed."])
                    .creation_flags(0x08000000)
                    .spawn();
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_create_initial_segments_contiguous_and_exact() {
        let total = 10_000_003u64;
        let segs = create_initial_segments(total, 8);
        assert_eq!(segs.len(), 8);
        assert_eq!(segs[0].start, 0);
        assert_eq!(segs.last().unwrap().end, total - 1);
        for w in segs.windows(2) {
            assert_eq!(w[0].end + 1, w[1].start);
        }
    }

    #[test]
    fn test_sanitize_filename_removes_windows_reserved_chars() {
        assert_eq!(sanitize_filename("my:file*name?.zip"), "my_file_name_.zip");
        assert_eq!(sanitize_filename("   ...  "), "download.bin");
    }

    #[test]
    fn test_extract_content_disposition() {
        let mut h = HeaderMap::new();
        h.insert(
            "content-disposition",
            HeaderValue::from_static("attachment; filename=\"installer_v2.exe\""),
        );
        assert_eq!(
            extract_content_disposition(&h),
            Some("installer_v2.exe".to_string())
        );
    }

    #[test]
    fn test_scheduler_time_windows() {
        // Daytime window 08:00 -> 23:00
        assert!(is_time_in_window(8 * 60, "08:00", "23:00"));
        assert!(is_time_in_window(15 * 60 + 30, "08:00", "23:00"));
        assert!(!is_time_in_window(23 * 60, "08:00", "23:00"));
        assert!(!is_time_in_window(7 * 60 + 59, "08:00", "23:00"));

        // Overnight window 23:00 -> 07:00
        assert!(is_time_in_window(23 * 60 + 30, "23:00", "07:00"));
        assert!(is_time_in_window(2 * 60, "23:00", "07:00"));
        assert!(!is_time_in_window(7 * 60, "23:00", "07:00"));
        assert!(!is_time_in_window(14 * 60, "23:00", "07:00"));
    }

    #[test]
    fn test_domain_rule_matching_prefers_most_specific() {
        let rules = vec![
            DomainRule {
                domain: "github.com".into(),
                save_directory: "C:\\Dev".into(),
                max_connections: 4,
                bypass_proxy: false,
            },
            DomainRule {
                domain: "objects.githubusercontent.com".into(),
                save_directory: "C:\\Releases".into(),
                max_connections: 8,
                bypass_proxy: true,
            },
        ];
        let m1 = match_domain_rule("codeload.github.com", &rules).unwrap();
        assert_eq!(m1.max_connections, 4);
        let m2 = match_domain_rule("objects.githubusercontent.com", &rules).unwrap();
        assert!(m2.bypass_proxy);
        assert!(match_domain_rule("example.com", &rules).is_none());
    }
}
