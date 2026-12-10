/**
 * Themes: two styles × two modes.
 *
 *   Neo   (Neo-Brutalism Soft: ink strokes, pink and mint) — "neo" = light, "neo-dark" = dark
 *   Klasik (the original look)                              — "light" = light, "dark" = dark
 *
 * The <html> element carries `data-theme` (and `.dark` for Tailwind's variant,
 * in both dark modes), the choice is remembered in localStorage, and the
 * browser's address-bar color follows it — including when the person picked a
 * theme that differs from the system's.
 *
 * Neo is the default style. With nothing saved, the mode follows the system
 * (see the init script in app/layout.tsx). To start in another style, change
 * DEFAULT_THEME below; layout.tsx derives everything else from it.
 */

export type Theme = "neo" | "neo-dark" | "light" | "dark";
export type ThemeStyle = "neo" | "classic";
export type ThemeMode = "light" | "dark";

export const THEMES: readonly Theme[] = ["neo", "neo-dark", "light", "dark"];
export const DEFAULT_THEME: Theme = "neo";
export const THEME_STORAGE_KEY = "chess-analysis-theme";
export const THEME_COLOR: Record<Theme, string> = {
  neo: "#fff4f9",
  "neo-dark": "#110e18",
  light: "#eceff4",
  dark: "#101319",
};

export const STYLE_LABEL: Record<ThemeStyle, string> = { neo: "Neo", classic: "Klasik" };
export const MODE_LABEL: Record<ThemeMode, string> = { light: "Terang", dark: "Gelap" };

export function isTheme(value: unknown): value is Theme {
  return value === "neo" || value === "neo-dark" || value === "light" || value === "dark";
}

export function themeStyle(theme: Theme): ThemeStyle {
  return theme === "neo" || theme === "neo-dark" ? "neo" : "classic";
}

export function themeMode(theme: Theme): ThemeMode {
  return theme === "dark" || theme === "neo-dark" ? "dark" : "light";
}

export function makeTheme(style: ThemeStyle, mode: ThemeMode): Theme {
  if (style === "neo") return mode === "dark" ? "neo-dark" : "neo";
  return mode === "dark" ? "dark" : "light";
}

/** What the header button does: same style, other mode (Neo ↔ Neo Gelap, Terang ↔ Gelap). */
export function toggleMode(theme: Theme): Theme {
  return makeTheme(themeStyle(theme), themeMode(theme) === "dark" ? "light" : "dark");
}

export function currentTheme(): Theme {
  const value = document.documentElement.getAttribute("data-theme");
  return isTheme(value) ? value : DEFAULT_THEME;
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
  root.classList.toggle("dark", themeMode(theme) === "dark");
  root.setAttribute("data-theme", theme);
  syncThemeColor(theme);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private browsing or similar: the theme still switches, it just won't persist.
  }
}
