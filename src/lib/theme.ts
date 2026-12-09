/**
 * Neo / light / dark theme: the <html> element carries `data-theme` (and `.dark`
 * for Tailwind's variant, only in the dark theme), the choice is remembered in
 * localStorage, and the browser's address-bar color follows it — including when
 * the person picked a theme that differs from the system's.
 *
 * "neo" (Neo-Brutalism Soft: ink black, white, pink and mint green) is the
 * default. To make another theme the default, change DEFAULT_THEME below and
 * the matching `data-theme` / fallback in app/layout.tsx.
 */

export type Theme = "neo" | "light" | "dark";

export const THEMES: readonly Theme[] = ["neo", "light", "dark"];
export const DEFAULT_THEME: Theme = "neo";
export const THEME_STORAGE_KEY = "chess-analysis-theme";
export const THEME_COLOR: Record<Theme, string> = { neo: "#fff4f9", light: "#eceff4", dark: "#101319" };

export const THEME_LABEL: Record<Theme, string> = { neo: "Neo", light: "Terang", dark: "Gelap" };

export function isTheme(value: unknown): value is Theme {
  return value === "neo" || value === "light" || value === "dark";
}

export function currentTheme(): Theme {
  const value = document.documentElement.getAttribute("data-theme");
  return isTheme(value) ? value : DEFAULT_THEME;
}

/** The theme a click on the header button moves to: Neo → Terang → Gelap → Neo. */
export function nextTheme(theme: Theme): Theme {
  return THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]!;
}

/**
 * Our own theme-color tag, placed first in <head> so it wins over the media-
 * query ones Next.js renders from `viewport.themeColor` (those follow the
 * SYSTEM theme only). React doesn't own this tag, so it never fights it.
 */
export function syncThemeColor(theme: Theme): void {
  let meta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"][data-chesslens]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.setAttribute("data-chesslens", "");
    document.head.prepend(meta);
  }
  meta.content = THEME_COLOR[theme];
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.setAttribute("data-theme", theme);
  syncThemeColor(theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private browsing or similar: the theme still switches, it just won't persist.
  }
}
