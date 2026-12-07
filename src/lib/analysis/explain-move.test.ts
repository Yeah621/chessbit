/**
 * Tests for "why is this move brilliant?" (explain-move.ts): that the reasons
 * are read correctly off the engine's lines — the piece that is given up, the
 * material along the line, a forced mate, what the runner-up was worth — for
 * either side, and that the lines offered to the board are legal and branch
 * from the right place.
 *
 * The positions are the real Opera Game (Morphy, 1858), whose 13. Rxd7 and
 * 16. Qb8+ are the textbook sacrifices; the engine's numbers are supplied by
 * the tests (the lines are the game's own moves), the chess logic runs for real.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { Chess } from "chess.js";

import {
  describeEvaluation,
  explainMove,
  lineText,
  LINE_PLIES,
  moveLabel,
  playLine,
  type ExplainedLine,
} from "@/lib/analysis/explain-move";
import { lineWhiteWinPercent, winPercentFor } from "@/lib/analysis/win-percent";
import type { AnalyzedMove, EngineEvaluation, EngineLine, MoveClassification, MoveListEntry } from "@/types/chess";

const OPERA_PGN =
  "1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 " +
  "11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#";

/** Plies of the game (0-based): White's 12th move, the two sacrifices, and the mating move. */
const CASTLE_LONG = 22;
const ROOK_SAC = 24;
const ROOK_TO_D1 = 26;
const QUEEN_SAC = 30;
const MATE = 32;

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

interface Game {
  entries: MoveListEntry[];
  fensBefore: string[];
}

function operaGame(): Game {
  const chess = new Chess();
  chess.loadPgn(OPERA_PGN);
  const verbose = chess.history({ verbose: true });
  const replay = new Chess();
  const entries: MoveListEntry[] = [];
  const fensBefore: string[] = [];
  for (const move of verbose) {
    fensBefore.push(replay.fen());
    const color = replay.turn();
    const moveNumber = Number.parseInt(replay.fen().split(" ")[5] ?? "1", 10);
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    entries.push({
      moveNumber,
      color,
      san: move.san,
      fen: replay.fen(),
      from: move.from,
      to: move.to,
      captured: move.captured,
      promotion: move.promotion,
    });
  }
  return { entries, fensBefore };
}

const GAME = operaGame();

/** An engine line in WHITE's perspective. */
function engineLine(multipv: number, pv: string[], score: { cp?: number; mate?: number }): EngineLine {
  return { multipv, depth: 18, cp: score.cp ?? null, mate: score.mate ?? null, pv, bestMoveUci: pv[0] ?? null };
}

function evaluation(fen: string, lines: EngineLine[]): EngineEvaluation {
  return { fen, depth: 18, lines };
}

interface MoveInput {
  entry: MoveListEntry;
  fenBefore: string;
  classification: MoveClassification;
  /** The engine's lines before the move (best first) and after it. */
  before: EngineLine[];
  after: EngineLine[];
}

/** An analysed move, its win% worked out from the lines the same way the classifier does. */
function analysed({ entry, fenBefore, classification, before, after }: MoveInput): AnalyzedMove {
  const best = before[0];
  const result = after[0];
  const playedUci = `${entry.from}${entry.to}${entry.promotion ?? ""}`;
  const winBefore = best ? winPercentFor(entry.color, lineWhiteWinPercent(best)) : 50;
  const winAfter = result ? winPercentFor(entry.color, lineWhiteWinPercent(result)) : winBefore;
  return {
    ...entry,
    classification,
    evalBefore: evaluation(fenBefore, before),
    evalAfter: evaluation(entry.fen, after),
    winPercentBefore: winBefore,
    winPercentAfter: winAfter,
    winPercentLost: best?.bestMoveUci === playedUci ? 0 : Math.max(0, winBefore - winAfter),
    moveAccuracy: 100,
    isBestMove: best?.bestMoveUci === playedUci,
    bestMoveSan: null,
  };
}

/** 16. Qb8+: the queen is given up and the only reply, Nxb8, allows Rd8#. */
function queenSacrifice(): { move: AnalyzedMove; fenBefore: string } {
  const entry = GAME.entries[QUEEN_SAC]!;
  const fenBefore = GAME.fensBefore[QUEEN_SAC]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "brilliant",
    before: [
      engineLine(1, ["b3b8", "d7b8", "d1d8"], { mate: 2 }),
      engineLine(2, ["d1d7", "e6d7"], { cp: 150 }),
    ],
    // Nxb8 is Black's only legal reply, so the engine reports a single line.
    after: [engineLine(1, ["d7b8", "d1d8"], { mate: 1 })],
  });
  return { move, fenBefore };
}

