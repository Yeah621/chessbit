/**
 * Tests for the PGN clock parsing (pgn-clocks.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { clockAfter, formatClock, parsePgnClocks, parseTimeControl, timeSpentPerPly } from "./pgn-clocks";

const CHESSCOM = `[Event "Live Chess"]
[White "Rizky_Pawn"]
[Black "Anya_Gambit"]
[TimeControl "600"]
[Result "1-0"]

1. e4 {[%clk 0:09:58.7]} 1... e5 {[%clk 0:09:59.2]} 2. Nf3 {[%clk 0:09:56.1]} 2... Nc6 {[%clk 0:09:55]} 1-0`;

test("reads Chess.com's clock comments, one per ply", () => {
  assert.deepEqual(parsePgnClocks(CHESSCOM), [598.7, 599.2, 596.1, 595]);
});

test("reads Lichess-style comments that also carry an eval, with wrapped lines", () => {
  const pgn = `[Event "Rated blitz"]

1. e4 { [%eval 0.17] [%clk 0:03:00] } 1... c5 { [%eval 0.2]
[%clk 0:02:59] } 2. Nf3 { [%clk 0:02:58] } *`;
  assert.deepEqual(parsePgnClocks(pgn), [180, 179, 178]);
});

test("a ply with no clock comment is null, and the count still matches the plies", () => {
  assert.deepEqual(parsePgnClocks("1. e4 e5 2. Nf3 {[%clk 0:05:00]} Nc6"), [null, null, 300, null]);
});

test("ignores move numbers glued to the move, NAGs, results and variations", () => {
  const pgn = "1.e4 $1 {[%clk 0:01:00]} (1.d4 {[%clk 0:00:30]} d5) 1...e5 {[%clk 0:00:59]} 1/2-1/2";
  assert.deepEqual(parsePgnClocks(pgn), [60, 59]);
});

test("a PGN with no moves has no clocks", () => {
  assert.deepEqual(parsePgnClocks('[Event "x"]\n\n*'), []);
});

test("parseTimeControl reads base and increment, and refuses daily/unknown", () => {
  assert.deepEqual(parseTimeControl("600"), { base: 600, increment: 0 });
  assert.deepEqual(parseTimeControl("180+2"), { base: 180, increment: 2 });
  assert.equal(parseTimeControl("1/86400"), null);
  assert.equal(parseTimeControl("-"), null);
  assert.equal(parseTimeControl(undefined), null);
});

test("timeSpentPerPly measures against the mover's previous clock, adding the increment back", () => {
  const spent = timeSpentPerPly([298, 299, 295, 297], { base: 300, increment: 2 });
  // White: 300 -> 298 with +2 = 4s; Black: 300 -> 299 +2 = 3s; White: 298 -> 295 +2 = 5s; Black: 299 -> 297 +2 = 4s.
  assert.deepEqual(spent, [4, 3, 5, 4]);
});

test("without a time control a side's first move can't be timed, but its later moves can", () => {
  assert.deepEqual(timeSpentPerPly([298, 299, 295], null), [null, null, 3]);
});

test("clockAfter shows each side's latest clock, or the starting time before they move", () => {
  const colors = ["w", "b", "w", "b"] as const;
  const clocks = [598, 599, 596, 595];
  const tc = { base: 600, increment: 0 };
  assert.equal(clockAfter(clocks, colors, "w", -1, tc), 600);
  assert.equal(clockAfter(clocks, colors, "w", 0, tc), 598);
  assert.equal(clockAfter(clocks, colors, "b", 0, tc), 600);
  assert.equal(clockAfter(clocks, colors, "b", 3, tc), 595);
  assert.equal(clockAfter(clocks, colors, "w", 3, null), 596);
  assert.equal(clockAfter(clocks, colors, "w", -1, null), null);
});

test("formatClock", () => {
  assert.equal(formatClock(598.7), "9:58");
  assert.equal(formatClock(5), "0:05");
  assert.equal(formatClock(3723), "1:02:03");
  assert.equal(formatClock(-4), "0:00");
});
