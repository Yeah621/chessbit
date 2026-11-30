/**
 * TEST SUPPORT — nothing in the app imports this file.
 *
 * Hand-built engine lines, evaluations and analysed moves, for tests of code
 * that only READS a finished analysis (the graph geometry, the PGN export, ...)
 * and so has no need of an engine.
 */
import type { AnalyzedMove, EngineEvaluation, EngineLine, MoveClassification } from "@/types/chess";

export function line(over: Partial<EngineLine> = {}): EngineLine {
  return { multipv: 1, cp: 0, mate: null, depth: 12, pv: ["e2e4"], bestMoveUci: "e2e4", ...over };
}

/** An evaluation holding just that best line (or none at all). */
export function evaluation(top: EngineLine | null, depth = 12): EngineEvaluation {
  return { fen: "x", depth, lines: top ? [top] : [] };
}

export interface MoveFacts {
  moveNumber: number;
  color: "w" | "b";
  san: string;
  classification: MoveClassification;
  bestMoveSan?: string | null;
}

/** An analysed move with the engine's reading before and after it (White's point of view). */
export function analysed(facts: MoveFacts, before: EngineLine | null, after: EngineLine | null): AnalyzedMove {
  const { bestMoveSan = null, ...rest } = facts;
  return {
    ...rest,
    fen: "x",
    from: "e2",
    to: "e4",
    evalBefore: evaluation(before),
    evalAfter: evaluation(after),
    winPercentBefore: 50,
    winPercentAfter: 50,
    winPercentLost: 0,
    moveAccuracy: 100,
    isBestMove: bestMoveSan === null,
    bestMoveSan,
  };
}
