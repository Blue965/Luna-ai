/**
 * Thèmes d'apparence de Luna Desktop.
 *
 * Les couleurs sont stockées localement sur l'appareil (localStorage) et
 * appliquées via des variables CSS sur la racine du document. Aucun réglage
 * n'est envoyé au serveur Luna.
 */

export interface LunaTheme {
  id: string;
  label: string;
  description: string;
  /** Aperçu : fond, panneau, accent, éclat secondaire. */
  swatches: [string, string, string, string];
  bg: string;
  bgRgb: string;
  sidebar: string;
  panel: string;
  panelRgb: string;
  raised: string;
  ink: string;
  inkStrong: string;
  muted: string;
  mutedStrong: string;
  lineRgb: string;
  accent: string;
  accentRgb: string;
  deepRgb: string;
  softRgb: string;
  accentStrong: string;
  accentText: string;
  accentInk: string;
  accentPale: string;
  action: string;
  cyan: string;
  cyanRgb: string;
  titlebar: string;
  titlebarLine: string;
  titlebarLineStrong: string;
  titlebarHover: string;
}

export const LUNA_THEMES: readonly LunaTheme[] = [
  {
    id: "nocturne",
    label: "Nocturne",
    description: "Le violet historique de Luna.",
    swatches: ["#07070c", "#101019", "#8b5cf6", "#22d3ee"],
    bg: "#07070c",
    bgRgb: "7 7 12",
    sidebar: "#0b0b12",
    panel: "#101019",
    panelRgb: "14 14 23",
    raised: "#171826",
    ink: "#f4f4fb",
    inkStrong: "#fafaff",
    muted: "#8f8fa8",
    mutedStrong: "#c9c9dc",
    lineRgb: "255 255 255",
    accent: "#8b5cf6",
    accentRgb: "139 92 246",
    deepRgb: "124 58 237",
    softRgb: "167 139 250",
    accentStrong: "#7c3aed",
    accentText: "#a78bfa",
    accentInk: "#c4b5fd",
    accentPale: "#ede9fe",
    action: "#6d3fe8",
    cyan: "#22d3ee",
    cyanRgb: "34 211 238",
    titlebar: "#131721",
    titlebarLine: "#303547",
    titlebarLineStrong: "#454a5e",
    titlebarHover: "#353a4c",
  },
  {
    id: "obsidian",
    label: "Noir & argent",
    description: "Monochrome profond, accents métalliques.",
    swatches: ["#0a0a0b", "#18181b", "#a1a1aa", "#e4e4e7"],
    bg: "#0a0a0b",
    bgRgb: "10 10 11",
    sidebar: "#111113",
    panel: "#18181b",
    panelRgb: "24 24 27",
    raised: "#232327",
    ink: "#f4f4f5",
    inkStrong: "#fafafa",
    muted: "#a1a1aa",
    mutedStrong: "#d4d4d8",
    lineRgb: "255 255 255",
    accent: "#9ca3af",
    accentRgb: "156 163 175",
    deepRgb: "82 82 91",
    softRgb: "212 212 216",
    accentStrong: "#6b7280",
    accentText: "#d4d4d8",
    accentInk: "#f4f4f5",
    accentPale: "#fafafa",
    action: "#4b5563",
    cyan: "#e4e4e7",
    cyanRgb: "228 228 231",
    titlebar: "#18181b",
    titlebarLine: "#3f3f46",
    titlebarLineStrong: "#52525b",
    titlebarHover: "#27272a",
  },
  {
    id: "graphite",
    label: "Graphite",
    description: "Gris ardoise doux et lumineux.",
    swatches: ["#0b0f14", "#151c25", "#94a3b8", "#7dd3fc"],
    bg: "#0b0f14",
    bgRgb: "11 15 20",
    sidebar: "#10151c",
    panel: "#151c25",
    panelRgb: "21 28 37",
    raised: "#1d2632",
    ink: "#edf2f7",
    inkStrong: "#f8fafc",
    muted: "#8b98a9",
    mutedStrong: "#cbd5e1",
    lineRgb: "226 232 240",
    accent: "#94a3b8",
    accentRgb: "148 163 184",
    deepRgb: "71 85 105",
    softRgb: "203 213 225",
    accentStrong: "#64748b",
    accentText: "#cbd5e1",
    accentInk: "#e2e8f0",
    accentPale: "#f1f5f9",
    action: "#475569",
    cyan: "#7dd3fc",
    cyanRgb: "125 211 252",
    titlebar: "#151c25",
    titlebarLine: "#334155",
    titlebarLineStrong: "#475569",
    titlebarHover: "#1d2632",
  },
  {
    id: "ocean",
    label: "Océan",
    description: "Bleu profond et reflets azur.",
    swatches: ["#050b17", "#0b1829", "#3b82f6", "#38bdf8"],
    bg: "#050b17",
    bgRgb: "5 11 23",
    sidebar: "#071120",
    panel: "#0b1829",
    panelRgb: "11 24 41",
    raised: "#12233a",
    ink: "#eef5ff",
    inkStrong: "#f8fbff",
    muted: "#85a3c7",
    mutedStrong: "#bfd7f5",
    lineRgb: "210 230 255",
    accent: "#3b82f6",
    accentRgb: "59 130 246",
    deepRgb: "29 78 216",
    softRgb: "147 197 253",
    accentStrong: "#2563eb",
    accentText: "#93c5fd",
    accentInk: "#bfdbfe",
    accentPale: "#dbeafe",
    action: "#1d4ed8",
    cyan: "#38bdf8",
    cyanRgb: "56 189 248",
    titlebar: "#0b1829",
    titlebarLine: "#1e3a5f",
    titlebarLineStrong: "#2c5282",
    titlebarHover: "#162b47",
  },
  {
    id: "neon",
    label: "Futuriste",
    description: "Néon turquoise et éclats cyber.",
    swatches: ["#020b0b", "#071a1a", "#00d9a6", "#22d3ee"],
    bg: "#020b0b",
    bgRgb: "2 11 11",
    sidebar: "#041212",
    panel: "#071a1a",
    panelRgb: "7 26 26",
    raised: "#0c2929",
    ink: "#e8fffb",
    inkStrong: "#f5fffd",
    muted: "#74b8b0",
    mutedStrong: "#a9e6dd",
    lineRgb: "210 255 245",
    accent: "#00d9a6",
    accentRgb: "0 217 166",
    deepRgb: "0 150 136",
    softRgb: "94 234 212",
    accentStrong: "#00b894",
    accentText: "#5eead4",
    accentInk: "#99f6e4",
    accentPale: "#ccfbf1",
    action: "#0d9488",
    cyan: "#22d3ee",
    cyanRgb: "34 211 238",
    titlebar: "#071a1a",
    titlebarLine: "#114747",
    titlebarLineStrong: "#1b6b68",
    titlebarHover: "#0c2929",
  },
  {
    id: "emerald",
    label: "Émeraude",
    description: "Vert forêt frais et naturel.",
    swatches: ["#04110b", "#0a2318", "#22c55e", "#34d399"],
    bg: "#04110b",
    bgRgb: "4 17 11",
    sidebar: "#071a12",
    panel: "#0a2318",
    panelRgb: "10 35 24",
    raised: "#103021",
    ink: "#edfdf4",
    inkStrong: "#f7fffb",
    muted: "#7fb59c",
    mutedStrong: "#b7e4ce",
    lineRgb: "220 255 238",
    accent: "#22c55e",
    accentRgb: "34 197 94",
    deepRgb: "21 128 61",
    softRgb: "134 239 172",
    accentStrong: "#16a34a",
    accentText: "#86efac",
    accentInk: "#bbf7d0",
    accentPale: "#dcfce7",
    action: "#15803d",
    cyan: "#34d399",
    cyanRgb: "52 211 153",
    titlebar: "#0a2318",
    titlebarLine: "#1b4d37",
    titlebarLineStrong: "#2a6b4e",
    titlebarHover: "#103021",
  },
  {
    id: "sunset",
    label: "Coucher de soleil",
    description: "Orange chaud et lueur ambrée.",
    swatches: ["#120905", "#23120a", "#f97316", "#fbbf24"],
    bg: "#120905",
    bgRgb: "18 9 5",
    sidebar: "#1a0d07",
    panel: "#23120a",
    panelRgb: "35 18 10",
    raised: "#301a10",
    ink: "#fff3ea",
    inkStrong: "#fffaf5",
    muted: "#c49a83",
    mutedStrong: "#e8c7b4",
    lineRgb: "255 235 220",
    accent: "#f97316",
    accentRgb: "249 115 22",
    deepRgb: "194 65 12",
    softRgb: "253 186 116",
    accentStrong: "#ea580c",
    accentText: "#fdba74",
    accentInk: "#fed7aa",
    accentPale: "#ffedd5",
    action: "#c2410c",
    cyan: "#fbbf24",
    cyanRgb: "251 191 36",
    titlebar: "#23120a",
    titlebarLine: "#5b2f1b",
    titlebarLineStrong: "#7c4125",
    titlebarHover: "#301a10",
  },
  {
    id: "rose",
    label: "Rose néon",
    description: "Magenta vibrant et rose vif.",
    swatches: ["#120711", "#230d20", "#ec4899", "#f472b6"],
    bg: "#120711",
    bgRgb: "18 7 17",
    sidebar: "#1a0a18",
    panel: "#230d20",
    panelRgb: "35 13 32",
    raised: "#30142c",
    ink: "#fff0fa",
    inkStrong: "#fff7fd",
    muted: "#c18db3",
    mutedStrong: "#e8bcdb",
    lineRgb: "255 225 245",
    accent: "#ec4899",
    accentRgb: "236 72 153",
    deepRgb: "190 24 93",
    softRgb: "249 168 212",
    accentStrong: "#db2777",
    accentText: "#f9a8d4",
    accentInk: "#fbcfe8",
    accentPale: "#fce7f3",
    action: "#be185d",
    cyan: "#f472b6",
    cyanRgb: "244 114 182",
    titlebar: "#230d20",
    titlebarLine: "#5b2149",
    titlebarLineStrong: "#7d2d63",
    titlebarHover: "#30142c",
  },
];

