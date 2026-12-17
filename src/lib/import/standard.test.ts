import assert from "node:assert/strict";
import { test } from "node:test";

import { LICHESS_STANDARD_PERF_TYPES, isStandardChessComGame, isStandardLichessGame } from "./standard";

test("Chess.com: only rules 'chess' is standard; the PGN tag decides when the field is missing", () => {
  assert.equal(isStandardChessComGame({ rules: "chess", pgn: "1. e4 *" }), true);
  for (const rules of ["chess960", "bughouse", "crazyhouse", "kingofthehill", "threecheck"]) {
    assert.equal(isStandardChessComGame({ rules }), false, rules);
  }
  assert.equal(isStandardChessComGame({ pgn: '[Event "x"]\n\n1. e4 *' }), true);
  assert.equal(isStandardChessComGame({ pgn: '[Variant "Chess960"]\n\n1. g3 *' }), false);
  assert.equal(isStandardChessComGame({}), true);
});

test("Lichess: standard and from-position are ordinary chess, everything else is a variant", () => {
  assert.equal(isStandardLichessGame({ variant: "standard" }), true);
  assert.equal(isStandardLichessGame({ variant: "fromPosition" }), true);
  assert.equal(isStandardLichessGame({}), true);
  for (const variant of ["chess960", "crazyhouse", "antichess", "atomic", "horde", "kingOfTheHill", "racingKings", "threeCheck"]) {
    assert.equal(isStandardLichessGame({ variant }), false, variant);
  }
  assert.ok(!LICHESS_STANDARD_PERF_TYPES.includes("chess960"));
});
