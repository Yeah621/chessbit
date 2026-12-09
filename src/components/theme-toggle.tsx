"use client";

import { useEffect, useState } from "react";

import { Icon, type IconName } from "@/components/icons";
import { applyTheme, currentTheme, DEFAULT_THEME, nextTheme, THEME_LABEL, type Theme } from "@/lib/theme";

/** Shows the icon of the theme a click moves to: Neo → Terang (sun) → Gelap (moon) → Neo (sparkle). */
const ICON_OF: Record<Theme, IconName> = { neo: "neo", light: "sun", dark: "moon" };

export function ThemeToggle() {
  // Starts null so the server's markup and the client's first render match;
  // corrected right after mount. <html> itself is already right from the
  // blocking script in layout.tsx, so there's no visible flash.
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(currentTheme());
  }, []);

  function toggle() {
    const next = nextTheme(theme ?? currentTheme());
    setTheme(next);
    applyTheme(next);
  }

  // Before mount the real theme isn't known on the server; the default keeps the first render stable.
  const shown = theme ?? DEFAULT_THEME;
  const label = `Ganti tema (sekarang: ${THEME_LABEL[shown]})`;

  return (
    <button type="button" className="icon-btn" onClick={toggle} aria-label={label} title={label}>
      <Icon name={ICON_OF[nextTheme(shown)]} />
    </button>
  );
}
