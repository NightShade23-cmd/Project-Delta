/**
 * Appearance, font styles, card style, theme matching, and minimalism preferences.
 */

export const THEMES = [
  { id: "classic", label: "Classic", swatchLight: "#1f3a52", swatchDark: "#7da8d6", description: "Timeless slate & paper" },
  { id: "rock-emerald", label: "Rock Emerald", swatchLight: "#09694b", swatchDark: "#31c48d", description: "Deep mineral stone & emerald" },
  { id: "solid-gold", label: "Solid Gold", swatchLight: "#d4a82a", swatchDark: "#e2b63b", description: "Onyx contrast & burnished gold" },
  { id: "liquid-silver", label: "Liquid Silver", swatchLight: "#6e7f96", swatchDark: "#8fa3bf", description: "Brushed platinum & steel" },
  { id: "matte-onyx", label: "Matte Onyx", swatchLight: "#52525b", swatchDark: "#6b6b76", description: "Obsidian frame & matte graphite" },
  { id: "opal", label: "Opal", swatchLight: "#2e8eb0", swatchDark: "#3b9ec2", description: "Crisp pearl & teal-opal prism" },
];

export const FONT_STYLES = [
  { id: "sans", label: "Sans", sample: "Modern & clean", stack: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  { id: "serif", label: "Serif", sample: "Classic editorial", stack: 'Georgia, "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", serif' },
  { id: "mono", label: "Monospace", sample: "Minimal technical", stack: 'ui-monospace, "Cascadia Mono", SFMono-Regular, Menlo, Consolas, monospace' },
  { id: "humanist", label: "Humanist", sample: "Warm & legible", stack: '"Segoe UI", "Trebuchet MS", "Gill Sans", Calibri, sans-serif' },
  { id: "rounded", label: "Rounded", sample: "Soft & approachable", stack: 'ui-rounded, "Segoe UI Variable", "Avenir Next Rounded", sans-serif' },
];

export const TEXT_SIZES = [
  { id: "compact", label: "Compact" },
  { id: "default", label: "Default" },
  { id: "comfortable", label: "Large" },
];

export const CARD_STYLES = [
  { id: "elevated", label: "Soft Shadow" },
  { id: "flat", label: "Flat Hairline" },
  { id: "glass", label: "Translucent" },
];

export const ALL_SECTIONS = [
  { id: "today", label: "Today" },
  { id: "goals", label: "Goals" },
  { id: "bucket", label: "Bucket List" },
  { id: "resources", label: "Notes" },
  { id: "time", label: "Time" },
  { id: "schedule", label: "Schedule" },
  { id: "reports", label: "Reports" },
  { id: "history", label: "History" },
];

export const DEFAULT_PREFS = {
  theme: "classic",
  mode: "system",
  font: "sans",
  textSize: "default",
  cardStyle: "elevated",
  showIcons: true,
  showHints: true,
  sidebarCollapsed: false,
  hiddenSections: [],
};

const VALID_THEME_IDS = new Set(THEMES.map((t) => t.id));
const VALID_MODES = new Set(["system", "light", "dark"]);
const VALID_FONTS = new Set(FONT_STYLES.map((f) => f.id));
const VALID_SIZES = new Set(TEXT_SIZES.map((s) => s.id));
const VALID_CARDS = new Set(CARD_STYLES.map((c) => c.id));
const listeners = new Set();
const mediaQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
let activeScope = "global";

function storageKey(scope = activeScope) {
  return `delta_v3_prefs_${scope || "global"}`;
}

export function setPreferencesScope(userId) {
  activeScope = userId || "global";
  const prefs = loadPreferences();
  applyPreferences(prefs);
  emit(prefs);
  return prefs;
}

export function loadPreferences() {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey()) || "null");
    if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFS, hiddenSections: [] };
    const hidden = Array.isArray(raw.hiddenSections)
      ? raw.hiddenSections.filter((s) => ALL_SECTIONS.some((a) => a.id === s))
      : [];
    return {
      theme: VALID_THEME_IDS.has(raw.theme) ? raw.theme : DEFAULT_PREFS.theme,
      mode: VALID_MODES.has(raw.mode) ? raw.mode : DEFAULT_PREFS.mode,
      font: VALID_FONTS.has(raw.font) ? raw.font : DEFAULT_PREFS.font,
      textSize: VALID_SIZES.has(raw.textSize) ? raw.textSize : DEFAULT_PREFS.textSize,
      cardStyle: VALID_CARDS.has(raw.cardStyle) ? raw.cardStyle : DEFAULT_PREFS.cardStyle,
      showIcons: raw.showIcons !== false,
      showHints: raw.showHints !== false,
      sidebarCollapsed: Boolean(raw.sidebarCollapsed),
      hiddenSections: hidden.length >= ALL_SECTIONS.length ? [] : hidden,
    };
  } catch {
    return { ...DEFAULT_PREFS, hiddenSections: [] };
  }
}

export function resolveEffectiveMode(mode) {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  return mediaQuery && mediaQuery.matches ? "dark" : "light";
}

export function applyPreferences(prefs = loadPreferences()) {
  const root = document.documentElement;
  const effectiveMode = resolveEffectiveMode(prefs.mode);
  root.setAttribute("data-theme", prefs.theme);
  root.setAttribute("data-mode", effectiveMode);
  root.setAttribute("data-font", prefs.font);
  root.setAttribute("data-text-size", prefs.textSize);
  root.setAttribute("data-card-style", prefs.cardStyle);
  root.setAttribute("data-icons", prefs.showIcons ? "true" : "false");
  root.setAttribute("data-hints", prefs.showHints ? "true" : "false");

  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    const bg = getComputedStyle(root).getPropertyValue("--surface").trim();
    if (bg) themeMeta.setAttribute("content", bg);
  }
}

function emit(prefs) {
  for (const fn of listeners) fn(prefs);
}

export function updatePreferences(patch) {
  const current = loadPreferences();
  const next = { ...current, ...patch };
  if (!VALID_THEME_IDS.has(next.theme)) next.theme = DEFAULT_PREFS.theme;
  if (!VALID_MODES.has(next.mode)) next.mode = DEFAULT_PREFS.mode;
  if (!VALID_FONTS.has(next.font)) next.font = DEFAULT_PREFS.font;
  if (!VALID_SIZES.has(next.textSize)) next.textSize = DEFAULT_PREFS.textSize;
  if (!VALID_CARDS.has(next.cardStyle)) next.cardStyle = DEFAULT_PREFS.cardStyle;
  if (!Array.isArray(next.hiddenSections) || next.hiddenSections.length >= ALL_SECTIONS.length) {
    next.hiddenSections = current.hiddenSections;
  }
  localStorage.setItem(storageKey(), JSON.stringify(next));
  applyPreferences(next);
  emit(next);
  return next;
}

export function resetPreferences() {
  const defaults = { ...DEFAULT_PREFS, hiddenSections: [] };
  localStorage.setItem(storageKey(), JSON.stringify(defaults));
  applyPreferences(defaults);
  emit(defaults);
  return defaults;
}

export function subscribePreferences(fn) {
  listeners.add(fn);
  fn(loadPreferences());
  return () => listeners.delete(fn);
}

if (mediaQuery) {
  const onSystemChange = () => {
    const prefs = loadPreferences();
    if (prefs.mode === "system") {
      applyPreferences(prefs);
      emit(prefs);
    }
  };
  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", onSystemChange);
  } else if (typeof mediaQuery.addListener === "function") {
    mediaQuery.addListener(onSystemChange);
  }
}
