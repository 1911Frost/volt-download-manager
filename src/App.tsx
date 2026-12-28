import React, { useState, useEffect, useRef, useMemo } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { VoltLogo } from "./components/VoltLogo";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { DownloadRow } from "./components/DownloadRow";
import { CapturedMedia, MediaDownloadModal } from "./components/MediaDownloadModal";
import { CaptureModal, CaptureConfirmOptions } from "./components/CaptureModal";
import { ChecksumVerifier } from "./components/ChecksumVerifier";
import { TotalSpeedCard } from "./components/TotalSpeedCard";
import { UpdateModal } from "./components/UpdateModal";
import { NetworkAutomationTab } from "./components/NetworkAutomationTab";
import {
  Cpu as PhCpu,
  FileZip as PhFileZip,
  FilmStrip as PhFilmStrip,
  MusicNotes as PhMusicNotes,
  Image as PhImage,
  FileText as PhFileText,
  FileDashed as PhFileDashed,
  HardDrive as PhHardDrive,
  Gauge as PhGauge,
  CaretDown as PhCaretDown,
  Copy as PhCopy,
  Check as PhCheck,
  Queue as PhQueue,
} from "@phosphor-icons/react";
import { formatBytes, formatEta, formatSpeed } from "./utils/format";
import {
  Zap,
  Search,
  Plus,
  Settings,
  Trash2,
  Pause,
  Play,
  FolderOpen,
  Folder,
  Download,
  CheckCircle2,
  Clock,
  Layers,
  Info,
  Cpu,
  FileArchive,
  Film,
  Music,
  FileText,
  File,
  Puzzle,
  Sliders,
  Palette,
  Globe,
  Sun,
  Moon,
  X,
  Minus,
  Square,
  Activity,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  Keyboard,
} from "lucide-react";
import {
  AppSettings,
  CapturedDownload,
  DarkThemeId,
  DownloadCategory,
  DownloadItem,
  DownloadProgressDelta,
  DuplicateInfo,
  HotkeysConfig,
  ImportBackupSummary,
  LanguageId,
  LightThemeId,
  ThemeId,
  UpdateDownloadProgress,
  UpdateInfo,
} from "./types";
import { DARK_THEMES, LIGHT_THEMES, resolveTheme } from "./themes";
import { getTranslations, isRtlLanguage, LANGUAGES } from "./i18n";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DEFAULT_HOTKEYS: HotkeysConfig = {
  remove: "Delete",
  remove_and_delete: "Shift+Delete",
  select_all: "Ctrl+A",
  add_url: "Ctrl+N",
  toggle_pause: "Space",
  pause_all: "Ctrl+Shift+P",
  resume_all: "Ctrl+Shift+R",
  open_settings: "Ctrl+,",
  focus_search: "Ctrl+F",
};

function normalizeKeyName(key: string): string {
  if (key === " ") return "Space";
  if (key === "Del") return "Delete";
  if (key.length === 1) return key.toUpperCase();
  return key;
}

function eventToHotkey(e: KeyboardEvent): string | null {
  const ignored = ["Control", "Shift", "Alt", "Meta"];
  if (ignored.includes(e.key)) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.shiftKey) parts.push("Shift");
  if (e.altKey) parts.push("Alt");
  parts.push(normalizeKeyName(e.key));
  return parts.join("+");
}

function matchesHotkey(e: KeyboardEvent, combo: string | undefined): boolean {
  if (!combo) return false;
  const pressed = eventToHotkey(e);
  if (!pressed) return false;
  return pressed.toLowerCase() === combo.trim().toLowerCase();
}

const DEFAULT_SETTINGS: AppSettings = {
  theme: "win11_light",
  language: "en",
  default_connections: 16,
  speed_limit_mbps: 0,
  save_directory: "C:\\Users\\Downloads",
  dynamic_segmentation: true,
  auto_capture_browser: true,
  monitored_extensions: "*",
  close_action: "ask",
  start_with_windows: false,
  auto_connections: true,
  max_concurrent_downloads: 3,
  enable_video_downloads: true,
  on_queue_complete: "none",
  auto_check_updates: true,
  notify_on_complete: true,
  sound_on_complete: false,
  hotkeys: DEFAULT_HOTKEYS,
};

