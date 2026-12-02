/**
 * Light / dark theme: the <html> element carries `data-theme` (and `.dark`
 * for Tailwind's variant), the choice is remembered in localStorage, and the
 * browser's address-bar color follows it — including when the person picked
 * a theme that differs from the system's.
 */

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "chess-analysis-theme";
const THEME_COLOR: Record<Theme, string> = { light: "#eceff4", dark: "#101319" };

export function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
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