/** 13. Rxd7: a rook for a knight, then the attack. `pv` is what the engine plays after it. */
function rookSacrifice(
  pv: string[],
  score: { cp?: number; mate?: number },
  second: string[] = ["e7e6", "d7d8", "e8d8"]
): { move: AnalyzedMove; fenBefore: string } {
  const entry = GAME.entries[ROOK_SAC]!;
  const fenBefore = GAME.fensBefore[ROOK_SAC]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "brilliant",
    before: [engineLine(1, ["d1d7", ...pv], score), engineLine(2, ["g5f6", "d7f6"], { cp: 20 })],
    after: [engineLine(1, pv, score), engineLine(2, second, { cp: 250 })],
  });
  return { move, fenBefore };
}

const FULL_ROOK_LINE = ["d8d7", "h1d1", "e7e6", "b5d7", "f6d7", "b3b8", "d7b8", "d1d8"];

function lineById(lines: ExplainedLine[], id: ExplainedLine["id"]): ExplainedLine | undefined {
  return lines.find((line) => line.id === id);
}

// ---------------------------------------------------------------------------
// Which moves get an explanation
// ---------------------------------------------------------------------------

test("only Brilliant and Great moves are explained", () => {
  const { move, fenBefore } = queenSacrifice();
  for (const classification of ["best", "excellent", "good", "book", "miss", "inaccuracy", "mistake", "blunder"] as const) {
    assert.equal(explainMove({ ...move, classification }, fenBefore, QUEEN_SAC), null, classification);
  }
  assert.ok(explainMove({ ...move, classification: "great" }, fenBefore, QUEEN_SAC));
  assert.ok(explainMove(move, fenBefore, QUEEN_SAC));
});

// ---------------------------------------------------------------------------
// Brilliant: the queen sacrifice that mates
// ---------------------------------------------------------------------------

test("16. Qb8+: the queen is the sacrifice, the engine's reply takes it, mate follows", () => {
  const { move, fenBefore } = queenSacrifice();
  const explained = explainMove(move, fenBefore, QUEEN_SAC)!;
  const { sacrifice, material, mateIn, checkmate } = explained.facts;

  assert.deepEqual(sacrifice, { piece: "q", square: "b8", value: 9, replySan: "Nxb8", traded: 0, net: 9 });
  assert.equal(material.deficit, 9);
  assert.equal(material.regainedBy, null);
  assert.equal(mateIn, 1);
  assert.equal(checkmate, false);

  assert.match(explained.headline, /Putih mengorbankan vezir/);
  assert.match(explained.headline, /skakmat paksa/);
  const text = explained.points.join("\n");
  assert.match(text, /menaruh vezir di b8 untuk dimakan: balasan terbaik Hitam, Nxb8, mengambilnya \(nilai 9\)/);
  assert.match(text, /tertinggal 9 poin materi — tetapi garis itu berujung skakmat paksa \(dalam 1 langkah lagi\), jadi materi tidak lagi menentukan/);
  assert.ok(!text.includes("Mesin melihat skakmat paksa"), "the mate is said once, with the sacrifice, not again on its own");
});

test("the queen sacrifice's lines: the accepted line, no declined line (one legal reply), the runner-up", () => {
  const { move, fenBefore } = queenSacrifice();
  const { lines } = explainMove(move, fenBefore, QUEEN_SAC)!;
  assert.deepEqual(lines.map((line) => line.id), ["accepted", "alternative"]);

  const accepted = lineById(lines, "accepted")!;
  assert.equal(accepted.title, "Jika lawan memakannya");
  assert.equal(accepted.text, "16... Nxb8 17. Rd8#");
  assert.equal(accepted.score, "M1");
  assert.equal(accepted.baseFen, move.fen, "starts from the position after the move");
  assert.equal(accepted.branchIndex, QUEEN_SAC);
  assert.equal(accepted.returnTo, QUEEN_SAC);
  assert.deepEqual(accepted.moves.map((m) => m.san), ["Nxb8", "Rd8#"]);

  const instead = lineById(lines, "alternative")!;
  assert.equal(instead.title, "Jika bukan langkah ini: Rxd7");
  assert.equal(instead.text, "16. Rxd7 Qxd7");
  assert.equal(instead.baseFen, fenBefore, "starts from the position BEFORE the move");
  assert.equal(instead.branchIndex, QUEEN_SAC - 1);
  assert.equal(instead.returnTo, QUEEN_SAC, "going back to the game lands on the explained move");
  assert.equal(instead.score, "+1.50");
});

