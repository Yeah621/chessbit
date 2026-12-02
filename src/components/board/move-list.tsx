"use client";

import { Fragment, useEffect, useRef, type RefObject } from "react";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback } from "@/lib/chess/playback";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { topLine } from "@/lib/analysis/engine-lines";
import { formatLineEvalShort } from "@/lib/engine/format-eval";
import type { AnalyzedMove, MoveListEntry } from "@/types/chess";
import { ClassificationIcon } from "./classification-icon";

interface MoveRow {
  number: number;
  white?: { entry: MoveListEntry; index: number };
  black?: { entry: MoveListEntry; index: number };
}

/** Groups the flat move list into numbered rows of (White, Black); a game that starts with Black to move gets a first row with only a Black cell. */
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
  isBranch,
  onSelect,
  containerRef,
}: {
  entry: MoveListEntry;
  index: number;
  analyzedMove: AnalyzedMove | null | undefined;
  scanning: boolean;
  isActive: boolean;
  /** A "what if" line branches off right after this ply. */
  isBranch: boolean;
  onSelect: (index: number) => void;
  containerRef: RefObject<HTMLDivElement | null>;
}) {
  const ref = useRef<HTMLButtonElement | null>(null);
  const highlighted = isActive || isBranch;

  // Keeps the highlighted move in view as the board steps, scrolling only the
  // list (never the page), and not at all smoothly under reduced motion.
  useEffect(() => {
    if (!highlighted) return;
    const button = ref.current;
    const container = containerRef.current;
    if (!button || !container) return;
    const buttonTop = button.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
    const buttonBottom = buttonTop + button.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (buttonTop < viewTop) {
      container.scrollTo({ top: buttonTop - 4, behavior });
    } else if (buttonBottom > viewBottom) {
      container.scrollTo({ top: buttonBottom - container.clientHeight + 4, behavior });
    }
  }, [highlighted, containerRef]);

  const style = analyzedMove ? CLASSIFICATION_STYLES[analyzedMove.classification] : null;
  const evalLine = analyzedMove ? topLine(analyzedMove.evalAfter) : null;
  const evalText = evalLine ? formatLineEvalShort(evalLine) : null;
  const numberText = `${entry.moveNumber}${entry.color === "w" ? "." : "..."}`;

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onSelect(index)}
      className={`move-btn${isActive ? " on" : ""}${isBranch ? " branch" : ""}`}
      aria-current={isActive ? "true" : undefined}
      aria-label={`${numberText} ${entry.san}${style ? `, ${style.label}` : ""}${evalText ? `, ${evalText}` : ""}`}
      title={
        isBranch
          ? "Jalur alternatif bercabang dari sini — klik untuk kembali ke partai"
          : style
            ? `${style.label} — ${style.description}`
            : undefined
      }
    >
      {style && analyzedMove ? (
        <ClassificationIcon classification={analyzedMove.classification} size={16} flat decorative />
      ) : scanning ? (
        <span className="size-1.5 shrink-0 animate-soft-pulse rounded-full bg-[var(--mu)]" aria-hidden="true" />
      ) : null}
      {entry.san}
      {evalText && <small>{evalText}</small>}
    </button>
  );
}

/**
 * The moves in a numbered two-column grid, each with its classification icon
 * and the evaluation after it. The move on the board is tinted; while a "what
 * if" line is open, the move it branched from keeps a ring and clicking it
 * returns to the game.
 */
export function MoveList() {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const variation = useGameStore((s) => s.variation);
  const goToPly = useGameStore((s) => s.goToPly);
  const goToStart = useGameStore((s) => s.goToStart);
  const result = useAnalysisStore((s) => s.result);
  const phase = useAnalysisStore((s) => s.phase);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Only a result that belongs to THIS game labels its moves.
  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  const scanning = phase === "quick" || phase === "deepen";

  if (moveList.length === 0) {
    return (
      <div className="px-4 py-8 text-center">
        <p className="text-[13px] text-[var(--mu)]">Belum ada langkah.</p>
        <p className="text-[12px] text-[var(--mu)] opacity-70">Impor sebuah partai untuk melihatnya di sini.</p>
      </div>
    );
  }

  const rows = buildRows(moveList);
  const select = (index: number) => {
    stopPlayback();
    goToPly(index);
  };
  const atStart = currentMoveIndex === -1;

  return (
    <div>
      <button
        type="button"
        className={`start-row${atStart && !variation ? " on" : ""}`}
        onClick={() => {
          stopPlayback();
          goToStart();
        }}
        aria-current={atStart && !variation ? "true" : undefined}
      >
        Posisi awal
      </button>
      <div ref={containerRef} className="move-grid thin-scrollbar" role="list">
        {rows.map((row) => (
          <Fragment key={row.number}>
            <span className="move-no" role="presentation">
              {row.number}
            </span>
            {row.white ? (
              <MoveCell
                entry={row.white.entry}
                index={row.white.index}
                analyzedMove={current?.moves[row.white.index]}
                scanning={scanning}
                isActive={currentMoveIndex === row.white.index && !variation}
                isBranch={variation !== null && currentMoveIndex === row.white.index}
                onSelect={select}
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
                isActive={currentMoveIndex === row.black.index && !variation}
                isBranch={variation !== null && currentMoveIndex === row.black.index}
                onSelect={select}
                containerRef={containerRef}
              />
            ) : (
              <span />
            )}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
