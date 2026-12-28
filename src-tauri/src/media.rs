use crate::engine::{DownloadManager, DownloadProgressDelta};
use crate::models::DownloadItem;
use chrono::Local;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use url::Url;
use uuid::Uuid;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapturedMedia {
    pub url: String,
    pub title: Option<String>,
    pub preset: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaToolsStatus {
    pub yt_dlp_installed: bool,
    pub yt_dlp_path: Option<String>,
}

pub fn tools_dir() -> PathBuf {
    let mut dir = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("VoltDM");
    dir.push("tools");
    dir
}

pub fn resolve_yt_dlp() -> Option<PathBuf> {
    resolve_tool("yt-dlp")
}

pub fn resolve_ffmpeg() -> Option<PathBuf> {
    resolve_tool("ffmpeg")
}

fn resolve_tool(name: &str) -> Option<PathBuf> {
    let bin_name = if cfg!(windows) {
        format!("{}.exe", name)
    } else {
        name.to_string()
    };
    let local_bin = tools_dir().join(&bin_name);
    if local_bin.exists() {
        return Some(local_bin);
    }
    let mut cmd = std::process::Command::new(if cfg!(windows) { "where" } else { "which" });
    cmd.arg(name);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    if let Ok(out) = cmd.output() {
        if out.status.success() {
            let line = String::from_utf8_lossy(&out.stdout)
                .lines()
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            if !line.is_empty() {
                return Some(PathBuf::from(line));
            }
        }
    }
    None
}

pub fn get_media_tools_status() -> MediaToolsStatus {
    let path = resolve_yt_dlp();
    MediaToolsStatus {
        yt_dlp_installed: path.is_some(),
        yt_dlp_path: path.map(|p| p.to_string_lossy().to_string()),
    }
}

/// Downloads yt-dlp.exe on-demand into %LOCALAPPDATA%\VoltDM\tools\ only when the user actually uses Video/MP3 downloads
pub async fn ensure_yt_dlp(client: &reqwest::Client) -> Result<PathBuf, String> {
    if let Some(existing) = resolve_yt_dlp() {
        return Ok(existing);
    }
    let dir = tools_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(if cfg!(windows) { "yt-dlp.exe" } else { "yt-dlp" });
    let url = if cfg!(windows) {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe"
    } else {
        "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp"
    };

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to download yt-dlp: {}", e))?
        .error_for_status()
        .map_err(|e| format!("yt-dlp download HTTP error: {}", e))?;

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read yt-dlp binary: {}", e))?;
    std::fs::write(&target, &bytes).map_err(|e| format!("Failed to save yt-dlp: {}", e))?;
    Ok(target)
}

/// Downloads static ffmpeg.exe on-demand into %LOCALAPPDATA%\VoltDM\tools\ (one-time setup when using Video/MP3)
pub async fn ensure_ffmpeg(client: &reqwest::Client) -> Result<PathBuf, String> {
    if let Some(existing) = resolve_ffmpeg() {
        return Ok(existing);
    }
    let dir = tools_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let target = dir.join(if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" });
    let url = "https://github.com/eugeneware/ffmpeg-static/releases/latest/download/ffmpeg-win32-x64";

    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Failed to download ffmpeg: {}", e))?
        .error_for_status()
        .map_err(|e| format!("ffmpeg download HTTP error: {}", e))?;

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed to read ffmpeg binary: {}", e))?;
    std::fs::write(&target, &bytes).map_err(|e| format!("Failed to save ffmpeg: {}", e))?;
    Ok(target)
}

/// Starts a Video or MP3 download via yt-dlp and integrates it into VoltDM's download list with live progress
pub fn start_media_download(
    manager: Arc<DownloadManager>,
    app: AppHandle,
    url_str: String,
    preset: String, // "best_mp4" | "1080p" | "720p" | "mp3"
    title_hint: Option<String>,
) -> Result<DownloadItem, String> {
    if !manager.settings.read().enable_video_downloads {
        return Err("Video & MP3 downloads are disabled in Settings.".into());
    }

    let parsed = Url::parse(&url_str).map_err(|e| format!("Invalid URL: {}", e))?;
    let domain = parsed.host_str().unwrap_or("video").to_string();
    let save_dir = PathBuf::from(&manager.settings.read().save_directory);
    std::fs::create_dir_all(&save_dir).map_err(|e| e.to_string())?;

    let is_audio = preset.starts_with("mp3") || preset == "m4a";
    let ext = if preset == "m4a" {
        "m4a"
    } else if is_audio {
        "mp3"
    } else {
        "mp4"
    };
    let base_name = title_hint
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("video")
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect::<String>();
    let display_name = format!("{}.{}", base_name.chars().take(80).collect::<String>(), ext);
    let save_path = save_dir.join(&display_name).to_string_lossy().to_string();

    let item = DownloadItem {
        id: Uuid::new_v4().to_string(),
        name: display_name,
        url: url_str.clone(),
        domain,
        save_path: save_path.clone(),
        category: if is_audio { "music".into() } else { "videos".into() },
        total_size: 100, // percentage-based progress until yt-dlp reports exact size
        downloaded: 0,
        speed: 0,
        connections: 1,
        max_connections: 1,
        status: "downloading".into(),
        supports_range: false,
        etag: None,
        referrer: None,
        user_agent: None,
        cookies: None,
        auth_header: None,
        segments: vec![],
        speed_history: vec![],
        logs: vec![crate::models::LogEntry {
            time: Local::now().format("%H:%M:%S").to_string(),
            msg: format!("Starting media download ({}) via yt-dlp...", preset),
        }],
        created_at: Local::now().to_rfc3339(),
        file_missing: false,
        open_when_done: false,
    };

    let item_id = item.id.clone();
    manager.db.save_download(&item);
    manager.downloads.write().insert(0, item.clone());
    manager.emit_state(&app);

    tauri::async_runtime::spawn(async move {
        let http_client = manager.default_client();
        let yt_dlp = match ensure_yt_dlp(&http_client).await {
            Ok(p) => p,
            Err(e) => {
                mark_media_failed(&manager, &app, &item_id, &e);
                return;
            }
        };

        let output_template = save_dir
            .join(format!("%(title).80s.%(ext)s"))
            .to_string_lossy()
            .to_string();

        let ffmpeg_path = if let Some(ff) = resolve_ffmpeg() {
            Some(ff)
        } else {
            push_media_log(&manager, &app, &item_id, "Downloading ffmpeg on-demand (one-time setup for MP4/MP3 merging)...");
            match ensure_ffmpeg(&http_client).await {
                Ok(p) => Some(p),
                Err(e) => {
                    push_media_log(&manager, &app, &item_id, &format!("ffmpeg setup warning: {}", e));
                    None
                }
            }
        };
        let has_ffmpeg = ffmpeg_path.is_some();

        let mut cmd = Command::new(&yt_dlp);
        cmd.arg("--newline")
            .arg("--progress")
            .arg("--no-simulate")
            .arg("--no-playlist")
            .arg("--no-warnings")
            .arg("-N")
            .arg("8")
            .arg("--http-chunk-size")
            .arg("9M")
            .arg("--progress-template")
            .arg("download:VOLTDM_PROG:%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s")
            .arg("--print")
            .arg("after_move:VOLTDM_FINAL:%(filepath)s")
            .arg("-o")
            .arg(&output_template);

        if let Some(ref ff) = ffmpeg_path {
            if let Some(parent) = ff.parent() {
                cmd.arg("--ffmpeg-location").arg(parent);
            }
        }

        match preset.as_str() {
            "mp3" | "mp3_320" => {
                if has_ffmpeg {
                    cmd.args(["-x", "--audio-format", "mp3", "--audio-quality", "320K"]);
                } else {
                    cmd.args(["-f", "bestaudio[ext=m4a]/bestaudio/best"]);
                }
            }
            "mp3_192" => {
                if has_ffmpeg {
                    cmd.args(["-x", "--audio-format", "mp3", "--audio-quality", "192K"]);
                } else {
                    cmd.args(["-f", "bestaudio[ext=m4a]/bestaudio/best"]);
                }
            }
            "m4a" => {
                cmd.args(["-f", "bestaudio[ext=m4a]/bestaudio/best"]);
            }
            "1080p" => {
                cmd.args([
                    "-f",
                    "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best",
                    "--merge-output-format",
                    "mp4",
                ]);
            }
            "720p" => {
                cmd.args([
                    "-f",
                    "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best",
                    "--merge-output-format",
                    "mp4",
                ]);
            }
            "480p" => {
                cmd.args([
                    "-f",
                    "bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/bestvideo[height<=480]+bestaudio/best[height<=480]/best",
                    "--merge-output-format",
                    "mp4",
                ]);
            }
            _ => {
                cmd.args([
                    "-f",
                    "bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio/best",
                    "--merge-output-format",
                    "mp4",
                ]);
            }
        }

        cmd.arg(&url_str)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let Ok(mut child) = cmd.spawn() else {
            mark_media_failed(&manager, &app, &item_id, "Failed to launch yt-dlp process.");
            return;
        };

        let stderr_handle = child.stderr.take().map(|stderr| {
            tauri::async_runtime::spawn(async move {
                let mut err_lines = Vec::new();
                let mut reader = BufReader::new(stderr).lines();
                while let Ok(Some(l)) = reader.next_line().await {
                    if !l.trim().is_empty() {
                        err_lines.push(l);
                    }
                }
                err_lines
            })
        });

        let mut final_dest: Option<String> = None;
        let mut ema_speed: f64 = 0.0;
        if let Some(stdout) = child.stdout.take() {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if let Some(rest) = line.strip_prefix("VOLTDM_FINAL:") {
                    let trimmed = rest.trim();
                    if !trimmed.is_empty() {
                        final_dest = Some(trimmed.to_string());
                    }
                } else if let Some(rest) = line.strip_prefix("[Merger] Merging formats into \"") {
                    final_dest = Some(rest.trim_end_matches('"').to_string());
                } else if let Some(rest) = line.strip_prefix("[download] Destination: ") {
                    let candidate = rest.trim().to_string();
                    // Never let an audio-only .m4a overwrite a video download's destination
                    if is_audio || !candidate.to_lowercase().ends_with(".m4a") {
                        final_dest = Some(candidate);
                    }
                } else if let Some(rest) = line.strip_prefix("VOLTDM_PROG:") {
                    let parts: Vec<&str> = rest.trim().split('|').collect();
                    if parts.len() >= 4 {
                        let dl = parts[0].parse::<f64>().unwrap_or(0.0) as u64;
                        let tot = parts[1]
                            .parse::<f64>()
                            .ok()
                            .or_else(|| parts[2].parse::<f64>().ok())
                            .unwrap_or(0.0) as u64;
                        let raw_spd = parts[3].parse::<f64>().unwrap_or(0.0);
                        if raw_spd > 0.0 {
                            ema_speed = if ema_speed <= 0.0 {
                                raw_spd
                            } else {
                                ema_speed * 0.65 + raw_spd * 0.35
                            };
                        }
                        let spd = ema_speed.round() as u64;

                        let mut list = manager.downloads.write();
                        if let Some(it) = list.iter_mut().find(|d| d.id == item_id) {
                            if tot > 0 {
                                it.total_size = tot;
                            }
                            it.downloaded = if it.total_size > 0 {
                                dl.min(it.total_size)
                            } else {
                                dl
                            };
                            it.speed = spd;
                            it.speed_history.push(spd);
                            if it.speed_history.len() > 40 {
                                it.speed_history.remove(0);
                            }
                            let delta = DownloadProgressDelta {
                                id: it.id.clone(),
                                downloaded: it.downloaded,
                                total_size: it.total_size,
                                speed: it.speed,
                                connections: 8,
                                status: it.status.clone(),
                                segments: vec![],
                                speed_history: it.speed_history.clone(),
                            };
                            drop(list);
                            let _ = app.emit("downloads-progress", vec![delta]);
                            manager.update_taskbar_progress(&app);
                        }
                    }
                } else if line.starts_with("[download]") && line.contains('%') {
                    if let Some(pct) = parse_yt_dlp_percent(&line) {
                        let mut list = manager.downloads.write();
                        if let Some(it) = list.iter_mut().find(|d| d.id == item_id) {
                            it.total_size = 1000;
                            it.downloaded = (pct * 10.0).round() as u64;
                            let delta = DownloadProgressDelta {
                                id: it.id.clone(),
                                downloaded: it.downloaded,
                                total_size: it.total_size,
                                speed: it.speed,
                                connections: 1,
                                status: it.status.clone(),
                                segments: vec![],
                                speed_history: vec![],
                            };
                            drop(list);
                            let _ = app.emit("downloads-progress", vec![delta]);
                            manager.update_taskbar_progress(&app);
                        }
                    }
                }
            }
        }

        let status = child.wait().await;
        match status {
            Ok(s) if s.success() => {
                let mut completed_name: Option<String> = None;
                let mut list = manager.downloads.write();
                if let Some(it) = list.iter_mut().find(|d| d.id == item_id) {
                    if let Some(dest) = final_dest {
                        if let Some(fname) = std::path::Path::new(&dest)
                            .file_name()
                            .and_then(|n| n.to_str())
                        {
                            it.name = fname.to_string();
                        }
                        if let Ok(meta) = std::fs::metadata(&dest) {
                            it.total_size = meta.len();
                            it.downloaded = meta.len();
                        } else {
                            it.downloaded = it.total_size;
                        }
                        it.save_path = dest;
                    } else {
                        it.downloaded = it.total_size;
                    }
                    it.status = "completed".into();
                    it.speed = 0;
                    it.file_missing = false;
                    completed_name = Some(it.name.clone());
                    manager.db.save_download(it);
                }
                drop(list);
                if let Some(fname) = completed_name {
                    manager.notify_download_completed(&fname);
                }
                manager.emit_state(&app);
            }
            _ => {
                let err_detail = if let Some(h) = stderr_handle {
                    h.await
                        .ok()
                        .and_then(|lines| lines.into_iter().last())
                        .unwrap_or_else(|| "yt-dlp exited with an error.".into())
                } else {
                    "yt-dlp exited with an error.".into()
                };
                mark_media_failed(&manager, &app, &item_id, &err_detail);
            }
        }
    });

    Ok(item)
}

fn parse_yt_dlp_percent(line: &str) -> Option<f64> {
    let idx = line.find('%')?;
    let prefix = &line[..idx];
    let num_str = prefix.split_whitespace().last()?;
    num_str.parse::<f64>().ok()
}

fn push_media_log(manager: &DownloadManager, app: &AppHandle, id: &str, msg: &str) {
    let mut list = manager.downloads.write();
    if let Some(it) = list.iter_mut().find(|d| d.id == id) {
        it.logs.insert(
            0,
            crate::models::LogEntry {
                time: Local::now().format("%H:%M:%S").to_string(),
                msg: msg.to_string(),
            },
        );
    }
    drop(list);
    manager.emit_state(app);
}

fn mark_media_failed(manager: &DownloadManager, app: &AppHandle, id: &str, msg: &str) {
    let mut list = manager.downloads.write();
    if let Some(it) = list.iter_mut().find(|d| d.id == id) {
        it.status = "error".into();
        it.speed = 0;
        it.logs.insert(
            0,
            crate::models::LogEntry {
                time: Local::now().format("%H:%M:%S").to_string(),
                msg: msg.to_string(),
            },
        );
        manager.db.save_download(it);
    }
    drop(list);
    manager.emit_state(app);
}