test("the runner-up bullet gives what the alternative was worth and how far the win chance falls", () => {
  const { move, fenBefore } = queenSacrifice();
  const { facts, points } = explainMove(move, fenBefore, QUEEN_SAC)!;
  const alternative = facts.alternative!;
  assert.equal(alternative.kind, "runner-up");
  assert.equal(alternative.san, "Rxd7");
  assert.equal(alternative.uci, "d1d7");
  const expectedGap = move.winPercentBefore - winPercentFor("w", lineWhiteWinPercent(move.evalBefore.lines[1]!));
  assert.ok(Math.abs(alternative.gap - expectedGap) < 1e-9);
  assert.ok(alternative.gap > 30, "a mate against a +1.5 position is a wide gap");

  const bullet = points.find((p) => p.startsWith("Tanpa langkah ini"))!;
  assert.match(bullet, /pilihan terbaik berikutnya \(Rxd7\) menurut mesin: Putih lebih baik \(\+1\.50\) —/);
  assert.match(
    bullet,
    new RegExp(
      `peluang menang Putih ${Math.round(alternative.winPercent)}%, bukan ${Math.round(move.winPercentBefore)}% \\(selisih ${Math.round(alternative.gap)} poin\\)\\.$`
    )
  );
});

test("the evaluation bullet states the score before and after, in words", () => {
  const { move, fenBefore } = queenSacrifice();
  const { points } = explainMove(move, fenBefore, QUEEN_SAC)!;
  const bullet = points.find((p) => p.startsWith("Evaluasi mesin"))!;
  assert.equal(bullet, "Evaluasi mesin: sebelum langkah Putih punya skakmat paksa (M2); sesudahnya Putih punya skakmat paksa (M1).");
});

// ---------------------------------------------------------------------------
// Brilliant: the exchange sacrifice, materials, declined line
// ---------------------------------------------------------------------------

test("13. Rxd7: what the move itself captured is netted off the rook that is given up", () => {
  const { move, fenBefore } = rookSacrifice(FULL_ROOK_LINE, { mate: 4 });
  const { facts, points } = explainMove(move, fenBefore, ROOK_SAC)!;
  assert.deepEqual(facts.sacrifice, { piece: "r", square: "d7", value: 5, replySan: "Rxd7", traded: 3, net: 2 });
  assert.match(points[0]!, /menaruh benteng di d7 untuk dimakan: balasan terbaik Hitam, Rxd7, mengambilnya \(nilai 5\)/);
  assert.match(points[0]!, /baru mengambil bidak senilai 3, jadi harga bersihnya 2/);
});

test("along the whole game line the lowest material is the queen sacrifice, and a mate ends it", () => {
  const { move, fenBefore } = rookSacrifice(FULL_ROOK_LINE, { mate: 4 });
  const { facts } = explainMove(move, fenBefore, ROOK_SAC)!;
  // White starts a point down (a knight for two pawns earlier); then +3 (the knight on d7), -5 (the
  // rook lost), nothing for two moves, +5 (Bxd7+ takes the rook), -3 (Nxd7), nothing, -9 (the queen), nothing: Rd8#.
  assert.deepEqual(facts.material.balances, [-1, 2, -3, -3, -3, 2, -1, -1, -10, -10]);
  assert.equal(facts.material.deficit, 9, "nine below where it began, at the lowest point");
  assert.equal(facts.material.regainedBy, null);
  assert.equal(facts.mateIn, 4);
});

test("when the line wins the material back, the move that does it is named", () => {
  // Cut the line after 15. Bxd7+: White is a rook down for a knight, then takes the rook back.
  const { move, fenBefore } = rookSacrifice(["d8d7", "h1d1", "e7e6", "b5d7"], { cp: 400 });
  const { facts, points, headline } = explainMove(move, fenBefore, ROOK_SAC)!;
  assert.equal(facts.material.deficit, 2);
  assert.equal(facts.material.regainedBy, "15. Bxd7+");
  assert.equal(facts.mateIn, null);
  assert.match(points.join("\n"), /sempat tertinggal 2 poin materi, lalu menyamakannya lewat 15\. Bxd7\+/);
  assert.match(headline, /lalu materi kembali impas/);
});

