export type DarkThemeId =
  | "win11_dark"
  | "neutral_gray"
  | "oled_obsidian"
  | "nordic_slate"
  | "tokyo_night"
  | "catppuccin_mocha"
  | "dracula_dusk"
  | "cyber_graphite"
  | "amber_foundry"
  | "forest_terminal"
  | "crimson_carbon"
  | "arc_dark";

export type LightThemeId =
  | "win11_light"
  | "paper_crisp"
  | "warm_alabaster"
  | "frost_mist"
  | "sage_linen"
  | "sandstone"
  | "latte_breeze"
  | "solarized_day"
  | "rose_quartz"
  | "sky_drafting"
  | "mono_ink"
  | "arc_light";

export type ThemeId = DarkThemeId | LightThemeId;
export type LanguageId = string;
export type DownloadStatus = "downloading" | "paused" | "completed" | "error" | "queued";
export type DownloadCategory =
  | "programs"
  | "archives"
  | "videos"
  | "music"
  | "images"
  | "documents"
  | "other";

export interface Segment {
  id: number;
  start: number;
  end: number;
  current: number;
  speed: number;
  active: boolean;
  done: boolean;
}

export interface LogEntry {
  time: string;
  msg: string;
}

export interface DownloadItem {
  id: string;
  name: string;
  url: string;
  domain: string;
  save_path: string;
  category: DownloadCategory;
  total_size: number;
  downloaded: number;
  speed: number;
  connections: number;
  max_connections: number;
  status: DownloadStatus;
  supports_range: boolean;
  etag: string | null;
  referrer: string | null;
  user_agent: string | null;
  cookies: string | null;
  segments: Segment[];
  speed_history: number[];
  logs: LogEntry[];
  created_at: string;
  file_missing?: boolean;
}

export interface DownloadProgressDelta {
  id: string;
  downloaded: number;
  total_size: number;
  speed: number;
  connections: number;
  status: DownloadStatus;
  segments: Segment[];
  speed_history: number[];
}

export interface AppSettings {
  theme: ThemeId;
  language: LanguageId;
  default_connections: number;
  speed_limit_mbps: number;
  save_directory: string;
  dynamic_segmentation: boolean;
  auto_capture_browser: boolean;
  monitored_extensions: string;
  close_action: "ask" | "tray" | "quit";
  start_with_windows: boolean;
  auto_connections: boolean;
  max_concurrent_downloads?: number;
  enable_video_downloads?: boolean;
  on_queue_complete?: "none" | "close" | "sleep" | "shutdown";
  auto_check_updates?: boolean;
  notify_on_complete?: boolean;
  sound_on_complete?: boolean;
  clipboard_watcher?: boolean;
  proxy?: ProxyConfig;
  schedule?: ScheduleConfig;
  domain_rules?: DomainRule[];
  category_folders?: Record<string, string>;
  hotkeys?: HotkeysConfig;
}

export interface ProxyConfig {
  mode: "none" | "system" | "manual";
  protocol: "http" | "socks5";
  host: string;
  port: number;
  username: string;
  password: string;
}

export interface ScheduleConfig {
  enabled: boolean;
  start_time: string;
  stop_time: string;
  speed_schedule_enabled: boolean;
  speed_start_time: string;
  speed_end_time: string;
  scheduled_speed_limit_mbps: number;
}

export interface DomainRule {
  domain: string;
  save_directory: string;
  max_connections: number;
  bypass_proxy: boolean;
}

export interface HotkeysConfig {
  remove: string;
  remove_and_delete: string;
  select_all: string;
  add_url: string;
  toggle_pause: string;
  pause_all: string;
  resume_all: string;
  open_settings: string;
  focus_search: string;
}

export interface CapturedDownload {
  url: string;
  filename: string;
  referrer?: string | null;
  user_agent?: string | null;
  cookies?: string | null;
  file_size?: number | null;
  browser?: string | null;
}

export interface DuplicateInfo {
  kind: "existing_download" | "file_on_disk";
  existing_id: string | null;
  existing_status: string | null;
  existing_progress: number;
  existing_name: string;
  existing_path: string;
  suggested_name: string;
}

export interface UpdateInfo {
  current_version: string;
  latest_version: string;
  has_update: boolean;
  release_name: string;
  release_notes: string;
  release_url: string;
  download_url: string | null;
  asset_name: string | null;
  asset_size: number;
  checksum_url: string | null;
  published_at: string | null;
}

export interface ImportBackupSummary {
  settings_imported: boolean;
  downloads_imported: number;
  downloads_skipped: number;
}

export interface UpdateDownloadProgress {
  downloaded: number;
  total: number;
  percent: number;
  speed: number;
}
