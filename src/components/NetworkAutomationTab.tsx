import React, { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Clock, FolderOpen, Globe, Plus, Shield, Trash2, Clipboard } from "lucide-react";
import { ThemePalette } from "../themes";
import { AppSettings, DomainRule, ProxyConfig, ScheduleConfig } from "../types";

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const DEFAULT_PROXY: ProxyConfig = {
  mode: "system",
  protocol: "http",
  host: "",
  port: 8080,
  username: "",
  password: "",
};

const DEFAULT_SCHEDULE: ScheduleConfig = {
  enabled: false,
  start_time: "02:00",
  stop_time: "07:00",
  speed_schedule_enabled: false,
  speed_start_time: "08:00",
  speed_end_time: "23:00",
  scheduled_speed_limit_mbps: 5,
};

interface NetworkAutomationTabProps {
  settings: AppSettings;
  theme: ThemePalette;
  isPt: boolean;
  onUpdate: (patch: Partial<AppSettings>) => void;
}

export const NetworkAutomationTab: React.FC<NetworkAutomationTabProps> = ({
  settings,
  theme,
  isPt,
  onUpdate,
}) => {
  const proxy: ProxyConfig = { ...DEFAULT_PROXY, ...(settings.proxy ?? {}) };
  const schedule: ScheduleConfig = { ...DEFAULT_SCHEDULE, ...(settings.schedule ?? {}) };
  const rules: DomainRule[] = settings.domain_rules ?? [];

  const [newDomain, setNewDomain] = useState("");
  const [newRuleDir, setNewRuleDir] = useState("");
  const [newRuleConns, setNewRuleConns] = useState(0);
  const [newRuleBypass, setNewRuleBypass] = useState(false);

  const updateProxy = (patch: Partial<ProxyConfig>) =>
    onUpdate({ proxy: { ...proxy, ...patch } });

  const updateSchedule = (patch: Partial<ScheduleConfig>) =>
    onUpdate({ schedule: { ...schedule, ...patch } });

  const handleAddRule = () => {
    const cleanDomain = newDomain
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "")
      .toLowerCase();
    if (!cleanDomain) return;
    const filtered = rules.filter((r) => r.domain.toLowerCase() !== cleanDomain);
    onUpdate({
      domain_rules: [
        ...filtered,
        {
          domain: cleanDomain,
          save_directory: newRuleDir.trim(),
          max_connections: Math.max(0, Math.min(32, newRuleConns)),
          bypass_proxy: newRuleBypass,
        },
      ],
    });
    setNewDomain("");
    setNewRuleDir("");
    setNewRuleConns(0);
    setNewRuleBypass(false);
  };

  return (
    <div className="flex flex-col gap-5 text-xs">
      {/* 1. SCHEDULER */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Clock size={14} style={{ color: theme.accent }} />
          <h3 className="font-semibold text-sm">
            {isPt ? "Agendador (Scheduler)" : "Download Scheduler"}
          </h3>
        </div>

        <div
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
          className="p-3 rounded-lg border flex flex-col gap-3"
        >
          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="font-medium">
                {isPt ? "Agendar início e pausa da fila" : "Schedule queue start & pause"}
              </div>
              <div style={{ color: theme.textMuted }} className="text-[11px]">
                {isPt
                  ? "Retoma downloads automaticamente no horário inicial e pausa no horário final."
                  : "Automatically resumes downloads at start time and pauses at stop time."}
              </div>
            </div>
            <input
              type="checkbox"
              checked={schedule.enabled}
              onChange={(e) => updateSchedule({ enabled: e.target.checked })}
            />
          </label>

          {schedule.enabled && (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label style={{ color: theme.textMuted }} className="block text-[11px] mb-1">
                  {isPt ? "Iniciar às" : "Start at"}
                </label>
                <input
                  type="time"
                  value={schedule.start_time}
                  onChange={(e) => updateSchedule({ start_time: e.target.value })}
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="w-full h-8 px-2.5 rounded-md border font-mono text-xs outline-none"
                />
              </div>
              <div>
                <label style={{ color: theme.textMuted }} className="block text-[11px] mb-1">
                  {isPt ? "Pausar às" : "Pause at"}
                </label>
                <input
                  type="time"
                  value={schedule.stop_time}
                  onChange={(e) => updateSchedule({ stop_time: e.target.value })}
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="w-full h-8 px-2.5 rounded-md border font-mono text-xs outline-none"
                />
              </div>
            </div>
          )}

          <div style={{ borderColor: theme.border }} className="border-t pt-3 flex flex-col gap-2.5">
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <div>
                <div className="font-medium">
                  {isPt ? "Limite de velocidade por horário" : "Scheduled speed limit window"}
                </div>
                <div style={{ color: theme.textMuted }} className="text-[11px]">
                  {isPt
                    ? "Limita a banda durante o horário configurado e restaura o padrão fora dele."
                    : "Caps bandwidth during the window and restores your default limit outside it."}
                </div>
              </div>
              <input
                type="checkbox"
                checked={schedule.speed_schedule_enabled}
                onChange={(e) => updateSchedule({ speed_schedule_enabled: e.target.checked })}
              />
            </label>

            {schedule.speed_schedule_enabled && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label style={{ color: theme.textMuted }} className="block text-[11px] mb-1">
                    {isPt ? "Das" : "From"}
                  </label>
                  <input
                    type="time"
                    value={schedule.speed_start_time}
                    onChange={(e) => updateSchedule({ speed_start_time: e.target.value })}
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    }}
                    className="w-full h-8 px-2 rounded-md border font-mono text-xs outline-none"
                  />
                </div>
                <div>
                  <label style={{ color: theme.textMuted }} className="block text-[11px] mb-1">
                    {isPt ? "Até" : "Until"}
                  </label>
                  <input
                    type="time"
                    value={schedule.speed_end_time}
                    onChange={(e) => updateSchedule({ speed_end_time: e.target.value })}
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    }}
                    className="w-full h-8 px-2 rounded-md border font-mono text-xs outline-none"
                  />
                </div>
                <div>
                  <label style={{ color: theme.textMuted }} className="block text-[11px] mb-1">
                    {isPt ? "Limite (MB/s)" : "Cap (MB/s)"}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    value={schedule.scheduled_speed_limit_mbps}
                    onChange={(e) =>
                      updateSchedule({
                        scheduled_speed_limit_mbps: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    style={{
                      backgroundColor: theme.inputBg,
                      borderColor: theme.border,
                      color: theme.textPrimary,
                    }}
                    className="w-full h-8 px-2 rounded-md border font-mono text-xs outline-none"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. PROXY */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Shield size={14} style={{ color: theme.accent }} />
          <h3 className="font-semibold text-sm">
            {isPt ? "Proxy de Rede (HTTP / SOCKS5)" : "Network Proxy (HTTP / SOCKS5)"}
          </h3>
        </div>

        <div
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
          className="p-3 rounded-lg border flex flex-col gap-3"
        >
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: "system", label: isPt ? "Sistema" : "System" },
                { id: "none", label: isPt ? "Sem proxy" : "Direct (None)" },
                { id: "manual", label: "Manual" },
              ] as const
            ).map((m) => {
              const active = proxy.mode === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => updateProxy({ mode: m.id })}
                  style={{
                    backgroundColor: active ? theme.accentSoft : theme.inputBg,
                    borderColor: active ? theme.accent : theme.border,
                    color: active ? theme.accentText : theme.textPrimary,
                  }}
                  className="py-1.5 rounded-md border text-xs font-medium"
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {proxy.mode === "manual" && (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-12 gap-2">
                <select
                  value={proxy.protocol}
                  onChange={(e) => updateProxy({ protocol: e.target.value as "http" | "socks5" })}
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="col-span-3 h-8 px-2 rounded-md border text-xs outline-none"
                >
                  <option value="http">HTTP</option>
                  <option value="socks5">SOCKS5</option>
                </select>
                <input
                  type="text"
                  value={proxy.host}
                  onChange={(e) => updateProxy({ host: e.target.value })}
                  placeholder="127.0.0.1"
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="col-span-6 h-8 px-2.5 rounded-md border font-mono text-xs outline-none"
                />
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={proxy.port}
                  onChange={(e) => updateProxy({ port: Number(e.target.value) || 8080 })}
                  placeholder="8080"
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="col-span-3 h-8 px-2 rounded-md border font-mono text-xs outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={proxy.username}
                  onChange={(e) => updateProxy({ username: e.target.value })}
                  placeholder={isPt ? "Usuário (opcional)" : "Username (optional)"}
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="h-8 px-2.5 rounded-md border text-xs outline-none"
                />
                <input
                  type="password"
                  value={proxy.password}
                  onChange={(e) => updateProxy({ password: e.target.value })}
                  placeholder={isPt ? "Senha (opcional)" : "Password (optional)"}
                  style={{
                    backgroundColor: theme.inputBg,
                    borderColor: theme.border,
                    color: theme.textPrimary,
                  }}
                  className="h-8 px-2.5 rounded-md border text-xs outline-none"
                />
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. DOMAIN RULES */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Globe size={14} style={{ color: theme.accent }} />
          <h3 className="font-semibold text-sm">
            {isPt ? "Regras por Domínio" : "Domain Rules"}
          </h3>
        </div>

        <div
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
          className="p-3 rounded-lg border flex flex-col gap-2.5"
        >
          <div className="grid grid-cols-12 gap-2">
            <input
              type="text"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              placeholder="github.com"
              style={{
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
              className="col-span-5 h-8 px-2.5 rounded-md border font-mono text-xs outline-none"
            />
            <div className="col-span-5 flex items-center gap-1">
              <input
                type="text"
                value={newRuleDir}
                onChange={(e) => setNewRuleDir(e.target.value)}
                placeholder={isPt ? "Pasta (opcional)" : "Folder (optional)"}
                style={{
                  backgroundColor: theme.inputBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="flex-1 min-w-0 h-8 px-2 rounded-md border font-mono text-[11px] outline-none"
              />
              <button
                onClick={async () => {
                  if (!isTauri()) return;
                  const picked = await invoke<string | null>("pick_download_folder").catch(() => null);
                  if (picked) setNewRuleDir(picked);
                }}
                style={{
                  backgroundColor: theme.btnSecondaryBg,
                  borderColor: theme.border,
                  color: theme.textPrimary,
                }}
                className="h-8 px-2 rounded-md border shrink-0"
                title={isPt ? "Escolher pasta" : "Pick folder"}
              >
                <FolderOpen size={13} />
              </button>
            </div>
            <input
              type="number"
              min={0}
              max={32}
              value={newRuleConns}
              onChange={(e) => setNewRuleConns(Math.max(0, Math.min(32, Number(e.target.value) || 0)))}
              title={isPt ? "Máx. conexões (0 = Auto)" : "Max connections (0 = Auto)"}
              style={{
                backgroundColor: theme.inputBg,
                borderColor: theme.border,
                color: theme.textPrimary,
              }}
              className="col-span-2 h-8 px-2 rounded-md border font-mono text-xs outline-none text-center"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 cursor-pointer text-[11px]">
              <input
                type="checkbox"
                checked={newRuleBypass}
                onChange={(e) => setNewRuleBypass(e.target.checked)}
              />
              <span style={{ color: theme.textSecondary }}>
                {isPt ? "Ignorar proxy neste domínio (0 con = Auto)" : "Bypass proxy for this domain (0 conn = Auto)"}
              </span>
            </label>
            <button
              onClick={handleAddRule}
              disabled={!newDomain.trim()}
              style={{ backgroundColor: theme.accent, color: theme.accentFg ?? "#ffffff" }}
              className="px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Plus size={12} />
              <span>{isPt ? "Adicionar" : "Add Rule"}</span>
            </button>
          </div>

          {rules.length > 0 && (
            <div style={{ borderColor: theme.border }} className="border-t pt-2 flex flex-col gap-1.5">
              {rules.map((r) => (
                <div
                  key={r.domain}
                  style={{ backgroundColor: theme.inputBg, borderColor: theme.border }}
                  className="px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-semibold">{r.domain}</span>
                    {r.max_connections > 0 && (
                      <span
                        style={{ backgroundColor: theme.accentSoft, color: theme.accentText }}
                        className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                      >
                        {r.max_connections} conn
                      </span>
                    )}
                    {r.bypass_proxy && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 text-[10px]">
                        Direct
                      </span>
                    )}
                    {r.save_directory && (
                      <span style={{ color: theme.textMuted }} className="font-mono truncate max-w-[180px]">
                        → {r.save_directory}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() =>
                      onUpdate({ domain_rules: rules.filter((x) => x.domain !== r.domain) })
                    }
                    className="text-red-500 hover:opacity-80 p-1 shrink-0"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. CLIPBOARD WATCHER */}
      <section className="flex flex-col gap-2">
        <div
          style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
          className="p-3 rounded-lg border flex items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <Clipboard size={15} style={{ color: theme.accent }} className="mt-0.5 shrink-0" />
            <div>
              <div className="font-medium">
                {isPt ? "Monitorar área de transferência (opcional)" : "Clipboard Watcher (optional)"}
              </div>
              <div style={{ color: theme.textMuted }} className="text-[11px]">
                {isPt
                  ? "Desativado por padrão. Quando ativo, exibe um banner discreto se você copiar um link direto de arquivo."
                  : "Disabled by default. When enabled, shows a subtle banner when you copy a direct file URL."}
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(settings.clipboard_watcher)}
            onChange={(e) => onUpdate({ clipboard_watcher: e.target.checked })}
          />
        </div>
      </section>
    </div>
  );
};
