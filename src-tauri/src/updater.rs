use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

const GITHUB_RELEASES_API: &str =
    "https://api.github.com/repos/1911Frost/volt-download-manager/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_name: String,
    pub release_notes: String,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: u64,
    pub checksum_url: Option<String>,
    pub published_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateDownloadProgress {
    pub downloaded: u64,
    pub total: u64,
    pub percent: f64,
    pub speed: u64,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

fn parse_semver(ver: &str) -> (u64, u64, u64) {
    let clean = ver
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .split('-')
        .next()
        .unwrap_or("0.0.0");
    let mut parts = clean.split('.');
    let major = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse::<u64>().ok()).unwrap_or(0);
    (major, minor, patch)
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn is_allowed_download_url(url: &str) -> bool {
    url.starts_with("https://github.com/1911Frost/volt-download-manager/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/")
}

pub fn compute_sha256_hex(path: &Path) -> Result<String, String> {
    let mut file =
        std::fs::File::open(path).map_err(|e| format!("Failed to open file for SHA-256: {}", e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed reading file for SHA-256: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{:02x}", b);
    }
    Ok(hex)
}

pub fn parse_sha256sums(content: &str, target_filename: &str) -> Option<String> {
    let target_lower = target_filename.trim().to_lowercase();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let hash = parts.next()?;
        let fname = parts.next()?.trim_start_matches('*').to_lowercase();
        if fname == target_lower && hash.len() == 64 && hash.chars().all(|c| c.is_ascii_hexdigit())
        {
            return Some(hash.to_lowercase());
        }
    }
    None
}

pub async fn check_for_updates(current_version: &str) -> Result<UpdateInfo, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("VoltDM/{}", current_version))
        .build()
        .map_err(|e| format!("Failed to initialize HTTP client: {}", e))?;

    let resp = client
        .get(GITHUB_RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("Could not reach GitHub Releases: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API returned HTTP {}", resp.status().as_u16()));
    }

    let body = resp
        .text()
        .await
        .map_err(|e| format!("Failed to read release metadata: {}", e))?;

    let release: GitHubRelease = serde_json::from_str(&body)
        .map_err(|e| format!("Failed to parse release metadata: {}", e))?;

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .to_string();

    let has_update = is_newer_version(current_version, &latest_version);

    // Prefer NSIS setup .exe for smooth silent in-place update, fallback to .msi
    let chosen_asset = release
        .assets
        .iter()
        .find(|a| {
            let n = a.name.to_lowercase();
            n.ends_with("-setup.exe") || (n.ends_with(".exe") && n.contains("voltdm"))
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_lowercase().ends_with(".msi"))
        });

    let checksum_asset = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"));

    Ok(UpdateInfo {
        current_version: current_version.to_string(),
        latest_version,
        has_update,
        release_name: release
            .name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| release.tag_name.clone()),
        release_notes: release.body.unwrap_or_default(),
        release_url: release.html_url,
        download_url: chosen_asset.map(|a| a.browser_download_url.clone()),
        asset_name: chosen_asset.map(|a| a.name.clone()),
        asset_size: chosen_asset.map(|a| a.size).unwrap_or(0),
        checksum_url: checksum_asset.map(|a| a.browser_download_url.clone()),
        published_at: release.published_at,
    })
}

