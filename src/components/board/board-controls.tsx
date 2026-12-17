"use client";

import { Icon } from "@/components/icons";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { usePlayStore } from "@/lib/play/play-store";
import { runControl, useLineEnds, type ControlKey } from "./playback-actions";

/** Each control, its label, and the keyboard shortcut shown in its tooltip. */
const CONTROLS: ReadonlyArray<{ key: ControlKey; label: string; shortcut: string }> = [
  { key: "first", label: "Awal", shortcut: "Home" },
  { key: "prev", label: "Mundur", shortcut: "←" },
  { key: "play", label: "Putar otomatis", shortcut: "Spasi" },
  { key: "next", label: "Maju", shortcut: "→" },
  { key: "last", label: "Akhir", shortcut: "End" },
  { key: "flip", label: "Balik papan", shortcut: "F" },
];

export function BoardControls() {
  const playing = useBoardUiStore((s) => s.playing);
  const { atStart, atEnd, moveCount } = useLineEnds();
  const locked = usePlayStore((s) => s.mode === "play" && s.phase === "playing");

  const disabled: Record<ControlKey, boolean> = {
    first: atStart || locked,
    prev: atStart || locked,
    play: moveCount === 0 || locked,
    next: atEnd || locked,
    last: atEnd || locked,
    flip: false,
  };

  return (
    <div className="controls" id="board-controls">
      {CONTROLS.map(({ key, label, shortcut }) => (
        <button
          key={key}
          type="button"
          data-k={key}
          className={key === "play" ? "play" : undefined}
          onClick={() => runControl(key)}
          disabled={disabled[key]}
          aria-label={key === "play" && playing ? "Jeda" : label}
          aria-pressed={key === "play" ? playing : undefined}
          title={`${key === "play" && playing ? "Jeda" : label} (${shortcut})`}
        >
          <Icon name={key === "play" && playing ? "pause" : key} />
        </button>
      ))}
    </div>
  );
}
