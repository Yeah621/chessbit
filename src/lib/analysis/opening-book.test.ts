/**
 * Tests for the dataset-backed part of the book (opening-book.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Chess } from "chess.js";

import { bookNeedsLoading, ensureBookLoaded, isBookMove, registerBookLoader, setExtraBookPositions } from "./opening-book";

// A position no hand-written line reaches.
const ODD_FEN = "8/8/8/8/8/8/8/K6k w - - 0 40";
const ODD_KEY = "8/8/8/8/8/8/8/K6k w -";

test("without the dataset, an unknown position is not book", () => {
  assert.equal(isBookMove(ODD_FEN, 30), false);
});

test("a dataset position is book at any ply, whatever its move counters say", () => {
  setExtraBookPositions(new Set([ODD_KEY]));
  assert.equal(isBookMove(ODD_FEN, 30), true);
  assert.equal(isBookMove("8/8/8/8/8/8/8/K6k w - - 5 99", 3), true);
  assert.equal(isBookMove(ODD_FEN, -1), false);
  setExtraBookPositions(new Set());
  assert.equal(isBookMove(ODD_FEN, 30), false);
});

test("the hand-written lines still decide within their first plies", () => {
  // The position as chess.js itself writes it, so the test does not depend on how a version prints the en passant field.
  const chess = new Chess();
  chess.move("e4");
  assert.equal(isBookMove(chess.fen(), 0), true);
});

test("a registered loader is awaited once, and a failing one does not throw", async () => {
  assert.equal(bookNeedsLoading(), false); // nothing registered yet
  let calls = 0;
  registerBookLoader(async () => {
    calls += 1;
    throw new Error("offline");
  });
  assert.equal(bookNeedsLoading(), true);
  await ensureBookLoaded();
  await ensureBookLoaded();
  assert.equal(calls, 1);
  assert.equal(bookNeedsLoading(), false);
});
