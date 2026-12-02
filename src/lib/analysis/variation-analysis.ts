import type { AnalyzedMove, EngineEvaluation } from "@/types/chess";
import { variationFenBefore, type Variation } from "@/lib/chess/variation";
import { buildMove } from "./analyze-game";

/**
 * How hard the engine looks at the positions of a "what if" line. Between the
 * review's quick pass (12) and its re-check of critical moves (18): a move
 * has to be judged in a second or two, not minutes, and every position of the
 * line is searched to the SAME depth so the before/after comparison behind a
 * label is like for like.
 */
export const WHATIF_DEPTH = 16;

/**
 * Judges each move of a what-if line exactly the way the game review judges
 * the game's own moves (it IS buildMove): the evaluation of the position
 * before the move against the evaluation after it, with the previous move's
 * loss feeding "Miss". A move is null until BOTH positions have a finished
 * search (`finished`, by FEN) — a half-finished one would give a label that
 * flickers.
 *
 * `lossOfMoveIntoBranch` is how much the game's own move INTO the branch point
 * lost (null when unknown or there is none): "Miss" needs to know whether the
 * opponent just erred.
 */
export function analyzeVariation(
  variation: Variation,
  finished: Readonly<Record<string, EngineEvaluation>>,
  lossOfMoveIntoBranch: number | null = null
): Array<AnalyzedMove | null> {
  const results: Array<AnalyzedMove | null> = [];

  variation.moves.forEach((entry, index) => {
    const fenBefore = variationFenBefore(variation, index);
    const evalBefore = finished[fenBefore];
    const evalAfter = finished[entry.fen];
    if (!evalBefore || !evalAfter) {
      results.push(null);
      return;
    }

    const plyIndex = variation.branchIndex + 1 + index;
    const previousLoss = index === 0 ? lossOfMoveIntoBranch : (results[index - 1]?.winPercentLost ?? null);

    results.push(buildMove(entry, fenBefore, evalBefore, evalAfter, plyIndex, previousLoss));
  });

  return results;
}
