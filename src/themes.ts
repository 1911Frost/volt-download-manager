import { DarkThemeId, LightThemeId, ThemeId } from "./types";

export interface ThemePalette {
  id: ThemeId;
  name: string;
  isDark: boolean;
  windowBg: string;
  titlebarBg: string;
  sidebarBg: string;
  mainBg: string;
  panelBg: string;
  cardBg: string;
  cardHover: string;
  cardSelected: string;
  inputBg: string;
  modalBg: string;
  modalSidebarBg: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentText: string;
  accentFg?: string;
  btnSecondaryBg: string;
  btnSecondaryHover: string;
  splitterBg: string;
  splitterGrip: string;
  scrollThumb: string;
  scrollThumbHover: string;
  logBg: string;
  trackBg: string;
  chartBg: string;
}

function makeDark(
  id: DarkThemeId,
  name: string,
  base: {
    win: string;
    bar: string;
    side: string;
    main: string;
    panel: string;
    card: string;
    border: string;
    accent: string;
    accentSoft: string;
    splitter: string;
  }
): ThemePalette {
  return {
    id,
    name,
    isDark: true,
    windowBg: base.win,
    titlebarBg: base.bar,
    sidebarBg: base.side,
    mainBg: base.main,
    panelBg: base.panel,
    cardBg: base.card,
    cardHover: base.panel,
    cardSelected: base.accentSoft,
    inputBg: base.bar,
    modalBg: base.panel,
    modalSidebarBg: base.side,
    border: base.border,
    borderStrong: base.splitter,
    textPrimary: "#f3f4f6",
    textSecondary: "#c2c7d0",
    textMuted: "#8b929e",
    accent: base.accent,
    accentHover: base.accent,
    accentSoft: base.accentSoft,
    accentText: base.accent,
    btnSecondaryBg: base.card,
    btnSecondaryHover: base.panel,
    splitterBg: base.splitter,
    splitterGrip: "#6b7280",
    scrollThumb: "rgba(255, 255, 255, 0.18)",
    scrollThumbHover: "rgba(255, 255, 255, 0.34)",
    logBg: base.bar,
    trackBg: base.border,
    chartBg: base.win,
  };
}

function makeLight(
  id: LightThemeId,
  name: string,
  base: {
    win: string;
    bar: string;
    side: string;
    main: string;
    panel: string;
    card: string;
    border: string;
    accent: string;
    accentSoft: string;
    splitter: string;
  }
): ThemePalette {
  return {
    id,
    name,
    isDark: false,
    windowBg: base.win,
    titlebarBg: base.bar,
    sidebarBg: base.side,
    mainBg: base.main,
    panelBg: base.panel,
    cardBg: base.card,
    cardHover: base.panel,
    cardSelected: base.accentSoft,
    inputBg: "#ffffff",
    modalBg: "#ffffff",
    modalSidebarBg: base.side,
    border: base.border,
    borderStrong: base.splitter,
    textPrimary: "#18181b",
    textSecondary: "#4b5563",
    textMuted: "#71717a",
    accent: base.accent,
    accentHover: base.accent,
    accentSoft: base.accentSoft,
    accentText: base.accent,
    btnSecondaryBg: base.bar,
    btnSecondaryHover: base.border,
    splitterBg: base.splitter,
    splitterGrip: "#9ca3af",
    scrollThumb: "rgba(0, 0, 0, 0.18)",
    scrollThumbHover: "rgba(0, 0, 0, 0.34)",
    logBg: base.panel,
    trackBg: base.border,
    chartBg: base.panel,
  };
}