test("when the material never comes back but the engine still likes the position, the compensation is said to be positional", () => {
  // The line ends while White is still the exchange down.
  const { move, fenBefore } = rookSacrifice(["d8d7", "h1d1", "e7e6"], { cp: 90 });
  const { facts, points, headline } = explainMove(move, fenBefore, ROOK_SAC)!;
  assert.equal(facts.material.deficit, 2);
  assert.equal(facts.material.regainedBy, null);
  const text = points.join("\n");
  assert.match(text, /Sampai akhir garis mesin \(3 langkah\) Putih tetap tertinggal 2 poin materi/);
  assert.match(text, /mesin masih menilai posisinya Putih lebih baik \(\+0\.90\) — kompensasinya ada di posisi, bukan di materi/);
  assert.match(headline, /dengan kompensasi posisi: mesin menilai Putih lebih baik \(\+0\.90\)/);
});

test("a second reply that does not take the piece becomes the 'declined' line", () => {
  const { move, fenBefore } = rookSacrifice(FULL_ROOK_LINE, { mate: 4 });
  const { lines } = explainMove(move, fenBefore, ROOK_SAC)!;
  assert.deepEqual(lines.map((line) => line.id), ["accepted", "declined", "alternative"]);

  const declined = lineById(lines, "declined")!;
  assert.equal(declined.title, "Jika lawan tidak memakannya");
  assert.equal(declined.text, "13... Qe6 14. Rxd8+ Kxd8");
  assert.equal(declined.score, "+2.50");
  assert.equal(declined.baseFen, move.fen);
  assert.equal(declined.branchIndex, ROOK_SAC);
});

test("a second reply that also takes the piece is not a declined line", () => {
  // ...Nxd7 takes the rook on d7 too, with the other piece.
  const { move, fenBefore } = rookSacrifice(FULL_ROOK_LINE, { mate: 4 }, ["f6d7", "b5d7"]);
  const { lines } = explainMove(move, fenBefore, ROOK_SAC)!;
  assert.equal(lineById(lines, "declined"), undefined);
  assert.ok(lineById(lines, "accepted"));
});

