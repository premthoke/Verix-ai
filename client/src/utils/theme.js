export const THEME_STORAGE_KEY = "verix_theme";
export const DEFAULT_THEME = "light";
export const VALID_THEMES = ["dark", "light"];

/**
 * Normalize an arbitrary theme candidate to a supported theme ("dark" | "light").
 * Falls back to DEFAULT_THEME ("light") for invalid or missing values.
 */
export function normalizeTheme(value) {
  return VALID_THEMES.includes(value) ? value : DEFAULT_THEME;
}

/**
 * Read the persisted theme preference from storage safely.
 * Returns DEFAULT_THEME ("light") for first-time visitors or storage failures.
 */
export function readStoredTheme(storage = typeof localStorage !== "undefined" ? localStorage : null) {
  try {
    if (!storage) return DEFAULT_THEME;
    return normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/**
 * Persist the active theme preference safely to storage.
 */
export function persistTheme(theme, storage = typeof localStorage !== "undefined" ? localStorage : null) {
  const normalized = normalizeTheme(theme);
  try {
    storage?.setItem(THEME_STORAGE_KEY, normalized);
  } catch {
    // Storage may be unavailable in restricted/private environments.
  }
  return normalized;
}

/**
 * Apply the active theme to the document root (`data-theme` + `colorScheme`).
 */
export function applyThemeToDocument(theme, root = typeof document !== "undefined" ? document.documentElement : null) {
  const normalized = normalizeTheme(theme);
  if (root) {
    root.dataset.theme = normalized;
    root.style.colorScheme = normalized;
  }
  return normalized;
}
