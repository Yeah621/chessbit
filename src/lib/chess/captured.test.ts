/**
 * Tests for the captured-piece trays (captured.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { capturedPieces } from "./captured";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

test("the start position has nothing captured and level material", () => {
  const result = capturedPieces(START);
  assert.deepEqual(result.byWhite, []);
  assert.deepEqual(result.byBlack, []);
  assert.equal(result.balance, 0);
});

test("1.e4 d5 2.exd5: White has taken a pawn and leads by one point", () => {
  const result = capturedPieces("rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2");
  assert.deepEqual(result.byWhite, [{ code: "bP", count: 1 }]);
  assert.deepEqual(result.byBlack, []);
  assert.equal(result.balance, 1);
});

test("trays list smallest pieces first and group duplicates", () => {
  // White has lost a knight, a bishop and two pawns; Black has lost a rook.
  const result = capturedPieces("1nbqkbnr/pppppppp/8/8/8/8/PP1PPP1P/RNBQK2R w KQk - 0 1");
  assert.deepEqual(result.byWhite, [{ code: "bR", count: 1 }]);
  assert.deepEqual(result.byBlack, [
    { code: "wP", count: 2 },
    { code: "wN", count: 1 },
    { code: "wB", count: 1 },
  ]);
  assert.equal(result.balance, 5 - (2 + 3 + 3));
});

test("a promoted pawn is not counted as a captured pawn", () => {
  // White: two queens and seven pawns (one pawn promoted, nothing lost);
  // Black is untouched.
  const result = capturedPieces("rnbqkbnr/pppppppp/8/8/8/Q7/PPPPPPP1/RNBQKBNR w KQkq - 0 1");
  assert.deepEqual(result.byBlack, []);
  assert.deepEqual(result.byWhite, []);
  // 47 points against 39: the extra queen counts, the missing pawn does not read as a capture.
  assert.equal(result.balance, 8);
});

test("a malformed FEN yields empty trays instead of throwing", () => {
  const result = capturedPieces("");
  assert.equal(result.balance, 0);
});
