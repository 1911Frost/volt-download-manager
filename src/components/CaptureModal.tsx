import React, { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Check,
  Clock,
  Copy,
  FolderOpen,
  HardDrive,
  Lightning,
  X,
} from "@phosphor-icons/react";
import { CapturedDownload, DownloadCategory } from "../types";
import { ThemePalette } from "../themes";
import { formatBytes } from "../utils/format";

export function detectCategory(filename: string): DownloadCategory {
  const ext = (filename.split(".").pop() || "").toLowerCase();
  if (["exe", "msi", "msix", "iso", "dmg", "appimage", "deb"].includes(ext)) return "programs";
  if (["zip", "rar", "7z", "tar", "gz", "xz", "bz2"].includes(ext)) return "archives";
  if (["mp4", "mkv", "webm", "avi", "mov", "wmv", "flv"].includes(ext)) return "videos";
  if (["mp3", "flac", "wav", "ogg", "aac", "m4a", "wma", "opus", "aiff", "alac"].includes(ext)) return "music";
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico", "avif", "tiff", "heic"].includes(ext)) return "images";
  if (["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "epub"].includes(ext)) return "documents";
  return "other";
}

export interface CaptureConfirmOptions {
  saveDir: string;
  rememberCategoryFolder: boolean;
  openWhenDone: boolean;
  category: DownloadCategory;
}

interface CaptureModalProps {
  queue: CapturedDownload[];
  defaultSaveDir: string;
  categoryFolders: Record<string, string>;
  theme: ThemePalette;
  isPt: boolean;
  getCategoryIcon: (cat: DownloadCategory) => React.ReactNode;
  onIgnoreAll: () => void;
  onAddToQueue: (opts: CaptureConfirmOptions) => void;
  onDownloadNow: (opts: CaptureConfirmOptions) => void;
}

export const CaptureModal: React.FC<CaptureModalProps> = ({
  queue,
  defaultSaveDir,
  categoryFolders,
  theme,
  isPt,
  getCategoryIcon,
  onIgnoreAll,
  onAddToQueue,
  onDownloadNow,
}) => {
  const primary = queue[0];
  const fileName = primary?.filename || "download.bin";
  const category = detectCategory(fileName);
  const initialDir = categoryFolders[category] || defaultSaveDir;

  const [saveDir, setSaveDir] = useState(initialDir);
  const [rememberFolder, setRememberFolder] = useState(false);
  const [openWhenDone, setOpenWhenDone] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [driveFreeBytes, setDriveFreeBytes] = useState<number | null>(null);

  useEffect(() => {
    setSaveDir(categoryFolders[category] || defaultSaveDir);
  }, [primary?.url, category, defaultSaveDir, categoryFolders]);

  useEffect(() => {
    if (!saveDir) return;
    let active = true;
    invoke<number | null>("get_disk_free_space", { path: saveDir })
      .then((v) => {
        if (active && typeof v === "number") setDriveFreeBytes(v);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [saveDir]);

  if (!primary) return null;

  const handleBrowse = async () => {
    const picked = await invoke<string | null>("pick_download_folder").catch(() => null);
    if (picked) setSaveDir(picked);
  };

  const handleCopyUrl = () => {
    navigator.clipboard?.writeText(primary.url);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1400);
  };

  const categoryLabels: Record<DownloadCategory, string> = isPt
    ? {
        programs: "Programas",
        archives: "Arquivos",
        videos: "Vídeos",
        music: "Músicas",
        images: "Imagens",
        documents: "Documentos",
        other: "Outros",
      }
    : {
        programs: "Programs",
        archives: "Archives",
        videos: "Videos",
        music: "Music",
        images: "Images",
        documents: "Documents",
        other: "Other",
      };

  const opts: CaptureConfirmOptions = {
    saveDir,
    rememberCategoryFolder: rememberFolder,
    openWhenDone,
    category,
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div
        style={{
          backgroundColor: theme.modalBg,
          borderColor: theme.borderStrong,
          color: theme.textPrimary,
        }}
        className="w-[540px] max-w-full rounded-xl border shadow-2xl flex flex-col overflow-hidden"
      >
        {/* 1. Top File Summary Bar */}
        <div
          style={{ backgroundColor: theme.panelBg, borderColor: theme.border }}
          className="px-4 py-3.5 border-b flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
              className="w-10 h-10 rounded-lg border flex items-center justify-center shrink-0"
            >
              {getCategoryIcon(category)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <strong className="text-[13.5px] font-semibold truncate">{fileName}</strong>
                {queue.length > 1 && (
                  <span
                    style={{ backgroundColor: theme.accentSoft, color: theme.accentText }}
                    className="px-1.5 py-0.5 rounded text-[10.5px] font-mono shrink-0"
                  >
                    +{queue.length - 1}
                  </span>
                )}
              </div>
              <div
                style={{ color: theme.textMuted }}
                className="flex items-center gap-2.5 text-[11px] mt-0.5 flex-wrap"
              >
                <span
                  style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
                  className="px-1.5 py-0.5 rounded border text-[10.5px] font-medium"
                >
                  {categoryLabels[category]}
                </span>
                <span className="font-mono">
                  {primary.file_size ? formatBytes(primary.file_size) : isPt ? "Tamanho desconhecido" : "Unknown size"}
                </span>
                <span className="flex items-center gap-1 font-mono">
                  <HardDrive size={12} weight="duotone" style={{ color: theme.accent }} />
                  {driveFreeBytes !== null
                    ? `${formatBytes(driveFreeBytes)} ${isPt ? "livres" : "free"}`
                    : "..."}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={onIgnoreAll}
            style={{ color: theme.textMuted }}
            className="p-1 rounded hover:opacity-80 shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col gap-2.5 text-xs">
          {/* 2. Single-line URL Bar + Icon-only Copy button */}
          <div>
            <label style={{ color: theme.textMuted }} className="block text-[11px] font-medium mb-1">
              {isPt ? "Endereço" : "URL"}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={primary.url}
                style={{
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.textSecondary,
                }}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md border font-mono text-[11px] outline-none truncate"
              />
              <button
                onClick={handleCopyUrl}
                title={copiedUrl ? (isPt ? "Copiado!" : "Copied!") : isPt ? "Copiar endereço" : "Copy URL"}
                aria-label={isPt ? "Copiar endereço" : "Copy URL"}
                style={{
                  backgroundColor: theme.btnSecondaryBg,
                  borderColor: theme.border,
                  color: copiedUrl ? "#10b981" : theme.textPrimary,
                }}
                className="w-8 h-8 rounded-md border inline-flex items-center justify-center shrink-0 hover:opacity-90"
              >
                {copiedUrl ? <Check size={15} weight="bold" /> : <Copy size={15} />}
              </button>
            </div>
          </div>

          {/* 3. Save To Selector */}
          <div>
            <label style={{ color: theme.textMuted }} className="block text-[11px] font-medium mb-1">
              {isPt ? "Salvar em" : "Save to"}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={saveDir}
                onChange={(e) => setSaveDir(e.target.value)}
                style={{
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="flex-1 min-w-0 h-8 px-2.5 rounded-md border font-mono text-[11px] outline-none"
              />
              <button
                onClick={handleBrowse}
                style={{
                  backgroundColor: theme.btnSecondaryBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="h-8 px-2.5 rounded-md border inline-flex items-center gap-1.5 text-[11.5px] font-medium shrink-0 leading-none hover:opacity-90"
              >
                <FolderOpen size={15} weight="duotone" className="shrink-0" />
                <span>{isPt ? "Escolher..." : "Browse..."}</span>
              </button>
            </div>
          </div>

          {/* 4. Side-by-side Checkboxes */}
          <div className="flex items-center justify-between gap-4 pt-1 flex-wrap">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[11.5px] leading-none">
              <input
                type="checkbox"
                checked={rememberFolder}
                onChange={(e) => setRememberFolder(e.target.checked)}
                className="m-0"
              />
              <span>
                {isPt
                  ? `Lembrar pasta (${categoryLabels[category]})`
                  : `Remember folder (${categoryLabels[category]})`}
              </span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer text-[11.5px] leading-none">
              <input
                type="checkbox"
                checked={openWhenDone}
                onChange={(e) => setOpenWhenDone(e.target.checked)}
                className="m-0"
              />
              <span>{isPt ? "Abrir ao terminar" : "Open when finished"}</span>
            </label>
          </div>
        </div>

        {/* 5. Footer: Add to Queue (left) | Ignore & Download with Volt (right) */}
        <div
          style={{ borderColor: theme.border, backgroundColor: theme.panelBg }}
          className="px-4 py-3 border-t flex items-center justify-between gap-2"
        >
          <button
            onClick={() => onAddToQueue(opts)}
            style={{
              backgroundColor: theme.btnSecondaryBg,
              borderColor: theme.border,
              color: theme.textPrimary,
            }}
            className="h-8 px-3 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 leading-none hover:opacity-90"
          >
            <Clock size={15} weight="duotone" className="shrink-0" />
            <span>{isPt ? "Adicionar à fila" : "Add to Queue"}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={onIgnoreAll}
              style={{
                backgroundColor: theme.btnSecondaryBg,
                borderColor: theme.border,
                color: theme.textSecondary,
              }}
              className="h-8 px-3 rounded-md border text-xs font-medium inline-flex items-center justify-center leading-none hover:opacity-90"
            >
              {isPt ? "Ignorar" : "Ignore"}
            </button>
            <button
              onClick={() => onDownloadNow(opts)}
              style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
              className="h-8 px-3.5 rounded-md text-xs font-semibold inline-flex items-center justify-center gap-1.5 leading-none shadow-sm hover:opacity-95"
            >
              <Lightning size={15} weight="fill" className="shrink-0" />
              <span>
                {queue.length > 1
                  ? `${isPt ? "Baixar com Volt" : "Download with Volt"} (${queue.length})`
                  : isPt
                  ? "Baixar com Volt"
                  : "Download with Volt"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
