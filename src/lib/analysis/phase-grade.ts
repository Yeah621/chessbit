import type { MoveClassification } from "@/types/chess";
import { baseTierFromLoss } from "./classify-move";

/**
 * The label a whole phase earns for one player: the label an AVERAGE move of
 * theirs in that phase would get. It is the very scale the app uses for single
 * moves (see baseTierFromLoss in classify-move.ts) applied to the mean win%
 * they gave up per move in the phase: under 0.5 points is Best, up to 2 is
 * Excellent, then Good, and from Lichess's own lines — 5 / 10 / 15 points —
 * Inaccuracy, Mistake and Blunder.
 *
 * It is an average, so one blunder in a long, otherwise clean phase will not
 * drag the label down by itself; the blunder is still listed under the
 * phase's key moments.
 */
export function gradeOfPhase(meanWinPercentLost: number): MoveClassification {
  return baseTierFromLoss(Math.max(0, meanWinPercentLost));
}
