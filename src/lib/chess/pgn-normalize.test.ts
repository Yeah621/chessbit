import assert from "node:assert/strict";
import { test } from "node:test";

import { Chess } from "chess.js";

import { describeGame, detectVariant, normalizePgn, readHeaders, replayLeniently, splitPgnGames } from "./pgn-normalize";

const H = '[Event "FIDE World Championship 2026"]\n[White "Gukesh, D"]\n[Black "Sindarov, J"]\n\n';

/** What chess.js makes of the text: the number of plies, or null when it refuses. */
function plies(text: string): number | null {
  try {
    const chess = new Chess();
    chess.loadPgn(text);
    return chess.history().length;
  } catch {
    return null;
  }
}

test("web-copied notation that chess.js refuses is repaired", () => {
  const cases: Array<[string, string, number]> = [
    ["½-½ result", H + "1. e4 e5 2. Nf3 Nc6 ½-½", 4],
    ["en-dash result", H + "1. e4 e5 2. Nf3 Nc6 1–0", 4],
    ["non-breaking hyphen result", H + "1. e4 e5 2. Nf3 Nc6 1\u20110", 4],
    ["figurine pieces", H + "1. e4 e5 2. ♘f3 ♘c6 3. ♗b5 a6 *", 6],
    ["en-dash castling", H + "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O–O Nf6 *", 8],
    ["e.p.", H + "1. e4 a6 2. e5 d5 3. exd6 e.p. Nf6 *", 6],
    ["evaluation symbols", H + "1. e4 e5 2. Nf3 ⩲ Nc6 ∞ 3. Bb5 +- a6 =  *", 6],
    ["unicode ellipsis", H + "1. e4 1… e5 2. Nf3 *", 3],
    ["nested braces in a comment", H + "1. e4 {a {b} c} e5 *", 2],
    ["semicolon comment", H + "1. e4 e5 ; a comment\n2. Nf3 Nc6 *", 4],
    ["BOM, CRLF and non-breaking spaces", "\uFEFF[Event \"x\"]\r\n\r\n1.\u00A0e4 e5 2. Nf3 *", 3],
  ];
  for (const [name, text, expected] of cases) {
    assert.equal(plies(normalizePgn(text)), expected, name);
  }
});

test("some of those really were refused before normalising (so the repair is what makes them load)", () => {
  assert.equal(plies(H + "1. e4 e5 2. Nf3 Nc6 ½-½"), null);
  assert.equal(plies(H + "1. e4 e5 2. ♘f3 ♘c6 *"), null);
  assert.equal(plies(H + "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. O–O Nf6 *"), null);
});

test("input that was already fine is left alone", () => {
  const good = H + "1. e4 {[%clk 1:59:58]} e5 {[%clk 1:59:50]} 2. Nf3 Nc6 3. Bb5 a6 4. O-O *";
  const out = normalizePgn(good);
  assert.equal(plies(out), 7);
  assert.ok(out.includes("[%clk 1:59:58]"), "comments survive verbatim");
  assert.ok(out.includes("O-O"));
  assert.equal(plies(normalizePgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6")), 6, "a bare move list too");
  assert.equal(plies(normalizePgn("1. e8=Q")), null, "(an illegal first move still fails, but not because of '=')");
  assert.ok(normalizePgn("1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Nbd7 5. bxa8=Q *").includes("bxa8=Q"), "promotion marks are kept");
});

test("broken header tags are repaired or dropped instead of sinking the game", () => {
  const out = normalizePgn('[Event "x" y]\n[White Budi]\n[Black "Ani "the" Great"]\n[Site ???]\n\n1. e4 e5 *');
  assert.equal(plies(out), 2);
  const tags = readHeaders(out);
  assert.equal(tags.White, "Budi");
  assert.equal(tags.Black, "Ani 'the' Great");
});

test("the moves between a header block and the moves need no blank line", () => {
  assert.equal(plies(normalizePgn('[Event "x"]\n1. e4 e5 2. Nf3 *')), 3);
});

test("several games in one text are split at each new tag block", () => {
  const text = '[Event "a"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 *\n\n[Event "b"]\n[White "C"]\n[Black "D"]\n\n1. d4 d5 *\n\n[Event "c"]\n\n1. c4 *';
  const games = splitPgnGames(text);
  assert.equal(games.length, 3);
  assert.ok(games[1]!.includes('[White "C"]') && games[1]!.includes("1. d4 d5"));
  assert.equal(splitPgnGames("1. e4 e5 2. Nf3 *").length, 1);
  assert.equal(splitPgnGames("   \n ").length, 0);
  assert.equal(splitPgnGames(H + "1. e4 e5 *").length, 1, "one game with a header block stays one");
});

test("games are named for a list", () => {
  assert.equal(describeGame('[Event "Final"]\n[White "Ana"]\n[Black "Budi"]\n[Result "1-0"]\n\n1. e4 *'), "Ana vs Budi · 1-0 · Final");
  assert.equal(describeGame("1. e4 e5"), "Partai tanpa nama pemain");
});

test("variants are recognised, standard chess is not", () => {
  assert.equal(detectVariant('[Variant "Chess960"]\n\n1. g3 *'), "Chess960");
  assert.equal(detectVariant('[Variant "Crazyhouse"]\n\n1. e4 *'), "Crazyhouse");
  assert.equal(detectVariant("1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. N@f7 *"), "Crazyhouse", "drop moves give it away");
  assert.equal(detectVariant('[Variant "Standard"]\n\n1. e4 *'), null);
  assert.equal(detectVariant('[Variant "From Position"]\n\n1. e4 *'), null);
  assert.equal(detectVariant("1. e4 e5 *"), null);
});

test("a game with a bad move keeps everything before it", () => {
  const text = normalizePgn("1. e4 e5 2. Nf3 Nc6 3. Ke3 Nf6 4. Bb5 *");
  const r = replayLeniently(text);
  assert.equal(r.plies, 4);
  assert.equal(r.stoppedAt, "Ke3");
  assert.equal(r.chess.history().length, 4);
});

test("lenient replay reads a whole game that is merely not to the letter, and skips variations and comments", () => {
  const r = replayLeniently('[Event "x"]\n\n1. e4 {c} (1. d4 d5) e5 $1 2. Nf3! Nc6? 3. Bb5 a6 1-0');
  assert.equal(r.plies, 6);
  assert.equal(r.stoppedAt, null);
});

test("lenient replay starts from the game's own FEN, and a null move stops it", () => {
  const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  const r = replayLeniently(`[SetUp "1"]\n[FEN "${fen}"]\n\n1... e5 2. Nf3 -- 3. Bc4 *`);
  assert.equal(r.plies, 2);
  assert.equal(r.stoppedAt, "--");
  assert.equal(replayLeniently("1. Ke3 *").plies, 0, "a first move that is not legal leaves nothing");
});
