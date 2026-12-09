/**
 * A deepen pass hands the plies NEXT to a re-searched one the deeper reading
 * of the position they share. That leaves such a neighbour holding one deep
 * and one shallow evaluation — and a mark built on that uneven pair can be a
 * phantom: the shallow side's mistake, charged to a move that did nothing.
 * deepenMoves must therefore search such a neighbour properly (both sides at
 * the target depth) before its mark stands.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Chess } from "chess.js";

import { analyzeGame } from "@/lib/analysis/analyze-game";
import { fakeEngine, installFakeStockfish, type FakeScript } from "@/lib/engine/fake-stockfish";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import type { MoveListEntry } from "@/types/chess";

installFakeStockfish();

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** 1. a4 h5 2. Ra3 — chosen so that no opening book entry decides any of the labels. */
function game(): { moves: MoveListEntry[]; fens: string[] } {
  const chess = new Chess();
  const moves: MoveListEntry[] = [];
  const fens = [START];
  for (const san of ["a4", "h5", "Ra3"]) {
    const m = chess.move(san);
    moves.push({ moveNumber: Math.ceil(chess.history().length / 2), color: m.color, san: m.san, fen: chess.fen(), from: m.from, to: m.to });
    fens.push(chess.fen());
  }
  return { moves, fens };
}

/** One scripted position: its score for the side to move at a shallow and at a deep search. */
function at(shallowCp: number, deepCp: number, best: string) {
  return (depth: number) => ({
    info: [`info depth {d} multipv 1 score cp ${depth >= 15 ? deepCp : shallowCp} pv ${best}`],
    bestmove: `bestmove ${best}`,
  });
}

test("a neighbour whose mark rests on an uneven pair is searched properly before the mark stands", async () => {
  const { moves, fens } = game();
  const [p0, p1, p2, p3] = fens as [string, string, string, string];
  // Scores are from the side to move's point of view. Ply 2 (Ra3) loses a lot, at either depth, so it is
  // re-checked at depth 15. Position 2 reads +10 for White shallow but +150 deep; position 1 reads +20 for
  // Black shallow but only -140 deep — Black was already worse, and ply 1 (h5) lost nothing.
  const script: FakeScript = {
    [p0]: at(30, 30, "a2a4"),
    [p1]: at(20, -140, "g8f6"),
    [p2]: at(10, 150, "h2h3"),
    [p3]: at(200, 160, "g8f6"),
  };
  fakeEngine.reset(script);

  const result = await analyzeGame({
    gameId: "uneven",
    startFen: START,
    moveList: moves,
    client: new StockfishClient(),
    quickDepth: 9,
    deepDepth: 15,
  });

  const [, h5, ra3] = result.moves;
  assert.ok(h5 && ra3);
  assert.equal(ra3.classification, "blunder");
  assert.equal(ra3.evalBefore.depth, 15);

  // The shallow reading of position 1 (+20 for Black) against the deep reading of position 2 (-150 for Black)
  // would have charged h5 a ~15% loss. Properly searched on both sides it lost almost nothing.
  assert.equal(h5.evalBefore.depth, 15, "position 1 was re-searched at the target depth");
  assert.equal(h5.evalAfter.depth, 15);
  assert.ok(h5.winPercentLost < 3, `h5 should not carry a phantom loss, got ${h5.winPercentLost}`);
  assert.ok(!["inaccuracy", "mistake", "blunder", "miss"].includes(h5.classification), h5.classification);

  const deepSearches = fakeEngine.goLog.filter((go) => go.depth === 15).map((go) => go.fen);
  assert.ok(deepSearches.includes(p1));
  assert.equal(new Set(deepSearches).size, deepSearches.length, "no position is searched twice at the target depth");
});
