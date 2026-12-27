import React, { useState } from "react";
import { Film, Music, X } from "lucide-react";
import { ThemePalette } from "../themes";

export interface CapturedMedia {
  url: string;
  title?: string | null;
}

interface MediaDownloadModalProps {
  media: CapturedMedia;
  theme: ThemePalette;
  onClose: () => void;
  onStart: (url: string, preset: string, title?: string | null) => void;
}

const PRESETS = [
  { id: "best_mp4", label: "Best Quality (MP4)", icon: "video" },
  { id: "1080p", label: "1080p Full HD (MP4)", icon: "video" },
  { id: "720p", label: "720p HD (MP4)", icon: "video" },
  { id: "mp3", label: "Audio Only (MP3)", icon: "audio" },
] as const;

export const MediaDownloadModal: React.FC<MediaDownloadModalProps> = ({
  media,
  theme,
  onClose,
  onStart,
}) => {
  const [preset, setPreset] = useState<string>("best_mp4");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div
        style={{
          backgroundColor: theme.modalBg,
          borderColor: theme.border,
          color: theme.textPrimary,
        }}
        className="w-full max-w-md rounded-xl border shadow-2xl overflow-hidden"
      >
        <div
          style={{ borderColor: theme.border, backgroundColor: theme.panelBg }}
          className="px-4 py-3 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Film size={16} style={{ color: theme.accent }} />
            <span>Download Video / MP3</span>
          </div>
          <button
            onClick={onClose}
            style={{ color: theme.textMuted }}
            className="p-1 rounded hover:opacity-80"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <div className="text-xs font-medium truncate">{media.title || "Captured Media"}</div>
            <div style={{ color: theme.textMuted }} className="text-[11px] truncate mt-0.5">
              {media.url}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PRESETS.map((p) => {
              const active = preset === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => setPreset(p.id)}
                  style={{
                    backgroundColor: active ? theme.accentSoft : theme.inputBg,
                    borderColor: active ? theme.accent : theme.border,
                    color: active ? theme.accentText : theme.textPrimary,
                  }}
                  className="px-3 py-2.5 rounded-lg border text-xs font-medium flex items-center gap-2 text-left"
                >
                  {p.icon === "audio" ? <Music size={14} /> : <Film size={14} />}
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          <div style={{ color: theme.textMuted }} className="text-[11px]">
            Uses yt-dlp on-demand (downloaded automatically on first use). You can disable this feature anytime in Settings → Browser.
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              style={{
                backgroundColor: theme.btnSecondaryBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
              className="px-3 py-1.5 rounded-md border text-xs font-medium"
            >
              Cancel
            </button>
            <button
              onClick={() => onStart(media.url, preset, media.title)}
              style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
              className="px-4 py-1.5 rounded-md text-xs font-semibold"
            >
              Start Download
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
