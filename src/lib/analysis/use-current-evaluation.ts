"use client";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import type { AnalyzedMove, EngineEvaluation, EngineLine } from "@/types/chess";
import { isAnalysisCurrent } from "./analyze-game";

/**
 * The engine evaluation of the position currently being viewed (i.e. the
 * one the move-navigation cursor is on), read from the stored full-game
 * analysis when it's current for the loaded game. Powers the eval bar and
 * the board's best-move arrow, and updates live as a progressive scan fills
 * in — null before any of it covers this ply yet, or once the loaded game
 * has changed since the last scan. There's no separate live-analysis
 * fallback here; the position explorer (engine-panel.tsx) is the tool for
 * "analyze just this position" in that case.
 */
export function useCurrentPositionEvaluation(): EngineEvaluation | null {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const result = useAnalysisStore((s) => s.result);

  if (!isAnalysisCurrent(result, gameId, moveList) || !result) return null;

  if (currentMoveIndex === -1) {
    return result.moves[0]?.evalBefore ?? null;
  }
  return result.moves[currentMoveIndex]?.evalAfter ?? null;
}

/** The stored analysis for the move currently being viewed, if any — null
 *  before that ply's scan has finished, or once the loaded game no longer
 *  matches. Distinct from useCurrentPositionEvaluation: this is the *move
 *  that was played* into the current position, not the position itself, so
 *  it's null at the start position (ply -1, no move played yet). */
export function useCurrentMoveAnalysis(): AnalyzedMove | null {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const result = useAnalysisStore((s) => s.result);

  if (currentMoveIndex < 0 || !isAnalysisCurrent(result, gameId, moveList) || !result) return null;
  return result.moves[currentMoveIndex] ?? null;
}

export function bestLineOf(evaluation: EngineEvaluation | null): EngineLine | null {
  if (!evaluation) return null;
  return evaluation.lines.find((l) => l.multipv === 1) ?? evaluation.lines[0] ?? null;
}
