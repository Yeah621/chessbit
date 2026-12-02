/**
 * Tests for "what if" lines in the game store: what playing a move other than
 * the game's does to the board, the game and its move list; how the line is
 * walked, left and taken back; and that a blank board still just extends.
 *
 * Plays real moves through chess.js, using only moves that every chess.js
 * agrees on (opening pawn and knight moves, no checks).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { AFTER_E4, AFTER_E5, START } from "@/lib/analysis/queen-sortie-fixture";
import { useGameStore } from "@/lib/chess/game-store";
import type { MoveListEntry } from "@/types/chess";

const AFTER_NF3 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";

/** The loaded game 1. e4 e5 2. Nf3. */
const GAME: MoveListEntry[] = [
  { moveNumber: 1, color: "w", san: "e4", fen: AFTER_E4, from: "e2", to: "e4" },
  { moveNumber: 1, color: "b", san: "e5", fen: AFTER_E5, from: "e7", to: "e5" },
  { moveNumber: 2, color: "w", san: "Nf3", fen: AFTER_NF3, from: "g1", to: "f3" },
];

const store = useGameStore;
const state = () => store.getState();

/** A loaded game, viewed at ply `index`. */
function loaded(index: number) {
  store.setState({
    gameId: "g",
    startFen: START,
    moveList: GAME,
    currentMoveIndex: index,
    currentFen: index === -1 ? START : GAME[index]!.fen,
    variation: null,
    source: "pgn",
    headers: { Result: "1-0" },
    loadError: null,
  });
}

beforeEach(() => loaded(2));

test("a move other than the game's opens a what-if line and leaves the game alone", () => {
  state().goToPly(0); // after 1. e4, Black to move
  const before = state().moveList;

  assert.equal(state().makeMove("c7", "c5"), true);

  const { variation } = state();
  assert.ok(variation);
  assert.equal(variation.branchIndex, 0);
  assert.equal(variation.baseFen, AFTER_E4);
  assert.deepEqual(variation.moves.map((m) => m.san), ["c5"]);
  assert.equal(variation.moves[0]!.color, "b");
  assert.equal(variation.moves[0]!.moveNumber, 1);

  assert.equal(state().moveList, before, "the move list is the very same array");
  assert.equal(state().moveList.length, 3);
  assert.equal(state().currentMoveIndex, 0, "the cursor stays on the branch ply");
  assert.equal(state().currentFen, variation.moves[0]!.fen);
  assert.equal(state().headers.Result, "1-0", "the game's recorded result is not touched");
});

test("playing the game's own next move just steps onto it", () => {
  state().goToPly(0);
  assert.equal(state().makeMove("e7", "e5"), true);
  assert.equal(state().variation, null);
  assert.equal(state().currentMoveIndex, 1);
  assert.equal(state().currentFen, AFTER_E5);
});

test("moves inside the line continue it, with the right colour and move number", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  assert.equal(state().makeMove("g1", "f3"), true);
  const { variation } = state();
  assert.ok(variation);
  assert.deepEqual(variation.moves.map((m) => m.san), ["c5", "Nf3"]);
  assert.deepEqual(variation.moves.map((m) => [m.color, m.moveNumber]), [["b", 1], ["w", 2]]);
  assert.equal(variation.cursor, 1);
});

test("stepping back walks the line, then leaves it along the game", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  state().makeMove("g1", "f3");

  state().stepBackward();
  assert.equal(state().variation?.cursor, 0);
  state().stepBackward();
  assert.equal(state().variation?.cursor, -1);
  assert.equal(state().currentFen, AFTER_E4, "the branch point");
  assert.equal(state().currentMoveIndex, 0);

  state().stepBackward(); // off the line, one step back along the game
  assert.equal(state().variation, null);
  assert.equal(state().currentMoveIndex, -1);
  assert.equal(state().currentFen, START);
});

test("stepping forward stops at the end of the line", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  state().makeMove("g1", "f3");
  state().goToVariationPly(-1);
  state().stepForward();
  state().stepForward();
  state().stepForward();
  assert.equal(state().variation?.cursor, 1);
});

