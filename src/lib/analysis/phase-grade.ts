import type { MoveClassification } from "@/types/chess";

/**
 * The classification a whole phase "earns" for a player, from their accuracy
 * over just that phase — what the Phases table in the Summary tab shows as
 * one icon per phase per side. The cut-offs are the design's: a phase played
 * at 97%+ reads as best, 92%+ excellent, 80%+ good, then inaccuracy / mistake
 * / blunder as it gets worse.
 */
export function gradeOfAccuracy(accuracy: number): MoveClassification {
  if (accuracy >= 97) return "best";
  if (accuracy >= 92) return "excellent";
  if (accuracy >= 80) return "good";
  if (accuracy >= 55) return "inaccuracy";
  if (accuracy >= 30) return "mistake";
  return "blunder";
}