export default function App() {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => {
    try {
      const cachedTheme = localStorage.getItem("voltdm_theme") as ThemeId | null;
      if (cachedTheme) {
        return { ...DEFAULT_SETTINGS, theme: resolveTheme(cachedTheme).id };
      }
    } catch {}
    return DEFAULT_SETTINGS;
  });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [lastClickedId, setLastClickedId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [deleteConfirmIds, setDeleteConfirmIds] = useState<string[] | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [inspectorTab, setInspectorTab] = useState<"segments" | "details">("segments");

  // Track last selected variation per mode
  const [lastLightTheme, setLastLightTheme] = useState<LightThemeId>("win11_light");
  const [lastDarkTheme, setLastDarkTheme] = useState<DarkThemeId>("win11_dark");

  // Extension status
  const [extConnected, setExtConnected] = useState(false);
  const [showExtTooltip, setShowExtTooltip] = useState(false);
  const [isRefreshingExt, setIsRefreshingExt] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [rememberCloseChoice, setRememberCloseChoice] = useState(false);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [newUrl, setNewUrl] = useState("");
  const [newConnections, setNewConnections] = useState(16);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "engine" | "speed" | "network" | "browser" | "folder" | "hotkeys" | "themes" | "language" | "info"
  >("engine");
  const draggedIdsRef = useRef<string[]>([]);
  const dragStartYRef = useRef<number>(0);
  const isRowDraggingRef = useRef<boolean>(false);
  const [activeDragIds, setActiveDragIds] = useState<string[]>([]);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [addSaveDir, setAddSaveDir] = useState<string>("");
  const [addAuthOpen, setAddAuthOpen] = useState(false);
  const [addAuthUser, setAddAuthUser] = useState("");
  const [addAuthPass, setAddAuthPass] = useState("");
  const [clipboardSuggestion, setClipboardSuggestion] = useState<string | null>(null);
  const dismissedClipboardRef = useRef<string>("");
  const [appVersion, setAppVersion] = useState("1.8.2");
  const [refreshUrlTarget, setRefreshUrlTarget] = useState<DownloadItem | null>(null);
  const [refreshUrlValue, setRefreshUrlValue] = useState("");
  const batchFileInputRef = useRef<HTMLInputElement>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [updateCheckState, setUpdateCheckState] = useState<
    "idle" | "checking" | "up_to_date" | "available" | "error"
  >("idle");
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateVerifying, setUpdateVerifying] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateDownloadProgress | null>(null);
  const [backupIncludeSettings, setBackupIncludeSettings] = useState(true);
  const [backupIncludeDownloads, setBackupIncludeDownloads] = useState(true);
  const [backupMessage, setBackupMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const autoCheckedUpdatesRef = useRef(false);
  const [peakSpeed, setPeakSpeed] = useState(0);
  const [avgSpeed, setAvgSpeed] = useState(0);
  const speedSamplesRef = useRef<{ sum: number; count: number }>({ sum: 0, count: 0 });
  const [lastNonZeroLimit, setLastNonZeroLimit] = useState(5);
  const [showLimitMenu, setShowLimitMenu] = useState(false);
  const [diskFreeBytes, setDiskFreeBytes] = useState<number | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [copiedField, setCopiedField] = useState<"url" | "path" | null>(null);
  const [recordingHotkey, setRecordingHotkey] = useState<keyof HotkeysConfig | null>(null);
  const [langSearch, setLangSearch] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [capturedQueue, setCapturedQueue] = useState<CapturedDownload[]>([]);
  const [capturedMedia, setCapturedMedia] = useState<CapturedMedia | null>(null);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    info: DuplicateInfo;
    pending: CapturedDownload;
    connections: number;
  } | null>(null);

  // Resizable bottom inspector (neutral 5px splitter, 60fps direct DOM drag)
  const [inspectorHeight, setInspectorHeight] = useState(250);
  const [isDraggingSplitter, setIsDraggingSplitter] = useState(false);
  const isDraggingRef = useRef(false);
  const dragHeightRef = useRef(250);
  const inspectorRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);

  const theme = resolveTheme(settings.theme);
  const t = useMemo(() => getTranslations(settings.language), [settings.language]);
  const isPt = settings.language.toLowerCase().startsWith("pt");
  const isRtl = isRtlLanguage(settings.language);
  const hotkeys: HotkeysConfig = useMemo(
    () => ({ ...DEFAULT_HOTKEYS, ...(settings.hotkeys ?? {}) }),
    [settings.hotkeys]
  );

  // Initial load & Tauri event subscriptions
  useEffect(() => {
    if (!isTauri()) return;

    invoke<AppSettings>("get_settings")
      .then((s) => {
        const resolved = resolveTheme(s.theme);
        try {
          localStorage.setItem("voltdm_theme", resolved.id);
          localStorage.setItem("voltdm_bg", resolved.windowBg);
          document.documentElement.style.backgroundColor = resolved.windowBg;
        } catch {}
        setSettings({ ...s, theme: resolved.id, hotkeys: { ...DEFAULT_HOTKEYS, ...(s.hotkeys ?? {}) } });
        if (resolved.isDark) {
          setLastDarkTheme(resolved.id as DarkThemeId);
        } else {
          setLastLightTheme(resolved.id as LightThemeId);
        }
        setNewConnections(s.default_connections);
        requestAnimationFrame(() => {
          invoke("show_main_window_if_ready").catch(() => {});
        });

        // Silent background update check after startup (never delays launch)
        if ((s.auto_check_updates ?? true) && !autoCheckedUpdatesRef.current) {
          autoCheckedUpdatesRef.current = true;
          window.setTimeout(() => {
            invoke<UpdateInfo>("check_for_updates")
              .then((info) => {
                setUpdateInfo(info);
                if (info.has_update) {
                  setUpdateCheckState("available");
                  setShowUpdateModal(true);
                } else {
                  setUpdateCheckState("up_to_date");
                }
              })
              .catch(() => {
                // Silent on startup if offline
              });
          }, 3000);
        }
      })
      .catch((err) => {
        console.error(err);
        invoke("show_main_window_if_ready").catch(() => {});
      });

    invoke<DownloadItem[]>("get_downloads")
      .then((list) => {
        setDownloads(list);
        if (list.length > 0) { setSelectedIds([list[0].id]); setLastClickedId(list[0].id); }
      })
      .catch(console.error);

    invoke<boolean>("get_extension_status")
      .then(setExtConnected)
      .catch(() => {});

    getVersion()
      .then(setAppVersion)
      .catch(() => {});

    const unlistenProgress = listen<DownloadItem[]>("downloads-updated", (event) => {
      setDownloads(event.payload);
    });

    const unlistenDelta = listen<DownloadProgressDelta[]>("downloads-progress", (event) => {
      const deltaMap = new Map(event.payload.map((d) => [d.id, d]));
      setDownloads((prev) =>
        prev.map((item) => {
          const delta = deltaMap.get(item.id);
          if (!delta) return item; // preserve reference so React.memo skips re-render
          return {
            ...item,
            downloaded: delta.downloaded,
            total_size: delta.total_size,
            speed: delta.speed,
            connections: delta.connections,
            status: delta.status,
            segments: delta.segments,
            speed_history: delta.speed_history,
          };
        })
      );
    });

    const unlistenCapture = listen<CapturedDownload>("browser-download-captured", (event) => {
      setExtConnected(true);
      setCapturedQueue((prev) => {
        // Avoid pushing identical URL twice in the same pending queue
        if (prev.some((p) => p.url === event.payload.url)) return prev;
        return [...prev, event.payload];
      });
    });

    const unlistenMedia = listen<CapturedMedia>("media-download-captured", (event) => {
      setExtConnected(true);
      setCapturedMedia(event.payload);
    });

    const unlistenExt = listen<boolean>("extension-status", (event) => {
      setExtConnected(event.payload);
    });

    const unlistenSettings = listen<AppSettings>("settings-updated", (event) => {
      const resolved = resolveTheme(event.payload.theme);
      setSettings({ ...event.payload, theme: resolved.id });
    });

    const unlistenUpdateProgress = listen<UpdateDownloadProgress>(
      "update-download-progress",
      (event) => {
        setUpdateProgress(event.payload);
      }
    );

    const unlistenUpdateVerifying = listen<boolean>("update-verifying", () => {
      setUpdateDownloading(false);
      setUpdateVerifying(true);
    });

    const unlistenUpdateInstalling = listen<boolean>("update-installing", () => {
      setUpdateDownloading(false);
      setUpdateVerifying(false);
      setUpdateInstalling(true);
    });

    return () => {
      unlistenProgress.then((fn) => fn());
      unlistenDelta.then((fn) => fn());
      unlistenCapture.then((fn) => fn());
      unlistenMedia.then((fn) => fn());
      unlistenExt.then((fn) => fn());
      unlistenSettings.then((fn) => fn());
      unlistenUpdateProgress.then((fn) => fn());
      unlistenUpdateVerifying.then((fn) => fn());
      unlistenUpdateInstalling.then((fn) => fn());
    };
  }, []);

  // Splitter mouse handlers (60fps direct DOM resize — zero React re-renders while dragging!)
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!isDraggingRef.current || !workspaceRef.current) return;
      const rect = workspaceRef.current.getBoundingClientRect();
      const rawHeight = rect.bottom - e.clientY;
      const maxH = rect.height * 0.75;
      const nextH = rawHeight < 36 ? 0 : Math.min(Math.max(rawHeight, 100), maxH);
      dragHeightRef.current = nextH;
      if (inspectorRef.current) {
        inspectorRef.current.style.height = `${nextH}px`;
        inspectorRef.current.style.opacity = nextH > 0 ? "1" : "0";
      }
    };
    const onMouseUp = () => {
      if (isDraggingRef.current) {
        isDraggingRef.current = false;
        setIsDraggingSplitter(false);
        document.body.style.cursor = "";
        const finalH = dragHeightRef.current;
        if (finalH <= 0) {
          setInspectorCollapsed(true);
        } else {
          setInspectorCollapsed(false);
          setInspectorHeight(finalH);
        }
      }
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const updateSettings = async (patch: Partial<AppSettings>) => {
    const updated = { ...settings, ...patch };
    setSettings(updated);
    if (patch.theme) {
      const resolved = resolveTheme(updated.theme);
      try {
        localStorage.setItem("voltdm_theme", resolved.id);
        localStorage.setItem("voltdm_bg", resolved.windowBg);
        document.documentElement.style.backgroundColor = resolved.windowBg;
      } catch {}
    }
    if (isTauri()) {
      await invoke("save_settings", { settings: updated }).catch(console.error);
    }
  };

  const selectTheme = (id: ThemeId) => {
    const pal = resolveTheme(id);
    if (pal.isDark) {
      setLastDarkTheme(pal.id as DarkThemeId);
    } else {
      setLastLightTheme(pal.id as LightThemeId);
    }
    updateSettings({ theme: pal.id });
  };

  const switchThemeMode = (mode: "light" | "dark") => {
    if (mode === "light") {
      updateSettings({ theme: lastLightTheme });
    } else {
      updateSettings({ theme: lastDarkTheme });
    }
  };

  const handlePickDownloadFolder = async () => {
    if (!isTauri()) return;
    const picked = await invoke<string | null>("pick_download_folder").catch(() => null);
    if (picked) {
      updateSettings({ save_directory: picked });
    }
  };

  const handleResetDefaultFolder = async () => {
    if (!isTauri()) return;
    const defDir = await invoke<string>("get_default_download_dir").catch(() => null);
    if (defDir) {
      updateSettings({ save_directory: defDir });
    }
  };

  const handleOpenFolder = async (path: string) => {
    if (!isTauri()) return;
    await invoke("open_in_explorer", { path }).catch(console.error);
  };

  const handleOpenDirectory = async (path: string) => {
    if (!isTauri()) return;
    await invoke("open_directory", { path }).catch(console.error);
  };

  const startDownloadImmediate = async (
    item: CapturedDownload,
    conns: number,
    duplicateAction?: "rename" | "overwrite",
    startQueued = false,
    saveDirOverride?: string,
    openWhenDone = false,
    authHeader?: string | null
  ) => {
    if (!isTauri()) return;
    try {
      const created = await invoke<DownloadItem>("add_download", {
        url: item.url,
        connections: conns,
        filename: item.filename || null,
        referrer: item.referrer ?? null,
        userAgent: item.user_agent ?? null,
        cookies: item.cookies ?? null,
        knownSize: item.file_size ?? null,
        duplicateAction: duplicateAction ?? null,
        startQueued,
        saveDirOverride: saveDirOverride ?? null,
        openWhenDone,
        authHeader: authHeader ?? null,
      });
      setSelectedIds([created.id]); setLastClickedId(created.id);
    } catch (err) {
      console.error("Failed to add download:", err);
    }
  };

  const enqueueOrCheckDuplicate = async (
    item: CapturedDownload,
    conns: number,
    skipPromptIfBatch = false
  ) => {
    if (!isTauri()) return;
    const dup = await invoke<DuplicateInfo | null>("check_duplicate", {
      url: item.url,
      filename: item.filename || null,
    }).catch(() => null);

    if (dup) {
      if (skipPromptIfBatch) {
        // In "Download All" batch mode, auto-resume paused duplicates or rename completed ones
        if (dup.existing_id && (dup.existing_status === "paused" || dup.existing_status === "error")) {
          await invoke("resume_with_refresh", {
            id: dup.existing_id,
            url: item.url,
            referrer: item.referrer ?? null,
            userAgent: item.user_agent ?? null,
            cookies: item.cookies ?? null,
          }).catch(console.error);
          return;
        }
        await startDownloadImmediate(item, conns, "rename");
        return;
      }
      setDuplicatePrompt({ info: dup, pending: item, connections: conns });
      return;
    }

    await startDownloadImmediate(item, conns);
  };

  const handleAddManualUrls = async () => {
    const urls = newUrl
      .split(/\r?\n/)
      .map((u) => u.trim())
      .filter((u) => /^https?:\/\//i.test(u));
    if (urls.length === 0) return;

    const conns = settings.auto_connections ? 0 : newConnections;
    setNewUrl("");
    setShowAddModal(false);

    const isBatch = urls.length > 1;
    for (const u of urls) {
      await enqueueOrCheckDuplicate({ url: u, filename: "" }, conns, isBatch);
    }
  };

  const handleConfirmSingleCaptured = async (idx: number) => {
    const item = capturedQueue[idx];
    if (!item) return;
    // Remove from modal immediately for zero-lag UX
    setCapturedQueue((prev) => prev.filter((_, i) => i !== idx));
    await enqueueOrCheckDuplicate(item, settings.auto_connections ? 0 : settings.default_connections, false);
  };

  const handleConfirmAllCaptured = async () => {
    const batch = [...capturedQueue];
    setCapturedQueue([]);
    const isBatch = batch.length > 1;
    for (const item of batch) {
      await enqueueOrCheckDuplicate(item, settings.auto_connections ? 0 : settings.default_connections, isBatch);
    }
  };

  const handleResumeAll = async () => {
    if (!isTauri()) return;
    await invoke("resume_all").catch(console.error);
  };

  const handleTogglePause = async (item: DownloadItem) => {
    if (!isTauri()) return;
    if (item.status === "downloading") {
      await invoke("pause_download", { id: item.id }).catch(console.error);
    } else if (item.status === "paused" || item.status === "error") {
      await invoke("resume_download", { id: item.id }).catch(console.error);
    }
  };

  const handleRemoveIds = async (idsToRemove: string[], deleteFiles = false) => {
    if (idsToRemove.length === 0) return;

    // Smart auto-advance: pick the next item right after the removed selection so user can click Remove repeatedly
    const removeSet = new Set(idsToRemove);
    const firstRemovedIdx = filteredDownloads.findIndex((d) => removeSet.has(d.id));
    const remaining = filteredDownloads.filter((d) => !removeSet.has(d.id));
    let nextSelected: string[] = [];
    if (remaining.length > 0 && firstRemovedIdx >= 0) {
      const nextIdx = Math.min(firstRemovedIdx, remaining.length - 1);
      nextSelected = [remaining[nextIdx].id];
    }

    setSelectedIds(nextSelected);
    setLastClickedId(nextSelected[0] ?? null);

    if (isTauri()) {
      await invoke("remove_downloads", {
        ids: idsToRemove,
        deleteFiles,
      }).catch(console.error);
    }
  };

  const handleRemoveSelected = async () => {
    if (selectedIds.length === 0) return;
    await handleRemoveIds(selectedIds, false);
  };

  const handleResumeSelected = async () => {
    if (!isTauri()) return;
    const targets = downloads.filter((d) => selectedIds.includes(d.id));
    for (const item of targets) {
      if (item.file_missing) {
        await invoke("redownload_item", { id: item.id }).catch(console.error);
      } else if (item.status === "paused" || item.status === "error") {
        await invoke("resume_download", { id: item.id }).catch(console.error);
      }
    }
  };

  const handlePauseSelected = async () => {
    if (!isTauri()) return;
    const targets = downloads.filter(
      (d) => selectedIds.includes(d.id) && d.status === "downloading"
    );
    for (const item of targets) {
      await invoke("pause_download", { id: item.id }).catch(console.error);
    }
  };

  const handleRedownload = async (id: string) => {
    if (!isTauri()) return;
    await invoke("redownload_item", { id }).catch(console.error);
  };

  const handleItemClick = (e: React.MouseEvent, item: DownloadItem) => {
    if (e.shiftKey && lastClickedId) {
      const idxA = filteredDownloads.findIndex((d) => d.id === lastClickedId);
      const idxB = filteredDownloads.findIndex((d) => d.id === item.id);
      if (idxA >= 0 && idxB >= 0) {
        const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        const rangeIds = filteredDownloads.slice(start, end + 1).map((d) => d.id);
        setSelectedIds(rangeIds);
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      setSelectedIds((prev) =>
        prev.includes(item.id) ? prev.filter((id) => id !== item.id) : [...prev, item.id]
      );
      setLastClickedId(item.id);
      return;
    }
    setSelectedIds([item.id]);
    setLastClickedId(item.id);
  };

  const handleItemContextMenu = (e: React.MouseEvent, item: DownloadItem) => {
    e.preventDefault();
    if (!selectedIds.includes(item.id)) {
      setSelectedIds([item.id]);
      setLastClickedId(item.id);
    }
    const menuW = 220;
    const menuH = 220;
    const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
    const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y) });
  };

  const handlePauseAll = async () => {
    if (!isTauri()) return;
    await invoke("pause_all").catch(console.error);
  };

  const filteredDownloads = useMemo(() => {
    return downloads.filter((d) => {
      if (filter === "active" && d.status !== "downloading" && d.status !== "queued") return false;
      if (filter === "completed" && d.status !== "completed") return false;
      if (filter === "paused" && d.status !== "paused") return false;
      if (
        ["programs", "archives", "videos", "music", "images", "documents", "other"].includes(filter) &&
        d.category !== filter
      ) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!d.name.toLowerCase().includes(q) && !d.domain.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [downloads, filter, search]);

  const rowVirtualizer = useVirtualizer({
    count: filteredDownloads.length,
    getScrollElement: () => listScrollRef.current,
    estimateSize: () => 84,
    overscan: 6,
  });

  const rowLabels = useMemo(
    () => ({
      statusFileDeleted: t.statusFileDeleted,
      statusCompleted: t.statusCompleted,
      statusDownloading: t.statusDownloading,
      statusPaused: t.statusPaused,
      statusError: t.statusError,
      redownload: t.redownload,
      openFolder: t.openFolder,
      pause: t.pause,
      resume: t.resume,
    }),
    [t]
  );

  const selectedDownload = useMemo(() => {
    const primaryId = selectedIds[selectedIds.length - 1];
    return downloads.find((d) => d.id === primaryId) ?? filteredDownloads[0] ?? null;
  }, [downloads, selectedIds, filteredDownloads]);

  // Optional Clipboard Watcher (disabled by default — non-intrusive banner only)
  useEffect(() => {
    if (!settings.clipboard_watcher) {
      setClipboardSuggestion(null);
      return;
    }
    const DIRECT_EXT_RE =
      /\.(zip|rar|7z|tar\.gz|tgz|gz|xz|bz2|exe|msi|msix|iso|dmg|appimage|deb|apk|mp4|mkv|webm|avi|mov|mp3|flac|wav|m4a|pdf|epub|bin)(\?.*)?$/i;

    const checkClipboard = async () => {
      if (!document.hasFocus()) return;
      try {
        const raw = isTauri()
          ? await invoke<string | null>("read_clipboard_text")
          : await navigator.clipboard?.readText();
        const text = (raw ?? "").trim();
        if (!text || text.includes("\n") || !/^https?:\/\//i.test(text)) return;
        if (!DIRECT_EXT_RE.test(text)) return;
        if (text === dismissedClipboardRef.current) return;
        if (downloads.some((d) => d.url === text)) return;
        setClipboardSuggestion(text);
      } catch {
        // Ignore clipboard errors
      }
    };

    const onFocus = () => {
      checkClipboard();
    };
    window.addEventListener("focus", onFocus);
    const id = window.setInterval(checkClipboard, 3000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(id);
    };
  }, [settings.clipboard_watcher, downloads]);

  // Global keyboard shortcuts + hotkey recorder + window focus file check
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // 1. Recording a new custom hotkey inside Settings -> Hotkeys
      if (recordingHotkey) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "Escape") {
          setRecordingHotkey(null);
          return;
        }
        const combo = eventToHotkey(e);
        if (combo) {
          const nextHotkeys: HotkeysConfig = { ...hotkeys, [recordingHotkey]: combo };
          updateSettings({ hotkeys: nextHotkeys });
          setRecordingHotkey(null);
        }
        return;
      }

      if (e.key === "Escape") {
        setContextMenu(null);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      const modalOpen =
        showAddModal ||
        showSettingsModal ||
        showCloseModal ||
        Boolean(deleteConfirmIds) ||
        Boolean(duplicatePrompt) ||
        capturedQueue.length > 0;

      if (inInput || modalOpen) return;

      // Check Shift+Delete (remove_and_delete) BEFORE Delete (remove)
      if (matchesHotkey(e, hotkeys.remove_and_delete)) {
        if (selectedIds.length > 0) {
          e.preventDefault();
          setDeleteConfirmIds([...selectedIds]);
        }
        return;
      }
      if (matchesHotkey(e, hotkeys.remove)) {
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleRemoveSelected();
        }
        return;
      }
      if (matchesHotkey(e, hotkeys.select_all)) {
        e.preventDefault();
        setSelectedIds(filteredDownloads.map((d) => d.id));
        return;
      }
      if (matchesHotkey(e, hotkeys.add_url)) {
        e.preventDefault();
        setShowAddModal(true);
        return;
      }
      if (matchesHotkey(e, hotkeys.toggle_pause)) {
        if (selectedIds.length > 0) {
          e.preventDefault();
          const sel = downloads.filter((d) => selectedIds.includes(d.id));
          const anyDownloading = sel.some((d) => d.status === "downloading");
          if (anyDownloading) {
            handlePauseSelected();
          } else {
            handleResumeSelected();
          }
        }
        return;
      }
      if (matchesHotkey(e, hotkeys.pause_all)) {
        e.preventDefault();
        handlePauseAll();
        return;
      }
      if (matchesHotkey(e, hotkeys.resume_all)) {
        e.preventDefault();
        handleResumeAll();
        return;
      }
      if (matchesHotkey(e, hotkeys.open_settings)) {
        e.preventDefault();
        setShowSettingsModal(true);
        return;
      }
      if (matchesHotkey(e, hotkeys.focus_search)) {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
    };
    const onGlobalClick = () => setContextMenu(null);
    const onFocus = () => {
      if (isTauri()) invoke("check_missing_files").catch(() => {});
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("click", onGlobalClick);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("click", onGlobalClick);
      window.removeEventListener("focus", onFocus);
    };
  }, [
    recordingHotkey,
    hotkeys,
    selectedIds,
    downloads,
    filteredDownloads,
    showAddModal,
    showSettingsModal,
    showCloseModal,
    deleteConfirmIds,
    duplicatePrompt,
    capturedQueue.length,
  ]);

  const totalSpeed = useMemo(
    () => downloads.reduce((acc, d) => acc + (d.status === "downloading" ? d.speed : 0), 0),
    [downloads]
  );

  // Track peak & average speed for the Total Speed visualizer
  useEffect(() => {
    if (totalSpeed > peakSpeed) {
      setPeakSpeed(totalSpeed);
    }
    if (totalSpeed > 0) {
      speedSamplesRef.current.sum += totalSpeed;
      speedSamplesRef.current.count += 1;
      setAvgSpeed(speedSamplesRef.current.sum / speedSamplesRef.current.count);
    }
  }, [totalSpeed, peakSpeed]);

  useEffect(() => {
    if (settings.speed_limit_mbps > 0) {
      setLastNonZeroLimit(settings.speed_limit_mbps);
    }
  }, [settings.speed_limit_mbps]);

  const handleToggleSpeedLimit = () => {
    if (settings.speed_limit_mbps > 0) {
      updateSettings({ speed_limit_mbps: 0 });
    } else {
      updateSettings({ speed_limit_mbps: lastNonZeroLimit || 5 });
    }
  };

  const handleOpenFile = (item: DownloadItem) => {
    if (!isTauri()) return;
    if (item.status === "completed" && !item.file_missing) {
      invoke("open_file", { path: item.save_path }).catch(console.error);
    }
  };

  const handleOpenThisPc = () => {
    if (!isTauri()) return;
    invoke("open_this_pc").catch(console.error);
  };

  const handleStartQueueMode = () => {
    if (!isTauri()) return;
    invoke("start_queue_mode").catch(console.error);
  };

  // Pointer-based single & multi-item drag-and-drop reordering (100% reliable in Tauri WebView2!)
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (draggedIdsRef.current.length === 0) return;
      if (!isRowDraggingRef.current && Math.abs(e.clientY - dragStartYRef.current) > 6) {
        isRowDraggingRef.current = true;
        setActiveDragIds([...draggedIdsRef.current]);
        document.body.style.cursor = "grabbing";
      }
    };
    const onUp = () => {
      if (
        draggedIdsRef.current.length > 0 &&
        isRowDraggingRef.current &&
        dragOverId &&
        !draggedIdsRef.current.includes(dragOverId)
      ) {
        const fromIds = [...draggedIdsRef.current];
        const toId = dragOverId;
        if (isTauri()) {
          invoke("reorder_downloads", { fromIds, toId }).catch(console.error);
        }
      }
      draggedIdsRef.current = [];
      isRowDraggingRef.current = false;
      setActiveDragIds([]);
      setDragOverId(null);
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragOverId]);

  const handlePointerDragStart = (id: string, clientY: number) => {
    // If dragging an item that's part of a multi-selection, drag ALL selected items together!
    const group = selectedIds.includes(id) && selectedIds.length > 1 ? [...selectedIds] : [id];
    draggedIdsRef.current = group;
    dragStartYRef.current = clientY;
    isRowDraggingRef.current = false;
  };

  const handlePointerDragEnter = (id: string) => {
    if (draggedIdsRef.current.length === 0 || !isRowDraggingRef.current) return;
    if (draggedIdsRef.current.includes(id)) {
      setDragOverId(null);
    } else {
      setDragOverId(id);
    }
  };

  const handleCaptureConfirm = async (opts: CaptureConfirmOptions, startQueued: boolean) => {
    const queue = [...capturedQueue];
    setCapturedQueue([]);
    if (opts.rememberCategoryFolder && opts.saveDir) {
      const updatedMap = { ...(settings.category_folders ?? {}), [opts.category]: opts.saveDir };
      await updateSettings({ category_folders: updatedMap });
    }
    const conns = settings.auto_connections ? 0 : settings.default_connections;
    for (const item of queue) {
      await startDownloadImmediate(
        item,
        conns,
        undefined,
        startQueued,
        opts.saveDir,
        opts.openWhenDone
      );
    }
  };

  // Poll free disk space for the configured download directory
  useEffect(() => {
    if (!isTauri() || !settings.save_directory) return;
    let active = true;
    const fetchFree = () => {
      invoke<number | null>("get_disk_free_space", { path: settings.save_directory })
        .then((val) => {
          if (active && typeof val === "number") setDiskFreeBytes(val);
        })
        .catch(() => {});
    };
    fetchFree();
    const timer = setInterval(fetchFree, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [settings.save_directory]);

  const counts = useMemo(
    () => ({
      all: downloads.length,
      active: downloads.filter((d) => d.status === "downloading").length,
      completed: downloads.filter((d) => d.status === "completed").length,
      paused: downloads.filter((d) => d.status === "paused").length,
      programs: downloads.filter((d) => d.category === "programs").length,
      archives: downloads.filter((d) => d.category === "archives").length,
      videos: downloads.filter((d) => d.category === "videos").length,
      music: downloads.filter((d) => d.category === "music").length,
      images: downloads.filter((d) => d.category === "images").length,
      documents: downloads.filter((d) => d.category === "documents").length,
      other: downloads.filter((d) => d.category === "other").length,
    }),
    [downloads]
  );

  const getCategoryIcon = (cat: DownloadCategory) => {
    switch (cat) {
      case "programs":
        return <PhCpu size={16} weight="duotone" className="text-sky-500 shrink-0" />;
      case "archives":
        return <PhFileZip size={16} weight="duotone" className="text-amber-500 shrink-0" />;
      case "videos":
        return <PhFilmStrip size={16} weight="duotone" className="text-purple-500 shrink-0" />;
      case "music":
        return <PhMusicNotes size={16} weight="duotone" className="text-pink-500 shrink-0" />;
      case "images":
        return <PhImage size={16} weight="duotone" className="text-cyan-500 shrink-0" />;
      case "documents":
        return <PhFileText size={16} weight="duotone" className="text-emerald-500 shrink-0" />;
      default:
        return <PhFileDashed size={16} weight="duotone" className="text-slate-400 shrink-0" />;
    }
  };

  const winMinimize = () => isTauri() && getCurrentWindow().minimize();
  const winMaximize = () => isTauri() && getCurrentWindow().toggleMaximize();
  const handleRefreshExtStatus = async () => {
    setIsRefreshingExt(true);
    if (isTauri()) {
      const ok = await invoke<boolean>("refresh_extension_status").catch(() => false);
      setExtConnected(ok);
    }
    setTimeout(() => setIsRefreshingExt(false), 350);
  };

  const executeCloseChoice = async (action: "tray" | "quit") => {
    if (rememberCloseChoice) {
      await updateSettings({ close_action: action });
    }
    setShowCloseModal(false);
    setRememberCloseChoice(false);
    if (!isTauri()) return;
    if (action === "tray") {
      await invoke("hide_to_tray").catch(console.error);
    } else {
      await invoke("quit_app").catch(console.error);
    }
  };

  const winClose = () => {
    if (settings.close_action === "tray") {
      if (isTauri()) invoke("hide_to_tray").catch(console.error);
      return;
    }
    if (settings.close_action === "quit") {
      if (isTauri()) invoke("quit_app").catch(console.error);
      return;
    }
    setRememberCloseChoice(false);
    setShowCloseModal(true);
  };

  const cssVars = {
    "--sb-thumb": theme.scrollThumb,
    "--sb-thumb-hover": theme.scrollThumbHover,
  } as React.CSSProperties;

  const currentModeThemes = theme.isDark
    ? Object.values(DARK_THEMES)
    : Object.values(LIGHT_THEMES);

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      onContextMenu={(e) => e.preventDefault()}
      style={{ ...cssVars, backgroundColor: theme.windowBg, color: theme.textPrimary }}
      className="h-screen w-screen flex flex-col overflow-hidden text-[13px]"
    >
      {/* TITLE BAR */}
      <div
        data-tauri-drag-region
        style={{ backgroundColor: theme.titlebarBg, borderColor: theme.border }}
        className="h-10 shrink-0 flex items-center justify-between pl-3.5 pr-1 border-b"
      >
        <div data-tauri-drag-region className="flex items-center gap-2 pointer-events-none">
          <VoltLogo theme={theme} size={22} />
          <span className="font-semibold tracking-tight text-[13.5px]">VoltDM</span>
        </div>

        <div className="flex items-center gap-1">
          {/* Extension status dot with tooltip */}
          <div
            className="relative"
            onMouseEnter={() => setShowExtTooltip(true)}
            onMouseLeave={() => setShowExtTooltip(false)}
          >
            <div
              style={{
                backgroundColor: extConnected
                  ? "rgba(16, 185, 129, 0.14)"
                  : "rgba(239, 68, 68, 0.14)",
                borderColor: extConnected
                  ? "rgba(16, 185, 129, 0.35)"
                  : "rgba(239, 68, 68, 0.35)",
              }}
              className="w-7 h-7 rounded-md border flex items-center justify-center cursor-default mr-1.5"
            >
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  extConnected ? "bg-emerald-500" : "bg-red-500"
                }`}
              />
            </div>

            {showExtTooltip && (
              <div className="absolute right-0 top-7 pt-2 z-50">
                <div
                  style={{
                    backgroundColor: theme.modalBg,
                    borderColor: theme.borderStrong,
                    color: theme.textPrimary,
                  }}
                  className="w-64 p-2.5 rounded-lg border shadow-xl text-xs"
                >
                  <div className="font-semibold flex items-center justify-between gap-2 mb-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          extConnected ? "bg-emerald-500" : "bg-red-500"
                        }`}
                      />
                      {extConnected ? t.extConnectedTitle : t.extDisconnectedTitle}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRefreshExtStatus();
                      }}
                      style={{
                        backgroundColor: theme.btnSecondaryBg,
                        borderColor: theme.border,
                        color: theme.textPrimary,
                      }}
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded border text-[11px] font-medium hover:opacity-90"
                      title={t.refreshStatus}
                    >
                      <RefreshCw size={11} className={isRefreshingExt ? "animate-spin" : ""} />
                      {t.refreshStatus}
                    </button>
                  </div>
                  <p style={{ color: theme.textSecondary }} className="leading-relaxed">
                    {extConnected ? t.extConnectedDesc : t.extDisconnectedDesc}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Windows 11 Caption Controls */}
          <button
            onClick={winMinimize}
            className="w-10 h-8 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10"
            title="Minimize"
          >
            <Minus size={14} />
          </button>
          <button
            onClick={winMaximize}
            className="w-10 h-8 flex items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10"
            title="Maximize"
          >
            <Square size={12} />
          </button>
          <button
            onClick={winClose}
            className="w-10 h-8 flex items-center justify-center rounded hover:bg-red-600 hover:text-white"
            title="Close"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* MAIN BODY */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* LEFT SIDEBAR */}
        <aside
          style={{ backgroundColor: theme.sidebarBg, borderColor: theme.border }}
          className="w-56 shrink-0 border-r flex flex-col justify-between p-2.5"
        >
          <div className="flex flex-col gap-3 overflow-y-auto flux-scroll">
            {/* Search Box above DOWNLOADS */}
            <div className="relative">
              <Search
                size={14}
                style={{ color: theme.textMuted }}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t.searchPlaceholder}
                style={{
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="w-full pl-8 pr-2.5 py-1.5 rounded-md border text-xs outline-none focus:ring-1"
              />
            </div>

            {/* Downloads Filters */}
            <div>
              <div
                style={{ color: theme.textMuted }}
                className="px-2 mb-1 text-[10.5px] font-semibold tracking-wider"
              >
                {t.downloadsHeader}
              </div>
              <div className="flex flex-col gap-0.5">
                {[
                  { id: "all", label: t.all, icon: Download, count: counts.all },
                  { id: "active", label: t.active, icon: Activity, count: counts.active },
                  { id: "completed", label: t.completed, icon: CheckCircle2, count: counts.completed },
                  { id: "paused", label: t.paused, icon: Clock, count: counts.paused },
                ].map((item) => {
                  const Icon = item.icon;
                  const active = filter === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setFilter(item.id)}
                      style={{
                        backgroundColor: active ? theme.accentSoft : "transparent",
                        color: active ? theme.accentText : theme.textPrimary,
                      }}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium"
                    >
                      <span className="flex items-center gap-2">
                        <Icon size={14} />
                        {item.label}
                      </span>
                      <span
                        style={{ color: active ? theme.accentText : theme.textMuted }}
                        className="text-[11px] font-mono"
                      >
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Categories (including Music) */}
            <div>
              <div
                style={{ color: theme.textMuted }}
                className="px-2 mb-1 text-[10.5px] font-semibold tracking-wider"
              >
                {t.categoriesHeader}
              </div>
              <div className="flex flex-col gap-0.5">
                {[
                  { id: "programs", label: t.programs, count: counts.programs },
                  { id: "archives", label: t.archives, count: counts.archives },
                  { id: "videos", label: t.videos, count: counts.videos },
                  { id: "music", label: t.music, count: counts.music },
                  { id: "images", label: isPt ? "Imagens" : "Images", count: counts.images },
                  { id: "documents", label: t.documents, count: counts.documents },
                  { id: "other", label: isPt ? "Outros" : "Other", count: counts.other },
                ].map((cat) => {
                  const active = filter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      onClick={() => setFilter(cat.id)}
                      style={{
                        backgroundColor: active ? theme.accentSoft : "transparent",
                        color: active ? theme.accentText : theme.textPrimary,
                      }}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded-md text-xs font-medium"
                    >
                      <span className="flex items-center gap-2">
                        {getCategoryIcon(cat.id as DownloadCategory)}
                        {cat.label}
                      </span>
                      <span
                        style={{ color: active ? theme.accentText : theme.textMuted }}
                        className="text-[11px] font-mono"
                      >
                        {cat.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Bottom Total Speed Card (60fps smooth Bézier visualizer: Peak + Avg) */}
          <TotalSpeedCard
            title={t.totalSpeed}
            speed={totalSpeed}
            peakSpeed={peakSpeed}
            avgSpeed={avgSpeed}
            peakLabel={isPt ? "Pico" : "Peak"}
            avgLabel={isPt ? "Média" : "Avg"}
            theme={theme}
          />
        </aside>

        {/* RIGHT WORKSPACE */}
        <div
          ref={workspaceRef}
          style={{ backgroundColor: theme.mainBg }}
          className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
        >
          {/* TOOLBAR */}
          <div
            style={{ borderColor: theme.border }}
            className="h-12 shrink-0 px-4 border-b flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setShowAddModal(true)}
                style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                className="h-8 flex items-center gap-1.5 px-3 rounded-md text-xs font-semibold shadow-sm hover:opacity-95 leading-none"
              >
                <Plus size={14} className="shrink-0" />
                <span>{t.addUrl}</span>
              </button>

              {[
                {
                  id: "resume",
                  label: isPt ? "Baixar Todos" : "Download All",
                  onClick: handleResumeAll,
                  icon: <Play size={14} />,
                  active: false,
                  disabled: false,
                },
                {
                  id: "queue",
                  label: isPt ? "Baixar como Fila" : "Download as Queue",
                  onClick: handleStartQueueMode,
                  icon: <PhQueue size={16} weight="duotone" />,
                  active: false,
                  disabled: false,
                },
                {
                  id: "pause",
                  label: t.pauseAll,
                  onClick: handlePauseAll,
                  icon: <Pause size={14} />,
                  active: false,
                  disabled: false,
                },
                {
                  id: "remove",
                  label: selectedIds.length > 1 ? `${t.remove} (${selectedIds.length})` : t.remove,
                  onClick: handleRemoveSelected,
                  icon: <Trash2 size={14} />,
                  active: false,
                  disabled: selectedIds.length === 0,
                },
              ].map((btn) => (
                <div key={btn.id} className="relative group">
                  <button
                    onClick={btn.onClick}
                    disabled={btn.disabled}
                    aria-label={btn.label}
                    style={{
                      backgroundColor: btn.active ? theme.accentSoft : theme.btnSecondaryBg,
                      borderColor: btn.active ? theme.accent : theme.border,
                      color: btn.active ? theme.accentText : theme.textPrimary,
                    }}
                    className="w-8 h-8 rounded-md border flex items-center justify-center disabled:opacity-40 hover:opacity-90"
                  >
                    {btn.icon}
                  </button>
                  <div
                    style={{
                      backgroundColor: theme.modalBg,
                      borderColor: theme.borderStrong,
                      color: theme.textPrimary,
                    }}
                    className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-1/2 -translate-x-1/2 top-9 z-50 px-2 py-1 rounded-md border shadow-lg text-[11px] font-medium whitespace-nowrap"
                  >
                    {btn.label}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative group">
                <button
                  onClick={handleToggleSpeedLimit}
                  aria-label={isPt ? "Alternar limite de velocidade" : "Toggle speed limit"}
                  style={{
                    backgroundColor:
                      settings.speed_limit_mbps > 0 ? theme.accentSoft : theme.btnSecondaryBg,
                    borderColor: settings.speed_limit_mbps > 0 ? theme.accent : theme.border,
                    color: settings.speed_limit_mbps > 0 ? theme.accentText : theme.textPrimary,
                  }}
                  className="w-8 h-8 rounded-md border flex items-center justify-center hover:opacity-90"
                >
                  <PhGauge size={16} weight="duotone" />
                </button>
                <div
                  style={{
                    backgroundColor: theme.modalBg,
                    borderColor: theme.borderStrong,
                    color: theme.textPrimary,
                  }}
                  className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-0 top-9 z-50 px-2 py-1 rounded-md border shadow-lg text-[11px] font-medium whitespace-nowrap"
                >
                  {settings.speed_limit_mbps > 0
                    ? `${isPt ? "Desativar limite" : "Disable limit"} (${settings.speed_limit_mbps} MB/s)`
                    : `${isPt ? "Ativar limite" : "Enable limit"} (${lastNonZeroLimit} MB/s)`}
                </div>
              </div>

              <div className="relative group">
                <button
                  onClick={() => setShowSettingsModal(true)}
                  aria-label={t.settings}
                  style={{
                    backgroundColor: theme.btnSecondaryBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="relative w-8 h-8 rounded-md border flex items-center justify-center hover:opacity-90"
                >
                  <Settings size={15} />
                  {updateInfo?.has_update && (
                    <span
                      style={{ backgroundColor: theme.accent }}
                      className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-black/20"
                    />
                  )}
                </button>
                <div
                  style={{
                    backgroundColor: theme.modalBg,
                    borderColor: theme.borderStrong,
                    color: theme.textPrimary,
                  }}
                  className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-0 top-9 z-50 px-2 py-1 rounded-md border shadow-lg text-[11px] font-medium whitespace-nowrap"
                >
                  {updateInfo?.has_update
                    ? isPt
                      ? `${t.settings} (Atualização v${updateInfo.latest_version})`
                      : `${t.settings} (Update v${updateInfo.latest_version})`
                    : t.settings}
                </div>
              </div>
            </div>
          </div>

          {/* CLIPBOARD WATCHER BANNER (Optional, non-intrusive) */}
          {clipboardSuggestion && (
            <div
              style={{
                backgroundColor: theme.accentSoft,
                borderColor: theme.accent,
                color: theme.textPrimary,
              }}
              className="mx-3 mt-2.5 px-3 py-2 rounded-lg border flex items-center justify-between gap-3 text-xs shrink-0"
            >
              <div className="min-w-0 flex items-center gap-2">
                <Download size={14} style={{ color: theme.accentText }} className="shrink-0" />
                <span className="font-medium shrink-0">
                  {isPt ? "Link copiado:" : "Copied link:"}
                </span>
                <span style={{ color: theme.textSecondary }} className="font-mono text-[11px] truncate">
                  {clipboardSuggestion}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => {
                    const url = clipboardSuggestion;
                    dismissedClipboardRef.current = url;
                    setClipboardSuggestion(null);
                    const conns = settings.auto_connections ? 0 : settings.default_connections;
                    startDownloadImmediate({ url, filename: "" }, conns);
                  }}
                  style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                  className="px-2.5 py-1 rounded text-[11px] font-semibold"
                >
                  {isPt ? "Baixar" : "Download"}
                </button>
                <button
                  onClick={() => {
                    dismissedClipboardRef.current = clipboardSuggestion;
                    setClipboardSuggestion(null);
                  }}
                  style={{
                    backgroundColor: theme.btnSecondaryBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="px-2 py-1 rounded border text-[11px]"
                >
                  {isPt ? "Ignorar" : "Dismiss"}
                </button>
              </div>
            </div>
          )}

          {/* DOWNLOAD LIST (Virtualized) */}
          <div
            ref={listScrollRef}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedIds([]);
              }
            }}
            className="flex-1 min-h-0 overflow-y-auto flux-scroll p-3 flex flex-col"
          >
            {filteredDownloads.length === 0 ? (
              <div
                style={{ color: theme.textMuted }}
                className="flex-1 flex flex-col items-center justify-center gap-2 text-xs"
              >
                <Download size={28} className="opacity-30" />
                <span>{t.noDownloads}</span>
              </div>
            ) : (
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  width: "100%",
                  position: "relative",
                }}
              >
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const item = filteredDownloads[virtualRow.index];
                  return (
                    <div
                      key={item.id}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        transform: `translateY(${virtualRow.start}px)`,
                        paddingBottom: "8px",
                      }}
                    >
                      <DownloadRow
                        item={item}
                        isSelected={selectedIds.includes(item.id)}
                        theme={theme}
                        labels={rowLabels}
                        getCategoryIcon={getCategoryIcon}
                        onClick={handleItemClick}
                        onDoubleClick={handleOpenFile}
                        onContextMenu={handleItemContextMenu}
                        onRedownload={handleRedownload}
                        onOpenFolder={handleOpenFolder}
                        onTogglePause={handleTogglePause}
                        isBeingDragged={activeDragIds.includes(item.id)}
                        isDragTarget={dragOverId === item.id}
                        onPointerDragStart={handlePointerDragStart}
                        onPointerDragEnter={handlePointerDragEnter}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* COMPACT NEUTRAL SPLITTER (draggable even when collapsed, 60fps direct DOM) */}
          <div
            onMouseDown={() => {
              isDraggingRef.current = true;
              setIsDraggingSplitter(true);
              if (inspectorCollapsed) {
                setInspectorCollapsed(false);
              }
              document.body.style.cursor = "row-resize";
            }}
            onDoubleClick={() => {
              if (inspectorCollapsed || inspectorHeight <= 0) {
                setInspectorCollapsed(false);
                setInspectorHeight(250);
              } else {
                setInspectorCollapsed(true);
              }
            }}
            style={{ backgroundColor: theme.splitterBg }}
            className="h-[5px] shrink-0 cursor-row-resize flex items-center justify-center select-none"
          >
            <div
              style={{ backgroundColor: theme.splitterGrip }}
              className="w-8 h-[2px] rounded-full"
            />
          </div>

          {/* BOTTOM INSPECTOR PANEL (60fps drag + smooth collapse/expand) */}
          {selectedDownload && (
            <div
              ref={inspectorRef}
              style={{
                height: inspectorCollapsed || inspectorHeight <= 0 ? "0px" : `${inspectorHeight}px`,
                opacity: inspectorCollapsed || inspectorHeight <= 0 ? 0 : 1,
                backgroundColor: theme.panelBg,
              }}
              className={`shrink-0 flex flex-col overflow-hidden ${
                isDraggingSplitter ? "transition-none" : "transition-[height,opacity] duration-200 ease-out"
              }`}
            >
              {/* Inspector Header */}
              <div
                style={{ borderColor: theme.border }}
                className="h-9 shrink-0 px-3 border-b flex items-center justify-between"
              >
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setInspectorTab("segments")}
                    style={{
                      backgroundColor:
                        inspectorTab === "segments" ? theme.btnSecondaryBg : "transparent",
                      color:
                        inspectorTab === "segments" ? theme.textPrimary : theme.textSecondary,
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium"
                  >
                    <Layers size={13} />
                    {t.segmentsTab} ({selectedDownload.segments.length} {t.blocks})
                  </button>
                  <button
                    onClick={() => setInspectorTab("details")}
                    style={{
                      backgroundColor:
                        inspectorTab === "details" ? theme.btnSecondaryBg : "transparent",
                      color:
                        inspectorTab === "details" ? theme.textPrimary : theme.textSecondary,
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium"
                  >
                    <Info size={13} />
                    {t.detailsTab}
                  </button>
                </div>

                <div style={{ color: theme.textMuted }} className="text-[11px] truncate max-w-xs">
                  {t.inspecting}{" "}
                  <strong style={{ color: theme.textPrimary }}>{selectedDownload.name}</strong>
                </div>
              </div>

              {/* Inspector Content */}
              {inspectorTab === "segments" ? (
                <div className="flex-1 min-h-0 p-3 flex flex-col gap-2.5 overflow-hidden">
                  <div className="shrink-0">
                    <div className="flex items-center justify-between text-[11px] mb-1">
                      <span style={{ color: theme.textMuted }}>
                        {settings.auto_connections
                          ? isPt
                            ? "Segmentação Dinâmica"
                            : "Dynamic Segmentation"
                          : isPt
                          ? `Segmentação (${settings.default_connections} conexões)`
                          : `Segmentation (${settings.default_connections} connections)`}
                      </span>
                      <span style={{ color: theme.textMuted }} className="font-mono">
                        {selectedDownload.segments.filter((s) => s.active).length} {t.activeOf}{" "}
                        {selectedDownload.segments.length} {t.segmentsWord}
                      </span>
                    </div>
                    <div className="flex gap-1 h-2.5">
                      {selectedDownload.segments.map((seg) => {
                        const segLen = Math.max(1, seg.end - seg.start + 1);
                        const segPct = seg.done
                          ? 100
                          : Math.min(100, ((seg.current - seg.start) / segLen) * 100);
                        return (
                          <div
                            key={seg.id}
                            style={{ backgroundColor: theme.trackBg }}
                            className="flex-1 rounded-sm overflow-hidden"
                            title={`#${seg.id}: ${segPct.toFixed(0)}%`}
                          >
                            <div
                              style={{
                                width: `${segPct}%`,
                                backgroundColor: seg.done ? "#10b981" : theme.accent,
                              }}
                              className="h-full"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex-1 min-h-0 grid grid-cols-12 gap-3 overflow-hidden">
                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="col-span-7 rounded-md border flex flex-col min-h-0 overflow-hidden"
                    >
                      <div
                        style={{ borderColor: theme.border, color: theme.textMuted }}
                        className="px-2.5 py-1.5 border-b text-[11px] flex justify-between shrink-0"
                      >
                        <span>{t.parallelConnections}</span>
                        <span>{t.byteRangeSpeed}</span>
                      </div>
                      <div className="flex-1 overflow-y-auto flux-scroll p-1.5 flex flex-col gap-1 font-mono text-[11px]">
                        {selectedDownload.segments.map((seg) => {
                          const segLen = Math.max(1, seg.end - seg.start + 1);
                          const segPct = seg.done
                            ? 100
                            : Math.min(100, ((seg.current - seg.start) / segLen) * 100);
                          return (
                            <div
                              key={seg.id}
                              className="flex items-center justify-between px-1.5 py-0.5 rounded"
                            >
                              <span className="flex items-center gap-1.5">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    seg.done
                                      ? "bg-emerald-500"
                                      : seg.active
                                      ? "bg-sky-500"
                                      : "bg-slate-400"
                                  }`}
                                />
                                Seg #{seg.id}
                              </span>
                              <span style={{ color: theme.textMuted }}>
                                {formatBytes(seg.start)}–{formatBytes(seg.end)}
                              </span>
                              <span>
                                {seg.done ? "100%" : `${segPct.toFixed(0)}% (${formatSpeed(seg.speed)})`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div
                      style={{ backgroundColor: theme.logBg, borderColor: theme.border }}
                      className="col-span-5 rounded-md border flex flex-col min-h-0 overflow-hidden"
                    >
                      <div
                        style={{ borderColor: theme.border, color: theme.textMuted }}
                        className="px-2.5 py-1.5 border-b text-[10.5px] font-semibold tracking-wider shrink-0"
                      >
                        {t.rustEngineLog}
                      </div>
                      <div className="flex-1 overflow-y-auto flux-scroll p-2 font-mono text-[11px] flex flex-col gap-1">
                        {selectedDownload.logs.map((l, idx) => (
                          <div key={idx} className="leading-snug">
                            <span style={{ color: theme.accentText }}>[{l.time}]</span>{" "}
                            <span style={{ color: theme.textSecondary }}>{l.msg}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto flux-scroll p-3 flex flex-col gap-2.5 text-xs">
                  {/* Compact Metadata Summary Strip */}
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { label: isPt ? "Domínio" : "Domain", value: selectedDownload.domain },
                      {
                        label: isPt ? "Tamanho" : "Size",
                        value:
                          selectedDownload.total_size > 0
                            ? `${formatBytes(selectedDownload.downloaded)} / ${formatBytes(selectedDownload.total_size)}`
                            : formatBytes(selectedDownload.downloaded),
                      },
                      {
                        label: t.rangeSupport,
                        value: selectedDownload.supports_range ? "HTTP Range" : "Single Stream",
                      },
                      { label: t.etagLabel, value: selectedDownload.etag ?? "N/A" },
                    ].map((meta) => (
                      <div
                        key={meta.label}
                        style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                        className="px-2.5 py-1.5 rounded-md border min-w-0"
                      >
                        <div style={{ color: theme.textMuted }} className="text-[10px] uppercase tracking-wider">
                          {meta.label}
                        </div>
                        <div className="font-mono text-[11px] font-medium truncate mt-0.5">
                          {meta.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* URL & Save Path Cards with 1-click Copy */}
                  <div className="grid grid-cols-2 gap-2">
                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="p-2.5 rounded-md border flex flex-col gap-1 min-w-0"
                    >
                      <div className="flex items-center justify-between">
                        <span style={{ color: theme.textMuted }} className="text-[10.5px] font-medium">
                          {t.urlLabel}
                        </span>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(selectedDownload.url);
                            setCopiedField("url");
                            setTimeout(() => setCopiedField(null), 1400);
                          }}
                          style={{ color: theme.accentText }}
                          className="flex items-center gap-1 text-[10.5px] font-medium hover:opacity-80"
                        >
                          {copiedField === "url" ? <PhCheck size={12} /> : <PhCopy size={12} />}
                          {copiedField === "url" ? (isPt ? "Copiado" : "Copied") : (isPt ? "Copiar" : "Copy")}
                        </button>
                      </div>
                      <div className="font-mono text-[11px] break-all select-text">
                        {selectedDownload.url}
                      </div>
                    </div>

                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="p-2.5 rounded-md border flex flex-col gap-1 min-w-0"
                    >
                      <div className="flex items-center justify-between">
                        <span style={{ color: theme.textMuted }} className="text-[10.5px] font-medium">
                          {t.savePathLabel}
                        </span>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(selectedDownload.save_path);
                            setCopiedField("path");
                            setTimeout(() => setCopiedField(null), 1400);
                          }}
                          style={{ color: theme.accentText }}
                          className="flex items-center gap-1 text-[10.5px] font-medium hover:opacity-80"
                        >
                          {copiedField === "path" ? <PhCheck size={12} /> : <PhCopy size={12} />}
                          {copiedField === "path" ? (isPt ? "Copiado" : "Copied") : (isPt ? "Copiar" : "Copy")}
                        </button>
                      </div>
                      <div className="font-mono text-[11px] break-all select-text">
                        {selectedDownload.save_path}
                      </div>
                    </div>
                  </div>

                  {selectedDownload.status === "completed" && !selectedDownload.file_missing && (
                    <ChecksumVerifier filePath={selectedDownload.save_path} theme={theme} />
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM STATUS BAR */}
      <footer
        style={{
          backgroundColor: theme.sidebarBg,
          borderColor: theme.border,
          color: theme.textMuted,
        }}
        className="h-7 shrink-0 px-3 border-t flex items-center justify-between text-[11px] leading-none select-none relative"
      >
        <div className="flex items-center gap-3.5">
          <span className="inline-flex items-baseline gap-1 leading-none">
            <span>{isPt ? "Ativos:" : "Active:"}</span>
            <strong style={{ color: theme.textPrimary }} className="font-semibold tabular-nums">
              {counts.active}
            </strong>
          </span>
          <span className="inline-flex items-baseline gap-1 leading-none">
            <span>{isPt ? "Concluídos:" : "Completed:"}</span>
            <strong style={{ color: theme.textPrimary }} className="font-semibold tabular-nums">
              {counts.completed}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2.5 font-mono">
          {/* Clickable Speed Limit with Upward Dropdown Popover */}
          <div className="relative flex items-center group">
            <button
              onClick={() => setShowLimitMenu((v) => !v)}
              aria-label={isPt ? "Alterar limite de velocidade" : "Change speed limit"}
              className="inline-flex items-center gap-1 leading-none hover:opacity-85 cursor-pointer"
            >
              <PhGauge size={14} weight="duotone" style={{ color: theme.accent }} className="shrink-0" />
              <strong style={{ color: theme.textPrimary }} className="font-medium">
                {settings.speed_limit_mbps > 0
                  ? `${settings.speed_limit_mbps} MB/s`
                  : isPt
                  ? "Sem limite"
                  : "Unlimited"}
              </strong>
            </button>
            {!showLimitMenu && (
              <div
                style={{
                  backgroundColor: theme.modalBg,
                  borderColor: theme.borderStrong,
                  color: theme.textPrimary,
                }}
                className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-0 bottom-7 z-50 px-2 py-1 rounded-md border shadow-lg font-sans text-[11px] font-medium whitespace-nowrap"
              >
                {isPt ? "Alterar limite de velocidade" : "Change speed limit"}
              </div>
            )}

            {showLimitMenu && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setShowLimitMenu(false)}
                />
                <div
                  style={{
                    backgroundColor: theme.modalBg,
                    borderColor: theme.borderStrong,
                    color: theme.textPrimary,
                  }}
                  className="absolute bottom-7 right-0 z-50 w-56 rounded-lg border shadow-2xl p-1.5 flex flex-col gap-0.5 font-sans text-xs"
                >
                  {[
                    { val: 0, label: isPt ? "Sem limite" : "Unlimited" },
                    { val: 10, label: "10.0 MB/s" },
                    { val: 5, label: "5.0 MB/s" },
                    { val: 2, label: "2.0 MB/s" },
                    { val: 1, label: "1.0 MB/s" },
                  ].map((opt) => {
                    const active = settings.speed_limit_mbps === opt.val;
                    return (
                      <button
                        key={opt.val}
                        onClick={() => {
                          updateSettings({ speed_limit_mbps: opt.val });
                          setShowLimitMenu(false);
                        }}
                        style={{
                          backgroundColor: active ? theme.accent : "transparent",
                          color: active ? theme.accentFg ?? "#ffffff" : theme.textPrimary,
                        }}
                        className="w-full px-2.5 py-1.5 rounded-md text-left flex items-center gap-2 hover:opacity-90 font-medium"
                      >
                        <span className="w-3.5 inline-flex justify-center">
                          {active && <PhCheck size={12} weight="bold" />}
                        </span>
                        <span className="font-mono">{opt.label}</span>
                      </button>
                    );
                  })}
                  <div
                    style={{ backgroundColor: theme.border }}
                    className="h-px my-1"
                  />
                  <button
                    onClick={() => {
                      setShowLimitMenu(false);
                      setSettingsTab("speed");
                      setShowSettingsModal(true);
                    }}
                    style={{ color: theme.textSecondary }}
                    className="w-full px-2.5 py-1.5 rounded-md text-left flex items-center gap-2 hover:opacity-85"
                  >
                    <Sliders size={12} />
                    <span>
                      {isPt
                        ? "Configurações do limite de velocidade..."
                        : "Speed limit settings..."}
                    </span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Clickable Disk Space -> opens This PC in Windows Explorer */}
          <div className="relative flex items-center group">
            <button
              onClick={handleOpenThisPc}
              aria-label={isPt ? "Abrir Este Computador" : "Open This PC"}
              className="inline-flex items-center gap-1 leading-none hover:opacity-85 cursor-pointer"
            >
              <PhHardDrive size={14} weight="duotone" style={{ color: theme.accent }} className="shrink-0" />
              <strong style={{ color: theme.textPrimary }} className="font-medium">
                {diskFreeBytes !== null ? formatBytes(diskFreeBytes) : "..."}
              </strong>
            </button>
            <div
              style={{
                backgroundColor: theme.modalBg,
                borderColor: theme.borderStrong,
                color: theme.textPrimary,
              }}
              className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-0 bottom-7 z-50 px-2 py-1 rounded-md border shadow-lg font-sans text-[11px] font-medium whitespace-nowrap"
            >
              {isPt
                ? `Abrir Este Computador (${settings.save_directory})`
                : `Open This PC (${settings.save_directory})`}
            </div>
          </div>

          <div className="relative flex items-center group">
            <button
              onClick={() => {
                if (inspectorHeight <= 0) {
                  setInspectorHeight(240);
                  setInspectorCollapsed(false);
                } else {
                  setInspectorCollapsed((c) => !c);
                }
              }}
              aria-label={
                inspectorCollapsed
                  ? isPt
                    ? "Mostrar painel inferior"
                    : "Show bottom panel"
                  : isPt
                  ? "Esconder painel inferior"
                  : "Hide bottom panel"
              }
              style={{ color: theme.textSecondary }}
              className="w-5 h-5 rounded flex items-center justify-center hover:opacity-80"
            >
              <PhCaretDown
                size={14}
                weight="bold"
                className={`transition-transform duration-200 ${
                  inspectorCollapsed ? "rotate-180" : "rotate-0"
                }`}
              />
            </button>
            <div
              style={{
                backgroundColor: theme.modalBg,
                borderColor: theme.borderStrong,
                color: theme.textPrimary,
              }}
              className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-0 bottom-7 z-50 px-2 py-1 rounded-md border shadow-lg font-sans text-[11px] font-medium whitespace-nowrap"
            >
              {inspectorCollapsed
                ? isPt
                  ? "Mostrar painel inferior"
                  : "Show bottom panel"
                : isPt
                ? "Esconder painel inferior"
                : "Hide bottom panel"}
            </div>
          </div>
        </div>
      </footer>

      {/* ADD URL MODAL (Single & Batch URLs) */}
      {showAddModal && (() => {
        const detectedUrls = Array.from(
          new Set(
            newUrl
              .split(/\r?\n/)
              .map((u) => u.trim())
              .filter((u) => !u.startsWith("#") && /^https?:\/\//i.test(u))
          )
        );
        const targetDir = addSaveDir || settings.save_directory;

        const submitManual = async (startQueued: boolean) => {
          if (detectedUrls.length === 0) return;
          const conns = settings.auto_connections ? 0 : newConnections;
          const authHeader =
            addAuthUser.trim().length > 0
              ? `Basic ${btoa(`${addAuthUser.trim()}:${addAuthPass}`)}`
              : null;
          setNewUrl("");
          setAddSaveDir("");
          setAddAuthUser("");
          setAddAuthPass("");
          setAddAuthOpen(false);
          setShowAddModal(false);
          for (const u of detectedUrls) {
            await startDownloadImmediate(
              { url: u, filename: "" },
              conns,
              undefined,
              startQueued,
              targetDir,
              false,
              authHeader
            );
          }
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
            <div
              style={{
                backgroundColor: theme.modalBg,
                borderColor: theme.borderStrong,
                color: theme.textPrimary,
              }}
              className="w-[520px] max-w-full rounded-xl border shadow-2xl overflow-hidden flex flex-col"
            >
              {/* Header */}
              <div
                style={{ backgroundColor: theme.panelBg, borderColor: theme.border }}
                className="px-4 py-3 border-b flex items-center justify-between"
              >
                <div className="flex items-center gap-2">
                  <Zap size={16} style={{ color: theme.accent }} />
                  <span className="font-semibold text-sm">{t.addModalTitle}</span>
                  {detectedUrls.length > 0 && (
                    <span
                      style={{ backgroundColor: theme.accentSoft, color: theme.accentText }}
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold"
                    >
                      {detectedUrls.length} URL{detectedUrls.length > 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  style={{ color: theme.textMuted }}
                  className="p-1 rounded hover:opacity-80"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 flex flex-col gap-3 text-xs">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label style={{ color: theme.textMuted }} className="text-[11px] font-medium">
                      {t.urlsInputLabel}
                    </label>
                    <div className="flex items-center gap-3">
                      <input
                        ref={batchFileInputRef}
                        type="file"
                        accept=".txt,text/plain"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const text = await file.text().catch(() => "");
                          if (text.trim()) {
                            setNewUrl((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
                          }
                          e.target.value = "";
                        }}
                      />
                      <button
                        onClick={() => batchFileInputRef.current?.click()}
                        style={{ color: theme.accentText }}
                        className="text-[11px] font-medium hover:underline"
                      >
                        {isPt ? "Importar .txt" : "Import .txt"}
                      </button>
                      <button
                        onClick={async () => {
                          const text = isTauri()
                            ? (await invoke<string | null>("read_clipboard_text").catch(() => null)) ?? ""
                            : (await navigator.clipboard?.readText().catch(() => "")) ?? "";
                          if (text) setNewUrl((prev) => (prev ? `${prev}\n${text}` : text));
                        }}
                        style={{ color: theme.accentText }}
                        className="text-[11px] font-medium hover:underline"
                      >
                        {isPt ? "Colar da área de transferência" : "Paste from clipboard"}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={Math.min(7, Math.max(3, detectedUrls.length + 1))}
                    value={newUrl}
                    onChange={(e) => setNewUrl(e.target.value)}
                    placeholder={"https://example.com/file1.zip\nhttps://example.com/file2.iso"}
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    }}
                    className="w-full px-3 py-2 rounded-md border text-[11.5px] font-mono outline-none resize-none flux-scroll"
                    autoFocus
                  />
                </div>

                {/* Save To */}
                <div>
                  <label style={{ color: theme.textMuted }} className="block text-[11px] font-medium mb-1">
                    {isPt ? "Salvar em" : "Save to"}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={targetDir}
                      onChange={(e) => setAddSaveDir(e.target.value)}
                      style={{
                        backgroundColor: theme.inputBg,
                        borderColor: theme.border,
                        color: theme.textPrimary,
                      }}
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-md border font-mono text-[11px] outline-none"
                    />
                    <button
                      onClick={async () => {
                        if (!isTauri()) return;
                        const picked = await invoke<string | null>("pick_download_folder").catch(() => null);
                        if (picked) setAddSaveDir(picked);
                      }}
                      style={{
                        backgroundColor: theme.btnSecondaryBg,
                        borderColor: theme.border,
                        color: theme.textPrimary,
                      }}
                      className="h-8 px-2.5 rounded-md border inline-flex items-center gap-1.5 text-[11.5px] font-medium shrink-0 leading-none"
                    >
                      <FolderOpen size={14} />
                      <span>{t.browseFolder}</span>
                    </button>
                  </div>
                </div>

                {/* Connections */}
                <div
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                  className="px-3 py-2 rounded-md border flex items-center justify-between gap-3"
                >
                  <span style={{ color: theme.textSecondary }} className="text-[11.5px] font-medium shrink-0">
                    {t.connectionsLabel}
                  </span>
                  {settings.auto_connections ? (
                    <span
                      style={{ backgroundColor: theme.accentSoft, color: theme.accentText }}
                      className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold"
                    >
                      Auto (AIMD)
                    </span>
                  ) : (
                    <div className="flex items-center gap-2.5 flex-1 max-w-[220px]">
                      <input
                        type="range"
                        min={1}
                        max={32}
                        value={newConnections}
                        onChange={(e) => setNewConnections(Number(e.target.value))}
                        className="flex-1"
                      />
                      <strong className="font-mono text-xs w-6 text-right">{newConnections}</strong>
                    </div>
                  )}
                </div>

                {/* Optional HTTP Basic Auth */}
                <div>
                  <button
                    type="button"
                    onClick={() => setAddAuthOpen((v) => !v)}
                    style={{ color: theme.textMuted }}
                    className="text-[11px] font-medium hover:underline"
                  >
                    {addAuthOpen
                      ? isPt
                        ? "− Ocultar autenticação HTTP"
                        : "− Hide HTTP authentication"
                      : isPt
                        ? "+ Autenticação HTTP (opcional)"
                        : "+ HTTP Basic Auth (optional)"}
                  </button>
                  {addAuthOpen && (
                    <div className="grid grid-cols-2 gap-2 mt-1.5">
                      <input
                        type="text"
                        value={addAuthUser}
                        onChange={(e) => setAddAuthUser(e.target.value)}
                        placeholder={isPt ? "Usuário" : "Username"}
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="h-8 px-2.5 rounded-md border text-xs outline-none"
                      />
                      <input
                        type="password"
                        value={addAuthPass}
                        onChange={(e) => setAddAuthPass(e.target.value)}
                        placeholder={isPt ? "Senha" : "Password"}
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="h-8 px-2.5 rounded-md border text-xs outline-none"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Footer */}
              <div
                style={{ borderColor: theme.border, backgroundColor: theme.panelBg }}
                className="px-4 py-3 border-t flex items-center justify-between gap-2"
              >
                <button
                  onClick={() => submitManual(true)}
                  disabled={detectedUrls.length === 0}
                  style={{
                    backgroundColor: theme.btnSecondaryBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="h-8 px-3 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 leading-none disabled:opacity-40"
                >
                  <Clock size={14} />
                  <span>{isPt ? "Adicionar à fila" : "Add to Queue"}</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowAddModal(false)}
                    style={{
                      backgroundColor: theme.btnSecondaryBg,
                      borderColor: theme.border,
                      color: theme.textSecondary,
                    }}
                    className="h-8 px-3 rounded-md border text-xs font-medium inline-flex items-center leading-none"
                  >
                    {t.cancel}
                  </button>
                  <button
                    onClick={() => submitManual(false)}
                    disabled={detectedUrls.length === 0}
                    style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                    className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 leading-none shadow-sm disabled:opacity-40"
                  >
                    <Zap size={14} />
                    <span>{t.startDownload}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SETTINGS MODAL (Fixed 680x480px) */}
      {showSettingsModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div
            style={{ backgroundColor: theme.modalBg, borderColor: theme.borderStrong }}
            className="w-[680px] h-[480px] rounded-xl border shadow-2xl flex flex-col overflow-hidden"
          >
            <div
              style={{ borderColor: theme.border }}
              className="h-12 shrink-0 px-4 border-b flex items-center justify-between"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Settings size={16} style={{ color: theme.accentText }} />
                {t.settingsTitle}
              </div>
              <button onClick={() => setShowSettingsModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 flex min-h-0 overflow-hidden">
              {/* Fixed Sidebar (200px) - Order: Engine, Browser, Download Folder, Themes, Language */}
              <div
                style={{ backgroundColor: theme.modalSidebarBg, borderColor: theme.border }}
                className="w-[200px] shrink-0 border-r p-2.5 flex flex-col gap-1"
              >
                {[
                  { id: "engine", label: t.tabEngine, icon: Sliders },
                  { id: "speed", label: isPt ? "Limite de Velocidade" : "Speed Limit", icon: Activity },
                  { id: "network", label: isPt ? "Rede & Automação" : "Network & Auto", icon: Clock },
                  { id: "browser", label: t.tabBrowser, icon: Puzzle },
                  { id: "folder", label: isPt ? "Pastas" : "Folders", icon: Folder },
                  { id: "hotkeys", label: t.tabHotkeys, icon: Keyboard },
                  { id: "themes", label: t.tabThemes, icon: Palette },
                  { id: "language", label: t.tabLanguage, icon: Globe },
                  { id: "info", label: "Info", icon: Info },
                ].map((tab) => {
                  const Icon = tab.icon;
                  const active = settingsTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setSettingsTab(tab.id as any)}
                      style={{
                        backgroundColor: active ? theme.accentSoft : "transparent",
                        color: active ? theme.accentText : theme.textSecondary,
                      }}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-md text-xs font-medium whitespace-nowrap text-left"
                    >
                      <Icon size={15} className="shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Right Content */}
              <div className="flex-1 overflow-y-auto flux-scroll p-5">
                {settingsTab === "engine" && (
                  <div className="flex flex-col gap-4">
                    <div>
                      <h3 className="font-semibold text-sm">{t.engineTitle}</h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {t.engineDesc}
                      </p>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span>{t.defaultConnections}</span>
                        <div className="flex items-center gap-3">
                          <label className="flex items-center gap-1.5 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={Boolean(settings.auto_connections)}
                              onChange={(e) =>
                                updateSettings({ auto_connections: e.target.checked })
                              }
                            />
                            <span className="font-medium">{t.autoLabel}</span>
                          </label>
                          <strong className="font-mono w-9 text-right">
                            {settings.auto_connections ? t.autoLabel : settings.default_connections}
                          </strong>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={32}
                        disabled={Boolean(settings.auto_connections)}
                        value={settings.default_connections}
                        onChange={(e) =>
                          updateSettings({ default_connections: Number(e.target.value) })
                        }
                        className={`w-full ${settings.auto_connections ? "opacity-40 cursor-not-allowed" : ""}`}
                      />
                      {settings.auto_connections && (
                        <div style={{ color: theme.textMuted }} className="text-[11px] mt-1">
                          {t.autoConnHint}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs mb-1">
                        {isPt
                          ? "Downloads Simultâneos Máximos (0 = Ilimitado)"
                          : "Max Concurrent Downloads (0 = Unlimited)"}
                      </label>
                      <select
                        value={settings.max_concurrent_downloads ?? 3}
                        onChange={(e) =>
                          updateSettings({ max_concurrent_downloads: Number(e.target.value) })
                        }
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full px-3 py-1.5 rounded-md border text-xs outline-none"
                      >
                        <option value={1}>{isPt ? "1 (Fila Sequencial)" : "1 (Sequential Queue)"}</option>
                        <option value={2}>2</option>
                        <option value={3}>{isPt ? "3 (Recomendado)" : "3 (Recommended)"}</option>
                        <option value={5}>5</option>
                        <option value={8}>8</option>
                        <option value={0}>{isPt ? "Ilimitado" : "Unlimited"}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs mb-1">
                        {isPt ? "Ao Concluir Todos os Downloads" : "When All Downloads Complete"}
                      </label>
                      <select
                        value={settings.on_queue_complete ?? "none"}
                        onChange={(e) =>
                          updateSettings({
                            on_queue_complete: e.target.value as "none" | "close" | "sleep" | "shutdown",
                          })
                        }
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full px-3 py-1.5 rounded-md border text-xs outline-none"
                      >
                        <option value="none">{isPt ? "Não fazer nada" : "Do nothing"}</option>
                        <option value="close">{isPt ? "Fechar o VoltDM" : "Close VoltDM"}</option>
                        <option value="sleep">{isPt ? "Suspender o Windows" : "Sleep Windows"}</option>
                        <option value="shutdown">{isPt ? "Desligar o Windows (30s)" : "Shutdown Windows (30s)"}</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs mb-1">{t.speedLimit}</label>
                      <input
                        type="number"
                        min={0}
                        value={settings.speed_limit_mbps}
                        onChange={(e) =>
                          updateSettings({ speed_limit_mbps: Number(e.target.value) })
                        }
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full px-3 py-1.5 rounded-md border text-xs outline-none"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.dynamic_segmentation}
                        onChange={(e) =>
                          updateSettings({ dynamic_segmentation: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">{t.dynamicSegTitle}</div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {t.dynamicSegDesc}
                        </div>
                      </div>
                    </label>

                    <div>
                      <label className="block text-xs mb-1">{t.closeBehaviorLabel}</label>
                      <select
                        value={settings.close_action ?? "ask"}
                        onChange={(e) =>
                          updateSettings({
                            close_action: e.target.value as "ask" | "tray" | "quit",
                          })
                        }
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full px-3 py-1.5 rounded-md border text-xs outline-none"
                      >
                        <option value="ask">{t.closeAsk}</option>
                        <option value="tray">{t.closeTray}</option>
                        <option value="quit">{t.closeQuit}</option>
                      </select>
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(settings.start_with_windows)}
                        onChange={(e) =>
                          updateSettings({ start_with_windows: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">{t.startWithWindowsTitle}</div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {t.startWithWindowsDesc}
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.notify_on_complete ?? true}
                        onChange={(e) =>
                          updateSettings({ notify_on_complete: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">
                          {isPt ? "Notificação do Windows ao concluir" : "Windows notification on completion"}
                        </div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {isPt
                            ? "Exibe uma notificação nativa do Windows 11 quando um download termina."
                            : "Shows a native Windows 11 toast notification when a download finishes."}
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2.5 pl-6 ${
                        (settings.notify_on_complete ?? true)
                          ? "cursor-pointer"
                          : "opacity-50 pointer-events-none"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(settings.sound_on_complete)}
                        disabled={!(settings.notify_on_complete ?? true)}
                        onChange={(e) =>
                          updateSettings({ sound_on_complete: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">
                          {isPt ? "Tocar som na notificação" : "Play notification sound"}
                        </div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {isPt
                            ? "Desativado por padrão (notificações silenciosas)."
                            : "Disabled by default (silent notifications)."}
                        </div>
                      </div>
                    </label>
                  </div>
                )}

                {settingsTab === "network" && (
                  <NetworkAutomationTab
                    settings={settings}
                    theme={theme}
                    isPt={isPt}
                    onUpdate={updateSettings}
                  />
                )}

                {settingsTab === "browser" && (
                  <div className="flex flex-col gap-4">
                    <div>
                      <h3 className="font-semibold text-sm">{t.browserTitle}</h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {t.browserDesc}
                      </p>
                    </div>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.auto_capture_browser}
                        onChange={(e) =>
                          updateSettings({ auto_capture_browser: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">{t.autoCaptureTitle}</div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {t.autoCaptureDesc}
                        </div>
                      </div>
                    </label>

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.enable_video_downloads ?? true}
                        onChange={(e) =>
                          updateSettings({ enable_video_downloads: e.target.checked })
                        }
                        className="mt-0.5"
                      />
                      <div>
                        <div className="text-xs font-medium">
                          {isPt
                            ? "Ativar Downloads de Vídeo e MP3 (yt-dlp)"
                            : "Enable Video & MP3 Downloads (yt-dlp)"}
                        </div>
                        <div style={{ color: theme.textMuted }} className="text-[11px]">
                          {isPt
                            ? "Opcional. Desative para ignorar capturas do botão flutuante de vídeo e nunca baixar yt-dlp/ffmpeg."
                            : "Optional. Disable to ignore floating video capture requests and never download yt-dlp/ffmpeg."}
                        </div>
                      </div>
                    </label>

                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="p-3 rounded-lg border text-xs"
                    >
                      <div className="font-medium mb-1">{t.monitoredExtLabel}</div>
                      <p style={{ color: theme.textSecondary }} className="text-[11px] leading-relaxed">
                        {t.monitoredExtHint}
                      </p>
                    </div>
                  </div>
                )}

                {settingsTab === "speed" && (
                  <div className="flex flex-col gap-4">
                    <div>
                      <h3 className="font-semibold text-sm">
                        {isPt ? "Limite de Velocidade" : "Speed Limit"}
                      </h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {isPt
                          ? "Controle a largura de banda máxima usada pelo VoltDM (0 = sem limite)."
                          : "Control the maximum bandwidth used by VoltDM (0 = unlimited)."}
                      </p>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { val: 0, label: isPt ? "Sem limite" : "Unlimited" },
                        { val: 1, label: "1.0 MB/s" },
                        { val: 2, label: "2.0 MB/s" },
                        { val: 5, label: "5.0 MB/s" },
                        { val: 10, label: "10.0 MB/s" },
                        { val: 25, label: "25.0 MB/s" },
                      ].map((p) => {
                        const active = settings.speed_limit_mbps === p.val;
                        return (
                          <button
                            key={p.val}
                            onClick={() => updateSettings({ speed_limit_mbps: p.val })}
                            style={{
                              backgroundColor: active ? theme.accentSoft : theme.cardBg,
                              borderColor: active ? theme.accent : theme.border,
                              color: active ? theme.accentText : theme.textPrimary,
                            }}
                            className="px-3 py-2 rounded-md border text-xs font-mono font-medium hover:opacity-90"
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>

                    <div>
                      <label className="block text-xs mb-1.5">
                        {isPt ? "Limite personalizado (MB/s)" : "Custom speed limit (MB/s)"}
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={settings.speed_limit_mbps}
                        onChange={(e) =>
                          updateSettings({ speed_limit_mbps: Math.max(0, Number(e.target.value)) })
                        }
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full px-3 py-1.5 rounded-md border text-xs font-mono outline-none"
                      />
                    </div>
                  </div>
                )}

                {settingsTab === "folder" && (
                  <div className="flex flex-col gap-4">
                    <div>
                      <h3 className="font-semibold text-sm">{isPt ? "Pastas" : "Folders"}</h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {t.folderDesc}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs mb-1.5">{t.saveDirectory}</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={settings.save_directory}
                          onChange={(e) => updateSettings({ save_directory: e.target.value })}
                          style={{
                            backgroundColor: theme.inputBg,
                            borderColor: theme.border,
                            color: theme.textPrimary,
                          }}
                          className="flex-1 px-3 py-1.5 rounded-md border text-xs font-mono outline-none"
                        />
                        <button
                          onClick={handlePickDownloadFolder}
                          style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                          className="px-3 py-1.5 rounded-md text-xs font-semibold shrink-0"
                        >
                          {t.browseFolder}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        onClick={() => {
                          const allSame: Record<string, string> = {};
                          ["programs", "archives", "videos", "music", "images", "documents", "other"].forEach(
                            (k) => {
                              allSame[k] = settings.save_directory;
                            }
                          );
                          updateSettings({ category_folders: allSame });
                        }}
                        style={{
                          backgroundColor: theme.accentSoft,
                          borderColor: theme.accent,
                          color: theme.accentText,
                        }}
                        className="px-3 py-1.5 rounded-md border text-xs font-medium"
                      >
                        {isPt ? "Aplicar padrão a todas as categorias" : "Apply default to all categories"}
                      </button>
                      <button
                        onClick={handleResetDefaultFolder}
                        style={{
                          backgroundColor: theme.btnSecondaryBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs"
                      >
                        <RotateCcw size={13} />
                        {t.resetDefaultFolder}
                      </button>
                      <button
                        onClick={() => handleOpenDirectory(settings.save_directory)}
                        style={{
                          backgroundColor: theme.btnSecondaryBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs"
                      >
                        <FolderOpen size={13} />
                        {t.openCurrentFolder}
                      </button>
                    </div>

                    <div className="flex flex-col gap-2 pt-1">
                      <div style={{ color: theme.textMuted }} className="text-[11px] font-semibold uppercase tracking-wider">
                        {isPt ? "Pastas por Categoria" : "Folders by Category"}
                      </div>
                      {(
                        [
                          { id: "programs", label: t.programs },
                          { id: "archives", label: t.archives },
                          { id: "videos", label: t.videos },
                          { id: "music", label: t.music },
                          { id: "images", label: isPt ? "Imagens" : "Images" },
                          { id: "documents", label: t.documents },
                          { id: "other", label: isPt ? "Outros" : "Other" },
                        ] as const
                      ).map((cat) => {
                        const val = settings.category_folders?.[cat.id] || settings.save_directory;
                        return (
                          <div key={cat.id} className="flex items-center gap-2">
                            <span className="w-24 text-xs flex items-center gap-1.5 shrink-0">
                              {getCategoryIcon(cat.id)}
                              <span className="truncate">{cat.label}</span>
                            </span>
                            <input
                              type="text"
                              value={val}
                              onChange={(e) =>
                                updateSettings({
                                  category_folders: {
                                    ...(settings.category_folders ?? {}),
                                    [cat.id]: e.target.value,
                                  },
                                })
                              }
                              style={{
                                backgroundColor: theme.inputBg,
                                borderColor: theme.border,
                                color: theme.textPrimary,
                              }}
                              className="flex-1 min-w-0 px-2.5 py-1 rounded-md border text-[11px] font-mono outline-none"
                            />
                            <button
                              onClick={async () => {
                                if (!isTauri()) return;
                                const picked = await invoke<string | null>("pick_download_folder").catch(() => null);
                                if (picked) {
                                  updateSettings({
                                    category_folders: {
                                      ...(settings.category_folders ?? {}),
                                      [cat.id]: picked,
                                    },
                                  });
                                }
                              }}
                              style={{
                                backgroundColor: theme.btnSecondaryBg,
                                borderColor: theme.border,
                                color: theme.textPrimary,
                              }}
                              className="px-2 py-1 rounded-md border text-[11px] shrink-0"
                            >
                              ...
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {settingsTab === "hotkeys" && (
                  <div className="flex flex-col gap-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-sm">{t.hotkeysTitle}</h3>
                        <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                          {t.hotkeysDesc}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          setRecordingHotkey(null);
                          updateSettings({ hotkeys: { ...DEFAULT_HOTKEYS } });
                        }}
                        style={{
                          backgroundColor: theme.btnSecondaryBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] shrink-0"
                      >
                        <RotateCcw size={12} />
                        {t.hotkeysReset}
                      </button>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      {(
                        [
                          { key: "remove", label: t.hkRemove },
                          { key: "remove_and_delete", label: t.hkRemoveAndDelete },
                          { key: "select_all", label: t.hkSelectAll },
                          { key: "add_url", label: t.hkAddUrl },
                          { key: "toggle_pause", label: t.hkTogglePause },
                          { key: "pause_all", label: t.hkPauseAll },
                          { key: "resume_all", label: t.hkResumeAll },
                          { key: "open_settings", label: t.hkOpenSettings },
                          { key: "focus_search", label: t.hkFocusSearch },
                        ] as { key: keyof HotkeysConfig; label: string }[]
                      ).map((row) => {
                        const isRec = recordingHotkey === row.key;
                        return (
                          <div
                            key={row.key}
                            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                            className="px-3 py-2 rounded-lg border flex items-center justify-between gap-2"
                          >
                            <span className="text-xs">{row.label}</span>
                            <button
                              onClick={() => setRecordingHotkey(isRec ? null : row.key)}
                              style={{
                                backgroundColor: isRec ? theme.accentSoft : theme.inputBg,
                                borderColor: isRec ? theme.accent : theme.borderStrong,
                                color: isRec ? theme.accentText : theme.textPrimary,
                              }}
                              className="min-w-[115px] px-2.5 py-1 rounded border text-[11px] font-mono font-medium text-center"
                            >
                              {isRec ? t.hotkeysPressKeys : hotkeys[row.key]}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {settingsTab === "themes" && (
                  <div className="flex flex-col gap-3.5">
                    <div>
                      <h3 className="font-semibold text-sm">{t.themesTitle}</h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {t.themesDesc}
                      </p>
                    </div>

                    {/* Mode Toggle Buttons: Light Mode / Dark Mode */}
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        onClick={() => switchThemeMode("light")}
                        style={{
                          backgroundColor: !theme.isDark ? theme.accentSoft : theme.cardBg,
                          borderColor: !theme.isDark ? theme.accent : theme.border,
                          color: !theme.isDark ? theme.accentText : theme.textPrimary,
                        }}
                        className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold"
                      >
                        <Sun size={15} />
                        <span>{t.lightMode}</span>
                      </button>
                      <button
                        onClick={() => switchThemeMode("dark")}
                        style={{
                          backgroundColor: theme.isDark ? theme.accentSoft : theme.cardBg,
                          borderColor: theme.isDark ? theme.accent : theme.border,
                          color: theme.isDark ? theme.accentText : theme.textPrimary,
                        }}
                        className="flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-xs font-semibold"
                      >
                        <Moon size={15} />
                        <span>{t.darkMode}</span>
                      </button>
                    </div>

                    {/* Variations List for the Selected Mode */}
                    <div>
                      <div
                        style={{ color: theme.textMuted }}
                        className="text-[11px] font-semibold uppercase tracking-wider mb-1.5"
                      >
                        {t.variationsLabel} ({currentModeThemes.length})
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {currentModeThemes.map((opt) => {
                          const selected = theme.id === opt.id;
                          return (
                            <button
                              key={opt.id}
                              onClick={() => selectTheme(opt.id)}
                              style={{
                                backgroundColor: selected ? theme.accentSoft : theme.cardBg,
                                borderColor: selected ? theme.accent : theme.border,
                              }}
                              className="w-full px-3 py-2 rounded-lg border flex items-center justify-between text-left"
                            >
                              <div className="flex items-center gap-2.5">
                                {/* Color Swatch Preview */}
                                <div
                                  style={{ borderColor: opt.border }}
                                  className="flex items-center rounded overflow-hidden border h-4 w-9 shrink-0"
                                >
                                  <span
                                    style={{ backgroundColor: opt.windowBg }}
                                    className="flex-1 h-full"
                                  />
                                  <span
                                    style={{ backgroundColor: opt.cardBg }}
                                    className="flex-1 h-full"
                                  />
                                  <span
                                    style={{ backgroundColor: opt.accent }}
                                    className="flex-1 h-full"
                                  />
                                </div>
                                <span className="text-xs font-medium">{opt.name}</span>
                              </div>
                              {selected && (
                                <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {settingsTab === "language" && (
                  <div className="flex flex-col gap-3">
                    <div>
                      <h3 className="font-semibold text-sm">{t.languageTitle}</h3>
                      <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                        {t.languageDesc} ({LANGUAGES.length})
                      </p>
                    </div>

                    <div className="relative">
                      <Search
                        size={13}
                        style={{ color: theme.textMuted }}
                        className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      />
                      <input
                        type="text"
                        value={langSearch}
                        onChange={(e) => setLangSearch(e.target.value)}
                        placeholder={t.searchLanguages}
                        style={{
                          backgroundColor: theme.inputBg,
                          borderColor: theme.border,
                          color: theme.textPrimary,
                        }}
                        className="w-full pl-8 pr-2.5 py-1.5 rounded-md border text-xs outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {LANGUAGES.filter((lang) => {
                        if (!langSearch.trim()) return true;
                        const q = langSearch.toLowerCase();
                        return (
                          lang.name.toLowerCase().includes(q) ||
                          lang.native.toLowerCase().includes(q) ||
                          lang.id.toLowerCase().includes(q)
                        );
                      }).map((lang) => {
                        const selected = settings.language === lang.id;
                        return (
                          <button
                            key={lang.id}
                            onClick={() => updateSettings({ language: lang.id })}
                            style={{
                              backgroundColor: selected ? theme.accentSoft : theme.cardBg,
                              borderColor: selected ? theme.accent : theme.border,
                            }}
                            className="p-2.5 rounded-lg border text-left flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-xs truncate">{lang.native}</div>
                              <div style={{ color: theme.textMuted }} className="text-[11px] truncate">
                                {lang.name}
                              </div>
                            </div>
                            {selected && (
                              <CheckCircle2 size={15} className="text-emerald-500 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {settingsTab === "info" && (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center gap-3.5">
                      <VoltLogo theme={theme} size={48} className="shadow-sm" />
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-base tracking-tight">VoltDM</h3>
                          <span
                            style={{
                              backgroundColor: theme.accentSoft,
                              color: theme.accentText,
                            }}
                            className="px-2 py-0.5 rounded-full text-[11px] font-semibold font-mono"
                          >
                            v{appVersion}
                          </span>
                        </div>
                        <p style={{ color: theme.textMuted }} className="text-xs mt-0.5">
                          Modern multi-connection download manager for Windows 11
                        </p>
                      </div>
                    </div>

                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="rounded-lg border divide-y text-xs"
                    >
                      <div
                        style={{ borderColor: theme.border }}
                        className="px-3.5 py-2.5 flex items-center justify-between"
                      >
                        <span style={{ color: theme.textMuted }}>Version</span>
                        <span className="font-mono font-medium">v{appVersion}</span>
                      </div>
                      <div
                        style={{ borderColor: theme.border }}
                        className="px-3.5 py-2.5 flex items-center justify-between"
                      >
                        <span style={{ color: theme.textMuted }}>Engine</span>
                        <span className="font-medium">
                          Lock-Free AIMD • 256 KB Buffered I/O • SQLite WAL
                        </span>
                      </div>
                      <div
                        style={{ borderColor: theme.border }}
                        className="px-3.5 py-2.5 flex items-center justify-between"
                      >
                        <span style={{ color: theme.textMuted }}>Stack</span>
                        <span className="font-medium">Rust + Tauri v2 + React + TypeScript</span>
                      </div>
                      <div
                        style={{ borderColor: theme.border }}
                        className="px-3.5 py-2.5 flex items-center justify-between"
                      >
                        <span style={{ color: theme.textMuted }}>Repository</span>
                        <button
                          onClick={() =>
                            isTauri() &&
                            invoke("open_external_url", {
                              url: "https://github.com/1911Frost/volt-download-manager",
                            }).catch(console.error)
                          }
                          className="font-mono text-[11px] hover:underline cursor-pointer"
                          style={{ color: theme.accentText }}
                        >
                          github.com/1911Frost/volt-download-manager
                        </button>
                      </div>
                    </div>

                    {/* Native Software Updates */}
                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="rounded-lg border p-3.5 flex flex-col gap-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-xs font-semibold">
                            {isPt ? "Atualizações do VoltDM" : "Software Updates"}
                          </div>
                          <div style={{ color: theme.textMuted }} className="text-[11px] mt-0.5">
                            {updateCheckState === "checking"
                              ? isPt
                                ? "Verificando novas versões no GitHub..."
                                : "Checking GitHub Releases..."
                              : updateCheckState === "available" && updateInfo
                                ? isPt
                                  ? `Nova versão disponível: v${updateInfo.latest_version}`
                                  : `New version available: v${updateInfo.latest_version}`
                                : updateCheckState === "up_to_date"
                                  ? isPt
                                    ? `Você já está na versão mais recente (v${appVersion}).`
                                    : `You are up to date (v${appVersion}).`
                                  : updateCheckState === "error"
                                    ? updateError ||
                                      (isPt
                                        ? "Não foi possível verificar atualizações."
                                        : "Could not check for updates.")
                                    : isPt
                                      ? "Verifica e instala novos releases diretamente do GitHub."
                                      : "Checks and installs new releases directly from GitHub."}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {updateInfo?.has_update && (
                            <button
                              onClick={() => setShowUpdateModal(true)}
                              style={{
                                backgroundColor: theme.accent,
                                color: theme.accentFg ?? "#ffffff",
                              }}
                              className="px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5"
                            >
                              <Download size={13} />
                              <span>{isPt ? "Atualizar" : "Update"}</span>
                            </button>
                          )}
                          <button
                            onClick={async () => {
                              if (!isTauri() || updateCheckState === "checking") return;
                              setUpdateCheckState("checking");
                              setUpdateError(null);
                              try {
                                const info = await invoke<UpdateInfo>("check_for_updates");
                                setUpdateInfo(info);
                                if (info.has_update) {
                                  setUpdateCheckState("available");
                                  setShowUpdateModal(true);
                                } else {
                                  setUpdateCheckState("up_to_date");
                                }
                              } catch (err) {
                                setUpdateCheckState("error");
                                setUpdateError(String(err));
                              }
                            }}
                            disabled={updateCheckState === "checking"}
                            style={{
                              backgroundColor: theme.btnSecondaryBg,
                              borderColor: theme.border,
                              color: theme.textPrimary,
                            }}
                            className="px-3 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 disabled:opacity-60"
                          >
                            <RefreshCw
                              size={12}
                              className={updateCheckState === "checking" ? "animate-spin" : ""}
                            />
                            <span>
                              {updateCheckState === "checking"
                                ? isPt
                                  ? "Verificando..."
                                  : "Checking..."
                                : isPt
                                  ? "Verificar agora"
                                  : "Check for Updates"}
                            </span>
                          </button>
                        </div>
                      </div>

                      <label
                        style={{ borderColor: theme.border }}
                        className="pt-2.5 border-t flex items-center justify-between gap-3 cursor-pointer select-none"
                      >
                        <span className="text-xs">
                          {isPt
                            ? "Verificar atualizações automaticamente ao iniciar"
                            : "Automatically check for updates on startup"}
                        </span>
                        <input
                          type="checkbox"
                          checked={settings.auto_check_updates ?? true}
                          onChange={(e) =>
                            updateSettings({ auto_check_updates: e.target.checked })
                          }
                        />
                      </label>
                    </div>

                    {/* Backup & Restore (.json) */}
                    <div
                      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                      className="rounded-lg border p-3.5 flex flex-col gap-3"
                    >
                      <div>
                        <div className="text-xs font-semibold">
                          {isPt ? "Backup & Restauração (.json)" : "Backup & Restore (.json)"}
                        </div>
                        <div style={{ color: theme.textMuted }} className="text-[11px] mt-0.5">
                          {isPt
                            ? "Exporte ou importe suas configurações, temas, regras e lista de downloads."
                            : "Export or import your settings, themes, domain rules, and download list."}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={backupIncludeSettings}
                            onChange={(e) => setBackupIncludeSettings(e.target.checked)}
                          />
                          <span>{isPt ? "Configurações" : "Settings"}</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={backupIncludeDownloads}
                            onChange={(e) => setBackupIncludeDownloads(e.target.checked)}
                          />
                          <span>{isPt ? "Lista de downloads" : "Downloads list"}</span>
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          disabled={!backupIncludeSettings && !backupIncludeDownloads}
                          onClick={async () => {
                            if (!isTauri()) return;
                            setBackupMessage(null);
                            try {
                              const saved = await invoke<string | null>("export_backup", {
                                includeSettings: backupIncludeSettings,
                                includeDownloads: backupIncludeDownloads,
                              });
                              if (saved) {
                                setBackupMessage({
                                  ok: true,
                                  text: isPt ? `Backup salvo em ${saved}` : `Backup saved to ${saved}`,
                                });
                              }
                            } catch (err) {
                              setBackupMessage({ ok: false, text: String(err) });
                            }
                          }}
                          style={{
                            backgroundColor: theme.btnSecondaryBg,
                            borderColor: theme.border,
                            color: theme.textPrimary,
                          }}
                          className="px-3 py-1.5 rounded-md border text-xs font-medium disabled:opacity-50"
                        >
                          {isPt ? "Exportar Backup" : "Export Backup"}
                        </button>
                        <button
                          disabled={!backupIncludeSettings && !backupIncludeDownloads}
                          onClick={async () => {
                            if (!isTauri()) return;
                            setBackupMessage(null);
                            try {
                              const res = await invoke<ImportBackupSummary | null>("import_backup", {
                                importSettings: backupIncludeSettings,
                                importDownloads: backupIncludeDownloads,
                              });
                              if (res) {
                                setBackupMessage({
                                  ok: true,
                                  text: isPt
                                    ? `Importado! Configs: ${res.settings_imported ? "sim" : "não"} • Downloads: +${res.downloads_imported} (${res.downloads_skipped} ignorados)`
                                    : `Imported! Settings: ${res.settings_imported ? "yes" : "no"} • Downloads: +${res.downloads_imported} (${res.downloads_skipped} skipped)`,
                                });
                              }
                            } catch (err) {
                              setBackupMessage({ ok: false, text: String(err) });
                            }
                          }}
                          style={{
                            backgroundColor: theme.btnSecondaryBg,
                            borderColor: theme.border,
                            color: theme.textPrimary,
                          }}
                          className="px-3 py-1.5 rounded-md border text-xs font-medium disabled:opacity-50"
                        >
                          {isPt ? "Importar Backup" : "Import Backup"}
                        </button>
                      </div>

                      {backupMessage && (
                        <div
                          className={`text-[11px] break-all ${
                            backupMessage.ok ? "text-emerald-500" : "text-red-500"
                          }`}
                        >
                          {backupMessage.text}
                        </div>
                      )}
                    </div>

                    <div
                      style={{ color: theme.textMuted }}
                      className="pt-1 flex items-center justify-center gap-2 text-[11px]"
                    >
                      <button
                        onClick={() =>
                          isTauri() &&
                          invoke("open_external_url", {
                            url: "https://github.com/1911Frost",
                          }).catch(console.error)
                        }
                        className="opacity-75 hover:opacity-100 hover:underline cursor-pointer"
                      >
                        Project by 1911Frost
                      </button>
                      <span className="opacity-40">•</span>
                      <button
                        onClick={() =>
                          isTauri() &&
                          invoke("open_external_url", {
                            url: "https://github.com/horst3180/arc-theme",
                          }).catch(console.error)
                        }
                        className="opacity-75 hover:opacity-100 hover:underline cursor-pointer"
                      >
                        Arc theme by horst3180
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div
              style={{ borderColor: theme.border }}
              className="h-12 shrink-0 px-4 border-t flex items-center justify-end"
            >
              <button
                onClick={() => setShowSettingsModal(false)}
                style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                className="px-4 py-1.5 rounded-md text-xs font-semibold"
              >
                {t.done}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BROWSER CAPTURE QUEUE MODAL */}
      {capturedQueue.length > 0 && (
        <CaptureModal
          queue={capturedQueue}
          defaultSaveDir={settings.save_directory}
          categoryFolders={settings.category_folders ?? {}}
          theme={theme}
          isPt={isPt}
          getCategoryIcon={getCategoryIcon}
          onIgnoreAll={() => setCapturedQueue([])}
          onAddToQueue={(opts) => handleCaptureConfirm(opts, true)}
          onDownloadNow={(opts) => handleCaptureConfirm(opts, false)}
        />
      )}

      {/* DUPLICATE DOWNLOAD MODAL (IDM-STYLE) */}
      {duplicatePrompt && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div
            style={{ backgroundColor: theme.modalBg, borderColor: theme.borderStrong }}
            className="w-[460px] rounded-xl border shadow-2xl overflow-hidden"
          >
            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-b flex items-center justify-between"
            >
              <div className="font-semibold text-sm flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-500" />
                {t.duplicateTitle}
              </div>
              <button onClick={() => setDuplicatePrompt(null)}>
                <X size={16} />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 text-xs">
              <p style={{ color: theme.textSecondary }}>
                {duplicatePrompt.info.kind === "existing_download"
                  ? t.duplicateDescExisting
                  : t.duplicateDescDisk}
              </p>

              <div
                style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                className="p-3 rounded-lg border flex flex-col gap-1"
              >
                <div className="font-semibold truncate">{duplicatePrompt.info.existing_name}</div>
                <div style={{ color: theme.textMuted }} className="font-mono text-[11px] truncate">
                  {duplicatePrompt.info.existing_path}
                </div>
                {duplicatePrompt.info.existing_status &&
                  duplicatePrompt.info.existing_status !== "on_disk" && (
                    <div style={{ color: theme.accentText }} className="text-[11px] font-mono">
                      Status: {duplicatePrompt.info.existing_status} (
                      {duplicatePrompt.info.existing_progress.toFixed(1)}%)
                    </div>
                  )}
              </div>

              <div className="flex flex-col gap-2">
                {duplicatePrompt.info.existing_id &&
                  (duplicatePrompt.info.existing_status === "paused" ||
                    duplicatePrompt.info.existing_status === "error") && (
                    <button
                      onClick={async () => {
                        const dp = duplicatePrompt;
                        setDuplicatePrompt(null);
                        if (isTauri() && dp.info.existing_id) {
                          await invoke("resume_with_refresh", {
                            id: dp.info.existing_id,
                            url: dp.pending.url,
                            referrer: dp.pending.referrer ?? null,
                            userAgent: dp.pending.user_agent ?? null,
                            cookies: dp.pending.cookies ?? null,
                          }).catch(console.error);
                          setSelectedIds([dp.info.existing_id]); setLastClickedId(dp.info.existing_id);
                        }
                      }}
                      style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                      className="w-full py-2 px-3 rounded-md font-semibold text-left flex items-center justify-between"
                    >
                      <span>{t.resumeExisting}</span>
                      <Play size={14} />
                    </button>
                  )}

                {duplicatePrompt.info.existing_status === "completed" ||
                duplicatePrompt.info.kind === "file_on_disk" ? (
                  <button
                    onClick={async () => {
                      const path = duplicatePrompt.info.existing_path;
                      setDuplicatePrompt(null);
                      await handleOpenFolder(path);
                    }}
                    style={{
                      backgroundColor: theme.btnSecondaryBg,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    }}
                    className="w-full py-2 px-3 rounded-md border font-medium text-left flex items-center justify-between"
                  >
                    <span>{t.openExisting}</span>
                    <FolderOpen size={14} />
                  </button>
                ) : null}

                <button
                  onClick={async () => {
                    const dp = duplicatePrompt;
                    setDuplicatePrompt(null);
                    await startDownloadImmediate(dp.pending, dp.connections, "rename");
                  }}
                  style={{
                    backgroundColor: theme.btnSecondaryBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="w-full py-2 px-3 rounded-md border font-medium text-left truncate"
                >
                  {t.downloadAsNew} <strong>{duplicatePrompt.info.suggested_name}</strong>
                </button>

                <button
                  onClick={async () => {
                    const dp = duplicatePrompt;
                    setDuplicatePrompt(null);
                    await startDownloadImmediate(dp.pending, dp.connections, "overwrite");
                  }}
                  style={{
                    backgroundColor: theme.btnSecondaryBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="w-full py-2 px-3 rounded-md border font-medium text-left"
                >
                  {t.overwriteRedownload}
                </button>
              </div>
            </div>

            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-t flex justify-end"
            >
              <button
                onClick={() => setDuplicatePrompt(null)}
                style={{ backgroundColor: theme.btnSecondaryBg, borderColor: theme.border }}
                className="px-3.5 py-1.5 rounded-md border text-xs"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLOSE / MINIMIZE TO TRAY MODAL */}
      {showCloseModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div
            style={{ backgroundColor: theme.modalBg, borderColor: theme.borderStrong }}
            className="w-[430px] rounded-xl border shadow-2xl overflow-hidden"
          >
            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-b flex items-center justify-between"
            >
              <span className="font-semibold text-sm">{t.closeDialogTitle}</span>
              <button onClick={() => setShowCloseModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3">
              <p style={{ color: theme.textSecondary }} className="text-xs leading-relaxed">
                {t.closeDialogDesc}
              </p>
              <label className="flex items-center gap-2 cursor-pointer text-xs select-none">
                <input
                  type="checkbox"
                  checked={rememberCloseChoice}
                  onChange={(e) => setRememberCloseChoice(e.target.checked)}
                />
                <span>{t.dontAskAgain}</span>
              </label>
            </div>
            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-t flex items-center justify-end gap-2"
            >
              <button
                onClick={() => executeCloseChoice("quit")}
                style={{
                  backgroundColor: theme.btnSecondaryBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="px-3.5 py-1.5 rounded-md border text-xs font-medium"
              >
                {t.quitVoltDM}
              </button>
              <button
                onClick={() => executeCloseChoice("tray")}
                style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold"
              >
                {t.minimizeToTray}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RIGHT-CLICK CONTEXT MENU */}
      {contextMenu && selectedIds.length > 0 && (() => {
        const selItems = downloads.filter((d) => selectedIds.includes(d.id));
        const hasPausedOrErr = selItems.some((d) => d.status === "paused" || d.status === "error");
        const hasMissing = selItems.some((d) => d.file_missing && d.status === "completed");
        const hasDownloading = selItems.some((d) => d.status === "downloading");
        const singleCompletedValid =
          selItems.length === 1 && selItems[0].status === "completed" && !selItems[0].file_missing;

        return (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              left: `${contextMenu.x}px`,
              top: `${contextMenu.y}px`,
              backgroundColor: theme.modalBg,
              borderColor: theme.borderStrong,
              color: theme.textPrimary,
            }}
            className="fixed z-50 w-56 py-1.5 rounded-lg border shadow-2xl text-xs flex flex-col"
          >
            {selectedIds.length > 1 && (
              <div
                style={{ color: theme.textMuted, borderColor: theme.border }}
                className="px-3 py-1 mb-1 border-b text-[11px] font-medium"
              >
                {selectedIds.length} {t.selectedCount}
              </div>
            )}

            {(hasPausedOrErr || hasMissing) && (
              <button
                onClick={() => {
                  setContextMenu(null);
                  handleResumeSelected();
                }}
                className="px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                {hasMissing && !hasPausedOrErr ? <RotateCcw size={13} /> : <Play size={13} />}
                <span>
                  {hasMissing && !hasPausedOrErr ? t.ctxRedownloadSelected : t.ctxResumeSelected}
                </span>
              </button>
            )}

            {hasDownloading && (
              <button
                onClick={() => {
                  setContextMenu(null);
                  handlePauseSelected();
                }}
                className="px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <Pause size={13} />
                <span>{t.ctxPauseSelected}</span>
              </button>
            )}

            {singleCompletedValid && (
              <button
                onClick={() => {
                  const path = selItems[0].save_path;
                  setContextMenu(null);
                  handleOpenFolder(path);
                }}
                className="px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/10 dark:hover:bg-white/10"
              >
                <FolderOpen size={13} />
                <span>{t.openFolder}</span>
              </button>
            )}

            {selItems.length === 1 &&
              (selItems[0].status === "paused" || selItems[0].status === "error") && (
                <button
                  onClick={() => {
                    const target = selItems[0];
                    setContextMenu(null);
                    setRefreshUrlTarget(target);
                    setRefreshUrlValue(target.url);
                  }}
                  className="px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <RefreshCw size={13} />
                  <span>
                    {isPt ? "Atualizar endereço (link)" : "Refresh Download Address"}
                  </span>
                </button>
              )}

            <div style={{ backgroundColor: theme.border }} className="h-[1px] my-1" />

            <button
              onClick={() => {
                const ids = [...selectedIds];
                setContextMenu(null);
                handleRemoveIds(ids, false);
              }}
              className="px-3 py-1.5 text-left flex items-center gap-2 hover:bg-black/10 dark:hover:bg-white/10"
            >
              <Trash2 size={13} />
              <span className="flex-1">{t.ctxRemoveSelected}</span>
              <span style={{ color: theme.textMuted }} className="text-[10px] font-mono">{hotkeys.remove}</span>
            </button>

            <button
              onClick={() => {
                const ids = [...selectedIds];
                setContextMenu(null);
                setDeleteConfirmIds(ids);
              }}
              className="px-3 py-1.5 text-left flex items-center gap-2 text-red-500 hover:bg-red-500/10"
            >
              <Trash2 size={13} />
              <span className="flex-1">{t.ctxRemoveAndDelete}</span>
              <span className="text-[10px] font-mono opacity-75">{hotkeys.remove_and_delete}</span>
            </button>
          </div>
        );
      })()}

      {/* CONFIRM PERMANENT FILE DELETION MODAL */}
      {deleteConfirmIds && deleteConfirmIds.length > 0 && (() => {
        const targets = downloads.filter((d) => deleteConfirmIds.includes(d.id));
        return (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div
              style={{ backgroundColor: theme.modalBg, borderColor: theme.borderStrong }}
              className="w-[440px] rounded-xl border shadow-2xl overflow-hidden"
            >
              <div
                style={{ borderColor: theme.border }}
                className="px-4 py-3 border-b flex items-center justify-between"
              >
                <div className="font-semibold text-sm flex items-center gap-2 text-red-500">
                  <AlertTriangle size={16} />
                  {t.deleteFilesTitle}
                </div>
                <button onClick={() => setDeleteConfirmIds(null)}>
                  <X size={16} />
                </button>
              </div>
              <div className="p-4 flex flex-col gap-3 text-xs">
                <p style={{ color: theme.textSecondary }} className="leading-relaxed">
                  {t.deleteFilesDesc}
                </p>
                <div
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                  className="p-2.5 rounded-lg border flex flex-col gap-1 max-h-32 overflow-y-auto flux-scroll font-mono text-[11px]"
                >
                  {targets.slice(0, 6).map((item) => (
                    <div key={item.id} className="truncate">
                      • {item.name}
                    </div>
                  ))}
                  {targets.length > 6 && (
                    <div style={{ color: theme.textMuted }}>
                      +{targets.length - 6} more...
                    </div>
                  )}
                </div>
              </div>
              <div
                style={{ borderColor: theme.border }}
                className="px-4 py-3 border-t flex justify-end gap-2"
              >
                <button
                  onClick={() => setDeleteConfirmIds(null)}
                  style={{ backgroundColor: theme.btnSecondaryBg, borderColor: theme.border }}
                  className="px-3.5 py-1.5 rounded-md border text-xs"
                >
                  {t.cancel}
                </button>
                <button
                  onClick={async () => {
                    const ids = [...deleteConfirmIds];
                    setDeleteConfirmIds(null);
                    await handleRemoveIds(ids, true);
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                >
                  {t.deletePermanently}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {capturedMedia && (settings.enable_video_downloads ?? true) && (
        <MediaDownloadModal
          media={capturedMedia}
          theme={theme}
          onClose={() => setCapturedMedia(null)}
          onStart={async (url, preset, title) => {
            setCapturedMedia(null);
            if (!isTauri()) return;
            await invoke("add_media_download", {
              url,
              preset,
              title: title ?? null,
            }).catch(console.error);
          }}
        />
      )}

      {refreshUrlTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div
            style={{
              backgroundColor: theme.modalBg,
              borderColor: theme.borderStrong,
              color: theme.textPrimary,
            }}
            className="w-[480px] max-w-full rounded-xl border shadow-2xl overflow-hidden flex flex-col"
          >
            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-b flex items-center justify-between"
            >
              <div className="font-semibold text-sm flex items-center gap-2">
                <RefreshCw size={15} style={{ color: theme.accent }} />
                <span>
                  {isPt ? "Atualizar Endereço de Download" : "Refresh Download Address"}
                </span>
              </div>
              <button
                onClick={() => setRefreshUrlTarget(null)}
                style={{ color: theme.textMuted }}
                className="p-1 rounded hover:opacity-80"
              >
                <X size={15} />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 text-xs">
              <div
                style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                className="p-2.5 rounded-lg border flex flex-col gap-1"
              >
                <div className="font-semibold truncate">{refreshUrlTarget.name}</div>
                <div style={{ color: theme.textMuted }} className="text-[11px] font-mono">
                  {isPt ? "Progresso preservado:" : "Preserved progress:"}{" "}
                  {formatBytes(refreshUrlTarget.downloaded)}
                  {refreshUrlTarget.total_size > 0
                    ? ` / ${formatBytes(refreshUrlTarget.total_size)}`
                    : ""}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label style={{ color: theme.textMuted }} className="text-[11px] font-medium">
                    {isPt ? "Nova URL de download" : "New download URL"}
                  </label>
                  <button
                    onClick={async () => {
                      const txt = isTauri()
                        ? (await invoke<string | null>("read_clipboard_text").catch(() => null)) ?? ""
                        : (await navigator.clipboard?.readText().catch(() => "")) ?? "";
                      if (txt.trim()) setRefreshUrlValue(txt.trim());
                    }}
                    style={{ color: theme.accentText }}
                    className="text-[11px] font-medium hover:underline"
                  >
                    {isPt ? "Colar" : "Paste"}
                  </button>
                </div>
                <input
                  type="text"
                  value={refreshUrlValue}
                  onChange={(e) => setRefreshUrlValue(e.target.value)}
                  placeholder="https://..."
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="w-full h-9 px-3 rounded-md border font-mono text-[11.5px] outline-none"
                  autoFocus
                />
                <p style={{ color: theme.textMuted }} className="text-[11px] mt-1.5">
                  {isPt
                    ? "Use quando um link temporário expirar (HTTP 403/410). O download continuará exatamente de onde parou."
                    : "Use when a temporary link expires (HTTP 403/410). The download will resume from where it stopped."}
                </p>
              </div>
            </div>

            <div
              style={{ borderColor: theme.border }}
              className="px-4 py-3 border-t flex items-center justify-end gap-2"
            >
              <button
                onClick={() => setRefreshUrlTarget(null)}
                style={{
                  backgroundColor: theme.btnSecondaryBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="px-3.5 py-1.5 rounded-md border text-xs font-medium"
              >
                {t.cancel}
              </button>
              <button
                disabled={!/^https?:\/\//i.test(refreshUrlValue.trim())}
                onClick={async () => {
                  const target = refreshUrlTarget;
                  const nextUrl = refreshUrlValue.trim();
                  if (!/^https?:\/\//i.test(nextUrl)) return;
                  setRefreshUrlTarget(null);
                  if (isTauri()) {
                    await invoke("resume_with_refresh", {
                      id: target.id,
                      url: nextUrl,
                      referrer: target.referrer ?? null,
                      userAgent: target.user_agent ?? null,
                      cookies: target.cookies ?? null,
                    }).catch(console.error);
                  }
                }}
                style={{
                  backgroundColor: theme.accent,
                  color: theme.accentFg ?? "#ffffff",
                }}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play size={13} />
                <span>{isPt ? "Atualizar e Retomar" : "Update & Resume"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {showUpdateModal && updateInfo && (
        <UpdateModal
          info={updateInfo}
          theme={theme}
          isPt={isPt}
          downloading={updateDownloading}
          verifying={updateVerifying}
          installing={updateInstalling}
          progress={updateProgress}
          error={updateError}
          onOpenReleasePage={() => {
            if (isTauri()) {
              invoke("open_external_url", { url: updateInfo.release_url }).catch(console.error);
            }
          }}
          onClose={() => {
            if (!updateDownloading && !updateVerifying && !updateInstalling) {
              setShowUpdateModal(false);
            }
          }}
          onConfirmInstall={async () => {
            if (!isTauri() || !updateInfo.download_url || !updateInfo.asset_name) return;
            setUpdateError(null);
            setUpdateDownloading(true);
            setUpdateVerifying(false);
            setUpdateProgress({ downloaded: 0, total: updateInfo.asset_size, percent: 0, speed: 0 });
            try {
              await invoke("download_and_install_update", {
                downloadUrl: updateInfo.download_url,
                assetName: updateInfo.asset_name,
                checksumUrl: updateInfo.checksum_url ?? null,
              });
            } catch (err) {
              setUpdateDownloading(false);
              setUpdateVerifying(false);
              setUpdateInstalling(false);
              setUpdateError(String(err));
            }
          }}
        />
      )}
    </div>
  );
}
