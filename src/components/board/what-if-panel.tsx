"use client";

import type { Square } from "chess.js";
import { Cpu, GitBranch, Loader2, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CLASSIFICATION_STYLES, ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import { bestLineOf, useCurrentPositionEvaluation } from "@/lib/analysis/use-current-evaluation";
import { useVariationAnalysis } from "@/lib/analysis/use-variation";
import { WHATIF_DEPTH } from "@/lib/analysis/variation-analysis";
import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback } from "@/lib/chess/playback";
import { useVariationEvalStore } from "@/lib/chess/variation-eval-store";
import type { Variation } from "@/lib/chess/variation";
import { formatLineEval } from "@/lib/engine/format-eval";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import { cn } from "@/lib/utils";
import type { AnalyzedMove, MoveClassification, MoveListEntry } from "@/types/chess";
import { ClassificationBadge, ClassificationIcon } from "./classification-icon";

/** How a verdict reads in a sentence: "Nc3 adalah kesalahan". */
const VERDICT_PHRASE: Record<MoveClassification, string> = {
  brilliant: "adalah langkah brilian",
  great: "adalah langkah hebat",
  best: "adalah langkah terbaik",
  excellent: "adalah langkah istimewa",
  good: "adalah langkah bagus",
  book: "adalah langkah teori",
  miss: "melewatkan peluang",
  inaccuracy: "adalah ketidakakuratan",
  mistake: "adalah kesalahan",
  blunder: "adalah blunder",
};

const moveLabel = (entry: Pick<MoveListEntry, "moveNumber" | "color" | "san">) =>
  `${entry.moveNumber}${entry.color === "w" ? "." : "..."} ${entry.san}`;

