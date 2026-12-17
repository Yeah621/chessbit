"use client";

import { useEffect, useState } from "react";

import { AppHeader } from "./app-header";
import { AnalysisPersistence } from "./analysis-persistence";
import { LoadNotice } from "./load-notice";
import { AnalysisBoard } from "./board/chess-board";
import { BoardControls } from "./board/board-controls";
import { PlayerRow } from "./board/player-row";
import { QuickControls } from "./board/quick-controls";
import { ReviewPanel } from "./board/review-panel";
import { PlayHost } from "./play/play-host";
import { PlayPanel } from "./play/play-panel";
import { LiveEngineHost } from "./board/live-engine";
import { VariationEngineHost } from "./board/variation-engine";
import { ImportModal } from "./import-modal";
import { Toast } from "./toast";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useEngineSettings } from "@/lib/engine/engine-settings-store";
import { useGameStore } from "@/lib/chess/game-store";
import { useAutoplay } from "@/lib/chess/playback";
import { useMoveSound } from "@/lib/chess/use-move-sound";
import { usePlayStore } from "@/lib/play/play-store";
import { useKeyboardNavigation } from "@/lib/chess/use-keyboard-navigation";
import { currentTheme, syncThemeColor } from "@/lib/theme";
import { useUiFeedback } from "@/lib/use-ui-feedback";

/**
 * The whole page: the header; the board with both players, the evaluation bar
 * and the controls on the left; the review panel on the right (below the board
 * on a phone); the import sheet; and the quiet hooks that make the rest work
 * (keyboard shortcuts, move sounds, auto-play, press feedback).
 */
export function AnalysisWorkspace() {
  const orientation = useGameStore((s) => s.orientation);
  const playMode = usePlayStore((s) => s.mode === "play");
  const [importOpen, setImportOpen] = useState(false);

  useKeyboardNavigation();
  useMoveSound();
  useAutoplay();
  useUiFeedback();

  // Saved view preferences are read after mount (see board-ui-store.ts), and
  // the browser's address-bar color is matched to the theme on screen.
  useEffect(() => {
    void useBoardUiStore.persist.rehydrate();
    void useEngineSettings.persist.rehydrate();
    void usePlayStore.persist.rehydrate();
    syncThemeColor(currentTheme());
  }, []);

  // The player whose side is at the top of the board is the one NOT at the bottom.
  const top = orientation === "white" ? "b" : "w";
  const bottom = orientation === "white" ? "w" : "b";

  return (
    <>
      <AppHeader onImport={() => setImportOpen(true)} />
      <LoadNotice />
      <main className="workspace">
        <section className="board-section" aria-label="Papan">
          <div className="board-col">
            <PlayerRow color={top} />
            <AnalysisBoard />
            <PlayerRow color={bottom} />
            <BoardControls />
          </div>
        </section>
        {playMode ? <PlayPanel /> : <ReviewPanel onImport={() => setImportOpen(true)} />}
      </main>
      <QuickControls />
      <ImportModal open={importOpen} onOpenChange={setImportOpen} />
      <Toast />
      {/* The real-time engine for the position on the board; renders nothing. Off while playing: no hints, and the CPU is the opponent's. */}
      {playMode ? <PlayHost /> : <LiveEngineHost />}
      {/* Searches the open "what if" line; renders nothing, and exists only while a line does. */}
      <VariationEngineHost />
      {/* Renders nothing: keeps the game and its finished review across refreshes. */}
      <AnalysisPersistence />
    </>
  );
}
