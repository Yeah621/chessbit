"use client";

import { Icon } from "@/components/icons";
import { downloadPgn } from "@/components/pgn-actions";
import { ThemeToggle } from "@/components/theme-toggle";
import { ViewSettings } from "@/components/view-settings";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { playerName } from "@/lib/chess/game-info";
import { useGameStore } from "@/lib/chess/game-store";

/** Logo, the game's title, and the header actions: view settings, theme, sound, download PGN, import. */
export function AppHeader({ onImport }: { onImport: () => void }) {
  const gameLabel = useGameStore((s) => s.gameLabel);
  const headers = useGameStore((s) => s.headers);
  const hasMoves = useGameStore((s) => s.moveList.length > 0);
  const soundOn = useBoardUiStore((s) => s.soundOn);
  const setSoundOn = useBoardUiStore((s) => s.setSoundOn);

  const named = headers.White || headers.Black;
  const subtitle = gameLabel ?? (named ? `${playerName(headers, "w")} vs ${playerName(headers, "b")}` : null);

  return (
    <header className="app-header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/pieces/cburnett/wN.svg" alt="" />
        </span>
        <div className="brand-text">
          <span className="brand-name">ChessLens</span>
          {subtitle && <span className="brand-sub">{subtitle}</span>}
        </div>
      </div>
      <ViewSettings />
      <ThemeToggle />
      <button
        type="button"
        className="icon-btn"
        onClick={() => setSoundOn(!soundOn)}
        aria-pressed={soundOn}
        aria-label="Suara"
        title={soundOn ? "Suara menyala" : "Suara mati"}
      >
        <Icon name={soundOn ? "on" : "off"} />
      </button>
      <button type="button" className="icon-btn" onClick={downloadPgn} disabled={!hasMoves} aria-label="Unduh PGN" title="Unduh PGN">
        <Icon name="dl" />
      </button>
      <button type="button" className="primary-btn header-import" onClick={onImport} aria-label="Impor partai">
        <Icon name="imp" />
        <span className="label">Impor partai</span>
      </button>
    </header>
  );
}
