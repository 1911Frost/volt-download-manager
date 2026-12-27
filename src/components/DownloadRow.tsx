import React from "react";
import { FolderOpen, Pause, Play, RotateCcw } from "lucide-react";
import { DownloadCategory, DownloadItem } from "../types";
import { ThemePalette } from "../themes";
import { formatBytes, formatEta, formatSpeed } from "../utils/format";

export interface DownloadRowProps {
  item: DownloadItem;
  isSelected: boolean;
  theme: ThemePalette;
  labels: {
    statusFileDeleted: string;
    statusCompleted: string;
    statusDownloading: string;
    statusPaused: string;
    statusError: string;
    redownload: string;
    openFolder: string;
    pause: string;
    resume: string;
  };
  getCategoryIcon: (cat: DownloadCategory) => React.ReactNode;
  onClick: (e: React.MouseEvent, item: DownloadItem) => void;
  onDoubleClick: (item: DownloadItem) => void;
  onContextMenu: (e: React.MouseEvent, item: DownloadItem) => void;
  onRedownload: (id: string) => void;
  onOpenFolder: (path: string) => void;
  onTogglePause: (item: DownloadItem) => void;
  isBeingDragged?: boolean;
  isDragTarget?: boolean;
  onPointerDragStart?: (id: string, clientY: number) => void;
  onPointerDragEnter?: (id: string) => void;
}

export const DownloadRow = React.memo(function DownloadRow({
  item,
  isSelected,
  theme,
  labels,
  getCategoryIcon,
  onClick,
  onDoubleClick,
  onContextMenu,
  onRedownload,
  onOpenFolder,
  onTogglePause,
  isBeingDragged,
  isDragTarget,
  onPointerDragStart,
  onPointerDragEnter,
}: DownloadRowProps) {
  const isMissing = Boolean(item.file_missing && item.status === "completed");
  const pct =
    item.total_size > 0
      ? Math.min(100, (item.downloaded / item.total_size) * 100)
      : item.status === "completed"
      ? 100
      : 0;

  const statusBadge = isMissing
    ? { bg: "rgba(239,68,68,0.15)", color: "#ef4444", label: labels.statusFileDeleted }
    : item.status === "completed"
    ? { bg: "rgba(16,185,129,0.15)", color: "#10b981", label: labels.statusCompleted }
    : item.status === "downloading"
    ? { bg: theme.accentSoft, color: theme.accentText, label: labels.statusDownloading }
    : item.status === "queued"
    ? { bg: "rgba(99,102,241,0.15)", color: "#818cf8", label: "Queued" }
    : item.status === "paused"
    ? { bg: "rgba(245,158,11,0.15)", color: "#d97706", label: labels.statusPaused }
    : { bg: "rgba(239,68,68,0.15)", color: "#ef4444", label: labels.statusError };

  return (
    <div
      onMouseDown={(e) => {
        if (e.button === 0) onPointerDragStart?.(item.id, e.clientY);
      }}
      onMouseEnter={() => onPointerDragEnter?.(item.id)}
      onClick={(e) => onClick(e, item)}
      onDoubleClick={() => onDoubleClick(item)}
      onContextMenu={(e) => {
        e.stopPropagation();
        onContextMenu(e, item);
      }}
      style={{
        backgroundColor: isSelected ? theme.cardSelected : theme.cardBg,
        borderColor: isDragTarget ? theme.accent : isSelected ? theme.accent : theme.border,
        boxShadow: isDragTarget ? `0 -2px 0 0 ${theme.accent}` : undefined,
      }}
      className={`p-3 rounded-lg border cursor-pointer flex items-center gap-3 transition-[transform,opacity,box-shadow,border-color] duration-150 ease-out ${
        isMissing ? "opacity-75" : ""
      } ${isBeingDragged ? "opacity-60 scale-[0.985]" : ""} ${
        isDragTarget ? "translate-y-0.5" : ""
      }`}
    >
      <div
        style={{ backgroundColor: theme.panelBg, borderColor: theme.border }}
        className="w-9 h-9 rounded-md border flex items-center justify-center shrink-0"
      >
        {getCategoryIcon(item.category)}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-semibold truncate text-[13px]">{item.name}</span>
            <span
              style={{ backgroundColor: statusBadge.bg, color: statusBadge.color }}
              className="px-1.5 py-0.5 rounded text-[10.5px] font-medium shrink-0"
            >
              {statusBadge.label}
            </span>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono shrink-0">
            {item.status === "downloading" && (
              <span style={{ color: theme.accentText }}>{formatSpeed(item.speed)}</span>
            )}
            <span style={{ color: theme.textSecondary }}>{pct.toFixed(1)}%</span>
          </div>
        </div>

        {/* Progress Bar */}
        <div
          style={{ backgroundColor: theme.trackBg }}
          className="h-1.5 w-full rounded-full overflow-hidden mb-1.5"
        >
          <div
            style={{
              width: `${pct}%`,
              backgroundColor: isMissing
                ? "#ef4444"
                : item.status === "completed"
                ? "#10b981"
                : item.status === "queued"
                ? "#818cf8"
                : item.status === "paused"
                ? "#f59e0b"
                : theme.accent,
            }}
            className={`h-full rounded-full transition-[width] duration-200 ease-out ${
              item.status === "downloading" ? "volt-progress-active" : ""
            }`}
          />
        </div>

        <div
          style={{ color: theme.textMuted }}
          className="flex items-center justify-between text-[11px]"
        >
          <span className="truncate">{item.domain}</span>
          <span className="font-mono shrink-0">
            {formatBytes(item.downloaded)} /{" "}
            {item.total_size > 0 ? formatBytes(item.total_size) : "?"}
            {item.status === "downloading" &&
              ` • ETA ${formatEta(item.total_size - item.downloaded, item.speed)}`}
          </span>
        </div>
      </div>

      <button
        onClick={(e) => {
          e.stopPropagation();
          if (isMissing) {
            onRedownload(item.id);
          } else if (item.status === "completed") {
            onOpenFolder(item.save_path);
          } else {
            onTogglePause(item);
          }
        }}
        style={{
          backgroundColor: theme.btnSecondaryBg,
          borderColor: theme.border,
          color: isMissing ? "#ef4444" : theme.textPrimary,
        }}
        className="w-8 h-8 rounded-md border flex items-center justify-center shrink-0"
        title={
          isMissing
            ? labels.redownload
            : item.status === "completed"
            ? labels.openFolder
            : item.status === "downloading"
            ? labels.pause
            : labels.resume
        }
      >
        {isMissing ? (
          <RotateCcw size={14} />
        ) : item.status === "completed" ? (
          <FolderOpen size={14} />
        ) : item.status === "downloading" ? (
          <Pause size={14} />
        ) : (
          <Play size={14} />
        )}
      </button>
    </div>
  );
});
