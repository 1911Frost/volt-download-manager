import React from "react";
import { Download, ExternalLink, RefreshCw, Sparkles, X, AlertCircle } from "lucide-react";
import { ThemePalette } from "../themes";
import { UpdateDownloadProgress, UpdateInfo } from "../types";
import { formatBytes, formatSpeed } from "../utils/format";

interface UpdateModalProps {
  info: UpdateInfo;
  theme: ThemePalette;
  isPt: boolean;
  downloading: boolean;
  verifying?: boolean;
  installing: boolean;
  progress: UpdateDownloadProgress | null;
  error: string | null;
  onConfirmInstall: () => void;
  onOpenReleasePage: () => void;
  onClose: () => void;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  info,
  theme,
  isPt,
  downloading,
  verifying = false,
  installing,
  progress,
  error,
  onConfirmInstall,
  onOpenReleasePage,
  onClose,
}) => {
  const busy = downloading || verifying || installing;
  const percent = progress ? Math.min(100, Math.max(0, progress.percent)) : 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div
        style={{
          backgroundColor: theme.modalBg,
          borderColor: theme.borderStrong,
          color: theme.textPrimary,
        }}
        className="w-[480px] max-w-full rounded-xl border shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div
          style={{ borderColor: theme.border }}
          className="px-4 py-3 border-b flex items-center justify-between"
        >
          <div className="flex items-center gap-2 font-semibold text-sm">
            <Sparkles size={15} style={{ color: theme.accent }} />
            <span>{isPt ? "Atualização Disponível" : "Update Available"}</span>
          </div>
          {!busy && (
            <button
              onClick={onClose}
              style={{ color: theme.textMuted }}
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X size={15} />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-4 flex flex-col gap-3.5">
          {/* Version badge row */}
          <div
            style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
            className="px-3.5 py-2.5 rounded-lg border flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{info.release_name}</div>
              <div
                style={{ color: theme.textMuted }}
                className="text-[11px] font-mono mt-0.5 flex items-center gap-1.5"
              >
                <span>v{info.current_version}</span>
                <span>→</span>
                <span style={{ color: theme.accentText }} className="font-semibold">
                  v{info.latest_version}
                </span>
              </div>
            </div>
            {info.asset_size > 0 && (
              <span
                style={{
                  backgroundColor: theme.accentSoft,
                  color: theme.accentText,
                }}
                className="px-2 py-0.5 rounded-full text-[11px] font-mono font-medium shrink-0"
              >
                {formatBytes(info.asset_size)}
              </span>
            )}
          </div>

          {/* Release notes */}
          {info.release_notes.trim().length > 0 && (
            <div className="flex flex-col gap-1">
              <div
                style={{ color: theme.textMuted }}
                className="text-[11px] font-semibold uppercase tracking-wider"
              >
                {isPt ? "Novidades desta versão" : "What's new"}
              </div>
              <div
                style={{
                  backgroundColor: theme.cardBg,
                  borderColor: theme.border,
                  color: theme.textSecondary,
                }}
                className="p-3 rounded-lg border text-xs leading-relaxed max-h-44 overflow-y-auto flux-scroll whitespace-pre-wrap font-sans"
              >
                {info.release_notes.trim()}
              </div>
            </div>
          )}

          {/* Download / install progress */}
          {busy && (
            <div
              style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
              className="p-3 rounded-lg border flex flex-col gap-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium flex items-center gap-1.5">
                  <RefreshCw size={13} className="animate-spin" style={{ color: theme.accent }} />
                  {installing
                    ? isPt
                      ? "Instalando atualização e reiniciando o VoltDM..."
                      : "Installing update and restarting VoltDM..."
                    : verifying
                      ? isPt
                        ? "Verificando integridade SHA-256 do instalador..."
                        : "Verifying installer SHA-256 integrity..."
                      : isPt
                        ? "Baixando instalador..."
                        : "Downloading installer..."}
                </span>
                <span className="font-mono text-[11px]" style={{ color: theme.accentText }}>
                  {percent.toFixed(0)}%
                </span>
              </div>
              <div
                style={{ backgroundColor: theme.trackBg }}
                className="h-2 rounded-full overflow-hidden"
              >
                <div
                  style={{
                    width: `${installing ? 100 : percent}%`,
                    backgroundColor: theme.accent,
                  }}
                  className="h-full rounded-full transition-all duration-150"
                />
              </div>
              {progress && !installing && (
                <div
                  style={{ color: theme.textMuted }}
                  className="flex items-center justify-between text-[11px] font-mono"
                >
                  <span>
                    {formatBytes(progress.downloaded)}
                    {progress.total > 0 ? ` / ${formatBytes(progress.total)}` : ""}
                  </span>
                  <span>{progress.speed > 0 ? formatSpeed(progress.speed) : ""}</span>
                </div>
              )}
            </div>
          )}

          {/* Error */}
          {error && (
            <div className="p-2.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-500 text-xs flex items-start gap-2">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span className="break-words">{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{ borderColor: theme.border }}
          className="px-4 py-3 border-t flex items-center justify-between gap-2"
        >
          <button
            onClick={onOpenReleasePage}
            disabled={busy}
            style={{ color: theme.textMuted }}
            className="text-xs flex items-center gap-1.5 hover:underline disabled:opacity-50"
          >
            <ExternalLink size={12} />
            <span>{isPt ? "Ver no GitHub" : "View on GitHub"}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              disabled={busy}
              style={{
                backgroundColor: theme.btnSecondaryBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
              className="px-3.5 py-1.5 rounded-md border text-xs font-medium disabled:opacity-50"
            >
              {isPt ? "Depois" : "Later"}
            </button>

            {info.download_url && info.asset_name ? (
              <button
                onClick={onConfirmInstall}
                disabled={busy}
                style={{
                  backgroundColor: theme.accent,
                  color: theme.accentFg ?? "#ffffff",
                }}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
              >
                <Download size={13} />
                <span>
                  {installing
                    ? isPt
                      ? "Instalando..."
                      : "Installing..."
                    : verifying
                      ? isPt
                        ? "Verificando SHA-256..."
                        : "Verifying SHA-256..."
                      : downloading
                        ? isPt
                          ? "Baixando..."
                          : "Downloading..."
                        : isPt
                          ? "Baixar e Instalar"
                          : "Download & Install"}
                </span>
              </button>
            ) : (
              <button
                onClick={onOpenReleasePage}
                style={{
                  backgroundColor: theme.accent,
                  color: theme.accentFg ?? "#ffffff",
                }}
                className="px-3.5 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1.5"
              >
                <ExternalLink size={13} />
                <span>{isPt ? "Baixar no GitHub" : "Download on GitHub"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
