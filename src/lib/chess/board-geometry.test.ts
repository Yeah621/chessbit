/**
 * Tests for the board geometry (board-geometry.ts): which square a pixel
 * belongs to, for either orientation — the basis of right-click square marks.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { Square } from "chess.js";
import { squareAtPoint, squareOrigin } from "./board-geometry";

const FILES = "abcdefgh";
const ALL: Square[] = [];
for (const f of FILES) for (let r = 1; r <= 8; r++) ALL.push(`${f}${r}` as Square);

test("White at the bottom: a8 is the top-left corner, h1 the bottom-right", () => {
  assert.equal(squareAtPoint(1, 1, 800, "white"), "a8");
  assert.equal(squareAtPoint(799, 799, 800, "white"), "h1");
  assert.equal(squareAtPoint(799, 1, 800, "white"), "h8");
  assert.equal(squareAtPoint(1, 799, 800, "white"), "a1");
});

test("Black at the bottom flips the board", () => {
  assert.equal(squareAtPoint(1, 1, 800, "black"), "h1");
  assert.equal(squareAtPoint(799, 799, 800, "black"), "a8");
  assert.equal(squareAtPoint(399, 399, 800, "black"), "e4");
});

test("the centre of every square maps back to that square, in both orientations, at an odd width", () => {
  for (const orientation of ["white", "black"] as const) {
    for (const square of ALL) {
      const { x, y, size } = squareOrigin(square, orientation, 577);
      assert.equal(squareAtPoint(x + size / 2, y + size / 2, 577, orientation), square, `${orientation} ${square}`);
    }
  }
});

test("a point on a shared edge belongs to the square to its right/below, and the far edge is outside", () => {
  assert.equal(squareAtPoint(100, 0, 800, "white"), "b8");
  assert.equal(squareAtPoint(0, 100, 800, "white"), "a7");
  assert.equal(squareAtPoint(800, 10, 800, "white"), null);
  assert.equal(squareAtPoint(10, 800, 800, "white"), null);
});

test("points outside the board, or a board with no size yet, give no square", () => {
  assert.equal(squareAtPoint(-1, 5, 800, "white"), null);
  assert.equal(squareAtPoint(5, -1, 800, "white"), null);
  assert.equal(squareAtPoint(5, 5, 0, "white"), null);
  assert.equal(squareAtPoint(5, 5, Number.NaN, "white"), null);
});
