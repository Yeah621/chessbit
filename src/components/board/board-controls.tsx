"use client";

import { motion } from "framer-motion";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, Eye, EyeOff, FlipVertical2, Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import { MAX_BOARD_SCALE, MIN_BOARD_SCALE, useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { cn } from "@/lib/utils";
import { ClassificationBadge } from "./classification-icon";
import { useAnalyzedMoveAt } from "./move-list";

function NavButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: () => void;
  disabled: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex size-9 items-center justify-center rounded-full text-[var(--ink)] transition-colors hover:bg-[var(--bg-elevated-2)] disabled:pointer-events-none disabled:opacity-30"
    >
      {children}
    </button>
  );
}

export function BoardControls() {
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToStart = useGameStore((s) => s.goToStart);
  const goToEnd = useGameStore((s) => s.goToEnd);
  const stepBackward = useGameStore((s) => s.stepBackward);
  const stepForward = useGameStore((s) => s.stepForward);
  const flipBoard = useGameStore((s) => s.flipBoard);

  const boardScale = useBoardUiStore((s) => s.boardScale);
  const setBoardScale = useBoardUiStore((s) => s.setBoardScale);
  const nudgeBoardScale = useBoardUiStore((s) => s.nudgeBoardScale);
  const showBestAlternative = useBoardUiStore((s) => s.showBestAlternative);
  const setShowBestAlternative = useBoardUiStore((s) => s.setShowBestAlternative);

  const currentMove = useAnalyzedMoveAt(currentMoveIndex);
  // For a flagged move: what should have been played instead.
  const betterMove =
    currentMove && currentMove.bestMoveSan && ERROR_CLASSIFICATIONS.includes(currentMove.classification)
      ? currentMove.bestMoveSan
      : null;
  const playedEntry = currentMoveIndex >= 0 ? moveList[currentMoveIndex] : undefined;

  const atStart = currentMoveIndex === -1;
  const atEnd = currentMoveIndex === moveList.length - 1 || moveList.length === 0;

  return (
    <div className="flex flex-col gap-2">
      <div className="min-h-[38px]">
        {/* Entrance-only animation, deliberately: this used to be an
            AnimatePresence mode="wait" with an exit animation, which waits
            for the previous callout to finish leaving before showing the
            next — and under rapid stepping through a game (a held arrow
            key, fast clicks) it could hang on a stale move while the board
            and move list had long since moved on (seen live: "5. Qxf3"
            still showing at move 16). With no exit to wait on, this is
            always exactly the current position's move. */}
        {currentMove && playedEntry && (
          <motion.div
            key={`${currentMoveIndex}-${currentMove.classification}`}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.18 }}
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"
          >
            <span className="font-mono text-[var(--ink-muted)]">
              {playedEntry.moveNumber}
              {playedEntry.color === "w" ? "." : "..."} {playedEntry.san}
            </span>
            <ClassificationBadge classification={currentMove.classification} size={18} />
            {betterMove && (
              <span className="flex items-center gap-1.5 text-[13px] text-[var(--ink-muted)]">
                <span>
                  Best: <span className="font-mono font-medium text-[var(--ink)]">{betterMove}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowBestAlternative(!showBestAlternative)}
                  aria-pressed={showBestAlternative}
                  aria-label={showBestAlternative ? "Hide the best move arrow" : "Show the best move arrow"}
                  title={showBestAlternative ? "Hide the best move arrow" : "Show the best move arrow"}
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-elevated-2)]",
                    showBestAlternative ? "text-[#81b64c]" : "text-[var(--ink-faint)]"
                  )}
                >
                  {showBestAlternative ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </button>
              </span>
            )}
          </motion.div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-full bg-[var(--bg-elevated-2)] p-1.5">
        <div className="flex items-center gap-0.5">
          <NavButton onClick={goToStart} disabled={atStart} label="Go to start">
            <ChevronFirst className="size-4" />
          </NavButton>
          <NavButton onClick={stepBackward} disabled={atStart} label="Previous move">
            <ChevronLeft className="size-4" />
          </NavButton>
          <NavButton onClick={stepForward} disabled={atEnd} label="Next move">
            <ChevronRight className="size-4" />
          </NavButton>
          <NavButton onClick={goToEnd} disabled={atEnd} label="Go to end">
            <ChevronLast className="size-4" />
          </NavButton>
        </div>
        <Button variant="ghost" size="sm" onClick={flipBoard}>
          <FlipVertical2 className="size-3.5" />
          Flip
        </Button>
      </div>

      <div className="flex items-center gap-2 px-1">
        <button
          type="button"
          onClick={() => nudgeBoardScale(-1)}
          disabled={boardScale <= MIN_BOARD_SCALE}
          aria-label="Shrink board"
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-elevated-2)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-30"
        >
          <Minus className="size-3.5" />
        </button>
        <input
          type="range"
          min={MIN_BOARD_SCALE}
          max={MAX_BOARD_SCALE}
          step={0.01}
          value={boardScale}
          onChange={(event) => setBoardScale(Number(event.target.value))}
          aria-label="Board size"
          className="board-size-slider min-w-0 flex-1"
        />
        <button
          type="button"
          onClick={() => nudgeBoardScale(1)}
          disabled={boardScale >= MAX_BOARD_SCALE}
          aria-label="Enlarge board"
          className="flex size-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-elevated-2)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-30"
        >
          <Plus className="size-3.5" />
        </button>
        <span className="w-9 shrink-0 text-right font-mono text-[11px] tabular-nums text-[var(--ink-faint)]">
          {Math.round(boardScale * 100)}%
        </span>
      </div>
    </div>
  );
}
