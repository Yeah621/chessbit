/**
 * Tests for the move-classification rules: the Chess.com-style vocabulary
 * (Book, Brilliant, Great, Best / Excellent / Good, Miss), written against
 * Chess.com's published definitions and the open-source Chess.com-style rules
 * summarised in classify-move.ts, with Inaccuracy / Mistake / Blunder on
 * Lichess's own thresholds (5 / 10 / 15 win% points):
 *
 *   Book > Brilliant > Great > Best / Excellent / Good > Miss >
 *   Inaccuracy / Mistake / Blunder
 *
 * What Lichess itself would say about a move — its exact thresholds, its mate
 * rules, how the accuracy numbers come out — is pinned in lichess-parity.test.ts.
 *
 * Evaluations are built from a desired WIN% (White's point of view), so each
 * scenario reads as "best line 56%, second-best 44%". Positions are tiny
 * hand-checked FENs; the board logic (who is en prise, who is in check) runs
 * for real, the engine numbers are supplied.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { classifyMove, type ClassifyDeps, type ClassifyMoveInput } from "@/lib/analysis/classify-move";
import type { EngineEvaluation, EngineLine, MoveClassification } from "@/types/chess";

const NO_BOOK: ClassifyDeps = { isBookMove: () => false };
const ALWAYS_BOOK: ClassifyDeps = { isBookMove: () => true };

/** Centipawns that give exactly `percent` win% on the Lichess curve. */
function cpFor(percent: number): number {
  const chances = (percent - 50) / 50;
  return Math.round(Math.log((1 + chances) / (1 - chances)) / 0.00368208);
}

/** An engine line, in WHITE's perspective, worth `whiteWin`% to White. */
function line(multipv: number, whiteWin: number, pv: string[]): EngineLine {
  return { multipv, depth: 14, cp: cpFor(whiteWin), mate: null, pv, bestMoveUci: pv[0] ?? null };
}

function evaluation(fen: string, lines: EngineLine[]): EngineEvaluation {
  return { fen, depth: 14, lines };
}

interface Scenario {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  moverColor?: "w" | "b";
  /** White-perspective win% of the engine's best / second-best line before the move. */
  bestWin: number;
  /** Omit for a position with a single legal move (only one line reported). */
  secondWin?: number;
  /** White-perspective win% after the move as actually played. */
  afterWin: number;
  /** The engine's best move before (defaults to the played move). */
  bestUci?: string;
  /** The opponent's best reply after the move. */
  replyUci?: string;
  previousLoss?: number | null;
  deps?: ClassifyDeps;
}

function classify(s: Scenario): MoveClassification {
  const bestUci = s.bestUci ?? s.playedUci;
  const beforeLines = [line(1, s.bestWin, [bestUci])];
  if (s.secondWin !== undefined) beforeLines.push(line(2, s.secondWin, ["a1a2"]));
  const input: ClassifyMoveInput = {
    moverColor: s.moverColor ?? "w",
    fenBefore: s.fenBefore,
    fenAfter: s.fenAfter,
    playedUci: s.playedUci,
    evalBefore: evaluation(s.fenBefore, beforeLines),
    evalAfter: evaluation(s.fenAfter, [line(1, s.afterWin, s.replyUci ? [s.replyUci] : ["h7h6"])]),
    plyIndex: 10,
    previousMoveWinPercentLost: s.previousLoss ?? null,
  };
  return classifyMove(input, s.deps ?? NO_BOOK).classification;
}

// A quiet king move in K+P v K: no captures, nothing hanging, no check.
const QUIET = {
  fenBefore: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
  fenAfter: "4k3/8/8/8/8/8/3KP3/8 b - - 1 1",
  playedUci: "e1d2",
};

// White bishop takes the f7 pawn with check; the king can simply take it back.
const SAC = {
  fenBefore: "4k3/5p2/8/8/2B5/8/8/4K3 w - - 0 1",
  fenAfter: "4k3/5B2/8/8/8/8/8/4K3 b - - 0 1",
  playedUci: "c4f7",
  replyUci: "e8f7",
};

// Same capture, but a rook on f1 guards the bishop: a trade, not a sacrifice.
const SAC_GUARDED = {
  fenBefore: "4k3/5p2/8/8/2B5/8/8/4KR2 w - - 0 1",
  fenAfter: "4k3/5B2/8/8/8/8/8/4KR2 b - - 0 1",
  playedUci: "c4f7",
  replyUci: "e8f7",
};

// ---------------------------------------------------------------------------
// Book
// ---------------------------------------------------------------------------