export const DARK_THEMES: Record<DarkThemeId, ThemePalette> = {
  win11_dark: makeDark("win11_dark", "Win11 Dark", {
    win: "#202020", bar: "#1b1b1b", side: "#222222", main: "#272727", panel: "#202020",
    card: "#2c2c2c", border: "#383838", accent: "#4cc2ff", accentSoft: "rgba(76, 194, 255, 0.16)", splitter: "#3b3b3b",
  }),
  neutral_gray: makeDark("neutral_gray", "Neutral Gray", {
    win: "#2b2b2b", bar: "#242424", side: "#292929", main: "#313131", panel: "#2a2a2a",
    card: "#383838", border: "#464646", accent: "#9ca3af", accentSoft: "rgba(156, 163, 175, 0.18)", splitter: "#484848",
  }),
  oled_obsidian: makeDark("oled_obsidian", "OLED Obsidian", {
    win: "#09090b", bar: "#050507", side: "#0c0c0f", main: "#111115", panel: "#0b0b0e",
    card: "#17171d", border: "#24242d", accent: "#38bdf8", accentSoft: "rgba(56, 189, 248, 0.16)", splitter: "#27272a",
  }),
  nordic_slate: makeDark("nordic_slate", "Nordic Slate", {
    win: "#242933", bar: "#1e222a", side: "#272c37", main: "#2e3440", panel: "#262b36",
    card: "#353c4a", border: "#434c5e", accent: "#88c0d0", accentSoft: "rgba(136, 192, 208, 0.18)", splitter: "#4c566a",
  }),
  tokyo_night: makeDark("tokyo_night", "Tokyo Night", {
    win: "#1a1b26", bar: "#15161e", side: "#1d1e2b", main: "#222433", panel: "#1b1d29",
    card: "#292c3d", border: "#363a52", accent: "#7aa2f7", accentSoft: "rgba(122, 162, 247, 0.18)", splitter: "#3b4261",
  }),
  catppuccin_mocha: makeDark("catppuccin_mocha", "Catppuccin Mocha", {
    win: "#1e1e2e", bar: "#181825", side: "#1b1b2b", main: "#242438", panel: "#1e1e2e",
    card: "#313244", border: "#45475a", accent: "#89b4fa", accentSoft: "rgba(137, 180, 250, 0.18)", splitter: "#45475a",
  }),
  dracula_dusk: makeDark("dracula_dusk", "Dracula Dusk", {
    win: "#282a36", bar: "#21222c", side: "#252732", main: "#2d2f3d", panel: "#262834",
    card: "#343746", border: "#44475a", accent: "#bd93f9", accentSoft: "rgba(189, 147, 249, 0.18)", splitter: "#44475a",
  }),
  cyber_graphite: makeDark("cyber_graphite", "Cyber Graphite", {
    win: "#15191d", bar: "#101417", side: "#181d22", main: "#1d2329", panel: "#161b20",
    card: "#232a32", border: "#303944", accent: "#2dd4bf", accentSoft: "rgba(45, 212, 191, 0.16)", splitter: "#374151",
  }),
  amber_foundry: makeDark("amber_foundry", "Amber Foundry", {
    win: "#1f1b18", bar: "#181512", side: "#231f1b", main: "#292420", panel: "#201c19",
    card: "#322c27", border: "#433b35", accent: "#f59e0b", accentSoft: "rgba(245, 158, 11, 0.18)", splitter: "#4b423b",
  }),
  forest_terminal: makeDark("forest_terminal", "Forest Terminal", {
    win: "#151e1a", bar: "#101714", side: "#18221e", main: "#1d2924", panel: "#16201c",
    card: "#24332d", border: "#32463e", accent: "#34d399", accentSoft: "rgba(52, 211, 153, 0.16)", splitter: "#3b5248",
  }),
  crimson_carbon: makeDark("crimson_carbon", "Crimson Carbon", {
    win: "#1d1719", bar: "#161113", side: "#211a1d", main: "#282023", panel: "#1f181b",
    card: "#31272b", border: "#44363c", accent: "#fb7185", accentSoft: "rgba(251, 113, 133, 0.16)", splitter: "#4c3d43",
  }),
  arc_dark: makeDark("arc_dark", "Arc-Dark", {
    win: "#383c4a", bar: "#2f343f", side: "#353945", main: "#404552", panel: "#383c4a",
    card: "#444a58", border: "#4b5162", accent: "#5294e2", accentSoft: "rgba(82, 148, 226, 0.20)", splitter: "#4f5666",
  }),
};

