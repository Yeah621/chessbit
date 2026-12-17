import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { START_FEN, useGameStore } from "./game-store";

const H = '[Event "FIDE World Championship 2026"]\n[White "Gukesh, D"]\n[Black "Sindarov, J"]\n[Result "1/2-1/2"]\n\n';

beforeEach(() => {
  useGameStore.setState({
    gameId: "pristine", startFen: START_FEN, moveList: [], currentMoveIndex: -1, currentFen: START_FEN,
    variation: null, source: null, gameLabel: null, headers: {}, clocks: [], loadError: null, loadNotice: null,
  });
});

const load = (text: string) => {
  useGameStore.getState().loadPgn(text);
  return useGameStore.getState();
};

test("a game copied from a web page — figurines, ½-½, long dashes — now loads", () => {
  const g = load(H + "1. e4 e5 2. ♘f3 ♘c6 3. ♗b5 a6 4. ♗a4 ♘f6 5. O–O ♗e7 ½-½");
  assert.equal(g.loadError, null);
  assert.equal(g.moveList.length, 10);
  assert.equal(g.moveList[9]!.san, "Be7");
  assert.equal(g.gameLabel, "Gukesh, D vs Sindarov, J");
  assert.equal(g.loadNotice, null, "a clean repair needs no note");
});

test("PGNs that used to fail for cosmetic reasons all load", () => {
  const cases: Record<string, string> = {
    "a1 head-less": "1. e4 e5 2. Nf3 Nc6",
    "zero castling": "1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. 0-0 Nf6 *",
    "nested braces": "1. e4 {a {b} c} e5 (1... c5 2. Nf3 (2. Nc3) 2... d6) 2. Nf3 *",
    "NAG and marks": "1. e4! e5?! 2. Nf3 $1 Nc6 *",
    "BOM and CRLF": '\uFEFF[Event "x"]\r\n\r\n1. e4 e5 2. Nf3 *',
    "no space after number": "1.e4 e5 2.Nf3 Nc6 *",
    "black first from FEN": '[SetUp "1"]\n[FEN "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"]\n\n1... e5 2. Nf3 *',
    "broken tags": '[Event "x" y]\n[White Budi]\n\n1. e4 e5 *',
    "promotion without =": "1. e4 d5 2. exd5 c6 3. dxc6 Nf6 4. cxb7 Nbd7 5. bxa8Q *",
    "ambiguous knights": "1. d4 d5 2. Nf3 Nf6 3. Nbd2 Nbd7 *",
  };
  for (const [name, pgn] of Object.entries(cases)) {
    const g = load(pgn);
    assert.equal(g.loadError, null, `${name}: ${g.loadError}`);
    assert.ok(g.moveList.length > 0, name);
  }
});

test("several games pasted at once: the first loads, with a note", () => {
  const g = load('[Event "a"]\n[White "A"]\n[Black "B"]\n\n1. e4 e5 *\n\n[Event "b"]\n[White "C"]\n[Black "D"]\n\n1. d4 d5 *');
  assert.equal(g.loadError, null);
  assert.equal(g.gameLabel, "A vs B");
  assert.equal(g.moveList.length, 2);
  assert.ok(g.loadNotice);
  assert.equal(g.loadNotice.gameId, g.gameId);
  assert.match(g.loadNotice.text, /2 partai/);
});

test("a bad move in the middle: the game loads up to it, with a note saying where", () => {
  const g = load("1. e4 e5 2. Nf3 Nc6 3. Ke3 Nf6 4. Bb5 *");
  assert.equal(g.loadError, null);
  assert.equal(g.moveList.length, 4);
  assert.match(g.loadNotice!.text, /Ke3/);
  assert.match(g.loadNotice!.text, /4 ply/);
});

test("a game with a null move is cut there, not mangled", () => {
  const g = load("1. e4 e5 2. Nf3 -- 3. Bc4 *");
  assert.equal(g.moveList.length, 3);
  assert.match(g.loadNotice!.text, /--/);
});

test("a variant is refused with a clear message, and the board keeps its game", () => {
  load("1. e4 e5 2. Nf3 *");
  const idBefore = useGameStore.getState().gameId;
  const g = load('[Variant "Chess960"]\n[SetUp "1"]\n[FEN "bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9"]\n\n9. g3 *');
  assert.match(g.loadError ?? "", /Chess960.*belum didukung/);
  assert.equal(g.gameId, idBefore);
  assert.equal(g.moveList.length, 3);
  assert.match(load("1. e4 e5 2. Nf3 Nc6 3. Bc4 Nf6 4. Ng5 d5 5. exd5 Nxd5 6. N@f7 *").loadError ?? "", /Crazyhouse/);
});

test("nothing readable at all is still an error, and so is an illegal first move", () => {
  assert.match(load("hello world").loadError ?? "", /Tidak bisa membaca PGN/);
  assert.match(load("1. Ke3 e5 *").loadError ?? "", /Tidak bisa membaca PGN/);
  assert.equal(load("   ").loadError, "Tempel PGN terlebih dahulu.");
});

test("clocks are still read, and the note belongs to its own game only", () => {
  const g = load("1. e4 {[%clk 0:03:00]} e5 {[%clk 0:02:59]} 2. Nf3 {[%clk 0:02:58]} Nc6 {[%clk 0:02:57]} *");
  assert.equal(g.clocks.length, 4);
  const withNote = load("1. e4 e5 2. Ke3 *");
  assert.ok(withNote.loadNotice);
  useGameStore.getState().loadFen("4k3/8/8/8/8/8/8/4K2R w K - 0 1");
  const s = useGameStore.getState();
  assert.notEqual(s.loadNotice?.gameId, s.gameId, "another game on the board: the banner has nothing to show");
});