test("Book is recognised first: an ordinary best move in theory is 'book', not 'best'", () => {
  const s: Scenario = { ...QUIET, bestWin: 55, secondWin: 54, afterWin: 55 };
  assert.equal(classify({ ...s, deps: NO_BOOK }), "best");
  assert.equal(classify({ ...s, deps: ALWAYS_BOOK }), "book");
});

test("Book wins even over what the engine thinks of the move", () => {
  // Engine says this move throws away 35 points — but it's in the opening book.
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 55, secondWin: 54, afterWin: 20 };
  assert.equal(classify({ ...s, deps: NO_BOOK }), "blunder");
  assert.equal(classify({ ...s, deps: ALWAYS_BOOK }), "book");
});

// ---------------------------------------------------------------------------
// Brilliant
// ---------------------------------------------------------------------------

test("Brilliant: best move, piece left en prise, engine's reply takes it, still fine", () => {
  assert.equal(classify({ ...SAC, bestWin: 56, secondWin: 44, afterWin: 56 }), "brilliant");
});

test("Brilliant works for Black too (colors and win% perspective are handled)", () => {
  // Mirror of SAC with the colors swapped: Black's bishop takes f2 with check.
  const s: Scenario = {
    fenBefore: "4k3/8/8/2b5/8/8/5P2/4K3 b - - 0 1",
    fenAfter: "4k3/8/8/8/8/8/5b2/4K3 w - - 0 1",
    playedUci: "c5f2",
    replyUci: "e1f2",
    moverColor: "b",
    // White-perspective numbers: Black is happy with 56% for Black = 44% for White.
    bestWin: 44,
    secondWin: 56,
    afterWin: 44,
  };
  assert.equal(classify(s), "brilliant");
});

test("not Brilliant when the 'sacrificed' piece is guarded — that's just a trade", () => {
  assert.equal(classify({ ...SAC_GUARDED, bestWin: 56, secondWin: 55, afterWin: 56 }), "best");
});

test("not Brilliant when the engine's best reply doesn't take the piece", () => {
  assert.equal(classify({ ...SAC, replyUci: "e8d8", bestWin: 56, secondWin: 55, afterWin: 56 }), "best");
});

test("not Brilliant when the move only rescues a piece that was hanging", () => {
  // Bd5 is attacked by the e6 pawn; Bb3 just steps away.
  const s: Scenario = {
    fenBefore: "4k3/8/4p3/3B4/8/8/8/4K3 w - - 0 1",
    fenAfter: "4k3/8/4p3/8/8/1B6/8/4K3 b - - 0 1",
    playedUci: "d5b3",
    replyUci: "e8d7",
    bestWin: 55,
    secondWin: 54,
    afterWin: 55,
  };
  assert.equal(classify(s), "best");
});

test("not Brilliant when you were completely winning even without finding it", () => {
  // Second-best keeps 95% — nothing critical about finding the best move.
  assert.equal(classify({ ...SAC, bestWin: 99, secondWin: 95, afterWin: 99 }), "best");
});

test("not Brilliant when you end up in a bad position", () => {
  const cls = classify({ ...SAC, bestWin: 56, secondWin: 44, afterWin: 40 });
  assert.notEqual(cls, "brilliant");
  assert.notEqual(cls, "great");
});

test("not Brilliant when the move answers a check — that's forced, no ingenuity needed", () => {
  // White is in check from Re8 and blocks with Be4, which the rook can take.
  const s: Scenario = {
    fenBefore: "4r1k1/8/8/8/8/8/8/1B2K3 w - - 0 1",
    fenAfter: "4r1k1/8/8/8/4B3/8/8/4K3 b - - 0 1",
    playedUci: "b1e4",
    replyUci: "e8e4",
    bestWin: 55,
    secondWin: 45,
    afterWin: 55,
  };
  assert.equal(classify(s), "best", "neither Brilliant nor Great while in check");
});

test("not Brilliant when there was only one legal move", () => {
  assert.equal(classify({ ...SAC, bestWin: 56, afterWin: 56 }), "best");
});

// ---------------------------------------------------------------------------
// Great
// ---------------------------------------------------------------------------

test("Great: the best move by a wide margin over the runner-up", () => {
  assert.equal(classify({ ...QUIET, bestWin: 67, secondWin: 41, afterWin: 67 }), "great");
});

test("not Great when the runner-up was nearly as good", () => {
  assert.equal(classify({ ...QUIET, bestWin: 60, secondWin: 52, afterWin: 60 }), "best");
});

