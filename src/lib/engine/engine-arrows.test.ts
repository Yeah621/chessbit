/**
 * Tests for the engine-recommendation arrows (engine-arrows.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { EngineEvaluation, EngineLine } from "@/types/chess";
import { engineArrows } from "./engine-arrows";

const FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function line(multipv: number, move: string | null, extra: Partial<EngineLine> = {}): EngineLine {
  return { multipv, cp: 20 - multipv * 5, mate: null, depth: 12, pv: move ? [move] : [], bestMoveUci: move, ...extra };
}
function evaluation(lines: EngineLine[], fen = FEN): EngineEvaluation {
  return { fen, depth: 12, lines };
}

test("one arrow per line, in rank order, up to the requested count", () => {
  const ev = evaluation([line(3, "d2d4"), line(1, "e2e4"), line(2, "g1f3")]);
  assert.deepEqual(engineArrows(ev, FEN, 2), [
    { from: "e2", to: "e4", rank: 1 },
    { from: "g1", to: "f3", rank: 2 },
  ]);
  assert.equal(engineArrows(ev, FEN, 5).length, 3);
});

test("an evaluation of another position draws nothing", () => {
  const ev = evaluation([line(1, "e2e4")], "8/8/8/8/8/8/8/K6k w - - 0 1");
  assert.deepEqual(engineArrows(ev, FEN, 3), []);
  assert.deepEqual(engineArrows(null, FEN, 3), []);
});

test("a move that is not legal in the position is dropped when legal moves are given", () => {
  const ev = evaluation([line(1, "e2e4"), line(2, "e7e5")]);
  const legal = new Set(["e2e4", "d2d4"]);
  assert.deepEqual(engineArrows(ev, FEN, 3, legal), [{ from: "e2", to: "e4", rank: 1 }]);
});

test("a promotion draws its from and to squares", () => {
  const fen = "8/P6k/8/8/8/8/8/K7 w - - 0 1";
  assert.deepEqual(engineArrows(evaluation([line(1, "a7a8q")], fen), fen, 1), [{ from: "a7", to: "a8", rank: 1 }]);
});

test("terminal positions, empty lines and malformed moves give no arrows; duplicates collapse", () => {
  const terminal = line(1, null, { terminal: { kind: "stalemate" } });
  assert.deepEqual(engineArrows(evaluation([terminal]), FEN, 3), []);
  assert.deepEqual(engineArrows(evaluation([line(1, "(none)"), line(2, "zz")]), FEN, 3), []);
  assert.deepEqual(engineArrows(evaluation([line(1, "e2e4"), line(2, "e2e4")]), FEN, 3), [{ from: "e2", to: "e4", rank: 1 }]);
  assert.deepEqual(engineArrows(evaluation([line(1, "e2e4")]), FEN, 0), []);
});
