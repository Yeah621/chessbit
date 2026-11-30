"use client";

import { useState } from "react";
import { FolderOpen } from "lucide-react";

import { AnalysisBoard } from "./board/chess-board";
import { BoardControls } from "./board/board-controls";
import { DeepSearchPanel } from "./board/deep-search-panel";
import { EvalBar } from "./board/eval-bar";
import { EvalGraph } from "./board/eval-graph";
import { GameAnalysisPanel } from "./board/game-analysis-panel";
import { GameInsights } from "./board/game-insights";
import { KeyMoments } from "./board/key-moments";
import { MoveList } from "./board/move-list";
import { PositionExplorer } from "./board/engine-panel";
import { GameLoadDialog } from "./input-panel/game-input-panel";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { useKeyboardNavigation } from "@/lib/chess/use-keyboard-navigation";

function AppMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
      <path d="M12 2 20 7 V17 L12 22 4 17 V7Z" fill="none" stroke="var(--accent)" strokeWidth={1.6} />
      <path d="M12 7.4 15.6 9.5 V14 L12 16.6 8.4 14 V9.5Z" fill="var(--accent)" />
    </svg>
  );
}

export function AnalysisWorkspace() {
  const gameLabel = useGameStore((s) => s.gameLabel);
  const boardScale = useBoardUiStore((s) => s.boardScale);
  const [loadOpen, setLoadOpen] = useState(false);

  // Mounted once at the workspace root: ← / → / Home / End step through
  // the loaded game from anywhere on the page (see the hook for exactly
  // when it defers to normal typing/control behavior instead).
  useKeyboardNavigation();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[1400px] flex-col gap-6 px-4 py-5 sm:px-6 lg:px-10">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <AppMark />
          <div className="flex flex-col leading-none">
            <span className="font-display text-lg font-medium tracking-[-0.01em]">Ply</span>
            {gameLabel && <span className="mt-0.5 text-xs text-[var(--ink-muted)]">{gameLabel}</span>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setLoadOpen(true)}>
            <FolderOpen className="size-3.5" />
            Load game
          </Button>
          <ThemeToggle />
        </div>
      </header>

      <main className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section className="flex flex-col gap-3">
          <div
            className="mx-auto flex w-full gap-2.5 sm:gap-3"
            style={{ maxWidth: `${boardScale * 100}%` }}
          >
            <EvalBar />
            <div className="min-w-0 flex-1">
              <AnalysisBoard />
            </div>
          </div>
          <div className="mx-auto w-full" style={{ maxWidth: `${boardScale * 100}%` }}>
            <BoardControls />
          </div>
        </section>

        <aside className="flex flex-col gap-5">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
            <GameAnalysisPanel />
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
            <EvalGraph />
          </div>
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
            <MoveList />
          </div>
          <KeyMoments />
          {/* Each of these draws its own card, and none at all until a review has produced something. */}
          <DeepSearchPanel />
          <GameInsights />
          <PositionExplorer />
        </aside>
      </main>

      <GameLoadDialog open={loadOpen} onOpenChange={setLoadOpen} />
    </div>
  );
}
