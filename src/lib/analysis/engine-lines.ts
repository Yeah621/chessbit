import type { EngineEvaluation, EngineLine } from "@/types/chess";

/**
 * The engine's best line (MultiPV 1) of an evaluation, or null when it holds
 * none. This is the same reading classifyMove uses for "the best move" and
 * "where the move left things", so everything that summarises a game from its
 * stored evaluations (centipawn loss, the PGN's [%eval] tags, the Deep Search
 * readout) sees the same line the labels were judged on.
 */
export function topLine(evaluation: EngineEvaluation | null | undefined): EngineLine | null {
  return evaluation?.lines.find((line) => line.multipv === 1) ?? null;
}
