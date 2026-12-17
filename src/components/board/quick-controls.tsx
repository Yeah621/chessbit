"use client";

import { useEffect, useState } from "react";

import { Icon } from "@/components/icons";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { usePlayStore } from "@/lib/play/play-store";
import { runControl, useLineEnds, type ControlKey } from "./playback-actions";

const QUICK: ReadonlyArray<{ key: ControlKey; label: string; primary?: boolean }> = [
  { key: "prev", label: "Mundur" },
  { key: "play", label: "Putar otomatis", primary: true },
  { key: "next", label: "Maju" },
];

/**
 * A small floating bar with Back / Play / Forward and the move counter, for
 * narrow screens: it appears once the board's own control bar has scrolled
 * off the top, so stepping through the game never means scrolling back up.
 */
export function QuickControls() {
  const [visible, setVisible] = useState(false);
  const playing = useBoardUiStore((s) => s.playing);
  const { atStart, atEnd, moveCount, position } = useLineEnds();
  const locked = usePlayStore((s) => s.mode === "play" && s.phase === "playing");

  useEffect(() => {
    const controls = document.getElementById("board-controls");
    if (!controls || !("IntersectionObserver" in window)) return;
    const narrow = window.matchMedia("(max-width: 1000px)");

    function update(entry: IntersectionObserverEntry) {
      // Only once the bar is gone off the TOP: below the fold it will come into view by scrolling down.
      setVisible(narrow.matches && !entry.isIntersecting && entry.boundingClientRect.bottom < 0);
    }
    const observer = new IntersectionObserver(([entry]) => entry && update(entry));
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    document.body.classList.toggle("has-fab", visible);
    return () => document.body.classList.remove("has-fab");
  }, [visible]);

  const disabled: Partial<Record<ControlKey, boolean>> = {
    prev: atStart || locked,
    next: atEnd || locked,
    play: moveCount === 0 || locked,
  };

  return (
    <nav className={`fab${visible ? " on" : ""}`} aria-label="Kontrol cepat" aria-hidden={!visible}>
      <span className="fab-count" aria-hidden="true">
        {position}/{moveCount}
      </span>
      {QUICK.map(({ key, label, primary }) => (
        <button
          key={key}
          type="button"
          data-k={key}
          className={primary ? "fp" : undefined}
          onClick={() => runControl(key)}
          disabled={!visible || disabled[key]}
          tabIndex={visible ? 0 : -1}
          aria-label={key === "play" && playing ? "Jeda" : label}
        >
          <Icon name={key === "play" && playing ? "pause" : key} />
        </button>
      ))}
    </nav>
  );
}
