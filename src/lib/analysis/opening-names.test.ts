/**
 * Tests for naming an opening from the Lichess table (opening-names.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { buildOpeningTable, findOpening, positionKey } from "./opening-names";

const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
const AFTER_E4_E5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2";
const AFTER_E4_E5_NF3 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
const AFTER_E4_E5_NF3_A6 = "rnbqkbnr/1ppp1ppp/p7/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3";

const TABLE = buildOpeningTable([
  ["B00", "King's Pawn Game", positionKey(AFTER_E4)],
  ["C20", "King's Pawn Game: Open Game", positionKey(AFTER_E4_E5)],
  ["C40", "King's Knight Opening", positionKey(AFTER_E4_E5_NF3)],
]);

test("a game is named by its latest named position", () => {
  const fens = [AFTER_E4, AFTER_E4_E5, AFTER_E4_E5_NF3, AFTER_E4_E5_NF3_A6];
  assert.deepEqual(findOpening(TABLE, fens), { eco: "C40", name: "King's Knight Opening" });
});

test("stopping early gives the earlier opening", () => {
  assert.deepEqual(findOpening(TABLE, [AFTER_E4, AFTER_E4_E5]), { eco: "C20", name: "King's Pawn Game: Open Game" });
});

test("the en passant field makes no difference to a match", () => {
  const withoutEp = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  assert.deepEqual(findOpening(TABLE, [withoutEp]), { eco: "B00", name: "King's Pawn Game" });
});

test("no named position, or an empty game, gives null", () => {
  assert.equal(findOpening(TABLE, ["8/8/8/8/8/8/8/K6k w - - 0 1"]), null);
  assert.equal(findOpening(TABLE, []), null);
  assert.equal(findOpening(buildOpeningTable([]), [AFTER_E4]), null);
});

test("when two rows share a position, the first keeps it", () => {
  const table = buildOpeningTable([
    ["B00", "First Name", positionKey(AFTER_E4)],
    ["B01", "Second Name", positionKey(AFTER_E4)],
  ]);
  assert.deepEqual(findOpening(table, [AFTER_E4]), { eco: "B00", name: "First Name" });
});
