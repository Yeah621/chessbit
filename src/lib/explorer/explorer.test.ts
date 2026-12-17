import assert from "node:assert/strict";
import { test } from "node:test";

import { explorerKey, explorerUpstreamUrl, formatCount, parseExplorer, resultShares } from "./explorer";

const MASTERS = {
  white: 1000,
  draws: 1500,
  black: 500,
  moves: [
    { uci: "d2d4", san: "d4", white: 400, draws: 600, black: 200, averageRating: 2540, game: null },
    { uci: "e2e4", san: "e4", white: 500, draws: 800, black: 250, averageRating: 2555, game: null },
    { uci: "g1f3", san: "Nf3", white: 100, draws: 100, black: 50, averageRating: null },
    { uci: "broken" },
  ],
  topGames: [
    { uci: "e2e4", id: "abcd1234", winner: "white", white: { name: "Carlsen, M", rating: 2850 }, black: { name: "Nepomniachtchi, I", rating: 2790 }, year: 2021, month: "2021-12" },
    { id: 5 },
  ],
  opening: { eco: "B00", name: "King's Pawn" },
};

test("the explorer's JSON is read into moves, most played first, bad entries dropped", () => {
  const p = parseExplorer(MASTERS);
  assert.ok(p);
  assert.equal(p.total, 3000);
  assert.deepEqual(p.moves.map((m) => m.san), ["e4", "d4", "Nf3"]);
  assert.equal(p.moves[0]!.total, 1550);
  assert.equal(p.moves[0]!.rating, 2555);
  assert.equal(p.moves[2]!.rating, null);
  assert.deepEqual(p.opening, { eco: "B00", name: "King's Pawn" });
  assert.equal(p.topGames.length, 1, "a game without a text id is dropped");
  assert.equal(p.topGames[0]!.white, "Carlsen, M");
  assert.equal(p.topGames[0]!.winner, "white");
  assert.equal(p.topGames[0]!.year, 2021);
});

test("the Lichess-database shape (averageOpponentRating, no opening) reads too", () => {
  const p = parseExplorer({
    white: 10,
    draws: 1,
    black: 22,
    moves: [{ uci: "e7e5", san: "e5", white: 6, draws: 1, black: 9, averageOpponentRating: 1500, game: null }],
    recentGames: [],
  });
  assert.ok(p);
  assert.equal(p.moves[0]!.rating, 1500);
  assert.equal(p.opening, null);
  assert.deepEqual(p.topGames, []);
});

test("an empty position (no games) is a valid, empty answer; non-answers are rejected", () => {
  const empty = parseExplorer({ white: 0, draws: 0, black: 0, moves: [] });
  assert.ok(empty);
  assert.equal(empty.total, 0);
  assert.equal(parseExplorer(null), null);
  assert.equal(parseExplorer({ error: "x" }), null);
  assert.equal(parseExplorer({ moves: "nope" }), null);
});

test("shares add up to 100 and handle an empty position", () => {
  assert.deepEqual(resultShares({ white: 1000, draws: 1500, black: 500 }), { white: 33, draws: 50, black: 17 });
  const s = resultShares({ white: 1, draws: 1, black: 1 });
  assert.equal(s.white + s.draws + s.black, 100);
  assert.deepEqual(resultShares({ white: 0, draws: 0, black: 0 }), { white: 0, draws: 0, black: 0 });
});

test("counts are shortened the way a small panel needs", () => {
  assert.equal(formatCount(742), "742");
  assert.equal(formatCount(1234), "1,2 rb");
  assert.equal(formatCount(48_500), "49 rb");
  assert.equal(formatCount(2_500_000), "2,5 jt");
  assert.equal(formatCount(120_000_000), "120 jt");
});

test("requests carry the fen, and counters do not split the cache", () => {
  const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
  assert.match(explorerUpstreamUrl("masters", fen), /^https:\/\/explorer\.lichess\.org\/masters\?fen=rnbqkbnr%2Fpppppppp/);
  assert.match(explorerUpstreamUrl("lichess", fen), /explorer\.lichess\.org\/lichess\?variant=standard&fen=/);
  assert.equal(explorerKey("masters", fen), explorerKey("masters", fen.replace("0 1", "7 12")));
  assert.notEqual(explorerKey("masters", fen), explorerKey("lichess", fen));
});
