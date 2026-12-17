import assert from "node:assert/strict";
import { test } from "node:test";

import {
  categoryLabel,
  categoryTone,
  countPieces,
  invertCategory,
  isTablebaseCandidate,
  mateInMoves,
  parseTablebase,
} from "./tablebase";

test("only positions the tables cover are looked up", () => {
  assert.equal(countPieces("4k3/6KP/8/8/8/8/7p/8 w - - 0 1"), 4);
  assert.equal(isTablebaseCandidate("4k3/6KP/8/8/8/8/7p/8 w - - 0 1"), true);
  assert.equal(isTablebaseCandidate("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"), false, "32 pieces");
  assert.equal(isTablebaseCandidate("4k3/8/8/8/8/8/8/4K2R w K - 0 1"), false, "castling rights");
  assert.equal(isTablebaseCandidate("8/8/8/8/8/8/8/K6k w - - 0 1"), false, "two kings only: nothing to look up");
  assert.equal(isTablebaseCandidate("4k3/pppp4/8/8/8/8/PPPP4/4K2R w - - 0 1"), false, "10 pieces");
  assert.equal(isTablebaseCandidate("r3k3/8/8/8/8/8/PP6/4K3 w - - 0 1"), true, "5 pieces");
  assert.equal(isTablebaseCandidate("garbage"), false);
});

test("a move's result is mirrored: the server reports it for the side that answers", () => {
  assert.equal(invertCategory("loss"), "win");
  assert.equal(invertCategory("win"), "loss");
  assert.equal(invertCategory("cursed-win"), "blessed-loss");
  assert.equal(invertCategory("blessed-loss"), "cursed-win");
  assert.equal(invertCategory("draw"), "draw");
  assert.equal(invertCategory("maybe-win"), "maybe-loss");
});

test("the server's JSON is read into plain moves, best first, results seen from the mover", () => {
  const position = parseTablebase({
    category: "win",
    dtz: 1,
    dtm: 17,
    checkmate: false,
    stalemate: false,
    insufficient_material: false,
    moves: [
      { uci: "h7h8q", san: "h8=Q+", dtz: -2, dtm: -16, zeroing: true, checkmate: false, stalemate: false, category: "loss" },
      { uci: "g7f7", san: "Kf7", dtz: 2, dtm: null, zeroing: false, checkmate: false, stalemate: false, category: "draw" },
      { uci: "bad", category: "win" },
      null,
    ],
  });
  assert.ok(position);
  assert.equal(position.category, "win");
  assert.equal(position.dtm, 17);
  assert.equal(position.moves.length, 2, "entries without san, or null, are dropped");
  assert.equal(position.moves[0]!.outcome, "win", "'loss' for the answering side is a win for the mover");
  assert.equal(position.moves[0]!.zeroing, true);
  assert.equal(position.moves[1]!.outcome, "draw");
  assert.equal(position.moves[1]!.dtm, null);
});

test("anything that is not a tablebase answer is rejected", () => {
  assert.equal(parseTablebase(null), null);
  assert.equal(parseTablebase("x"), null);
  assert.equal(parseTablebase({ category: "nonsense", moves: [] }), null);
  assert.equal(parseTablebase({ category: "win" }), null, "no move list");
});

test("distance to mate is shown in moves, not plies", () => {
  assert.equal(mateInMoves(17), 9);
  assert.equal(mateInMoves(-16), 8);
  assert.equal(mateInMoves(1), 1);
  assert.equal(mateInMoves(0), null);
  assert.equal(mateInMoves(null), null);
});

test("wording and tone cover every category", () => {
  assert.equal(categoryLabel("win"), "Menang");
  assert.match(categoryLabel("cursed-win"), /50 langkah/);
  assert.match(categoryLabel("blessed-loss"), /50 langkah/);
  assert.equal(categoryTone("syzygy-win"), "win");
  assert.equal(categoryTone("cursed-win"), "draw");
  assert.equal(categoryTone("loss"), "loss");
  assert.equal(categoryTone("unknown"), "unknown");
});
