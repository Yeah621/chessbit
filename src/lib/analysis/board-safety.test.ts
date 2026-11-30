/**
 * Tests for the FEN-only board helpers behind the Brilliant / Great rules.
 * Every position is small enough to check by eye; the comment above each
 * case says what should be true and why.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  attackersOf,
  capturedValue,
  isInCheck,
  isPieceSafe,
  parseFen,
  squareIndex,
  squareName,
  unsafePieces,
  type PlacedPiece,
} from "@/lib/analysis/board-safety";

const sq = squareIndex;

function placed(fen: string, square: string): PlacedPiece {
  const board = parseFen(fen);
  const index = sq(square);
  const piece = board.squares[index];
  if (!piece) throw new Error(`no piece on ${square} in ${fen}`);
  return { ...piece, square: index };
}

function attackerSquares(fen: string, target: string, by: "w" | "b", xray = false): string[] {
  return attackersOf(parseFen(fen), sq(target), by, { xray })
    .map((piece) => squareName(piece.square))
    .sort();
}

// ---------------------------------------------------------------------------

test("square names and indexes round-trip, and bad input is rejected", () => {
  assert.equal(sq("a8"), 0);
  assert.equal(sq("h8"), 7);
  assert.equal(sq("a1"), 56);
  assert.equal(sq("h1"), 63);
  assert.equal(sq("e4"), 36);
  assert.equal(squareName(36), "e4");
  for (const name of ["a1", "h8", "d5", "b7"]) assert.equal(squareName(sq(name)), name);
  assert.equal(sq("i9"), -1);
  assert.equal(sq(""), -1);
  assert.equal(sq("e44"), -1);
});

test("parseFen reads pieces, colors and the side to move", () => {
  const board = parseFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1");
  assert.equal(board.turn, "b");
  assert.deepEqual(board.squares[sq("e1")], { type: "k", color: "w" });
  assert.deepEqual(board.squares[sq("d8")], { type: "q", color: "b" });
  assert.equal(board.squares[sq("e4")], null);
  assert.equal(board.squares.filter(Boolean).length, 32);
});

// ---------------------------------------------------------------------------
// attackersOf
// ---------------------------------------------------------------------------

test("knights attack by jumping", () => {
  // Nf3 hits e5, g5, d4, h4, d2, h2, g1, e1 — and not e4.
  const fen = "4k3/8/8/8/8/5N2/8/4K3 w - - 0 1";
  assert.deepEqual(attackerSquares(fen, "e5", "w"), ["f3"]);
  assert.deepEqual(attackerSquares(fen, "h4", "w"), ["f3"]);
  assert.deepEqual(attackerSquares(fen, "e4", "w"), []);
});

test("pawns attack diagonally forward only — for both colors", () => {
  // White pawn e4 hits d5/f5; black pawn e5 hits d4/f4. Neither hits the
  // square directly in front or beside.
  const fen = "4k3/8/8/4p3/4P3/8/8/4K3 w - - 0 1";
  assert.deepEqual(attackerSquares(fen, "d5", "w"), ["e4"]);
  assert.deepEqual(attackerSquares(fen, "f5", "w"), ["e4"]);
  assert.deepEqual(attackerSquares(fen, "d5", "b"), [], "black pawn e5 does not attack d5 (same rank)");
  assert.deepEqual(attackerSquares(fen, "d4", "b"), ["e5"]);
  assert.deepEqual(attackerSquares(fen, "d3", "w"), [], "a pawn never attacks backwards");
});

test("sliders attack along open lines and are stopped by any piece in between", () => {
  const open = "r3k3/8/8/8/8/8/8/R3K3 w - - 0 1";
  assert.deepEqual(attackerSquares(open, "a4", "w"), ["a1"]);
  assert.deepEqual(attackerSquares(open, "a4", "b"), ["a8"]);

  // Own pawn on a4 shuts the white rook off from a5.
  const ownBlock = "r3k3/8/8/8/P7/8/8/R3K3 w - - 0 1";
  assert.deepEqual(attackerSquares(ownBlock, "a5", "w"), []);

  // So does an enemy knight on a2.
  const enemyBlock = "r3k3/8/8/8/8/8/n7/R3K3 w - - 0 1";
  assert.deepEqual(attackerSquares(enemyBlock, "a5", "w"), []);
});

test("kings attack adjacent squares only", () => {
  const fen = "4k3/8/8/8/8/8/8/4K3 w - - 0 1";
  assert.deepEqual(attackerSquares(fen, "e2", "w"), ["e1"]);
  assert.deepEqual(attackerSquares(fen, "f2", "w"), ["e1"]);
  assert.deepEqual(attackerSquares(fen, "e3", "w"), []);
});

test("x-ray attackers (batteries) only count when asked for", () => {
  // Two white rooks stacked on the a-file, and a bishop+queen on one diagonal.
  const rooks = "4k3/8/8/8/8/8/R7/R3K3 w - - 0 1";
  assert.deepEqual(attackerSquares(rooks, "a5", "w"), ["a2"]);
  assert.deepEqual(attackerSquares(rooks, "a5", "w", true), ["a1", "a2"]);

  const diagonal = "4k3/8/8/8/8/2B5/1Q6/4K3 w - - 0 1";
  assert.deepEqual(attackerSquares(diagonal, "e5", "w"), ["c3"]);
  assert.deepEqual(attackerSquares(diagonal, "e5", "w", true), ["b2", "c3"]);
});

// ---------------------------------------------------------------------------
// isInCheck
// ---------------------------------------------------------------------------

test("isInCheck sees a rook check down an open file, and a block ends it", () => {
  // Re8 attacks Ke1 down the open e-file.
  assert.equal(isInCheck(parseFen("4r1k1/8/8/8/8/8/8/1B2K3 w - - 0 1"), "w"), true);
  assert.equal(isInCheck(parseFen("4r1k1/8/8/8/8/8/8/1B2K3 w - - 0 1"), "b"), false);
  // ...with the bishop interposed on e4 it's no longer check.
  assert.equal(isInCheck(parseFen("4r1k1/8/8/8/4B3/8/8/4K3 b - - 0 1"), "w"), false);
});

test("isInCheck is false when there is no such king", () => {
  assert.equal(isInCheck(parseFen("8/8/8/8/8/8/8/R7 w - - 0 1"), "b"), false);
});

// ---------------------------------------------------------------------------
// isPieceSafe
// ---------------------------------------------------------------------------

test("a piece attacked by a pawn is unsafe even when it is defended", () => {
  // Bd5 is defended by Rd1 but the e6 pawn can take it for a piece.
  const fen = "4k3/8/4p3/3B4/8/8/8/3RK3 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(fen), placed(fen, "d5")), false);
});

test("attacker and defender counts decide an equal-value fight", () => {
  // Rook d8 (5) attacks Bd5 (3), knight c3 defends: 1 attacker, 1 defender -> safe.
  const defended = "3rk3/8/8/3B4/8/2N5/8/4K3 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(defended), placed(defended, "d5")), true);

  // Knight c3 attacks an undefended black bishop d5: equal value, no defender -> unsafe.
  const hanging = "4k3/8/8/3b4/8/2N5/8/4K3 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(hanging), placed(hanging, "d5")), false);
});

test("a pawn defender makes an outnumbered equal-value piece safe", () => {
  // Bd5 is attacked by two knights (c3, f4) but defended once — by the c6
  // pawn, the cheapest possible recapture — so winning it costs a piece.
  const fen = "4k3/8/2p5/3b4/5N2/2N5/8/4K3 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(fen), placed(fen, "d5")), true);
});

test("a king can only capture a piece that is not defended", () => {
  // Black Ke5 touches Nd4. White Kc3 defends it -> safe.
  const defended = "8/8/8/4k3/3N4/2K5/8/8 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(defended), placed(defended, "d4")), true);
  // Nobody defends it -> the king simply takes it.
  const alone = "8/8/8/4k3/3N4/8/8/K7 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(alone), placed(alone, "d4")), false);
});

test("an unattacked piece is always safe", () => {
  const fen = "4k3/8/8/8/8/8/8/R3K3 w - - 0 1";
  assert.equal(isPieceSafe(parseFen(fen), placed(fen, "a1")), true);
});

// ---------------------------------------------------------------------------
// unsafePieces / capturedValue
// ---------------------------------------------------------------------------

test("unsafePieces lists en-prise pieces, skips pawns and kings, and can ignore trades", () => {
  // White Ne4 is hit by the b7 bishop (undefended); white Ra1 is hit by the b3 knight.
  const fen = "4k3/1b6/8/8/4N3/1n6/8/R5K1 w - - 0 1";
  const board = parseFen(fen);

  const all = unsafePieces(board, "w").map((piece) => squareName(piece.square)).sort();
  assert.deepEqual(all, ["a1", "e4"]);

  // Having just captured a knight-valued piece, the knight is a fair trade —
  // only the rook is really left hanging.
  const afterTrade = unsafePieces(board, "w", 3).map((piece) => squareName(piece.square));
  assert.deepEqual(afterTrade, ["a1"]);

  // Black's pieces are not white's problem.
  assert.deepEqual(
    unsafePieces(board, "b").map((piece) => squareName(piece.square)),
    []
  );
});

test("a hanging pawn is not 'unsafe' for sacrifice purposes", () => {
  // The white pawn on e4 is attacked by the black knight on d6 and undefended.
  const fen = "4k3/8/3n4/8/4P3/8/8/4K3 w - - 0 1";
  assert.deepEqual(unsafePieces(parseFen(fen), "w"), []);
});

test("capturedValue: normal captures, quiet moves and en passant", () => {
  const capture = parseFen("4k3/8/8/3n4/4P3/8/8/4K3 w - - 0 1");
  assert.equal(capturedValue(capture, "e4d5"), 3, "pawn takes knight");
  assert.equal(capturedValue(capture, "e4e5"), 0, "quiet pawn push");

  const enPassant = parseFen("4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1");
  assert.equal(capturedValue(enPassant, "e5d6"), 1, "en passant takes a pawn");

  assert.equal(capturedValue(capture, "zz"), 0, "garbage input is harmless");
});
