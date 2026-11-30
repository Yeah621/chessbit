"use client";

import { useEffect, useRef, type RefObject } from "react";
import { motion } from "framer-motion";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { AnalyzedMove, MoveListEntry } from "@/types/chess";
import { cn } from "@/lib/utils";
import { ClassificationIcon } from "./classification-icon";

interface MoveRow {
  number: number;
  white?: { entry: MoveListEntry; index: number };
  black?: { entry: MoveListEntry; index: number };
}

function buildRows(moveList: MoveListEntry[]): MoveRow[] {
  const rows: MoveRow[] = [];
  for (let index = 0; index < moveList.length; index++) {
    const entry = moveList[index];
    if (!entry) continue;
    if (entry.color === "w") {
      rows.push({ number: entry.moveNumber, white: { entry, index } });
      continue;
    }
    const lastRow = rows[rows.length - 1];
    if (lastRow && lastRow.number === entry.moveNumber && !lastRow.black) {
      lastRow.black = { entry, index };
    } else {
      rows.push({ number: entry.moveNumber, black: { entry, index } });
    }
  }
  return rows;
}

function MoveCell({
  entry,
  index,
  analyzedMove,
  scanning,
  isActive,
  onSelect,
  containerRef,
}: {
  entry: MoveListEntry;
  index: number;
  analyzedMove: AnalyzedMove | null | undefined;
  scanning: boolean;
  isActive: boolean;
  onSelect: (index: number) => void;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!isActive) return;
    const button = ref.current;
    const container = containerRef.current;
    if (!button || !container) return;
    // Deliberately not button.scrollIntoView(): that walks *every*
    // scrollable ancestor, not just this panel's own list — with the
    // move list living in the page's right-hand column, it was also
    // dragging the whole page's scroll position down to keep the button
    // in view, taking the board off-screen above the fold as a game got
    // deeper and the active row sat further down the list. Computing the
    // offset against this one container and calling scrollTo() on it
    // directly touches only this list, never the page.
    const buttonTop = button.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    const buttonBottom = buttonTop + button.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    if (buttonTop < viewTop) {
      container.scrollTo({ top: buttonTop, behavior: "smooth" });
    } else if (buttonBottom > viewBottom) {
      container.scrollTo({ top: buttonBottom - container.clientHeight, behavior: "smooth" });
    }
  }, [isActive, containerRef]);

  const style = analyzedMove ? CLASSIFICATION_STYLES[analyzedMove.classification] : null;

  const button = (
    <button
      ref={ref}
      onClick={() => onSelect(index)}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[13px] font-medium transition-colors",
        isActive ? "bg-[var(--accent-soft)] text-[var(--ink)]" : "text-[var(--ink)] hover:bg-[var(--bg-elevated-2)]"
      )}
      style={isActive ? { boxShadow: "inset 0 0 0 1px var(--accent)" } : undefined}
    >
      <span className="truncate font-mono">{entry.san}</span>
      <span className="ml-auto flex size-[18px] shrink-0 items-center justify-center">
        {style ? (
          <motion.span
            key="icon"
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 22 }}
          >
            <ClassificationIcon classification={analyzedMove!.classification} size={16} />
          </motion.span>
        ) : scanning ? (
          <span key="pending" className="size-1.5 rounded-full bg-[var(--ink-faint)] animate-soft-pulse" />
        ) : null}
      </span>
    </button>
  );

  if (!style) return button;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="top">
        <span className="font-medium" style={{ color: style.color }}>
          {style.label}
        </span>
        <span className="block text-[var(--ink-muted)]">{style.description}</span>
      </TooltipContent>
    </Tooltip>
  );
}

export function MoveList() {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const goToStart = useGameStore((s) => s.goToStart);
  const result = useAnalysisStore((s) => s.result);
  const phase = useAnalysisStore((s) => s.phase);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  const scanning = phase === "quick" || phase === "deepen";

  if (moveList.length === 0) {
    return (
      <div className="flex h-full min-h-[140px] flex-col items-center justify-center gap-1 px-4 text-center">
        <p className="text-sm text-[var(--ink-muted)]">No moves yet.</p>
        <p className="text-xs text-[var(--ink-faint)]">Load a game to see it here.</p>
      </div>
    );
  }

  const rows = buildRows(moveList);

  return (
    <TooltipProvider delayDuration={200}>
      <div ref={containerRef} className="thin-scrollbar flex max-h-[420px] flex-col gap-0.5 overflow-y-auto pr-1">
        <button
          onClick={goToStart}
          className={cn(
            "mb-1 self-start rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
            currentMoveIndex === -1
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--ink-muted)] hover:bg-[var(--bg-elevated-2)]"
          )}
        >
          Starting position
        </button>

        {rows.map((row) => (
          <div key={row.number} className="grid grid-cols-[28px_1fr_1fr] items-center gap-1">
            <span className="text-right font-mono text-xs text-[var(--ink-faint)]">{row.number}.</span>
            {row.white ? (
              <MoveCell
                entry={row.white.entry}
                index={row.white.index}
                analyzedMove={current?.moves[row.white.index]}
                scanning={scanning}
                isActive={currentMoveIndex === row.white.index}
                onSelect={goToPly}
                containerRef={containerRef}
              />
            ) : (
              <span />
            )}
            {row.black ? (
              <MoveCell
                entry={row.black.entry}
                index={row.black.index}
                analyzedMove={current?.moves[row.black.index]}
                scanning={scanning}
                isActive={currentMoveIndex === row.black.index}
                onSelect={goToPly}
                containerRef={containerRef}
              />
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

/** The stored analysis for a specific ply, if any — used by the "just
 *  played" callout above the board so it stays derived from exactly the
 *  same lookup the move list itself uses. */
export function useAnalyzedMoveAt(index: number): AnalyzedMove | null {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const result = useAnalysisStore((s) => s.result);
  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  if (index < 0) return null;
  return current?.moves[index] ?? null;
}

