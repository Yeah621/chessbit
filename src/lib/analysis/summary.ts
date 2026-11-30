import type { AnalyzedMove, MoveClassification } from "@/types/chess";

/** Row order of Chess.com's Game Review classification table. */
export const SUMMARY_ORDER: readonly MoveClassification[] = [
  "brilliant",
  "great",
  "best",
  "excellent",
  "good",
  "book",
  "inaccuracy",
  "mistake",
  "miss",
  "blunder",
];

export type ClassificationCounts = Record<MoveClassification, number>;

function emptyCounts(): ClassificationCounts {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

/** How many moves of each classification each side played. */
export function countClassifications(moves: readonly (AnalyzedMove | undefined)[]): {
  w: ClassificationCounts;
  b: ClassificationCounts;
} {
  const w = emptyCounts();
  const b = emptyCounts();
  for (const move of moves) {
    if (!move) continue;
    const side = move.color === "w" ? w : b;
    side[move.classification] += 1;
  }
  return { w, b };
}