export const DEFAULT_LUNA_THEME = "nocturne";
export const LUNA_THEME_STORAGE_KEY = "luna.desktop.theme.v1";
export const LUNA_THEME_EVENT = "luna:desktop-theme";

export function isLunaThemeId(value: unknown): value is string {
  return typeof value === "string" && LUNA_THEMES.some((theme) => theme.id === value);
}

export function getLunaTheme(id: string): LunaTheme {
  return LUNA_THEMES.find((theme) => theme.id === id) ?? LUNA_THEMES[0];
}

export function getStoredLunaTheme(): string {
  try {
    const value = window.localStorage.getItem(LUNA_THEME_STORAGE_KEY);
    return isLunaThemeId(value) ? value : DEFAULT_LUNA_THEME;
  } catch {
    return DEFAULT_LUNA_THEME;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace("#", "");
  const normalized =
    value.length === 3
      ? value
          .split("")
          .map((char) => char + char)
          .join("")
      : value.slice(0, 6);
  const parsed = Number.parseInt(normalized, 16);
  if (Number.isNaN(parsed)) return [0, 0, 0];
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, "0"))
    .join("")}`;
}

function mix(from: string, to: string, amount: number): string {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return toHex([
    a[0] + (b[0] - a[0]) * amount,
    a[1] + (b[1] - a[1]) * amount,
    a[2] + (b[2] - a[2]) * amount,
  ]);
}

function buildTokens(theme: LunaTheme): Record<string, string> {
  const accent = theme.accent;
  const white = "#ffffff";
  const black = "#000000";
  const line = (alpha: number) => `rgb(${theme.lineRgb} / ${alpha})`;

  const tokens: Record<string, string> = {
    "--luna-bg": theme.bg,
    "--luna-bg-rgb": theme.bgRgb,
    "--luna-base": theme.bg,
    "--luna-sidebar": theme.sidebar,
    "--luna-panel": theme.panel,
    "--luna-panel-rgb": theme.panelRgb,
    "--luna-raised": theme.raised,
    "--luna-ink": theme.ink,
    "--luna-ink-strong": theme.inkStrong,
    "--luna-muted": theme.muted,
    "--luna-muted-strong": theme.mutedStrong,
    "--luna-line": line(0.14),
    "--luna-line-rgb": theme.lineRgb,
    "--luna-accent": theme.accent,
    "--luna-accent-rgb": theme.accentRgb,
    "--luna-deep-rgb": theme.deepRgb,
    "--luna-soft-rgb": theme.softRgb,
    "--luna-accent-strong": theme.accentStrong,
    "--luna-accent-text": theme.accentText,
    "--luna-accent-ink": theme.accentInk,
    "--luna-accent-pale": theme.accentPale,
    "--luna-action": theme.action,
    "--luna-cyan": theme.cyan,
    "--luna-cyan-rgb": theme.cyanRgb,
    "--luna-titlebar": theme.titlebar,
    "--luna-titlebar-line": theme.titlebarLine,
    "--luna-titlebar-line-strong": theme.titlebarLineStrong,
    "--luna-titlebar-hover": theme.titlebarHover,

    // Palette zinc utilisée par les vues Tailwind (paramètres, cartes…).
    "--color-zinc-950": mix(theme.bg, black, 0.12),
    "--color-zinc-900": theme.panel,
    "--color-zinc-925": theme.panel,
    "--color-zinc-800": mix(theme.panel, theme.ink, 0.14),
    "--color-zinc-700": mix(theme.panel, theme.ink, 0.24),
    "--color-zinc-600": theme.muted,
    "--color-zinc-500": theme.muted,
    "--color-zinc-400": mix(theme.muted, theme.ink, 0.28),
    "--color-zinc-300": mix(theme.muted, theme.ink, 0.58),
    "--color-zinc-200": mix(theme.muted, theme.ink, 0.78),
    "--color-zinc-100": theme.ink,
    "--color-zinc-50": theme.inkStrong,

    // Palette violette des composants -> accent du thème.
    "--color-violet-50": mix(accent, white, 0.92),
    "--color-violet-100": mix(accent, white, 0.85),
    "--color-violet-200": mix(accent, white, 0.72),
    "--color-violet-300": mix(accent, white, 0.55),
    "--color-violet-400": mix(accent, white, 0.35),
    "--color-violet-500": accent,
    "--color-violet-600": mix(accent, black, 0.14),
    "--color-violet-700": mix(accent, black, 0.3),
    "--color-violet-800": mix(accent, black, 0.48),
    "--color-violet-900": mix(accent, black, 0.66),
    "--color-violet-950": mix(accent, black, 0.8),

    // Tokens shadcn / Radix (dialogues, menus, toasts).
    "--background": theme.bg,
    "--foreground": theme.ink,
    "--card": theme.panel,
    "--card-foreground": theme.ink,
    "--popover": theme.panel,
    "--popover-foreground": theme.ink,
    "--primary": accent,
    "--primary-foreground": white,
    "--secondary": theme.raised,
    "--secondary-foreground": theme.ink,
    "--muted": theme.raised,
    "--muted-foreground": theme.muted,
    "--accent": mix(theme.panel, accent, 0.16),
    "--accent-foreground": theme.ink,
    "--destructive": "#fb7185",
    "--border": line(0.09),
    "--input": line(0.12),
    "--ring": `rgb(${theme.accentRgb} / 0.55)`,
    "--sidebar": theme.sidebar,
    "--sidebar-foreground": theme.ink,
    "--sidebar-primary": accent,
    "--sidebar-primary-foreground": white,
    "--sidebar-accent": theme.raised,
    "--sidebar-accent-foreground": theme.ink,
    "--sidebar-border": line(0.08),
    "--sidebar-ring": `rgb(${theme.accentRgb} / 0.55)`,
    "--logo-moon": accent,
    "--logo-star": theme.cyan,
  };

  return tokens;
}

const appliedProperties = new Set<string>();

export function applyLunaTheme(id: string): void {
  if (typeof document === "undefined") return;
  const theme = getLunaTheme(id);
  const root = document.documentElement;
  const tokens = buildTokens(theme);
  for (const [name, value] of Object.entries(tokens)) {
    root.style.setProperty(name, value);
    appliedProperties.add(name);
  }
  root.dataset.lunaTheme = theme.id;
}

export function clearLunaTheme(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const name of appliedProperties) root.style.removeProperty(name);
  appliedProperties.clear();
  delete root.dataset.lunaTheme;
}

export function setStoredLunaTheme(id: string): string {
  const theme = getLunaTheme(id);
  try {
    window.localStorage.setItem(LUNA_THEME_STORAGE_KEY, theme.id);
  } catch {
    // Stockage indisponible : le thème reste appliqué pour la session.
  }
  applyLunaTheme(theme.id);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(LUNA_THEME_EVENT, { detail: theme.id }));
  }
  return theme.id;
}
