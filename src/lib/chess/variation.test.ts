/**
 * Tests for the "what if" line rules (variation.ts): what playing a move on
 * the board does to the game, and how a side line is walked and taken back.
 * Entries are hand-built — no chess.js involved — since all that matters here
 * is which move it is (its resulting FEN identifies it).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import type { MoveListEntry } from "@/types/chess";
import {
  playInVariation,
  routeMove,
  setVariationCursor,
  startEngineLine,
  startVariation,
  takeBackInVariation,
  variationExitPly,
  variationFen,
  variationFenBefore,
  variationPositions,
  type RouteContext,
  type Variation,
} from "./variation";

const move = (san: string, fen: string, color: "w" | "b" = "w", moveNumber = 1): MoveListEntry => ({
  moveNumber,
  color,
  san,
  fen,
  from: "a2",
  to: "a3",
});

const E4 = move("e4", "fen-e4");
const E5 = move("e5", "fen-e5", "b");
const NF3 = move("Nf3", "fen-nf3", "w", 2);
const GAME = [E4, E5, NF3];

const D4 = move("d4", "fen-d4");
const D5 = move("d5", "fen-d5", "b");
const C4 = move("c4", "fen-c4", "w", 2);

function ctx(over: Partial<RouteContext> = {}): RouteContext {
  return { moveList: GAME, currentMoveIndex: 0, currentFen: "fen-e4", variation: null, freePlay: false, ...over };
}

test("the game's own next move just steps forward — it is not an alternative", () => {
  assert.deepEqual(routeMove(ctx(), E5), { kind: "step-main", index: 1 });
  assert.deepEqual(routeMove(ctx({ currentMoveIndex: -1, currentFen: "fen-start" }), E4), { kind: "step-main", index: 0 });
});

test("a different move from a game position opens a variation and leaves the game alone", () => {
  const route = routeMove(ctx(), move("c5", "fen-c5", "b"));
  assert.equal(route.kind, "variation");
  if (route.kind !== "variation") return;
  assert.equal(route.variation.branchIndex, 0);
  assert.equal(route.variation.baseFen, "fen-e4");
  assert.equal(route.variation.cursor, 0);
  assert.deepEqual(route.variation.moves.map((m) => m.san), ["c5"]);
  assert.equal(GAME.length, 3, "the game's move list is untouched");
});

test("branching from the start position records branchIndex -1", () => {
  const route = routeMove(ctx({ currentMoveIndex: -1, currentFen: "fen-start" }), D4);
  assert.equal(route.kind, "variation");
  if (route.kind === "variation") assert.equal(route.variation.branchIndex, -1);
});

test("a loaded game is never extended, not even from its last move", () => {
  const atEnd = ctx({ currentMoveIndex: 2, currentFen: "fen-nf3", freePlay: false });
  assert.equal(routeMove(atEnd, move("Nc6", "fen-nc6", "b", 2)).kind, "variation");
});

test("free play extends the main line only at its end", () => {
  const atEnd = ctx({ currentMoveIndex: 2, currentFen: "fen-nf3", freePlay: true });
  assert.deepEqual(routeMove(atEnd, move("Nc6", "fen-nc6", "b", 2)), { kind: "extend-main" });
  // Not at the end → a side line, even on a free-play board: nothing already played is overwritten.
  assert.equal(routeMove(ctx({ freePlay: true }), move("c5", "fen-c5", "b")).kind, "variation");
});

test("free play on an empty board extends the main line", () => {
  const empty = ctx({ moveList: [], currentMoveIndex: -1, currentFen: "fen-start", freePlay: true });
  assert.deepEqual(routeMove(empty, E4), { kind: "extend-main" });
});

test("inside a variation, moves continue the variation — even if they equal a game move", () => {
  const v = startVariation(0, "fen-e4", move("c5", "fen-c5", "b"));
  const route = routeMove(ctx({ variation: v, currentFen: "fen-c5" }), move("Nf3", "fen-nf3b", "w", 2));
  assert.equal(route.kind, "variation");
  if (route.kind === "variation") assert.deepEqual(route.variation.moves.map((m) => m.san), ["c5", "Nf3"]);
});

test("playInVariation replaces what lies after the cursor", () => {
  let v = startVariation(0, "fen-e4", D5);
  v = playInVariation(v, C4);
  v = setVariationCursor(v, 0);
  v = playInVariation(v, move("Nf6", "fen-nf6", "w", 2));
  assert.deepEqual(v.moves.map((m) => m.san), ["d5", "Nf6"]);
  assert.equal(v.cursor, 1);
});

test("replaying the line's own next move only steps the cursor (nothing is rewritten)", () => {
  let v = startVariation(0, "fen-e4", D5);
  v = playInVariation(v, C4);
  v = setVariationCursor(v, 0);
  const before = v.moves;
  v = playInVariation(v, C4);
  assert.equal(v.cursor, 1);
  assert.equal(v.moves, before, "same array — not rebuilt");
});

test("cursor is clamped to the line, and -1 is the branch point", () => {
  const v: Variation = playInVariation(startVariation(0, "fen-e4", D5), C4);
  assert.equal(setVariationCursor(v, 99).cursor, 1);
  assert.equal(setVariationCursor(v, -5).cursor, -1);
  assert.equal(variationFen(setVariationCursor(v, -1)), "fen-e4");
  assert.equal(variationFen(v), "fen-c4");
  assert.equal(variationFen(setVariationCursor(v, 0)), "fen-d5");
});

test("positions and 'before' FENs line up with the moves", () => {
  const v = playInVariation(startVariation(0, "fen-e4", D5), C4);
  assert.deepEqual(variationPositions(v), ["fen-e4", "fen-d5", "fen-c4"]);
  assert.equal(variationFenBefore(v, 0), "fen-e4");
  assert.equal(variationFenBefore(v, 1), "fen-d5");
});

test("take back removes the move under the cursor and everything after it", () => {
  let v = playInVariation(playInVariation(startVariation(0, "fen-e4", D5), C4), move("Nf6", "fen-nf6", "b", 2));
  v = takeBackInVariation(v)!;
  assert.deepEqual(v.moves.map((m) => m.san), ["d5", "c4"]);
  assert.equal(v.cursor, 1);

  v = setVariationCursor(v, 0);
  assert.equal(takeBackInVariation(v), null, "taking back the first move leaves no variation");
});

test("take back at the branch point does nothing to the line", () => {
  const v = setVariationCursor(startVariation(0, "fen-e4", D5), -1);
  assert.equal(takeBackInVariation(v), null);
});

// ---------------------------------------------------------------------------
// Lines the engine suggested (opened from the explanation of a move)
// ---------------------------------------------------------------------------

const ENGINE_LINE = {
  branchIndex: 1,
  baseFen: "fen-e5",
  moves: [NF3, move("Nc6", "fen-nc6", "b", 2), move("Bb5", "fen-bb5", "w", 3)],
  id: "accepted",
  title: "Jika lawan memakannya",
  returnTo: 2,
};

test("an engine line opens at its branch point and says where it came from", () => {
  const v = startEngineLine(ENGINE_LINE)!;
  assert.equal(v.cursor, -1, "at the branch point, before its first move");
  assert.equal(variationFen(v), "fen-e5");
  assert.deepEqual(v.moves.map((m) => m.san), ["Nf3", "Nc6", "Bb5"]);
  assert.deepEqual(v.engine, { id: "accepted", title: "Jika lawan memakannya", returnTo: 2 });
  assert.equal(variationExitPly(v), 2, "closing it returns to the move it explains, not the branch ply");
  assert.deepEqual(variationPositions(v), ["fen-e5", "fen-nf3", "fen-nc6", "fen-bb5"]);
});

test("an engine line with no moves is no line", () => {
  assert.equal(startEngineLine({ ...ENGINE_LINE, moves: [] }), null);
});

test("an engine line is copied, so the explanation's own moves are never changed by playing", () => {
  const v = startEngineLine(ENGINE_LINE)!;
  assert.notEqual(v.moves, ENGINE_LINE.moves);
  playInVariation(setVariationCursor(v, 0), D5);
  assert.equal(ENGINE_LINE.moves.length, 3);
});

test("a line the person played returns to the ply it branched from", () => {
  assert.equal(variationExitPly(startVariation(0, "fen-e4", D5)), 0);
  assert.equal(variationExitPly(startVariation(-1, "fen-start", D4)), -1);
});

test("playing the engine line's own next move keeps it the engine's line", () => {
  let v = startEngineLine(ENGINE_LINE)!;
  v = playInVariation(v, ENGINE_LINE.moves[0]!);
  assert.equal(v.cursor, 0);
  assert.ok(v.engine, "still the engine's line");
  assert.equal(v.moves.length, 3, "nothing rewritten");
});

test("playing a move of one's own turns the engine line into the person's line", () => {
  let v = startEngineLine(ENGINE_LINE)!;
  v = setVariationCursor(v, 0);
  v = playInVariation(v, move("d6", "fen-d6", "b", 2));
  assert.equal(v.engine, undefined, "no longer the engine's");
  assert.deepEqual(v.moves.map((m) => m.san), ["Nf3", "d6"]);
  assert.equal(variationExitPly(v), v.branchIndex, "so closing it goes back to where it branched");
});

test("taking back inside an engine line leaves what is left of it the engine's", () => {
  let v = startEngineLine(ENGINE_LINE)!;
  v = setVariationCursor(v, 2);
  v = takeBackInVariation(v)!;
  assert.deepEqual(v.moves.map((m) => m.san), ["Nf3", "Nc6"]);
  assert.equal(v.engine?.id, "accepted");
});
