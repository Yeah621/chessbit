"use client";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import type { EngineLineInfo } from "@/lib/chess/variation";
import { useVariationEvalStore } from "@/lib/chess/variation-eval-store";
import type { AnalyzedMove, EngineEvaluation, EngineLine, MoveListEntry } from "@/types/chess";
import { isAnalysisCurrent } from "./analyze-game";
import { useVariationAnalysis } from "./use-variation";

/**
 * The engine evaluation of the position currently on the board, read from the
 * stored full-game analysis when it's current for the loaded game. Powers the
 * eval bar and the board's best-move arrow, and updates live as a progressive
 * scan fills in — null before any of it covers this ply yet, or once the
 * loaded game has changed since the last scan. There's no separate live-analysis
 * fallback for the game itself; the position explorer (engine-panel.tsx) is the
 * tool for "analyze just this position" in that case.
 *
 * While a "what if" line is open the position is the line's, and its reading
 * comes from the what-if engine (deepening as it searches) — the branch point
 * itself falls back to the game review's reading until that is in.
 */
export function useCurrentPositionEvaluation(): EngineEvaluation | null {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const currentFen = useGameStore((s) => s.currentFen);
  const variation = useGameStore((s) => s.variation);
  const result = useAnalysisStore((s) => s.result);
  const finished = useVariationEvalStore((s) => s.final);
  const live = useVariationEvalStore((s) => s.live);

  let fromReview: EngineEvaluation | null = null;
  if (isAnalysisCurrent(result, gameId, moveList) && result) {
    fromReview = currentMoveIndex === -1 ? (result.moves[0]?.evalBefore ?? null) : (result.moves[currentMoveIndex]?.evalAfter ?? null);
  }

  if (!variation) return fromReview;
  return finished[currentFen] ?? live[currentFen] ?? (variation.cursor < 0 ? fromReview : null);
}

/** What is "just played" on the board right now: the ply that led to the
 *  position shown, and its judgement when there is one. */
export interface ViewedMove {
  /** The move that led into the position on the board; undefined at the very start. */
  entry: MoveListEntry | undefined;
  /** Its judgement — null until that ply's search has finished (or at the start). */
  analyzed: AnalyzedMove | null;
  /** True when `entry` is a move of a "what if" line (rather than of the game —
   *  which it still is at a line's branch point). */
  inVariation: boolean;
  /** Set when `entry` is a move of a line the ENGINE suggested (opened from an
   *  explanation): such moves are shown, never judged, so `analyzed` is null. */
  engineLine: EngineLineInfo | null;
  /** Changes whenever the shown move (or its label) does — for keying a small entrance animation. */
  key: string;
}

/**
 * The move the board is currently showing the result of — the game's own ply,
 * or the what-if line's move under its cursor. At a what-if line's branch
 * point it is the game's move into that position, as it is in the game.
 */
export function useViewedMove(): ViewedMove {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const result = useAnalysisStore((s) => s.result);
  const { variation, moves: variationMoves } = useVariationAnalysis();

  if (variation && variation.cursor >= 0) {
    const analyzed = variationMoves[variation.cursor] ?? null;
    return {
      entry: variation.moves[variation.cursor],
      analyzed,
      inVariation: true,
      engineLine: variation.engine ?? null,
      key: `v${variation.branchIndex}-${variation.engine?.id ?? ""}-${variation.cursor}-${variation.moves[variation.cursor]?.fen}-${analyzed?.classification ?? ""}`,
    };
  }

  const entry = currentMoveIndex >= 0 ? moveList[currentMoveIndex] : undefined;
  const analyzed =
    currentMoveIndex >= 0 && isAnalysisCurrent(result, gameId, moveList) && result
      ? (result.moves[currentMoveIndex] ?? null)
      : null;
  return {
    entry,
    analyzed,
    inVariation: false,
    engineLine: null,
    key: `m${currentMoveIndex}-${analyzed?.classification ?? ""}`,
  };
}

/** The stored judgement of the move shown on the board, if any. */
export function useCurrentMoveAnalysis(): AnalyzedMove | null {
  return useViewedMove().analyzed;
}

export function bestLineOf(evaluation: EngineEvaluation | null): EngineLine | null {
  if (!evaluation) return null;
  return evaluation.lines.find((l) => l.multipv === 1) ?? evaluation.lines[0] ?? null;
}
