"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import {
  computeGameInsights,
  phaseMoveRanges,
  type GameInsights as GameInsightsData,
  type PhaseMoveRange,
  type SideInsights,
} from "@/lib/analysis/game-stats";
import { GAME_PHASES, PHASE_LABEL, type GamePhase } from "@/lib/analysis/game-phases";
import { exportAnnotatedPgn, pgnFileName } from "@/lib/analysis/pgn-export";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { cn } from "@/lib/utils";

/** The same two swatches as the accuracy readouts above. */
const SIDE_COLOR = { white: "#f1ede2", black: "#26241f" } as const;

export type PgnActionState = "idle" | "copied" | "failed";

export interface GameInsightsViewProps {
  insights: GameInsightsData;
  /** The moves each phase covers, for its heading. */
  ranges: Record<GamePhase, PhaseMoveRange | null>;
  /** The review is still running: the numbers below cover what is analysed so far. */
  partial?: boolean;
  copyState?: PgnActionState;
  onCopyPgn?: () => void;
  onDownloadPgn?: () => void;
}

function formatAccuracy(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}

function formatAcpl(value: number | null): string {
  return value === null ? "—" : String(Math.round(value));
}

function SideDot({ side }: { side: "white" | "black" }) {
  return (
    <span
      className="size-2 shrink-0 rounded-full border border-[var(--ink-faint)]"
      style={{ backgroundColor: SIDE_COLOR[side] }}
      aria-hidden="true"
    />
  );
}

function AcplTile({ side, value }: { side: "white" | "black"; value: number | null }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-0.5 rounded-2xl bg-[var(--bg-elevated-2)] py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
        <SideDot side={side} />
        {side === "white" ? "White" : "Black"}
      </div>
      <span className="font-display text-xl font-medium tabular-nums">{formatAcpl(value)}</span>
    </div>
  );
}

function PhaseRow({ side, stats }: { side: "white" | "black"; stats: SideInsights["phases"][GamePhase] }) {
  const accuracy = stats.accuracy;
  return (
    <div className="grid grid-cols-[0.5rem_minmax(0,1fr)_2.5rem_2.25rem] items-center gap-2 text-xs">
      <SideDot side={side} />
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border)]">
        {accuracy !== null && (
          <div
            className="h-full rounded-full bg-[var(--accent)]"
            style={{ width: `${Math.max(0, Math.min(100, accuracy))}%` }}
          />
        )}
      </div>
      <span className={cn("text-right font-medium tabular-nums", accuracy === null && "opacity-40")}>
        {formatAccuracy(accuracy)}
      </span>
      <span className={cn("text-right tabular-nums text-[var(--ink-muted)]", stats.acpl === null && "opacity-40")}>
        {formatAcpl(stats.acpl)}
      </span>
    </div>
  );
}

function rangeText(range: PhaseMoveRange): string {
  return range.firstMove === range.lastMove ? `move ${range.firstMove}` : `moves ${range.firstMove}–${range.lastMove}`;
}

/**
 * The numbers a Lichess / Chess.com review gives besides the labels: the average
 * centipawn loss of each player, and how each played in the opening, the
 * middlegame and the endgame (accuracy as a bar and a number, ACPL beside it).
 * The phases are divided the way Lichess divides them.
 *
 * Presentational: everything arrives as props (GameInsights below connects it).
 */
export function GameInsightsView({ insights, ranges, partial, copyState = "idle", onCopyPgn, onDownloadPgn }: GameInsightsViewProps) {
  const phases = GAME_PHASES.filter((phase) => ranges[phase] !== null);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-[18px] items-baseline justify-between gap-3 px-0.5">
        <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--ink-faint)]">Game insights</h3>
        <span className="text-xs text-[var(--ink-muted)]">{partial ? "so far" : "average centipawn loss"}</span>
      </div>

      <div className="flex gap-2">
        <AcplTile side="white" value={insights.white.acpl} />
        <AcplTile side="black" value={insights.black.acpl} />
      </div>

      {phases.length > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl bg-[var(--bg-elevated-2)] px-3.5 py-3">
          <div className="grid grid-cols-[0.5rem_minmax(0,1fr)_2.5rem_2.25rem] items-center gap-2 text-[10px] font-medium uppercase tracking-wide text-[var(--ink-faint)]">
            <span />
            <span>By phase</span>
            <span className="text-right">Acc.</span>
            <span className="text-right">ACPL</span>
          </div>
          {phases.map((phase) => {
            const range = ranges[phase];
            return (
              <div key={phase} className="flex flex-col gap-1.5">
                <p className="flex items-baseline justify-between text-xs">
                  <span className="font-medium text-[var(--ink)]">{PHASE_LABEL[phase]}</span>
                  {range && <span className="text-[11px] text-[var(--ink-muted)]">{rangeText(range)}</span>}
                </p>
                <PhaseRow side="white" stats={insights.white.phases[phase]} />
                <PhaseRow side="black" stats={insights.black.phases[phase]} />
              </div>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onCopyPgn} disabled={!onCopyPgn}>
          {copyState === "copied" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copyState === "copied" ? "Copied" : "Copy PGN"}
        </Button>
        <Button variant="outline" size="sm" onClick={onDownloadPgn} disabled={!onDownloadPgn}>
          <Download className="size-3.5" />
          Download .pgn
        </Button>
        {copyState === "failed" && (
          <span className="text-[11px] text-[var(--danger)]">Copy was blocked — use Download instead.</span>
        )}
      </div>
      <p className="px-0.5 text-[11px] leading-snug text-[var(--ink-faint)]">
        The PGN carries every move&apos;s evaluation, its label (!!, !, ?!, ?, ??) and the better move, so Lichess and
        Chess.com read it back with the review.
      </p>
    </div>
  );
}

function downloadText(text: string, fileName: string): void {
  const blob = new Blob([text], { type: "application/x-chess-pgn;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function GameInsights() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const headers = useGameStore((s) => s.headers);
  const result = useAnalysisStore((s) => s.result);
  const phase = useAnalysisStore((s) => s.phase);

  const [copyState, setCopyState] = useState<PgnActionState>("idle");

  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  const moves = current?.moves;

  const insights = useMemo(
    () => (moves && moves.length > 0 ? computeGameInsights(startFen, moveList, moves) : null),
    [startFen, moveList, moves]
  );
  const ranges = useMemo(() => (insights ? phaseMoveRanges(insights.division, moveList) : null), [insights, moveList]);

  // "Copied" / "failed" are brief confirmations, not state to keep.
  useEffect(() => {
    if (copyState === "idle") return;
    const timer = window.setTimeout(() => setCopyState("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [copyState]);

  if (!insights || !ranges || !moves) return null;

  function buildPgn(): string {
    return exportAnnotatedPgn({ startFen, moveList, moves: moves ?? [], headers, annotator: "Ply + Stockfish" });
  }

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(buildPgn());
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  }

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-4">
      <GameInsightsView
        insights={insights}
        ranges={ranges}
        partial={phase === "quick" || phase === "deepen"}
        copyState={copyState}
        onCopyPgn={() => void copyPgn()}
        onDownloadPgn={() => downloadText(buildPgn(), pgnFileName(headers))}
      />
    </div>
  );
}
