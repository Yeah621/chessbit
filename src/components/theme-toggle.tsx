"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { applyTheme, currentTheme, themeMode, toggleMode, type Theme } from "@/lib/theme";

/**
 * Flips light ↔ dark inside the current style: Neo ↔ Neo Gelap, or
 * Terang ↔ Gelap when the Klasik style is chosen. Switching the style itself
 * (Neo ↔ Klasik) lives in the "Pengaturan tampilan" popover.
 */
export function ThemeToggle() {
  // Starts null so the server's markup and the client's first render match;
  // corrected right after mount. <html> itself is already right from the
  // blocking script in layout.tsx, so there's no visible flash.
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(currentTheme());
  }, []);

  function toggle() {
    const next = toggleMode(theme ?? currentTheme());
    setTheme(next);
    applyTheme(next);
  }

  return (
    <button
      type="button"
      className="icon-btn"
      onClick={toggle}
      aria-label="Ganti tema terang atau gelap"
      title="Ganti tema terang atau gelap"
    >
      <Icon name={theme !== null && themeMode(theme) === "dark" ? "sun" : "moon"} />
    </button>
  );
}
