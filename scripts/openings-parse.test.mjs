import assert from "node:assert/strict";
import { test } from "node:test";

import { parseOpeningsTsv, positionKey, sansFromPgn } from "./openings-parse.mjs";

const TSV = [
  "eco\tname\tpgn",
  "A00\tAmar Opening\t1. Nh3",
  "B00\tKing's Pawn Game\t1. e4",
  "C54\tItalian Game: Giuoco Piano\t1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5",
  "",
  "not a row",
  "Z99\tBad ECO\t1. e4",
  "C20\t\t1. e4 e5",
].join("\n");

test("parseOpeningsTsv reads eco, name and pgn and skips the header and malformed rows", () => {
  assert.deepEqual(parseOpeningsTsv(TSV), [
    { eco: "A00", name: "Amar Opening", pgn: "1. Nh3" },
    { eco: "B00", name: "King's Pawn Game", pgn: "1. e4" },
    { eco: "C54", name: "Italian Game: Giuoco Piano", pgn: "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5" },
  ]);
});

test("parseOpeningsTsv copes with Windows line endings", () => {
  assert.equal(parseOpeningsTsv("A00\tAmar Opening\t1. Nh3\r\nB00\tKing's Pawn Game\t1. e4\r\n").length, 2);
});

test("sansFromPgn drops move numbers, comments and results", () => {
  assert.deepEqual(sansFromPgn("1. e4 e5 2. Nf3 Nc6"), ["e4", "e5", "Nf3", "Nc6"]);
  assert.deepEqual(sansFromPgn("1.e4 {best by test} e5 2.Nf3 1-0"), ["e4", "e5", "Nf3"]);
  assert.deepEqual(sansFromPgn("1... c5"), ["c5"]);
});

test("positionKey keeps placement, turn and castling, and ignores the rest", () => {
  const withEp = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
  const withoutEp = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 5 9";
  assert.equal(positionKey(withEp), "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq");
  assert.equal(positionKey(withEp), positionKey(withoutEp));
});