pub async fn download_and_launch_installer(
    app: AppHandle,
    download_url: String,
    asset_name: String,
    checksum_url: Option<String>,
) -> Result<(), String> {
    if !is_allowed_download_url(&download_url) {
        return Err("Blocked update URL from untrusted host.".into());
    }

    let safe_name: String = asset_name
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if safe_name.is_empty() {
        return Err("Invalid installer filename.".into());
    }

    let update_dir = std::env::temp_dir().join("VoltDM-Updates");
    tokio::fs::create_dir_all(&update_dir)
        .await
        .map_err(|e| format!("Failed to create temp update folder: {}", e))?;

    let dest_path = update_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent("VoltDM-Updater")
        .build()
        .map_err(|e| format!("HTTP client error: {}", e))?;

    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Failed to download update: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Update download failed with HTTP {}",
            resp.status().as_u16()
        ));
    }

    let total = resp.content_length().unwrap_or(0);
    let mut file = tokio::fs::File::create(&dest_path)
        .await
        .map_err(|e| format!("Failed to create installer file: {}", e))?;

    let mut stream = resp.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_bytes: u64 = 0;

    let _ = app.emit(
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded: 0,
            total,
            percent: 0.0,
            speed: 0,
        },
    );

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Download interrupted: {}", e))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Failed writing installer to disk: {}", e))?;
        downloaded += chunk.len() as u64;

        let elapsed = last_emit.elapsed();
        if elapsed >= Duration::from_millis(120) {
            let secs = elapsed.as_secs_f64().max(0.001);
            let speed = ((downloaded.saturating_sub(last_bytes)) as f64 / secs) as u64;
            let percent = if total > 0 {
                ((downloaded as f64 / total as f64) * 100.0).min(100.0)
            } else {
                0.0
            };
            let _ = app.emit(
                "update-download-progress",
                UpdateDownloadProgress {
                    downloaded,
                    total,
                    percent,
                    speed,
                },
            );
            last_emit = Instant::now();
            last_bytes = downloaded;
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Failed flushing installer file: {}", e))?;
    drop(file);

    let _ = app.emit(
        "update-download-progress",
        UpdateDownloadProgress {
            downloaded,
            total: total.max(downloaded),
            percent: 100.0,
            speed: 0,
        },
    );

    // Verify SHA-256 checksum against official SHA256SUMS.txt if present on the release
    if let Some(ref sum_url) = checksum_url {
        if !is_allowed_download_url(sum_url) {
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Err("Blocked checksum URL from untrusted host.".into());
        }
        let _ = app.emit("update-verifying", true);

        let sum_resp = client
            .get(sum_url)
            .timeout(Duration::from_secs(20))
            .send()
            .await
            .map_err(|e| format!("Failed to fetch SHA256SUMS.txt: {}", e))?;

        if !sum_resp.status().is_success() {
            let _ = tokio::fs::remove_file(&dest_path).await;
            return Err(format!(
                "Failed to fetch SHA256SUMS.txt (HTTP {}). Update aborted.",
                sum_resp.status().as_u16()
            ));
        }

        let sum_text = sum_resp
            .text()
            .await
            .map_err(|e| format!("Failed to read SHA256SUMS.txt: {}", e))?;

        if let Some(expected_hash) = parse_sha256sums(&sum_text, &asset_name) {
            let path_for_hash = dest_path.clone();
            let actual_hash = tokio::task::spawn_blocking(move || compute_sha256_hex(&path_for_hash))
                .await
                .map_err(|e| e.to_string())??;

            if actual_hash != expected_hash {
                let _ = tokio::fs::remove_file(&dest_path).await;
                return Err(format!(
                    "SHA-256 verification failed! Expected {} but got {}. Installer deleted for your safety.",
                    &expected_hash[..12],
                    &actual_hash[..12]
                ));
            }
        }
    }

    let _ = app.emit("update-installing", true);

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let current_exe = std::env::current_exe()
            .ok()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| {
                let mut p =
                    dirs::data_local_dir().unwrap_or_else(|| std::path::PathBuf::from("C:\\"));
                p.push("VoltDM");
                p.push("voltdm.exe");
                p.to_string_lossy().to_string()
            });

        let installer_str = dest_path.to_string_lossy().to_string();
        let is_msi = safe_name.to_lowercase().ends_with(".msi");

        let script_path = update_dir.join("apply-update.cmd");
        let install_line = if is_msi {
            format!("msiexec /i \"{}\" /passive", installer_str)
        } else {
            format!("\"{}\" /S", installer_str)
        };
        let script = format!(
            "@echo off\r\ntimeout /t 1 /nobreak >nul\r\n{}\r\nie4uinit.exe -show >nul 2>&1\r\nstart \"\" \"{}\"\r\n",
            install_line, current_exe
        );
        std::fs::write(&script_path, script)
            .map_err(|e| format!("Failed to prepare updater script: {}", e))?;

        std::process::Command::new("cmd")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to launch installer: {}", e))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("1.4.1", "1.5.0"));
        assert!(is_newer_version("1.4.1", "v1.4.2"));
        assert!(is_newer_version("1.9.9", "2.0.0"));
        assert!(!is_newer_version("1.5.0", "1.5.0"));
        assert!(!is_newer_version("1.5.0", "1.4.1"));
    }

    #[test]
    fn allowed_urls_enforced() {
        assert!(is_allowed_download_url(
            "https://github.com/1911Frost/volt-download-manager/releases/download/v1.8.0/VoltDM_1.8.0_x64-setup.exe"
        ));
        assert!(!is_allowed_download_url("https://evil.example.com/setup.exe"));
    }

    #[test]
    fn sha256sums_parser_matches_exact_asset() {
        let sample = "\
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  VoltDM_1.8.0_x64-setup.exe
0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef *VoltDM_1.8.0_x64_en-US.msi
";
        assert_eq!(
            parse_sha256sums(sample, "VoltDM_1.8.0_x64-setup.exe").as_deref(),
            Some("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
        );
        assert_eq!(
            parse_sha256sums(sample, "VoltDM_1.8.0_x64_en-US.msi").as_deref(),
            Some("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
        );
        assert!(parse_sha256sums(sample, "other.exe").is_none());
    }
}