test("an engine line is cut to LINE_PLIES moves, and every move of it is legal from where it starts", () => {
  const { move, fenBefore } = rookSacrifice(FULL_ROOK_LINE, { mate: 4 });
  const { lines } = explainMove(move, fenBefore, ROOK_SAC)!;
  for (const line of lines) {
    assert.ok(line.moves.length > 0 && line.moves.length <= LINE_PLIES);
    const chess = new Chess(line.baseFen);
    for (const entry of line.moves) {
      chess.move({ from: entry.from, to: entry.to, promotion: entry.promotion });
      assert.equal(chess.fen(), entry.fen, `${line.id}: ${entry.san}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Great
// ---------------------------------------------------------------------------

test("Great, no sacrifice: the runner-up is what makes it critical", () => {
  const entry = GAME.entries[CASTLE_LONG]!;
  const fenBefore = GAME.fensBefore[CASTLE_LONG]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "great",
    before: [engineLine(1, ["e1c1", "a8d8", "d1d7"], { cp: 150 }), engineLine(2, ["e1g1", "a8d8"], { cp: -20 })],
    after: [engineLine(1, ["a8d8", "d1d7", "d8d7", "h1d1"], { cp: 150 })],
  });
  const explained = explainMove(move, fenBefore, CASTLE_LONG)!;
  assert.equal(explained.classification, "great");
  assert.equal(explained.facts.sacrifice, null);
  assert.equal(explained.facts.alternative?.kind, "runner-up");
  assert.equal(explained.facts.alternative?.san, "O-O");

  const gap = Math.round(explained.facts.alternative!.gap);
  assert.match(explained.headline, new RegExp(`^Langkah kritis: alternatif terbaik berikutnya menurunkan peluang menang Putih sebesar ${gap} poin\\.$`));
  assert.ok(!explained.points.some((p) => p.includes("menaruh")), "no sacrifice bullet");
  assert.deepEqual(explained.lines.map((line) => line.id), ["accepted", "alternative"]);
  assert.equal(lineById(explained.lines, "accepted")!.title, "Lanjutan terbaik mesin");
  assert.equal(lineById(explained.lines, "alternative")!.title, "Jika bukan langkah ini: O-O");
});

test("a Great move that leads to a forced mate, without a sacrifice, says the mate on its own", () => {
  // 14. Rd1: nothing is given up, but the engine now sees mate in three.
  const entry = GAME.entries[ROOK_TO_D1]!;
  const fenBefore = GAME.fensBefore[ROOK_TO_D1]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "great",
    before: [
      engineLine(1, ["h1d1", "e7e6", "b5d7", "f6d7", "b3b8", "d7b8", "d1d8"], { mate: 4 }),
      engineLine(2, ["b5d7", "f6d7"], { cp: 300 }),
    ],
    after: [engineLine(1, ["e7e6", "b5d7", "f6d7", "b3b8", "d7b8", "d1d8"], { mate: 3 })],
  });
  const explained = explainMove(move, fenBefore, ROOK_TO_D1)!;
  assert.equal(explained.facts.sacrifice, null);
  assert.equal(explained.facts.mateIn, 3);
  assert.match(explained.headline, /membuka jalan ke skakmat paksa/);
  const text = explained.points.join("\n");
  assert.match(text, /Mesin melihat skakmat paksa untuk Putih setelah langkah ini \(dalam 3 langkah lagi\)/);
  assert.ok(!text.includes("menaruh"), "no sacrifice");
  assert.equal(lineById(explained.lines, "accepted")!.text, "14... Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8#");
});

test("a Great move that gives checkmate says so, and has no line after it", () => {
  const entry = GAME.entries[MATE]!;
  const fenBefore = GAME.fensBefore[MATE]!;
  const mated: EngineLine = {
    multipv: 1,
    cp: null,
    mate: 0,
    depth: 0,
    pv: [],
    bestMoveUci: null,
    terminal: { kind: "checkmate", winner: "w" },
  };
  const move = analysed({
    entry,
    fenBefore,
    classification: "great",
    before: [engineLine(1, ["d1d8"], { mate: 1 }), engineLine(2, ["g5e7"], { cp: 400 })],
    after: [mated],
  });
  const explained = explainMove(move, fenBefore, MATE)!;
  assert.equal(explained.facts.checkmate, true);
  assert.match(explained.headline, /langsung menuntaskan partai dengan skakmat/);
  assert.match(explained.points[0]!, /memberi skakmat/);
  assert.equal(lineById(explained.lines, "accepted"), undefined, "nothing is played after a mate");
  assert.match(explained.points.join("\n"), /sesudahnya Putih menang dengan skakmat/);
});

test("a move the engine did not rank first is explained against the engine's first choice", () => {
  const entry = GAME.entries[CASTLE_LONG]!;
  const fenBefore = GAME.fensBefore[CASTLE_LONG]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "great",
    // The engine's first choice is O-O; O-O-O is a hair behind.
    before: [engineLine(1, ["e1g1", "a8d8"], { cp: 150 }), engineLine(2, ["e1c1", "a8d8"], { cp: 140 })],
    after: [engineLine(1, ["a8d8", "d1d7"], { cp: 140 })],
  });
  const { facts, points, lines } = explainMove(move, fenBefore, CASTLE_LONG)!;
  assert.equal(facts.alternative?.kind, "engine-top");
  assert.equal(facts.alternative?.san, "O-O");
  assert.ok(facts.alternative!.gap < 2);
  assert.match(points.join("\n"), /Pilihan pertama mesin sebenarnya O-O \(\+1\.50\), tetapi langkah ini hampir sama baiknya/);
  assert.equal(lineById(lines, "alternative")!.title, "Pilihan pertama mesin: O-O");
});

// ---------------------------------------------------------------------------
// Black's moves: the same facts, from Black's side
// ---------------------------------------------------------------------------

const mirrorSquare = (square: string) => `${square[0]}${9 - Number(square[1])}`;
const mirrorUci = (uci: string) => `${mirrorSquare(uci.slice(0, 2))}${mirrorSquare(uci.slice(2, 4))}${uci.slice(4)}`;

/**
 * The position with the colors swapped (White's army becomes Black's, the board
 * turned over). The move counter follows the game: where Black now moves, the
 * counter is one higher once it was White's turn to move before it.
 */
function mirrorFen(fen: string): string {
  const [placement = "", turn = "w", castling = "-", enPassant = "-", half = "0", full = "1"] = fen.split(" ");
  const swapCase = (text: string) =>
    [...text].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join("");
  const ranks = placement.split("/").reverse().map(swapCase).join("/");
  const rights = castling === "-" ? "-" : swapCase(castling);
  const ep = enPassant === "-" ? "-" : mirrorSquare(enPassant);
  const moveNumber = turn === "b" ? Number(full) + 1 : Number(full);
  return `${ranks} ${turn === "w" ? "b" : "w"} ${rights} ${ep} ${half} ${moveNumber}`;
}

function mirrorLine(line: EngineLine): EngineLine {
  return {
    ...line,
    cp: line.cp === null ? null : -line.cp,
    mate: line.mate === null ? null : -line.mate,
    pv: line.pv.map(mirrorUci),
    bestMoveUci: line.bestMoveUci === null ? null : mirrorUci(line.bestMoveUci),
  };
}

test("the same queen sacrifice by Black reads the same, with the sides turned around", () => {
  const original = queenSacrifice();
  const fenBefore = mirrorFen(original.fenBefore);
  // 16... Qb1+ — the queen from b6 to b1.
  const entry: MoveListEntry = { moveNumber: 16, color: "b", san: "Qb1+", fen: mirrorFen(original.move.fen), from: "b6", to: "b1" };
  const move = analysed({
    entry,
    fenBefore,
    classification: "brilliant",
    before: original.move.evalBefore.lines.map(mirrorLine),
    after: original.move.evalAfter.lines.map(mirrorLine),
  });

  const white = explainMove(original.move, original.fenBefore, QUEEN_SAC)!;
  const black = explainMove(move, fenBefore, QUEEN_SAC)!;

  // The same piece, worth the same, taken on the mirrored square (and so named differently in SAN).
  const { replySan: whiteReply, square: whiteSquare, ...whiteRest } = white.facts.sacrifice!;
  const { replySan: blackReply, square: blackSquare, ...blackRest } = black.facts.sacrifice!;
  assert.deepEqual(blackRest, whiteRest);
  assert.equal(mirrorSquare(blackSquare), whiteSquare);
  assert.deepEqual([whiteReply, blackReply], ["Nxb8", "Nxb1"]);
  assert.equal(black.facts.material.deficit, white.facts.material.deficit);
  assert.equal(black.facts.mateIn, white.facts.mateIn);
  assert.equal(black.facts.alternative?.kind, white.facts.alternative?.kind);
  assert.ok(Math.abs(black.facts.alternative!.gap - white.facts.alternative!.gap) < 1e-9);

  assert.match(black.headline, /^Hitam mengorbankan vezir/);
  assert.match(black.points.join("\n"), /balasan terbaik Putih, Nxb1, mengambilnya/);
  assert.match(black.points.join("\n"), /Hitam tertinggal 9 poin materi — tetapi garis itu berujung skakmat paksa \(dalam 1 langkah lagi\)/);
  assert.match(black.points.join("\n"), /pilihan terbaik berikutnya \(Rxd2\) menurut mesin: Hitam lebih baik \(-1\.50\) —/);
  assert.equal(lineById(black.lines, "accepted")!.text, "17. Nxb1 Rd1#");
  assert.equal(lineById(black.lines, "alternative")!.text, "16... Rxd2 17. Qxd2");
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

test("playLine stops at an illegal move and never throws", () => {
  assert.deepEqual(playLine(START, ["e2e4", "e7e5", "e2e4", "g8f6"]).map((m) => m.san), ["e4", "e5"]);
  assert.deepEqual(playLine("not a fen", ["e2e4"]), []);
  assert.deepEqual(playLine(START, ["zz99"]), []);
  assert.deepEqual(playLine(START, []), []);
});

test("playLine is capped, and numbers moves from the position it starts at", () => {
  const moves = ["e2e4", "e7e5", "g1f3", "b8c6", "f1b5", "a7a6", "b5a4", "g8f6"];
  assert.equal(playLine(START, moves, 5).length, 5);
  assert.equal(playLine(START, moves).length, 8);
  const second = playLine(START, moves)[1]!;
  assert.deepEqual([second.moveNumber, second.color, second.san], [1, "b", "e5"]);
  const afterE4 = playLine(START, ["e2e4"])[0]!.fen;
  assert.deepEqual(playLine(afterE4, ["e7e5"]).map((m) => [m.moveNumber, m.color]), [[1, "b"]]);
});

test("a line is written the way a score sheet writes it", () => {
  const afterE4 = playLine(START, ["e2e4"])[0]!.fen;
  const fromBlack = playLine(afterE4, ["e7e5", "g1f3", "b8c6"]);
  assert.equal(lineText(fromBlack), "1... e5 2. Nf3 Nc6");
  assert.equal(lineText(playLine(START, ["e2e4", "e7e5", "g1f3"])), "1. e4 e5 2. Nf3");
  assert.equal(lineText([]), "");
  assert.equal(moveLabel({ moveNumber: 13, color: "b", san: "Rxd7" }), "13... Rxd7");
  assert.equal(moveLabel({ moveNumber: 13, color: "w", san: "Rxd7" }), "13. Rxd7");
});

test("describeEvaluation names who is ahead and by how much", () => {
  const cp = (value: number) => engineLine(1, ["e2e4"], { cp: value });
  assert.equal(describeEvaluation(cp(0)), "seimbang (0.00)");
  assert.equal(describeEvaluation(cp(-24)), "seimbang (-0.24)");
  assert.equal(describeEvaluation(cp(40)), "Putih sedikit lebih baik (+0.40)");
  assert.equal(describeEvaluation(cp(-120)), "Hitam lebih baik (-1.20)");
  assert.equal(describeEvaluation(cp(250)), "Putih unggul (+2.50)");
  assert.equal(describeEvaluation(cp(-900)), "Hitam unggul telak (-9.00)");
  assert.equal(describeEvaluation(engineLine(1, ["e2e4"], { mate: 3 })), "Putih punya skakmat paksa (M3)");
  assert.equal(describeEvaluation(engineLine(1, ["e2e4"], { mate: -2 })), "Hitam punya skakmat paksa (-M2)");
  const over: EngineLine = { multipv: 1, cp: null, mate: 0, depth: 0, pv: [], bestMoveUci: null, terminal: { kind: "checkmate", winner: "b" } };
  assert.equal(describeEvaluation(over), "Hitam menang dengan skakmat");
  assert.equal(describeEvaluation({ ...over, terminal: { kind: "stalemate" } }), "pat (remis)");
});

// ---------------------------------------------------------------------------
// Missing or broken engine data
// ---------------------------------------------------------------------------

test("without any engine lines the explanation is empty rather than wrong", () => {
  const entry = GAME.entries[QUEEN_SAC]!;
  const fenBefore = GAME.fensBefore[QUEEN_SAC]!;
  const move = analysed({ entry, fenBefore, classification: "brilliant", before: [], after: [] });
  const explained = explainMove(move, fenBefore, QUEEN_SAC)!;
  assert.deepEqual(explained.lines, []);
  assert.deepEqual(explained.points, []);
  assert.equal(explained.facts.sacrifice, null);
  assert.equal(explained.facts.alternative, null);
  assert.equal(explained.facts.mateIn, null);
  assert.match(explained.headline, /menemukan pengorbanan yang tepat/);
});

test("a principal variation with an illegal move is used up to that move", () => {
  const entry = GAME.entries[QUEEN_SAC]!;
  const fenBefore = GAME.fensBefore[QUEEN_SAC]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "brilliant",
    before: [engineLine(1, ["b3b8"], { cp: 300 }), engineLine(2, ["d1d7", "a1a1"], { cp: 100 })],
    after: [engineLine(1, ["d7b8", "h7h1", "d1d8"], { cp: 300 })],
  });
  const explained = explainMove(move, fenBefore, QUEEN_SAC)!;
  assert.equal(lineById(explained.lines, "accepted")!.text, "16... Nxb8");
  assert.equal(lineById(explained.lines, "alternative")!.text, "16. Rxd7");
  assert.equal(explained.facts.sacrifice?.piece, "q");
});

test("an alternative with no legal first move gives no line to play", () => {
  const entry = GAME.entries[CASTLE_LONG]!;
  const fenBefore = GAME.fensBefore[CASTLE_LONG]!;
  const move = analysed({
    entry,
    fenBefore,
    classification: "great",
    before: [engineLine(1, ["e1c1"], { cp: 150 }), engineLine(2, ["e1e8"], { cp: -20 })],
    after: [engineLine(1, ["a8d8"], { cp: 150 })],
  });
  const explained = explainMove(move, fenBefore, CASTLE_LONG)!;
  assert.equal(lineById(explained.lines, "alternative"), undefined);
  assert.ok(explained.facts.alternative, "the fact is still reported");
});
