"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { applyTheme, currentTheme, type Theme } from "@/lib/theme";

export function ThemeToggle() {
  // Starts null so the server's markup and the client's first render match;
  // corrected right after mount. <html> itself is already right from the
  // blocking script in layout.tsx, so there's no visible flash.
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(currentTheme());
  }, []);

  function toggle() {
    const next: Theme = (theme ?? currentTheme()) === "dark" ? "light" : "dark";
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
      <Icon name={theme === "dark" ? "sun" : "moon"} />
    </button>
  );
}