export const LIGHT_THEMES: Record<LightThemeId, ThemePalette> = {
  win11_light: makeLight("win11_light", "Win11 Light", {
    win: "#f3f3f3", bar: "#ececec", side: "#f6f6f6", main: "#ffffff", panel: "#f9f9f9",
    card: "#ffffff", border: "#e2e2e2", accent: "#0067c0", accentSoft: "rgba(0, 103, 192, 0.10)", splitter: "#dcdcdc",
  }),
  paper_crisp: makeLight("paper_crisp", "Paper Crisp", {
    win: "#f8fafc", bar: "#f1f5f9", side: "#f8fafc", main: "#ffffff", panel: "#f8fafc",
    card: "#ffffff", border: "#e2e8f0", accent: "#2563eb", accentSoft: "rgba(37, 99, 235, 0.10)", splitter: "#cbd5e1",
  }),
  warm_alabaster: makeLight("warm_alabaster", "Warm Alabaster", {
    win: "#f6f4ef", bar: "#eeeae2", side: "#f4f1ea", main: "#fcfbf8", panel: "#f5f2eb",
    card: "#ffffff", border: "#e5e0d5", accent: "#0f766e", accentSoft: "rgba(15, 118, 110, 0.11)", splitter: "#d6d0c4",
  }),
  frost_mist: makeLight("frost_mist", "Frost Mist", {
    win: "#eff4f8", bar: "#e5edf4", side: "#edf3f8", main: "#f9fbfd", panel: "#f1f6fa",
    card: "#ffffff", border: "#d6e2ec", accent: "#0284c7", accentSoft: "rgba(2, 132, 199, 0.11)", splitter: "#c5d4e0",
  }),
  sage_linen: makeLight("sage_linen", "Sage Linen", {
    win: "#f1f5f2", bar: "#e6ece7", side: "#eef3ef", main: "#fafcfa", panel: "#f2f6f3",
    card: "#ffffff", border: "#d7e2da", accent: "#15803d", accentSoft: "rgba(21, 128, 61, 0.11)", splitter: "#c6d3ca",
  }),
  sandstone: makeLight("sandstone", "Sandstone", {
    win: "#f5f0ea", bar: "#ebe3d9", side: "#f2ece4", main: "#fcf9f5", panel: "#f5efe7",
    card: "#ffffff", border: "#e2d7c8", accent: "#b45309", accentSoft: "rgba(180, 83, 9, 0.11)", splitter: "#d4c5b2",
  }),
  latte_breeze: makeLight("latte_breeze", "Latte Breeze", {
    win: "#eff1f5", bar: "#e6e9ef", side: "#eceef4", main: "#f8f9fc", panel: "#f0f2f7",
    card: "#ffffff", border: "#dce0e8", accent: "#1e66f5", accentSoft: "rgba(30, 102, 245, 0.10)", splitter: "#ccd1dc",
  }),
  solarized_day: makeLight("solarized_day", "Solarized Day", {
    win: "#eee8d5", bar: "#e4ddc8", side: "#ebe5d1", main: "#fdf6e3", panel: "#f3edd9",
    card: "#fbf6e8", border: "#dcd4be", accent: "#268bd2", accentSoft: "rgba(38, 139, 210, 0.12)", splitter: "#cfc6ae",
  }),
  rose_quartz: makeLight("rose_quartz", "Rose Quartz", {
    win: "#f7f1f3", bar: "#efe6ea", side: "#f5eef1", main: "#fdfafc", panel: "#f8f2f5",
    card: "#ffffff", border: "#e7d8df", accent: "#be185d", accentSoft: "rgba(190, 24, 93, 0.10)", splitter: "#d9c6cf",
  }),
  sky_drafting: makeLight("sky_drafting", "Sky Drafting", {
    win: "#edf2f7", bar: "#e2e8f0", side: "#ebf0f5", main: "#f8fafc", panel: "#f1f5f9",
    card: "#ffffff", border: "#cbd5e1", accent: "#1d4ed8", accentSoft: "rgba(29, 78, 216, 0.10)", splitter: "#b8c4d4",
  }),
  mono_ink: makeLight("mono_ink", "Mono Ink", {
    win: "#f2f2f2", bar: "#e5e5e5", side: "#efefef", main: "#ffffff", panel: "#f5f5f5",
    card: "#ffffff", border: "#dcdcdc", accent: "#18181b", accentSoft: "rgba(24, 24, 27, 0.10)", splitter: "#c9c9c9",
  }),
  arc_light: makeLight("arc_light", "Arc-Light", {
    win: "#f5f6f7", bar: "#e7e8eb", side: "#f5f6f7", main: "#ffffff", panel: "#f5f6f7",
    card: "#ffffff", border: "#dcdfe3", accent: "#5294e2", accentSoft: "rgba(82, 148, 226, 0.12)", splitter: "#cfd6e6",
  }),
};

export const THEMES: Record<ThemeId, ThemePalette> = {
  ...DARK_THEMES,
  ...LIGHT_THEMES,
};

function computeAccentFg(hex: string): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#ffffff";
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return lum > 0.36 ? "#0b1120" : "#ffffff";
}

export function resolveTheme(id: string | undefined): ThemePalette {
  let base: ThemePalette;
  if (!id || id === "light") base = THEMES.win11_light;
  else if (id === "win11dark") base = THEMES.win11_dark;
  else if (id === "neutralgray") base = THEMES.neutral_gray;
  else base = THEMES[id as ThemeId] ?? THEMES.win11_light;
  return { ...base, accentFg: computeAccentFg(base.accent) };
}