test("End goes to the end of the line; Home and a click on the game leave it", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  state().makeMove("g1", "f3");
  state().goToVariationPly(0);

  state().goToEnd();
  assert.equal(state().variation?.cursor, 1);

  state().goToStart();
  assert.equal(state().variation, null);
  assert.equal(state().currentMoveIndex, -1);

  state().goToPly(0);
  state().makeMove("c7", "c5");
  state().goToPly(1); // a ply of the game itself
  assert.equal(state().variation, null);
  assert.equal(state().currentFen, AFTER_E5);
});

test("exitVariation returns to the game position the line branched from", () => {
  state().goToPly(1);
  state().makeMove("b1", "c3");
  assert.ok(state().variation);
  state().exitVariation();
  assert.equal(state().variation, null);
  assert.equal(state().currentMoveIndex, 1);
  assert.equal(state().currentFen, AFTER_E5);
});

test("a line can branch from the start position and from the end of the game", () => {
  state().goToPly(-1);
  state().makeMove("d2", "d4");
  assert.equal(state().variation?.branchIndex, -1);
  assert.equal(state().currentMoveIndex, -1);

  loaded(2); // a loaded game is not extended past its last move either
  state().makeMove("b8", "c6");
  assert.equal(state().variation?.branchIndex, 2);
  assert.equal(state().moveList.length, 3);
});

test("take back removes the last what-if move, and the line with its last move; the game's moves stay", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  state().makeMove("g1", "f3");

  assert.equal(state().takeBack(), true);
  assert.deepEqual(state().variation?.moves.map((m) => m.san), ["c5"]);

  assert.equal(state().takeBack(), true);
  assert.equal(state().variation, null);
  assert.equal(state().currentMoveIndex, 0);
  assert.equal(state().currentFen, AFTER_E4);

  assert.equal(state().takeBack(), false, "a loaded game's own moves can never be taken back");
  assert.equal(state().moveList.length, 3);
});

test("an illegal move changes nothing", () => {
  state().goToPly(0);
  const before = state();
  assert.equal(state().makeMove("e2", "e5"), false);
  assert.equal(state().makeMove("a2", "a3"), false, "White's pawn while it is Black's move");
  assert.equal(state().variation, null);
  assert.equal(state().currentFen, before.currentFen);
});

test("loading another game closes the line", () => {
  state().goToPly(0);
  state().makeMove("c7", "c5");
  assert.ok(state().variation);
  state().loadFen(START);
  assert.equal(state().variation, null);
  state().goToPly(-1);
  state().makeMove("e2", "e4");
  state().newGame();
  assert.equal(state().variation, null);
});

test("on a blank board moves extend the main line; going back and trying another move is a side line", () => {
  state().newGame();
  assert.equal(state().makeMove("e2", "e4"), true);
  assert.equal(state().makeMove("e7", "e5"), true);
  assert.equal(state().variation, null);
  assert.equal(state().moveList.length, 2);

  state().goToPly(0);
  assert.equal(state().makeMove("c7", "c5"), true);
  assert.equal(state().moveList.length, 2, "nothing already played is overwritten");
  assert.equal(state().variation?.branchIndex, 0);
});

test("on a blank board the last move can be taken back", () => {
  state().newGame();
  state().makeMove("e2", "e4");
  state().makeMove("e7", "e5");
  assert.equal(state().takeBack(), true);
  assert.equal(state().moveList.length, 1);
  assert.equal(state().currentMoveIndex, 0);
  assert.equal(state().currentFen, AFTER_E4);
  assert.equal(state().takeBack(), true);
  assert.equal(state().moveList.length, 0);
  assert.equal(state().currentFen, START);
  assert.equal(state().takeBack(), false);
});

test("a bare FEN board extends too", () => {
  state().loadFen(AFTER_E4);
  assert.equal(state().makeMove("e7", "e5"), true);
  assert.equal(state().moveList.length, 1);
  assert.equal(state().variation, null);
});