test("not Great when the move was the only legal one", () => {
  assert.equal(classify({ ...QUIET, bestWin: 67, afterWin: 67 }), "best");
});

test("not Great when the move just grabs a piece the opponent left hanging", () => {
  // e4xd5 takes an undefended knight already attacked by the pawn.
  const s: Scenario = {
    fenBefore: "4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 1",
    fenAfter: "4k3/8/8/3P4/8/8/8/4K3 b - - 0 1",
    playedUci: "e4d5",
    bestWin: 70,
    secondWin: 50,
    afterWin: 70,
  };
  assert.equal(classify(s), "best");
});

test("not Great when the mover is worse than equal afterwards", () => {
  assert.equal(classify({ ...QUIET, bestWin: 45, secondWin: 20, afterWin: 45 }), "best");
});

test("a move that loses ground can't be Great however far ahead it looked", () => {
  // Best 70, second 40, but the played move drops to 63 (a loss of 7 -> not near-best).
  const cls = classify({ ...QUIET, bestUci: "e2e3", bestWin: 70, secondWin: 40, afterWin: 63 });
  assert.equal(cls, "inaccuracy");
});

// ---------------------------------------------------------------------------
// Miss (Chess.com: fail to capitalize on the opponent's mistake and miss the
// chance of a winning position — often ending up equal or worse)
// ---------------------------------------------------------------------------

test("Miss: opponent just erred, a win was on offer, and this move lets it slip", () => {
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 85, secondWin: 60, afterWin: 55, previousLoss: 25 };
  assert.equal(classify(s), "miss");
});

test("not a Miss when the mover is still winning afterwards — just an inaccuracy", () => {
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 85, secondWin: 60, afterWin: 76, previousLoss: 25 };
  assert.equal(classify(s), "inaccuracy");
});

test("not a Miss when there was no winning position to convert", () => {
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 60, secondWin: 40, afterWin: 30, previousLoss: 25 };
  assert.equal(classify(s), "blunder");
});

test("not a Miss when the opponent hadn't actually erred", () => {
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 85, secondWin: 60, afterWin: 55, previousLoss: 3 };
  assert.equal(classify(s), "blunder");
});

test("Miss needs the opponent's last move to have been a real error — 10 points or more", () => {
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 85, secondWin: 60, afterWin: 55 };
  assert.equal(classify({ ...s, previousLoss: 9 }), "blunder");
  assert.equal(classify({ ...s, previousLoss: 11 }), "miss");
});

test("a small slip across the winning line is still just Good — Miss never outranks Best / Excellent / Good", () => {
  // 72% -> 69%: the 70% line is crossed and the opponent had just erred, but the move only gave up 3 points.
  const s: Scenario = { ...QUIET, bestUci: "e2e3", bestWin: 72, secondWin: 55, afterWin: 69, previousLoss: 25 };
  assert.equal(classify(s), "good");
  // The same drop, but big enough for Lichess to flag it, is the Miss.
  assert.equal(classify({ ...s, bestWin: 82, afterWin: 69 }), "miss");
});

// ---------------------------------------------------------------------------
// Where a move lands by the win% it gave up: Best / Excellent / Good on
// Chess.com's expected-points bands (0 / 0.02 / 0.05 — 0 / 2 / 5 points), and
// from 5 points up Lichess's Inaccuracy / Mistake / Blunder (5 / 10 / 15).
// ---------------------------------------------------------------------------

test("loss bands map to Best / Excellent / Good / Inaccuracy / Mistake / Blunder", () => {
  const cases: Array<[loss: number, expected: MoveClassification]> = [
    [0.2, "best"],
    [1.2, "excellent"],
    [3.5, "good"],
    [7, "inaccuracy"],
    [14, "mistake"],
    [30, "blunder"],
    // Half a point either side of Lichess's 5 / 10 / 15 lines (centipawns are whole numbers, so a
    // win% like 4.99 cannot be built here; the exact-centipawn boundaries are in lichess-parity.test.ts).
    [4.5, "good"],
    [5.5, "inaccuracy"],
    [9.5, "inaccuracy"],
    [10.5, "mistake"],
    [14.5, "mistake"],
    [15.5, "blunder"],
  ];
  for (const [loss, expected] of cases) {
    // Not the engine's move: Lichess never judges the engine's own top move, any other one is judged.
    const cls = classify({ ...QUIET, bestUci: "e2e3", bestWin: 60, secondWin: 55, afterWin: 60 - loss });
    assert.equal(cls, expected, `a loss of ${loss} win% should be ${expected}`);
  }
});