/** The line as a row of clickable moves, numbered the way a score sheet is. */
function LineMoves({
  variation,
  analyzed,
  judged,
  onSelect,
}: {
  variation: Variation;
  analyzed: Array<AnalyzedMove | null>;
  /** False for a line the engine suggested: its moves are read, not graded, so they carry no mark. */
  judged: boolean;
  onSelect: (cursor: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-0.5 gap-y-1">
      <button
        type="button"
        onClick={() => onSelect(-1)}
        aria-label="Ke posisi tempat jalur ini bercabang"
        aria-current={variation.cursor === -1 ? "true" : undefined}
        className={cn(
          "rounded-md px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide transition-colors",
          variation.cursor === -1
            ? "bg-[var(--accent-soft)] text-[var(--accent)]"
            : "text-[var(--ink-faint)] hover:bg-[var(--bg-elevated-2)] hover:text-[var(--ink)]"
        )}
      >
        Awal
      </button>
      {variation.moves.map((entry, index) => {
        const move = analyzed[index];
        const showNumber = entry.color === "w" || index === 0;
        const active = variation.cursor === index;
        return (
          <span key={`${index}-${entry.fen}`} className="flex items-center gap-0.5">
            {showNumber && (
              <span className="pl-1 font-mono text-[11px] text-[var(--ink-faint)]">
                {entry.moveNumber}
                {entry.color === "w" ? "." : "..."}
              </span>
            )}
            <button
              type="button"
              onClick={() => onSelect(index)}
              aria-current={active ? "true" : undefined}
              className={cn(
                "flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[13px] font-medium transition-colors",
                active ? "bg-[var(--accent-soft)] text-[var(--ink)]" : "text-[var(--ink)] hover:bg-[var(--bg-elevated-2)]"
              )}
              style={active ? { boxShadow: "inset 0 0 0 1px var(--accent)" } : undefined}
            >
              {entry.san}
              {judged &&
                (move ? (
                  <ClassificationIcon classification={move.classification} size={14} />
                ) : (
                  <span className="size-1.5 rounded-full bg-[var(--ink-faint)] animate-soft-pulse" aria-label="Sedang dinilai" />
                ))}
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** The verdict on the move under the cursor, and what to do about it. */
function Verdict({
  entry,
  move,
  engineFailed,
  onRetry,
  onPlayBest,
}: {
  entry: MoveListEntry;
  move: AnalyzedMove | null;
  engineFailed: boolean;
  onRetry: () => void;
  onPlayBest: (uci: string) => void;
}) {
  if (!move) {
    return (
      <p className="flex items-center gap-2 text-[13px] text-[var(--ink-muted)]">
        {engineFailed ? (
          "Mesin gagal dimuat, jadi langkah ini tidak bisa dinilai."
        ) : (
          <>
            <Loader2 className="size-3.5 animate-spin text-[var(--accent)]" />
            Menilai <span className="font-mono text-[var(--ink)]">{entry.san}</span>&hellip;
          </>
        )}
      </p>
    );
  }

  const style = CLASSIFICATION_STYLES[move.classification];
  const flagged = ERROR_CLASSIFICATIONS.includes(move.classification);
  const bestUci = flagged ? (bestLineOf(move.evalBefore)?.bestMoveUci ?? null) : null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2.5">
        <ClassificationBadge classification={move.classification} size={20} />
        <div className="min-w-0">
          <p className="text-[13px] font-medium">
            <span className="font-mono">{moveLabel(entry)}</span>{" "}
            <span style={{ color: style.color }}>{VERDICT_PHRASE[move.classification]}</span>
          </p>
          <p className="text-[12px] text-[var(--ink-muted)]">{style.description}</p>
        </div>
      </div>
      {flagged && move.bestMoveSan && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--ink-muted)]">
          <span>
            Langkah terbaik: <span className="font-mono font-medium text-[var(--ink)]">{move.bestMoveSan}</span>
          </span>
          <Button size="sm" variant="subtle" onClick={onRetry}>
            <Undo2 />
            Ulangi
          </Button>
          {bestUci && (
            <Button size="sm" variant="subtle" onClick={() => onPlayBest(bestUci)}>
              Mainkan terbaik
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Chess.com's "alternative move" / "what if": shown while a side line is open
 * beside the reviewed game. The board has already followed the line; this is
 * its score sheet, a verdict on each move you try (judged just as the game's
 * own moves are), the engine's view of where it stands, and the way back.
 * Nothing here touches the game or its accuracy.
 *
 * The same card shows a line the ENGINE suggested (opened from "Kenapa langkah
 * ini brilian?", see why-panel.tsx): it is named as the engine's, its moves get
 * no verdicts, and the way back leads to the move it explains.
 */
export function WhatIfPanel() {
  const { variation, moves } = useVariationAnalysis();
  const moveList = useGameStore((s) => s.moveList);
  const currentFen = useGameStore((s) => s.currentFen);
  const goToVariationPly = useGameStore((s) => s.goToVariationPly);
  const exitVariation = useGameStore((s) => s.exitVariation);
  const takeBack = useGameStore((s) => s.takeBack);
  const makeMove = useGameStore((s) => s.makeMove);
  const engine = useVariationEvalStore((s) => s.engine);
  const evaluation = useCurrentPositionEvaluation();

  if (!variation) return null;

  const engineLine = variation.engine ?? null;
  const replaced = moveList[variation.branchIndex + 1];
  const atMove = variation.cursor >= 0 ? variation.moves[variation.cursor] : undefined;
  const atMoveAnalysis = variation.cursor >= 0 ? (moves[variation.cursor] ?? null) : null;
  const lines = [...(evaluation?.lines ?? [])].sort((a, b) => a.multipv - b.multipv).slice(0, 2);
  const thinking = evaluation !== null && evaluation.depth < WHATIF_DEPTH && engine !== "error";

  function leave() {
    // A line the engine suggested is played automatically: stop that before leaving it.
    stopPlayback();
    exitVariation();
  }

  function playBest(uci: string) {
    // Replace the move under the cursor with the engine's choice.
    takeBack();
    makeMove(uci.slice(0, 2) as Square, uci.slice(2, 4) as Square, uci.slice(4, 5) || undefined);
  }

  return (
    <section
      aria-label={engineLine ? "Garis mesin" : "Jalur alternatif"}
      className="flex flex-col gap-3 border-b border-[var(--bd)] bg-[var(--p2)] p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          {engineLine ? (
            <Cpu className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          ) : (
            <GitBranch className="mt-0.5 size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <h3 className="text-sm font-bold leading-tight">{engineLine ? "Garis mesin" : "Jalur alternatif"}</h3>
            <p className="truncate text-xs text-[var(--ink-muted)]" title={engineLine?.title}>
              {engineLine ? (
                engineLine.title
              ) : replaced ? (
                <>
                  Alih-alih <span className="font-mono">{moveLabel(replaced)}</span>
                </>
              ) : (
                "Melanjutkan melewati akhir partai"
              )}
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={leave}>
          Kembali ke partai
        </Button>
      </header>

      <LineMoves variation={variation} analyzed={moves} judged={!engineLine} onSelect={goToVariationPly} />

      {atMove && !engineLine && (
        <Verdict
          entry={atMove}
          move={atMoveAnalysis}
          engineFailed={engine === "error"}
          onRetry={takeBack}
          onPlayBest={playBest}
        />
      )}

      <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-3">
        <div className="flex items-center justify-between text-[11px] uppercase tracking-wide text-[var(--ink-faint)]">
          <span>Mesin</span>
          <span className="flex items-center gap-1.5 font-mono normal-case tabular-nums">
            {evaluation && `d${evaluation.depth}/${WHATIF_DEPTH}`}
            {thinking && <Loader2 className="size-3 animate-spin text-[var(--accent)]" />}
          </span>
        </div>
        {lines.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">
            {engine === "error" ? "Mesin gagal dimuat." : engine === "loading" ? "Memuat mesin…" : "Sedang berpikir…"}
          </p>
        ) : (
          lines.map((line) => (
            <div
              key={line.multipv}
              className="flex items-baseline gap-2.5 rounded-lg bg-[var(--bg-elevated-2)] px-2.5 py-1.5"
            >
              <span className="shrink-0 font-mono text-xs font-semibold">{formatLineEval(line)}</span>
              <span className="truncate font-mono text-xs text-[var(--ink-muted)]">
                {line.terminal
                  ? line.terminal.kind === "checkmate"
                    ? "Skakmat"
                    : "Pat"
                  : uciLineToSan(currentFen, line.pv)}
              </span>
            </div>
          ))
        )}
      </div>

      <p className="text-[11px] leading-snug text-[var(--ink-faint)]">
        {engineLine
          ? "Ini garis yang disarankan mesin, bukan langkah partai: tidak mengubah partai maupun akurasinya. Mainkan langkahmu sendiri untuk menyimpang darinya, atau tekan Esc untuk kembali ke partai."
          : "Langkah di sini hanyalah jalur samping: tidak mengubah partai maupun akurasinya. Tekan Esc untuk kembali."}
      </p>
    </section>
  );
}
