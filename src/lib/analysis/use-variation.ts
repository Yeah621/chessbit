"use client";

import { useMemo } from "react";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { useVariationEvalStore } from "@/lib/chess/variation-eval-store";
import type { Variation } from "@/lib/chess/variation";
import type { AnalyzedMove } from "@/types/chess";
import { isAnalysisCurrent, lastLoss } from "./analyze-game";
import { analyzeVariation } from "./variation-analysis";

const NONE: Array<AnalyzedMove | null> = [];

/**
 * The open "what if" line and its judged moves: one entry per move, null
 * until the engine has finished both positions around it. Recomputed only
 * when the line or a FINISHED search changes — not on every snapshot of a
 * search in progress, nor on every tick of the game review — so what depends
 * on it (the board's highlight and badge) stays still in between.
 *
 * A line the ENGINE suggested (see Variation.engine) is not judged at all:
 * every move of it is the engine's own choice, so a verdict on each would only
 * pin "Best" and the odd "Great" badge on moves that are there to be read, not
 * graded. `moves` is empty for such a line.
 */
export function useVariationAnalysis(): { variation: Variation | null; moves: Array<AnalyzedMove | null> } {
  const variation = useGameStore((s) => s.variation);
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const result = useAnalysisStore((s) => s.result);
  const finished = useVariationEvalStore((s) => s.final);

  // The game's own move into the branch point: whether the opponent just erred
  // decides if a what-if move can be a "Miss" (a number, so it is a stable dependency).
  const lossIntoBranch =
    variation && result && isAnalysisCurrent(result, gameId, moveList)
      ? lastLoss(result.moves, variation.branchIndex + 1)
      : null;

  const moves = useMemo(
    () => (variation && !variation.engine ? analyzeVariation(variation, finished, lossIntoBranch) : NONE),
    [variation, finished, lossIntoBranch]
  );

  return { variation, moves };
}
