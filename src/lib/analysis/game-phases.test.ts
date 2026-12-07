/**
 * Tests for the Lichess-style opening / middlegame / endgame division
 * (game-phases.ts, a port of scalachess's `Divider`).
 *
 * Three kinds of check:
 *  - small positions whose scores are worked out by hand in the comments;
 *  - the `score` table, arm by arm, retyped here so a slip in either copy shows;
 *  - a differential run against an independent Python re-implementation on
 *    random "played" positions, which catches porting slips (indexing, which
 *    colour is which, strict versus non-strict comparisons). It cannot catch a
 *    wrong table — which is why the table was also compared arm by arm with
 *    scalachess's current source (see game-phases.ts).
 *
 * The differential data at the bottom is generated (see the marker); edit the
 * template and regenerate rather than touching it by hand.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GAME_PHASES,
  backrankSparse,
  divideGame,
  isEndgamePosition,
  isMiddlegamePosition,
  majorsAndMinors,
  mixedness,
  mixednessScore,
  phaseOfMove,
  phaseOfPosition,
} from "@/lib/analysis/game-phases";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** A bare placement becomes a full FEN (only the placement is ever read). */
const fenOf = (placement: string) => `${placement} w - - 0 1`;

// Every piece at home, pawns on their start squares — only the piece COUNT varies.
const TEN = fenOf("rnbqk2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R"); // 5 + 5 majors and minors
const ELEVEN = fenOf("rnbqk2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQKB1R"); // 5 + 6
const SIX = fenOf("r3k2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK3"); // 2 + 4
const SEVEN = fenOf("r3k2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R"); // 2 + 5
const KPK = fenOf("4k3/8/8/8/8/8/4P3/4K3"); // 0

test("the starting position is an opening: 14 majors and minors, full back ranks, mixedness 0", () => {
  assert.equal(majorsAndMinors(START), 14);
  assert.equal(backrankSparse(START), false);
  assert.equal(mixedness(START), 0);
  assert.equal(isMiddlegamePosition(START), false);
  assert.equal(isEndgamePosition(START), false);
});

test("majorsAndMinors counts every piece that is not a pawn or a king, both colours", () => {
  assert.equal(majorsAndMinors(KPK), 0);
  assert.equal(majorsAndMinors(fenOf("r3k3/8/8/8/8/8/8/RNBQK3")), 5); // r + R N B Q
  assert.equal(majorsAndMinors(fenOf("4k3/pppppppp/8/8/8/8/PPPPPPPP/4K3")), 0);
});

test("the middlegame piece-count line: 10 majors and minors is a middlegame, 11 is not", () => {
  assert.equal(majorsAndMinors(TEN), 10);
  assert.equal(isMiddlegamePosition(TEN), true);
  assert.equal(majorsAndMinors(ELEVEN), 11);
  // Everything else about ELEVEN is quiet: full home ranks, nothing mixed.
  assert.equal(backrankSparse(ELEVEN), false);
  assert.ok(mixedness(ELEVEN) <= 150);
  assert.equal(isMiddlegamePosition(ELEVEN), false);
});

test("the endgame piece-count line: 6 majors and minors is an endgame, 7 is not", () => {
  assert.equal(majorsAndMinors(SIX), 6);
  assert.equal(isEndgamePosition(SIX), true);
  assert.equal(majorsAndMinors(SEVEN), 7);
  assert.equal(isEndgamePosition(SEVEN), false);
});

test("a sparse back rank: fewer than four pieces at home for White (rank 1) OR for Black (rank 8)", () => {
  const withHomeRanks = (black: string, white: string) => fenOf(`${black}/pppppppp/8/8/8/8/PPPPPPPP/${white}`);
  // The king counts as one of the four.
  assert.equal(backrankSparse(withHomeRanks("rnbqkbnr", "R3K2R")), true, "White: R K R = 3");
  assert.equal(backrankSparse(withHomeRanks("rnbqkbnr", "R2QK2R")), false, "White: R Q K R = 4");
  assert.equal(backrankSparse(withHomeRanks("r3k2r", "RNBQKBNR")), true, "Black: r k r = 3");
  assert.equal(backrankSparse(withHomeRanks("r2qk2r", "RNBQKBNR")), false, "Black: r q k r = 4");
  // Pieces on the wrong rank, or of the other colour, do not count as being at home.
  assert.equal(backrankSparse(fenOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPQBPP/R3K2R")), true, "pieces on rank 2 are not home");
  assert.equal(backrankSparse(fenOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R2nK2R")), true, "a Black knight on rank 1 is not White's");
});

test("mixedness, worked by hand", () => {
  // A lone White knight on e4. It sits in the four 2x2 windows with files d-e
  // / e-f and ranks 3-4 / 4-5, i.e. x in {3, 4}, y in {2, 3}; each scores
  // (1, 0) => 1 + (8 - y') with y' = y + 1: 6 for the two windows on ranks 3-4
  // and 5 for the two on ranks 4-5.  2*6 + 2*5 = 22.
  assert.equal(mixedness(fenOf("8/8/8/8/4N3/8/8/8")), 22);
  // A lone Black piece on e5: (0, 1) => 1 + y'. Windows on ranks 4-5 (y' = 4)
  // score 5, on ranks 5-6 (y' = 5) score 6: 2*5 + 2*6 = 22.
  assert.equal(mixedness(fenOf("8/8/8/4n3/8/8/8/8")), 22);
  // White pawn e4 + Black pawn e5: the two windows holding both are (1, 1) =>
  // 5 + |4 - 4| = 5 each (10); the two holding only e4 are (1, 0) at y' = 3 =>
  // 6 each (12); the two holding only e5 are (0, 1) at y' = 5 => 6 each (12).
  assert.equal(mixedness(fenOf("8/8/8/4p3/4P3/8/8/8")), 34);
  // Corners belong to exactly one window each.
  assert.equal(mixedness(fenOf("8/8/8/8/8/8/8/R7")), 8); // (1, 0) at y' = 1 => 1 + 7
  assert.equal(mixedness(fenOf("7r/8/8/8/8/8/8/8")), 8); // (0, 1) at y' = 7 => 1 + 7
  assert.equal(mixedness(fenOf("8/8/8/8/8/8/8/8")), 0);
});

test("the score table, arm by arm", () => {
  // [white pieces in the window, black pieces, y (lower rank, 1-based), expected]
  const rows: Array<[number, number, number, number]> = [
    [0, 1, 1, 2], [0, 1, 7, 8],
    [0, 2, 5, 3], [0, 2, 6, 0],
    [0, 3, 6, 4], [0, 3, 7, 0],
    [0, 4, 1, 9], [0, 4, 7, 0],
    [1, 0, 1, 8], [1, 0, 7, 2],
    [1, 1, 4, 5], [1, 1, 1, 8], [1, 1, 7, 8],
    [1, 2, 3, 8],
    [1, 3, 2, 10],
    [2, 0, 2, 0], [2, 0, 3, 3],
    [2, 1, 3, 6],
    [2, 2, 1, 7], [2, 2, 6, 7],
    [3, 0, 1, 0], [3, 0, 2, 4],
    [3, 1, 5, 9],
    [4, 0, 1, 0], [4, 0, 2, 4],
    // pairs the table does not list score nothing
    [0, 0, 4, 0], [4, 1, 4, 0], [3, 2, 4, 0], [1, 4, 4, 0], [2, 3, 4, 0], [5, 0, 4, 0], [0, 5, 4, 0],
  ];
  for (const [white, black, y, expected] of rows) {
    assert.equal(mixednessScore(y, white, black), expected, `score(y=${y})(${white}, ${black})`);
  }
});

test("a sparse back rank alone makes a middlegame, even with all 14 majors and minors still on the board", () => {
  // White has developed everything off the first rank: only R K R are left at home.
  const developed = fenOf("rnbqkbnr/pppppppp/8/8/8/2NBQNB1/PPPPPPPP/R3K2R");
  assert.equal(majorsAndMinors(developed), 14);
  assert.ok(mixedness(developed) <= 150);
  assert.equal(backrankSparse(developed), true);
  assert.equal(isMiddlegamePosition(developed), true);
});

test("divideGame: first matching position, endgame only after a middlegame, middle dropped unless strictly before the end", () => {
  assert.deepEqual(divideGame([START, START]), { middle: null, end: null, positions: 2 });
  assert.deepEqual(divideGame([START, TEN, KPK]), { middle: 1, end: 2, positions: 3 });
  assert.deepEqual(divideGame([START, KPK]), { middle: null, end: 1, positions: 2 }, "middle == end: no middlegame marker");
  assert.deepEqual(divideGame([TEN, START]), { middle: 0, end: null, positions: 2 });
  assert.deepEqual(divideGame([START, TEN, START, KPK, TEN]), { middle: 1, end: 3, positions: 5 }, "first hit wins, later ones are ignored");
  assert.deepEqual(divideGame([KPK]), { middle: null, end: 0, positions: 1 });
  assert.deepEqual(divideGame([]), { middle: null, end: null, positions: 0 });
});

test("phaseOfPosition / phaseOfMove: a move belongs to the phase of the position it ARRIVES at (lila's rule)", () => {
  const full = { middle: 5, end: 12, positions: 30 };
  assert.deepEqual(
    [0, 4, 5, 11, 12, 29].map((p) => phaseOfPosition(full, p)),
    ["opening", "opening", "middlegame", "middlegame", "endgame", "endgame"]
  );
  // Move i goes from position i to position i + 1: moves 0-3 arrive at positions 1-4 (opening), move 4
  // arrives at position 5, the first middlegame position, and move 11 at position 12, the first endgame one.
  assert.deepEqual(
    [0, 3, 4, 10, 11, 28].map((i) => phaseOfMove(full, i)),
    ["opening", "opening", "middlegame", "middlegame", "endgame", "endgame"]
  );
  const noMiddle = { middle: null, end: 7, positions: 20 };
  assert.deepEqual([0, 6, 7, 19].map((p) => phaseOfPosition(noMiddle, p)), ["opening", "opening", "endgame", "endgame"]);
  const noEnd = { middle: 5, end: null, positions: 20 };
  assert.deepEqual([4, 5, 19].map((p) => phaseOfPosition(noEnd, p)), ["opening", "middlegame", "middlegame"]);
  const none = { middle: null, end: null, positions: 20 };
  assert.equal(phaseOfPosition(none, 19), "opening");
  assert.deepEqual([...GAME_PHASES], ["opening", "middlegame", "endgame"]);
});

// ---------------------------------------------------------------------------
// Differential run against the Python re-implementation (generated data).
// ---------------------------------------------------------------------------

interface PositionCase {
  p: string; // placement
  mm: number;
  sparse: boolean;
  mixed: number;
  mid: boolean;
  end: boolean;
}
interface GameCase {
  p: string[];
  middle: number | null;
  end: number | null;
}

const POSITION_CASES: PositionCase[] = [
  { p: "4kb2/p1pQ4/3R1Bp1/1Pr2N2/p7/8/1n2pP1P/4K3", mm: 7, sparse: true, mixed: 216, mid: true, end: false },
  { p: "r1bqk1n1/2pp2pp/4p3/4R3/1P2R3/4p2P/1P2PP1P/rN1QKBN1", mm: 11, sparse: false, mixed: 142, mid: false, end: false },
  { p: "r1bqkb2/ppp4p/8/N1PP4/2n3r1/4R3/1PPP3P/R1B1KBN1", mm: 12, sparse: false, mixed: 128, mid: false, end: false },
  { p: "2bqk2r/pp1pp2p/p3P3/7N/8/8/1P1n4/2B1KB2", mm: 7, sparse: true, mixed: 112, mid: true, end: false },
  { p: "r3k3/Pp1p4/2n5/7P/8/6R1/1NP2n2/4K1N1", mm: 6, sparse: true, mixed: 154, mid: true, end: true },
  { p: "rnbqk1nN/p1pp2pp/5P2/4P3/8/3R4/1Pp1QPPP/RN1BKB2", mm: 12, sparse: false, mixed: 112, mid: false, end: false },
  { p: "rnbqkbnr/pppppppp/7P/8/8/8/PPPPP1PP/RNBQKBNR", mm: 14, sparse: false, mixed: 23, mid: false, end: false },
  { p: "3qk1n1/p4p2/5p1p/2N2p2/8/1Pr1p1N1/PPPPPbpP/R1BQKB2", mm: 10, sparse: true, mixed: 180, mid: true, end: false },
  { p: "r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 13, sparse: false, mixed: 0, mid: false, end: false },
  { p: "r1bqk1n1/pppppppp/8/P5N1/7P/1nP5/P3PP1P/R1B1KBNR", mm: 11, sparse: false, mixed: 106, mid: false, end: false },
  { p: "rnbqkbnr/pppppp2/2B5/8/6p1/8/1PPPPPPP/RN1QKBNR", mm: 14, sparse: false, mixed: 50, mid: false, end: false },
  { p: "rnbqkbn1/3ppp2/2QP1P1p/6R1/2p5/5pP1/3BN2B/R3K3", mm: 12, sparse: true, mixed: 161, mid: true, end: false },
  { p: "q3k3/4p1p1/8/3R1p2/Pb1p4/1P6/4p3/4K1N1", mm: 4, sparse: true, mixed: 174, mid: true, end: true },
  { p: "3rk3/1p3p1p/7r/p2P1p2/P7/4b1P1/P1p3PP/RNBQKB2", mm: 8, sparse: true, mixed: 182, mid: true, end: false },
  { p: "rnbqk2r/p1pppppp/1p6/8/8/8/PPPPPPPP/RNBQKBNR", mm: 12, sparse: false, mixed: 12, mid: false, end: false },
  { p: "4k1n1/8/6Pr/P7/4p3/8/2q3P1/1N2K3", mm: 4, sparse: true, mixed: 149, mid: true, end: true },
  { p: "r1bbk3/pp1p1p1p/n7/6N1/4P3/8/1PP1P1PP/1N2K2R", mm: 7, sparse: true, mixed: 159, mid: true, end: false },
  { p: "rnbqk1nr/1ppppppp/1BB5/5p2/8/8/PP1PPPPP/RN1QK2R", mm: 12, sparse: false, mixed: 68, mid: false, end: false },
  { p: "rn2k3/pppp3p/4Q1N1/5P2/Rb6/3b4/2PPPP2/2B1K1N1", mm: 9, sparse: true, mixed: 124, mid: true, end: false },
  { p: "r2qk1nr/pp1Pp2p/1P6/2p1b3/2p3p1/6R1/PPPQP2P/4KB1R", mm: 9, sparse: true, mixed: 163, mid: true, end: false },
  { p: "4k3/p2pn1pp/3P4/8/4P3/8/4PPP1/1Nn1K3", mm: 3, sparse: true, mixed: 127, mid: true, end: true },
  { p: "rnbRk3/2pp1ppp/8/2r2p2/4b3/2p5/PP1P1PPP/RN2KBN1", mm: 10, sparse: false, mixed: 130, mid: true, end: false },
  { p: "r3k2r/2P1n3/6B1/1pp5/1b3Q2/7B/2PPP1PP/R3K3", mm: 8, sparse: true, mixed: 169, mid: true, end: false },
  { p: "4kbnr/1B2pp2/2Pr1p2/2nP1pP1/1P6/1R6/2P4P/4K2R", mm: 8, sparse: true, mixed: 150, mid: true, end: false },
  { p: "r2qkbn1/5p1R/5p1P/1pp1N3/5P2/1B6/3PPPPP/3QK1rR", mm: 10, sparse: true, mixed: 147, mid: true, end: false },
  { p: "4k3/4r3/8/3n4/8/2N5/8/3RK3", mm: 4, sparse: true, mixed: 78, mid: true, end: true },
  { p: "2bbk3/8/1pP2Q2/2p5/5R2/4p2p/PPBrPP2/R1B1K3", mm: 8, sparse: true, mixed: 152, mid: true, end: false },
  { p: "2b1k3/1p3p2/np2pR1P/3B4/1r3n2/6P1/7P/3QK1N1", mm: 8, sparse: true, mixed: 176, mid: true, end: false },
  { p: "1n2k3/7N/2p4q/1p3P1N/P2nP3/8/2Q3PP/4K3", mm: 6, sparse: true, mixed: 201, mid: true, end: true },
  { p: "rn2kbn1/ppp1p3/5p2/3N1Q2/8/1P6/PPP1P1Pp/R1B1KB1R", mm: 10, sparse: false, mixed: 136, mid: true, end: false },
  { p: "r1N1kbn1/1p1pp1P1/Q7/5r2/2pp3p/3RP3/1P3PPP/2B1K1N1", mm: 9, sparse: true, mixed: 180, mid: true, end: false },
  { p: "1b2k3/1p3p2/1p3p2/4P3/P4p2/1bPn1P1r/7P/4KB2", mm: 5, sparse: true, mixed: 167, mid: true, end: true },
  { p: "2b1k3/1np4p/1P6/8/b4r2/p7/1P1P1P2/R3K3", mm: 5, sparse: true, mixed: 160, mid: true, end: true },
  { p: "r2qk1n1/R2pp1pp/8/3P1P1r/8/R1p1b3/P4P1P/1N1QKB2", mm: 10, sparse: false, mixed: 155, mid: true, end: false },
  { p: "r3kbn1/1p1ppN2/6R1/7P/5B2/2N5/P2P1p1P/4KB1R", mm: 9, sparse: true, mixed: 180, mid: true, end: false },
  { p: "3qk3/5R2/3r3B/4P2p/pb6/N2P1Q2/2P3p1/4K1B1", mm: 8, sparse: true, mixed: 209, mid: true, end: false },
  { p: "Bnbqkbnr/pppppppp/5r2/8/8/8/PPPPPP2/RNBQK1NR", mm: 14, sparse: false, mixed: 32, mid: false, end: false },
  { p: "rnbqk3/p1p1p1pp/3b4/2R5/8/2B5/PPP1PP1P/3QKBNr", mm: 11, sparse: false, mixed: 103, mid: false, end: false },
  { p: "rnbqk1nr/pppppppp/1R5P/5Rb1/8/8/PPP1P1PP/1NBQKBN1", mm: 14, sparse: false, mixed: 82, mid: false, end: false },
  { p: "4kB2/8/8/8/1b1p4/p7/r7/4K3", mm: 3, sparse: true, mixed: 79, mid: true, end: true },
  { p: "3qkbn1/4pp2/7P/2p5/8/3p4/2PP1PPP/RNB1KB1R", mm: 8, sparse: false, mixed: 93, mid: true, end: false },
  { p: "r1bqk1n1/p2pp1p1/8/2Q5/r1ppP1n1/6B1/PPPPP1PP/RNB1K3", mm: 11, sparse: false, mixed: 144, mid: false, end: false },
  { p: "1nb1k3/3P1ppp/N2R4/2P5/2Pr2pP/p7/1P2P3/1N2K3", mm: 6, sparse: true, mixed: 147, mid: true, end: true },
  { p: "1nb1k3/1Ppp2P1/3Pp3/P6P/8/B3p3/3P3r/1N2K2R", mm: 6, sparse: true, mixed: 173, mid: true, end: true },
  { p: "1nbqkbn1/pppppppp/8/8/B4r2/8/PPPPP1PP/RN1QK1N1", mm: 11, sparse: false, mixed: 43, mid: false, end: false },
  { p: "1n2k3/2Pp1p2/P7/3Np2r/1p6/5Q2/8/1r2KB2", mm: 6, sparse: true, mixed: 176, mid: true, end: true },
  { p: "4k2r/p2ppp2/5n2/1B1R3b/2p5/1b3N2/P1PP1PPP/1R2K3", mm: 8, sparse: true, mixed: 159, mid: true, end: false },
  { p: "rnbqkbnr/p1pppppp/8/8/6B1/3p4/P1PPPPPP/RN1QKBN1", mm: 13, sparse: false, mixed: 68, mid: false, end: false },
  { p: "r1b1k3/pp1p1r2/6P1/2P5/8/P2R2Pn/4P3/1NBQKB1R", mm: 10, sparse: true, mixed: 161, mid: true, end: false },
  { p: "1n2k3/3p2R1/7P/8/8/1p3P2/1PP1P3/4K3", mm: 2, sparse: true, mixed: 132, mid: true, end: true },
  { p: "r1b1k1nr/pppppppp/8/8/4n3/4P3/PPPP2PP/1NBQKB1R", mm: 10, sparse: false, mixed: 36, mid: true, end: false },
  { p: "1n1qkb2/ppp1pppp/8/2R3B1/6b1/4pR2/1PPPPPPP/1N1QKB2", mm: 10, sparse: false, mixed: 92, mid: true, end: false },
  { p: "1n2kb2/3p2P1/5q1p/p2PP3/5p2/4P3/3PP3/1N1QKBN1", mm: 7, sparse: true, mixed: 177, mid: true, end: false },
  { p: "rn1bk2r/ppppp1pp/q7/1B4b1/4p1N1/8/PP2PPP1/R2QKB2", mm: 11, sparse: false, mixed: 143, mid: false, end: false },
  { p: "r1b1kbnr/ppp1p2p/8/N2p4/1PP5/8/1PP3P1/R2QKBNR", mm: 11, sparse: false, mixed: 105, mid: false, end: false },
  { p: "3qk2r/p1pppp2/P7/8/3b2P1/8/2P1PPPP/1N1QKBN1", mm: 7, sparse: true, mixed: 126, mid: true, end: false },
  { p: "rn2kbnr/1ppppp2/2p1R3/1P6/5p1N/8/1PPPPPPP/R1BQKBN1", mm: 12, sparse: false, mixed: 102, mid: false, end: false },
  { p: "rnbqkbn1/pppp1ppp/8/7N/B7/8/1PPPPPPP/R2QKB1R", mm: 12, sparse: false, mixed: 41, mid: false, end: false },
  { p: "b3k3/3p2R1/4b3/4n3/8/2P5/1pP1Pr2/2n1KB2", mm: 7, sparse: true, mixed: 134, mid: true, end: false },
  { p: "1nbqkb1r/pppppp2/8/6n1/8/8/P1P1P1PP/RNBQK1N1", mm: 11, sparse: false, mixed: 79, mid: false, end: false },
  { p: "1n1qkbB1/2ppp1pR/2b5/1p6/8/7n/PPPP1P1P/2B1K1N1", mm: 9, sparse: true, mixed: 104, mid: true, end: false },
  { p: "r2qk1n1/p5p1/1RbP3R/8/8/4p3/2PNpP1n/2B1K1N1", mm: 10, sparse: true, mixed: 137, mid: true, end: false },
  { p: "rnb1kb1r/pppp1p2/8/1p3P2/1p6/1q6/1PPPPPPP/RNBQKBNR", mm: 13, sparse: false, mixed: 89, mid: false, end: false },
  { p: "4k3/p2ppPp1/4B1P1/r7/P7/6P1/1Q6/1NB1K3", mm: 5, sparse: true, mixed: 177, mid: true, end: true },
  { p: "3qkR2/p2P1p2/2p4r/3PB2n/2Q5/2p4P/B2P4/b3K3", mm: 8, sparse: true, mixed: 197, mid: true, end: false },
  { p: "3qk1n1/p3pr1p/1R6/b4p2/1P3p2/1B1Q4/1PPPP3/R1B1K1N1", mm: 10, sparse: true, mixed: 148, mid: true, end: false },
  { p: "1nbqkb1r/1ppppppp/8/1P6/8/2n5/1PPP1PPP/RNBQKBNR", mm: 13, sparse: false, mixed: 64, mid: false, end: false },
  { p: "rn2k3/4p2p/3Rb2p/8/p1p5/2pB4/P2PP3/1N1QK2B", mm: 8, sparse: true, mixed: 126, mid: true, end: false },
  { p: "4k3/3pB1p1/2P5/8/4n3/1pN5/4P3/2B1K1N1", mm: 5, sparse: true, mixed: 175, mid: true, end: true },
  { p: "1nbqkbnr/p1ppppp1/8/8/1R3p2/8/PP1PPPPP/RNBQKBN1", mm: 13, sparse: false, mixed: 75, mid: false, end: false },
  { p: "3qk1nr/3pp1p1/7p/7P/7N/p1b3N1/PPPPP3/b1B1KB1R", mm: 10, sparse: false, mixed: 108, mid: true, end: false },
  { p: "r2qk2r/4pp2/4b1p1/3Pb2p/Pp6/pR6/1PPPPP1P/RNBQK3", mm: 10, sparse: false, mixed: 147, mid: true, end: false },
  { p: "rn1qk1nr/pppp1ppp/8/8/8/4Q3/PPPPPPPP/RNB1K2R", mm: 10, sparse: false, mixed: 34, mid: true, end: false },
  { p: "r2qk1nr/ppp1p2p/3PP3/1b6/8/3p4/P2PP1PP/RN1QK1N1", mm: 9, sparse: false, mixed: 122, mid: true, end: false },
  { p: "4k1n1/p1p5/8/1p1pRP2/8/PN1p4/2P1PP2/1B2K1r1", mm: 5, sparse: true, mixed: 203, mid: true, end: true },
  { p: "1n2k2r/2p5/1r1q4/4p3/p1R1b3/2P2P2/2p1RB1P/4K3", mm: 8, sparse: true, mixed: 182, mid: true, end: false },
  { p: "r1bqkbnr/1ppP1pp1/3p1P2/1n6/8/8/P3PPPP/1NBQKBNR", mm: 13, sparse: false, mixed: 103, mid: false, end: false },
  { p: "1rb1k1n1/1pp1Pppp/1b6/8/4P3/8/1P3P1P/1NrQKn1R", mm: 9, sparse: false, mixed: 126, mid: true, end: false },
  { p: "r1bqkb2/1pp1p2p/8/6P1/7P/2P4n/1PP4P/1N1QKB2", mm: 8, sparse: false, mixed: 120, mid: true, end: false },
  { p: "1n1qk3/5pp1/5p2/2p2r2/8/2P2Pb1/PPPp3R/B3K3", mm: 6, sparse: true, mixed: 174, mid: true, end: true },
  { p: "1nb1kbn1/pp2pp1p/2Qr4/3P4/2N5/8/2PPPPPP/R1B1KBNR", mm: 12, sparse: false, mixed: 95, mid: false, end: false },
  { p: "rn2kbn1/8/4P3/pp4pP/P7/6rN/8/RRB1K3", mm: 9, sparse: false, mixed: 131, mid: true, end: false },
  { p: "rnb1k1nB/2ppp1p1/8/4q3/1p2P3/1P6/2PP1PP1/1N2K1NR", mm: 9, sparse: false, mixed: 124, mid: true, end: false },
  { p: "4k3/R3r2p/3P1P2/8/n4p2/3q4/2P3Pp/R2BK1N1", mm: 7, sparse: true, mixed: 150, mid: true, end: false },
  { p: "rn2k1nr/p1pppppp/2p5/8/1b6/1b6/PPPPPPPP/RNBQKBNR", mm: 13, sparse: false, mixed: 53, mid: false, end: false },
  { p: "2bqkQ2/3n1pp1/5p2/1P3Rb1/6r1/6B1/PPPP2P1/3NKn2", mm: 10, sparse: true, mixed: 144, mid: true, end: false },
  { p: "rnbqkbn1/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 13, sparse: false, mixed: 0, mid: false, end: false },
  { p: "1Qbqkbnr/p1pppppp/8/8/8/1p6/P1PPrPPP/RNB1KBNR", mm: 13, sparse: false, mixed: 71, mid: false, end: false },
  { p: "r2qk3/p1p1pp2/N7/1P6/5p2/6Pp/1P1P1P2/4KB1R", mm: 5, sparse: true, mixed: 170, mid: true, end: true },
  { p: "1R2k1B1/Pp1N4/5PpP/2q4b/5P2/6N1/4n1P1/4K3", mm: 7, sparse: true, mixed: 183, mid: true, end: false },
  { p: "rnbqkbn1/1ppp1pp1/6r1/3R4/8/2P5/PPPP2P1/1NB1KBNR", mm: 13, sparse: false, mixed: 96, mid: false, end: false },
  { p: "4kbrr/8/8/P7/5N2/1p2np2/1P1PPP2/4KB2", mm: 6, sparse: true, mixed: 117, mid: true, end: true },
  { p: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 0, mid: false, end: false },
  { p: "r1bqkb1r/p1p1pppp/B7/2p5/2p5/4P3/PP2PP2/R1n1KB2", mm: 9, sparse: true, mixed: 100, mid: true, end: false },
  { p: "r1bbk1n1/p4Pp1/p6R/6P1/2pP4/pQ2r1p1/2P2Pq1/1N2KB1R", mm: 11, sparse: false, mixed: 188, mid: true, end: false },
  { p: "2bnk1nr/ppp1p2p/7q/4p2P/8/4p3/2PPPPP1/1NBQKrNR", mm: 11, sparse: false, mixed: 112, mid: false, end: false },
  { p: "2bqkbnr/1p1ppppp/n4P2/P7/4P3/3R4/3PP2P/2B1KB1R", mm: 10, sparse: false, mixed: 110, mid: true, end: false },
  { p: "2bqkNn1/2p4p/6N1/1r4p1/p7/1n4pp/2PP2PP/4K3", mm: 7, sparse: true, mixed: 156, mid: true, end: false },
  { p: "4k3/3p2b1/1R2n3/2N5/8/P4n2/4P2P/4KB2", mm: 6, sparse: true, mixed: 162, mid: true, end: true },
  { p: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 0, mid: false, end: false },
  { p: "r1bqkbnr/ppppppp1/2p5/8/8/7n/1PPPPPPP/R1BQKB1R", mm: 12, sparse: false, mixed: 43, mid: false, end: false },
  { p: "4k3/2b5/8/8/4p3/8/1p1P4/2B1K3", mm: 2, sparse: true, mixed: 102, mid: true, end: true },
  { p: "4kb2/p1pp1p2/8/8/4pn2/n5p1/P1P1P1PP/3QK3", mm: 4, sparse: true, mixed: 158, mid: true, end: true },
  { p: "r1bqkbnr/p1pp1pp1/p3p3/n7/8/8/PP1PPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 48, mid: false, end: false },
  { p: "4k3/4p3/5p2/7r/p3P3/3P1P2/1P2P3/3QK1Nb", mm: 4, sparse: true, mixed: 142, mid: true, end: true },
  { p: "rnb1kbnr/1pppp2p/p7/8/7p/8/P1PPPPPP/RNBQKBN1", mm: 12, sparse: false, mixed: 43, mid: false, end: false },
  { p: "1n2k3/7p/5p1p/1r1p1n2/1P6/8/P2N1PP1/R1BQK3", mm: 7, sparse: true, mixed: 183, mid: true, end: false },
  { p: "r3k3/1p1p2Pp/3B2N1/6R1/3bP3/8/3P4/4K3", mm: 5, sparse: true, mixed: 166, mid: true, end: true },
  { p: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 0, mid: false, end: false },
  { p: "1nbqkb1r/p3pp1p/4p1P1/7Q/3P1r2/8/2PP4/1NB1Kn1N", mm: 11, sparse: false, mixed: 131, mid: false, end: false },
  { p: "rnbqkbnr/pp1ppppp/8/4P3/8/8/PPPPPP2/RNBQKBNR", mm: 14, sparse: false, mixed: 39, mid: false, end: false },
  { p: "rnbqkbnr/pppppppp/8/8/2B5/8/PPPPPPPP/RNBQK1NR", mm: 14, sparse: false, mixed: 22, mid: false, end: false },
  { p: "4k3/1p2p3/1p5Q/6P1/7p/4b3/r1P2P2/4K3", mm: 3, sparse: true, mixed: 144, mid: true, end: true },
  { p: "rnbqkbn1/rpppp1Pp/8/1p6/2p5/7p/PP2PPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 82, mid: false, end: false },
  { p: "4k3/1p1p4/2p5/5P2/6b1/B3p3/P4bPP/1NB1K3", mm: 5, sparse: true, mixed: 151, mid: true, end: true },
  { p: "1n1qkbnr/pp2pppp/1b1P4/8/6B1/N7/PPPPP2P/RNBQK2R", mm: 13, sparse: false, mixed: 88, mid: false, end: false },
  { p: "rnbqkbnr/2ppppp1/8/2p4P/2N3P1/3P4/PP2P1PP/R1B1KBN1", mm: 12, sparse: false, mixed: 112, mid: false, end: false },
  { p: "2bqkbnr/1p1p1pp1/8/2p1P3/p7/8/1PPP1PP1/2B1K1N1", mm: 7, sparse: true, mixed: 135, mid: true, end: false },
  { p: "1nbqk1nr/p2p1ppp/6b1/8/8/8/1PPPPPP1/RNBQKB1R", mm: 12, sparse: false, mixed: 62, mid: false, end: false },
  { p: "2b1k1N1/R1r1p3/8/1b2P3/7P/8/P1PP4/4KBn1", mm: 7, sparse: true, mixed: 135, mid: true, end: false },
  { p: "r1bqkbnr/pp2pppp/5P2/8/2B3N1/7P/1PP1PPPP/RN1QK2n", mm: 12, sparse: false, mixed: 102, mid: false, end: false },
  { p: "N1b1k3/p2pp1pp/r2P1rQ1/6B1/N1RP4/2P5/3P3b/R3K3", mm: 10, sparse: true, mixed: 171, mid: true, end: false },
  { p: "4kb2/B2p1p2/1Q6/1p6/P1N1P3/6R1/2B5/4K1R1", mm: 7, sparse: true, mixed: 202, mid: true, end: false },
  { p: "r3k3/1Pp1n3/r4N2/6P1/p1P5/8/1P1P4/4KB2", mm: 5, sparse: true, mixed: 182, mid: true, end: true },
  { p: "rnbqkbnr/pppppppp/8/8/8/8/1PPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 7, mid: false, end: false },
  { p: "1nbqk3/p3p2p/p7/4p3/8/p2B1p2/PPPrpPP1/R1B1K1NQ", mm: 9, sparse: false, mixed: 139, mid: true, end: false },
  { p: "1nb1k1nr/pppppp1p/6r1/3P2p1/2b2q2/8/PP1PPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 73, mid: false, end: false },
  { p: "rn1qkn1r/p2ppp2/2P5/2P5/1p3b2/p1N5/1PPPP2P/RN1QKB1R", mm: 12, sparse: false, mixed: 137, mid: false, end: false },
  { p: "1n2k3/pPp3p1/B7/8/8/4P3/2bP1P1R/RN2K3", mm: 6, sparse: true, mixed: 157, mid: true, end: true },
  { p: "3qk2r/pppppp2/8/4N2n/8/1R4P1/nPPPPbPP/2BQK2R", mm: 10, sparse: true, mixed: 121, mid: true, end: false },
  { p: "1n2k2B/N4P2/2p5/8/2P4P/5rp1/P3P3/4K3", mm: 4, sparse: true, mixed: 151, mid: true, end: true },
  { p: "r2qkb2/5B1p/P5p1/2P1B3/P4RQ1/1P2p3/2P5/RN2K1b1", mm: 10, sparse: true, mixed: 190, mid: true, end: false },
  { p: "3Bk2b/p1p1p1Pp/8/1p6/8/1r6/P5n1/1nr1K3", mm: 6, sparse: true, mixed: 162, mid: true, end: true },
  { p: "2q1k3/RpN2pp1/8/2bp1rnp/3r1P2/8/3PPP1P/2B1K1NR", mm: 10, sparse: true, mixed: 174, mid: true, end: false },
  { p: "rn1qkb2/pp1ppp1p/3P4/8/8/P4P2/2PP2P1/RN1QKBN1", mm: 9, sparse: false, mixed: 102, mid: true, end: false },
  { p: "r3k1n1/7p/8/4p3/3N4/5n2/2P2p2/4K3", mm: 4, sparse: true, mixed: 146, mid: true, end: true },
  { p: "r3k1nr/P2p3p/2q5/8/8/1p3B2/1P2P3/R3K1N1", mm: 7, sparse: true, mixed: 140, mid: true, end: false },
  { p: "Q3k2r/p7/4P3/7P/P2P4/3p4/R4P2/1NB1K3", mm: 5, sparse: true, mixed: 146, mid: true, end: true },
  { p: "4k3/1Pp5/1P5p/1q6/8/8/8/4K3", mm: 1, sparse: true, mixed: 107, mid: true, end: true },
  { p: "rnbqkbnr/pppppp1p/8/R7/8/8/PPPPPPPP/R2QKBN1", mm: 12, sparse: false, mixed: 23, mid: false, end: false },
  { p: "R1bBk1n1/2pp4/8/6P1/P7/4Q3/n4pP1/4K2R", mm: 7, sparse: true, mixed: 147, mid: true, end: false },
  { p: "r3kbn1/5pp1/8/Q3R3/8/6qp/P2P1PPR/4K3", mm: 7, sparse: true, mixed: 122, mid: true, end: false },
  { p: "rnbqkbnr/1ppppppp/7Q/8/8/8/PPPPPP1P/RN2KB1R", mm: 12, sparse: false, mixed: 30, mid: false, end: false },
  { p: "rnbqkb1r/1ppp1ppp/8/8/n7/8/PPPPPPP1/RNBQKBNR", mm: 14, sparse: false, mixed: 37, mid: false, end: false },
  { p: "rnbqk1nr/ppppp2p/pP6/8/6N1/4p3/PP2P1PP/2BQKBNR", mm: 12, sparse: false, mixed: 101, mid: false, end: false },
  { p: "4kb2/6pp/2p5/8/r7/8/N7/1RB1K3", mm: 5, sparse: true, mixed: 81, mid: true, end: true },
  { p: "1n1Rk2r/4ppp1/8/P3P3/1b1P4/8/P3P1P1/4K3", mm: 4, sparse: true, mixed: 151, mid: true, end: true },
  { p: "1nbqkbn1/pp1ppp2/2P3Np/8/4r3/8/PPPP1PP1/RNBQKB1R", mm: 13, sparse: false, mixed: 93, mid: false, end: false },
  { p: "4k2r/2P3p1/2b5/2pb4/BP6/2p3q1/P1P1P3/RN1QK3", mm: 8, sparse: true, mixed: 150, mid: true, end: false },
  { p: "rnb1kbn1/1p1ppppp/8/8/q1P5/P7/P3PPPP/2BQKBNR", mm: 11, sparse: false, mixed: 77, mid: false, end: false },
  { p: "r1bqkbnr/2pp1pp1/p1N5/8/8/2P3P1/PPPP3P/2B1KB1R", mm: 10, sparse: false, mixed: 116, mid: true, end: false },
  { p: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 0, mid: false, end: false },
  { p: "rnbqkbnr/ppppp1pp/8/p7/8/8/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 25, mid: false, end: false },
  { p: "rnbqk1nr/2ppppp1/p7/1P6/R7/7p/PPP2PPP/RNBQKBN1", mm: 13, sparse: false, mixed: 69, mid: false, end: false },
  { p: "rnbqkbnr/p2ppppp/8/8/6p1/p7/PPPPPPPP/RNBQKBNR", mm: 14, sparse: false, mixed: 41, mid: false, end: false },
  { p: "4k3/p1pp4/1p2R1B1/6Q1/7p/1b2b3/P7/1N2K3", mm: 6, sparse: true, mixed: 140, mid: true, end: true },
  { p: "1n2k3/q3p3/3p1r2/8/R5P1/2p5/8/1r2K3", mm: 5, sparse: true, mixed: 120, mid: true, end: true },
  { p: "rn1qkb2/1pppppp1/1P6/8/8/8/PPP3PP/bNBQK1NR", mm: 10, sparse: false, mixed: 62, mid: true, end: false },
  { p: "4k3/7p/1B2R3/7P/3q4/5b1P/2P5/4K1N1", mm: 5, sparse: true, mixed: 175, mid: true, end: true },
  { p: "4k2r/4p1p1/R5P1/5pP1/2P3P1/8/Q3P2b/RNn1K3", mm: 7, sparse: true, mixed: 148, mid: true, end: false },
  { p: "rnb1kbnr/1p1pp3/8/4pPP1/8/2p5/2BP1P1P/RNBQK3", mm: 11, sparse: false, mixed: 132, mid: false, end: false },
  { p: "r1b1kbnr/pp4p1/1P6/2R1Pp2/8/7N/P1PPP1P1/R2QKBN1", mm: 11, sparse: false, mixed: 138, mid: false, end: false },
  { p: "rnbqkb2/2pp1p2/1P2p1Q1/2n5/1P1B3p/8/PPP3PP/R1B1K1N1", mm: 11, sparse: false, mixed: 139, mid: false, end: false },
  { p: "rnb1k1nR/1ppp4/5P1P/Rr6/8/1qb3p1/2P3P1/1NB1K1N1", mm: 12, sparse: false, mixed: 159, mid: true, end: false },
  { p: "2b1kbnr/p1p4p/3p4/5p2/1qpp4/2p2P2/PPN1PP1P/R1BQKB1R", mm: 11, sparse: false, mixed: 160, mid: true, end: false },
  { p: "qnb1kb1r/1ppPpp1p/1p6/4N1P1/8/8/PP3P1P/R2QKBNR", mm: 11, sparse: false, mixed: 132, mid: false, end: false },
  { p: "1n2kbn1/pp1p1ppp/1P6/1q6/2r2P2/1B6/PP1P1Pr1/R2QK1NR", mm: 11, sparse: false, mixed: 156, mid: true, end: false },
  { p: "r1bqk1nr/p1p1ppp1/1p1P1P2/3P4/1b3p2/8/PPn4P/RN1QKBNR", mm: 13, sparse: false, mixed: 136, mid: false, end: false },
  { p: "1r2kb1r/1p1pp2p/7P/1N1n4/BP1p4/8/1PqP3P/R1B1K1NR", mm: 11, sparse: false, mixed: 169, mid: true, end: false },
  { p: "rn2k1nr/1pp1p2p/2R5/5b2/8/1R6/3P1PPP/1NBQKBN1", mm: 12, sparse: false, mixed: 141, mid: false, end: false },
  { p: "2b1kbn1/pppppppp/PP1nr3/7B/5R2/3q4/1P2P3/RN1QK1N1", mm: 12, sparse: false, mixed: 142, mid: false, end: false },
  { p: "rn1qk3/1b1pp1pp/6pP/2p4n/2N5/6P1/2PPPpPP/R1BQKBNR", mm: 12, sparse: false, mixed: 146, mid: false, end: false },
];

const GAME_CASES: GameCase[] = [
  { p: ["3qk1nr/8/5n1p/2Q5/P4P2/1p1p4/P2PP1P1/2B1K3","4kbn1/1p2p3/1p1r1p2/3p1n2/1R5p/8/PP1P3P/1NBQKB2","4k2r/2p4p/P7/3p4/8/P2R3P/3P1n2/R3K3"], middle: null, end: 0 },
  { p: ["rnbqkbnr/p1p1p1pp/7p/6p1/8/8/PPPPPPPP/RNB1KBNR","1n1qkbnr/p4p2/2P2p2/8/8/P7/2P1r2P/R1B1K2N","1nb1kb2/1pppBp2/1P3p2/2P3R1/P7/4P3/5p2/1N1QK1NR","1bb1k2r/pp3p2/P3p1P1/8/1p6/R2B2R1/P4n2/4KQ2","rnb1k3/7p/Nnpp1P2/1P4R1/4Q2B/p5Pp/pP3P2/1N2K3","3qk3/6p1/8/7p/5P2/p6r/PP1P4/3QK1N1","1n2k3/p1qp3B/1P1P4/8/8/5B2/PR5p/3QK3"], middle: 1, end: 5 },
  { p: ["1n1qk1nr/ppp2ppp/1p6/2r5/8/P7/PPPPPP1P/RNBQKB1R","r3k1N1/2p1p1Pp/8/4p2p/4P2p/2P5/P4P2/R1n1K1N1","rn1qkb2/pp2pp1p/2P1p3/R1n4R/P7/N7/1PP1PP1P/2BQK2r","rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/R1B1KBN1","rnb1k1n1/p1bpp2p/2B5/2p5/6p1/8/1P3PPP/R2QK1NR","3qkb1r/p2pp2p/1r6/2p4Q/p7/1P6/1PPp1PPP/RNB1KBNR","2b1k3/pppppprp/8/6P1/P7/B3r2q/1PP2P2/2bQKB1R"], middle: null, end: 1 },
  { p: ["1q2k1n1/P1p5/1p6/2N5/8/2p5/P1PPP3/4K3","rn1qkbnr/pppppp2/8/2b3Pp/2p5/8/1PPPPPPP/RN2KBNR"], middle: null, end: 0 },
  { p: ["r2qkbnr/1ppppppp/8/5nP1/8/8/1PbPPPPP/RNBQKB2","r3k1n1/3p4/pP5N/4rB2/P4b1p/P7/1P1P4/R3K1N1"], middle: 1, end: null },
  { p: ["rn1bk1n1/pp5p/5P2/5P2/QP1N4/3BbR2/1P6/1NB1K3","4k3/4p1r1/p7/Pp6/3b4/8/4P3/B3K2R","rn1qk2r/2pR1pp1/3p2p1/3NP3/5p2/8/P1PPPP1P/R1BQK1N1","2b1k1nr/1pp2Np1/N7/3n4/4p1r1/P1P5/P3P3/R2bK3","4k1n1/p1p2p2/5P1q/P1p3N1/3RQr2/1nP5/P4PP1/4KB2"], middle: 0, end: 1 },
  { p: ["1nb1k1nR/5R2/2N1p3/4b3/6p1/1Pp2N1p/PP1P1PP1/4KBQ1","3qk1nr/pp1pp1p1/P7/6b1/6r1/8/PPPPP2P/R1BnK1NR","rnbqkbnr/p2ppppp/1p1p4/8/8/8/PPPPPPPP/RNBQKBNR","rnbqkb1r/1ppppppp/4N2p/4P3/n4R2/8/P1PPPPP1/1NBQK1B1","rnbqkbn1/1p1p1pp1/4p3/2p5/8/4r3/PPPPPPPP/RNB1KBNR"], middle: 0, end: null },
  { p: ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR","rn1qkbn1/1p5p/P1Nb4/3PR3/P2Q2p1/4Pp2/2P1N3/4K3","r1bqkbnr/p2ppppp/5n2/Np6/6P1/2P1p3/P2PP1P1/R1BQKB1R","r1b1kbn1/pp2ppp1/8/8/1p4Bq/4P2p/PPPP1PPP/R1BQK1NR"], middle: 1, end: null },
  { p: ["4kb2/5QN1/1pb1pq2/8/P1p5/1R6/P1P1PPnP/4K3","rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","2b1kbn1/1P2ppp1/8/p3r3/P7/8/PPP4P/nN2KB1R","2b1kbn1/ppppppp1/8/3r3n/r7/N5q1/PPPPPP1P/R1B1KBNR","1n2k3/5r2/5Q2/3p4/8/3R2NP/P3n3/4K3","4k3/3p2pp/4P3/3p4/2q2rpP/3b4/4R3/3QK1N1"], middle: 0, end: 4 },
  { p: ["rnb1kbnr/pppppppp/8/8/8/8/PP1PPPPP/RNBQKBNR"], middle: null, end: null },
  { p: ["2bqk2r/1pp2p1p/5Bp1/b7/r1p2P2/p5p1/P2P1n1P/RN1QK1NR","4kb2/RppB4/2P5/1r1Q4/p4P1n/8/3P4/2b1K2R","rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r2qkb1r/p1ppppp1/2N1p3/6P1/1p6/n7/PPPPPP1P/R1BQKB1R","R1b1k3/1npP3p/8/8/2r5/8/1pP3p1/B1B1K1N1","rn2kbnr/ppppppp1/7P/1q6/8/6pP/P1PPP1P1/RNBQKBNR","4k2r/8/8/PB6/4P3/1R3p2/4PPP1/qN1QK3"], middle: 0, end: 6 },
  { p: ["r1bqkb1r/pppppp1p/8/8/PBR5/7P/PPPPP1Q1/RNB1K1N1","4kq1r/4p3/2p4p/1p1R4/8/1P6/1P1PP1p1/1NBQKB2","rnb1kBnr/pp3p2/6p1/3p1p2/6R1/R7/PPP1PP1P/1NB1K3","rnbqkbnr/p1pppppp/8/8/2P4P/8/1PP1PPPP/RNBQKBNR","rnb1kbnr/1p1p1pPp/3q2p1/1Q6/8/8/PPPPPP1P/R3K2R","rnbqkbnr/pppppppp/8/8/8/8/P1PPPPPP/1NBQKBNR","1nb1kbn1/pp1ppp1p/8/R5p1/4PB2/7r/P3PP1P/RN1QK1N1"], middle: 1, end: null },
  { p: ["r3k1nr/B1pp3p/1RB5/2b4p/8/3b4/P1PPN1PP/4K2R","1b2kbn1/3p2p1/2NpP3/8/5P2/3Q3n/3P4/4K1N1","rn2kb1r/ppppp1pp/8/3P4/7P/1q6/pP1PPP1P/1NBQKBNR","1n2k3/p1p2p1p/5P2/2N1r3/6p1/2bq2b1/1P4PP/r3KB2","r1b1kR1r/pp1ppp1p/2n1P3/1n3P2/3q3P/5R2/2Pb2Pp/1N1QKBN1","1nr1kbn1/pp4pp/8/P7/1q4pp/pP5N/PPP1P2P/2BQKB1R","3qk2r/7p/4B3/b2pR3/1p3Q2/4PB2/8/3nK3"], middle: 0, end: null },
  { p: ["r3k1n1/4p3/3rp1B1/6bP/R7/P3n3/PPPPP2P/R1B1K3","r3k1n1/2p2p1N/8/1RP4q/2p1P3/8/1PPPP2P/R1B1K1Nn","1n2kQ2/b1p1pp1p/5p2/r1q3P1/8/6pB/P2P4/RN2K3","rnbqkbnr/pppppppp/8/8/B7/8/PPPPPPPP/RN1QKBNR"], middle: 0, end: null },
  { p: ["rnbqk1nr/p1pppppp/8/8/N7/6b1/1PPPPPPP/R1BQKBNR","rnbqk1n1/pppbp1pp/8/1p2N3/6P1/1P1P2P1/1P1PP1P1/R1BQK1N1","rnbqkbnr/p1pppp1p/P7/5p2/8/8/PPP1PPPP/RNBQKBNR"], middle: null, end: null },
  { p: ["rnbqkbnr/p1pppppp/5p2/8/8/8/1PPPPPPP/R3KB1R","r1bqk1nr/1ppp1ppp/8/5P2/5B2/1P1p4/2PPP2b/3QKB1R","3qk1nr/pp1p1ppp/8/p5P1/b1b4r/R7/PPPP1P2/RNBQKB2","r1bqkb1n/ppppp2p/8/7P/3n4/7R/PPPPP2p/1NBQKBNR","1n2k2q/1p1p4/5b2/4rB2/p1p3b1/8/P3PP1p/1N2K2R"], middle: 0, end: null },
  { p: ["1n2kbnr/pppp1Pp1/4b1p1/8/6pP/2P1r3/P3P3/2B1K1NR","rnbqkb1r/pp1p1p1p/2p2Q2/8/8/8/P1PPPPPP/RNB1KBNR","r1b1kb1r/p1p3P1/p6p/1N6/1p2p1N1/4P2n/PP4P1/RB2K2R","1n2k2r/6p1/N2p3q/2p3P1/8/1P6/RPB1P1P1/2bQK2R","r1b1kbnr/ppp1ppp1/8/8/PBR1p2P/3p4/P3P1PP/1N2K1NR"], middle: 0, end: null },
  { p: ["2n1k3/2pp2pp/3P2BQ/b4rqP/2r5/4P2p/2P3P1/4K2R"], middle: 0, end: null },
  { p: ["rn1qkb2/1p1ppppN/P1p5/8/2P2p2/8/P1b1P1PP/1N1QK1RR","4k2B/1pn5/2P5/4p3/1P3bq1/p5R1/8/4K3","4k3/1p1p2p1/8/7P/8/6n1/PP1P2B1/3QKB1R","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","rnb1kb2/Pp1ppppp/R6p/1p4q1/1R4n1/8/1PPP1P2/2BQKBN1","3qk3/6p1/2Pp4/8/5p2/5P2/3rP1BP/4K3"], middle: 0, end: 1 },
  { p: ["2b1kbn1/prpp1ppp/8/8/3p1p2/1r6/PPPPPPPP/RNB1KBNR","4k3/p7/4P3/1p1P2rP/8/8/4P2P/3bK1r1","1n1qkr2/7b/8/4B1b1/5N2/p2P4/1PP1P3/3QK2R","4kb2/3p1pp1/2r3PQ/2P5/B7/nr6/1PP2p1P/B3K1NR","3qkb1r/2ppp1p1/8/2pb4/8/5P2/P6P/1NB1KB1R","r3k1n1/p7/2p2p2/1B6/1P6/2R5/1P5P/1N2K3","r1bqk1nr/pp1pp1pp/8/4P2p/2b5/7P/1P1PP1PP/RNBQKBN1"], middle: null, end: 1 },
  { p: ["rn2k2r/pp1p1pp1/8/1q1n4/2P5/p4N2/bP2PPPP/R1BQKBNR","r2qkbn1/2pppNpp/1p2P3/2B3p1/4B3/Q7/2P2P2/1N2K3","4kb2/5p2/2pPN3/8/3pp3/8/4P3/R2QK1q1","3qkb1r/ppp1p1Bp/6pb/8/5p2/7P/P1PPP1P1/R2QKBN1"], middle: 1, end: 2 },
  { p: ["2b1k3/1p1p2p1/5p2/8/3p3R/1p1nn3/4P2P/2BQKB2"], middle: 0, end: null },
  { p: ["2b1k3/3p4/7Q/2B1P3/4pR1q/2p3p1/P2P1P1P/1N2K1N1","rn1qk1nr/ppppp1bp/8/N5p1/3P4/5P2/PPP2P1P/RNBQKB1R","1n2kb2/pp4pr/1r2p2p/1Pb5/4P3/1N5P/2P1R3/q1BQKB1R"], middle: 0, end: null },
  { p: ["rn2k3/3ppp1p/2pn4/1RP2P2/1p1q3N/7b/P1P2p1P/R1B1KQ2","r1b1k2b/1p1p1p2/2r4R/pp6/6N1/4P3/PP1PPP1P/1NBQK2R","4k1nr/Bpp2p2/8/1N6/8/2Pn2P1/P3PpP1/4K1NR","rn1qkb2/1ppp2p1/5P1P/2B5/7p/8/P3PPP1/bN2K2R","2bqk1r1/1p2p2p/5pn1/5r2/2R2R2/4N3/PPQb1PB1/4K3","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r1N1k2r/1p4p1/4P1p1/8/3b4/4BP2/3PPPP1/Rq2K2R"], middle: 0, end: null },
  { p: ["rn1qkbn1/ppp1pp1N/2r5/5Q2/3p4/7p/P1PPPPPP/R1B1KBNR","Rn1qk3/5p2/3r4/5N2/5pP1/1p5p/N2P1Bb1/4KB2","N3k3/4p3/8/3PP3/8/R3bN2/1P2P3/4K3","rnbqkbnr/pppppppp/1P1B4/8/8/8/PPPPP1PP/RNBQK1NR"], middle: 1, end: 2 },
  { p: ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r1bqkb1r/1p3ppp/2n5/pB3n2/5p2/8/P1P1P1PP/RNBQK1NR","rn2k3/Rpp1ppp1/8/1b5p/5P2/8/1P2Pn2/1NB1KBNR"], middle: 2, end: null },
  { p: ["rnbqkbn1/1p1p1ppp/6p1/N7/3PP3/8/P1PPP1PP/R1BQKBNR","1n1qkb1r/2p1p3/1p6/6Pn/P6B/8/P2P2PP/R2QKBN1"], middle: 1, end: null },
  { p: ["r1bqk2r/3B4/8/5p2/Qp6/8/2PP1PP1/1NB1K1NR","4kbn1/p1p1p3/6r1/8/2b5/2R3Q1/P1PPP2P/1R2K3","rnbqkbnr/ppp3pp/B7/3P1P2/8/2N5/P2PPP1P/2BQK3","4k2r/P1p5/1nBp1b2/r7/1P2P3/P5R1/8/R3KBN1","r2qk1n1/p4bpp/PP6/Q2p3n/5r2/4P3/6P1/RNB1KBNR","2b1kbn1/1p1p2p1/8/5p2/2q3p1/8/2P1P3/R3KBN1","3qk3/3p2p1/7R/8/8/5Npr/PP1P1PP1/4K3"], middle: 0, end: 6 },
  { p: ["4kr2/2p2p2/8/6B1/3P1p2/1p1Bp3/2PPQ3/4K3","r1bqkbnr/ppppp1pp/4P3/3P3P/6P1/4R1p1/2PP3P/1NBQKBNR","2b1kb2/2p1pNP1/4r3/8/2pP4/p7/2P2prP/R1BQKBN1"], middle: null, end: 0 },
  { p: ["1n2kb1r/1pp1p3/3p1P2/r2R4/6p1/1R6/4P3/3QK3","r2qkbnr/p3pppp/p3P3/4B3/3p4/8/PPPPnPP1/1NBQK1bR","r2qk2r/p3ppbp/pP6/3R4/2p2N1P/7b/3PP1PP/R1B1KBN1","rnbqkbnr/ppp1ppp1/8/8/4P3/8/P1PPP2P/R1BQKBNR","2B1k3/2p2qp1/8/3P4/1Bn1P3/7p/1P1P2PP/1b2KQ1R","rnbqkbnr/1pppp1pp/5P2/8/8/8/PPPPPPP1/RNBQKBN1","1n1qkbnr/pppppppp/8/b7/5r2/6P1/PPP1PPPP/RNBQKBNR"], middle: 0, end: null },
  { p: ["4kb1r/3p2p1/P7/5R2/7r/n4q2/PPP3PP/RNBQK3","r1bqk2r/2p1ppp1/5N2/5P2/8/4ppR1/pPPPP1P1/4KB2","r3kbr1/2p1pp2/8/3P4/N7/8/1P1P2P1/R2QKBN1","4k1B1/4b3/1p4B1/3Q4/3r1r2/1pn5/6P1/4K3","r3k2B/5q2/8/P7/8/p7/5p2/4K3","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","4kbn1/p2pp1Pp/2Q5/7p/2r5/3P1P2/B5q1/4K2R"], middle: 0, end: 4 },
  { p: ["r1b1k1nr/p4ppp/1B6/1p5P/8/8/PPP1PpP1/RN2K1NR","1n2k3/8/1p1n4/r7/2N5/3R3p/P4PPP/RN1QKB2","1n1qk1nr/1b3p1p/p5R1/2N1p3/B7/N1b2P2/2P1P1PP/4K3","rnbqkbnr/pppppppp/8/8/8/8/PPPPP1PP/RNBQKBNR"], middle: 0, end: null },
  { p: ["1nb1k3/p1pp2p1/1r1nP3/7q/7p/3R4/PPPPPPPp/2B1KBNR","4k2r/2pp3p/8/1Bq2R2/2r1p2b/2RP1P2/PP1PPp2/4K3","r1b1kb1r/p1p2p1p/n7/1p3R2/N6P/8/PP2P1PP/q1BQK1N1","rnbqk2r/6p1/6P1/2p5/1nP5/8/1PpPP2P/R1B1K1NR","r2qk3/p1P5/6n1/2p5/3r4/8/P2P4/R3K3","r2qk1n1/p1pppp2/p3p3/8/4P3/8/PPPP1PPP/RNBQKB2"], middle: 0, end: 4 },
  { p: ["1n1qk3/pp3pp1/8/8/8/8/PP1P1Pp1/2B1KB1R"], middle: null, end: 0 },
  { p: ["rn2kbnr/p1ppp1pp/8/8/3P3B/3pP1P1/1P2PPP1/RNB1K1NR"], middle: null, end: null },
  { p: ["3Rk3/2p1pP2/q7/2P4p/2p5/1p6/P1PPP1PP/1N1QK1NR","r2qk3/1pp1p1p1/8/8/pp6/Pp6/P1PPPP2/RN2KB2","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r1bqkbn1/p6p/8/2R1n3/N5p1/2P5/3PPP2/3QKBN1","r1b1kbnr/pppp1ppp/8/8/8/3q4/PPPPPPPP/RN1QKBNR"], middle: null, end: 0 },
  { p: ["4k3/2p5/1P1N4/8/Q3p3/8/6R1/R3KB2","rn1qkbnr/pppppppp/8/8/5P2/8/P1PPP1PP/RNBQKBNR","2bqkb2/p2p2pp/4p3/8/3n1Q2/4B3/3P1PPP/RN2KRN1","1n2k3/2pP1ppp/8/8/3P1p2/1P6/1P3P1p/R3KBN1","r2qkb1n/6p1/2n5/B7/3B4/7p/5PP1/4K3"], middle: null, end: 0 },
  { p: ["rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r3kbnr/1pp1p3/PpN3p1/4Pp2/1P6/1q6/1P1P2P1/R3KB2","rnb1kb2/pp1p2pp/8/1P5p/5P1P/4p2R/2qP2P1/1N1QKBN1","rnbqkb2/ppp1pppp/1N2Q2r/8/2Pn4/8/P1PPPPPP/R3KBNR","rnb1k2r/pp1ppp1p/1p2b3/5P2/8/8/PP1PPPPP/RNBQKBNR","2b1k1nr/1p1N2pp/8/1bp5/1B2P1P1/1pp5/p3PRP1/4K3","4k1n1/p3b3/8/2b5/P3p2N/8/2PP4/4K3"], middle: 1, end: 6 },
  { p: ["rnbqkbnr/pppp1p1p/5P1Q/7p/8/3p4/1PP2PP1/RNB1K2R"], middle: null, end: null },
  { p: ["rn1qk2r/ppp1ppp1/B5P1/8/2n2b1Q/8/1PRPPPPP/4K2R","nnb1kb2/2ppp2p/2B5/5p2/1P6/1r5r/PqP2P2/3QK1N1","rn2k1nr/1Ppp4/8/8/6P1/8/1PPpPPP1/qNB1KB1R","rn1qkbnr/p2p1pp1/5p2/8/7b/1P6/PPP1P1P1/2BQKB1R"], middle: 0, end: null },
  { p: ["4k3/p1P5/2r1p3/p5n1/Q3p1r1/p1P4q/1P1P1b2/4K2R","rn2k3/1pq2p1b/B6B/8/8/3pp3/1P3PP1/4K3","rn1qkbnr/p1Npppp1/8/8/pP6/8/PPPPP2P/R1BQKBNR","rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR","r1bqk3/1p1ppp1p/4b3/8/n5rP/6pp/PP1PPPP1/RNBQKB1R","r2qk2r/3p1pQN/5P2/4PP2/2nb4/8/3P2P1/2B1K1NR","rnbqkbnr/ppp1pppp/8/1N6/4p3/8/PPPP1PPP/2BQKBNR"], middle: 0, end: 1 },
  { p: ["r3k3/p1p3pp/6p1/2P1n2p/7b/8/1PPPPP2/4K1NR","2bqk1nr/ppp2ppp/7r/4b3/8/3p4/PP2PPPP/RNBQKBNR","2bqk3/pp1p4/3n4/1pr5/6Q1/8/1P1PPP2/RNB1KB1R","2b1k3/p4prp/2n5/2Q5/8/1P6/P2P2PB/1N2K3","1n2kb2/2P1p2p/3p4/7P/6B1/5R2/P1PqP2P/2QrK1N1"], middle: null, end: 0 },
  { p: ["rnbqkb2/p5pp/2p4P/3r4/8/1p6/PP2PR1P/1NB1KBN1"], middle: null, end: null },
  { p: ["rnbqkbn1/ppp2ppp/4p3/p6P/8/r7/PPP2PP1/RNBQKBNR","rn2kbn1/2p1pppp/8/8/5r2/4q2p/1PP1PPPP/R1N1K1N1","1b1qkb2/2pp1P1p/8/B1r5/p3P3/8/P1PP4/1N2K2n"], middle: 1, end: null },
  { p: ["4kb2/1p3p2/8/6p1/1P6/8/3PPPPq/1N2K3","1n1qkb2/1ppppp2/4N3/2P2r2/8/7p/1PP1P1PP/1NBQK3"], middle: null, end: 0 },
  { p: ["1nb1k3/3n2pp/6P1/r7/4P3/1Qp5/1Pp1PP2/2B1K2R","rn1qk1n1/pp1ppppp/8/8/8/4r2b/1PPPP2P/1NBQKBNR","1n2kbnr/ppp3pp/8/8/8/3b4/2PPPPPP/1NBQK1NR","3qk2r/2p2pp1/3P2p1/5p2/8/1p6/1PPP2P1/1N2K1N1","2bqkQ2/1Rnp1p2/8/5P2/2PP3P/p5N1/2P2P2/4KB2","r1b1k3/pp2p3/1P6/BP1P4/3N4/8/P2P4/4KB1R"], middle: 0, end: 3 },
  { p: ["rnbqkb1r/pppppppp/1N6/8/8/3n4/PPPPPPPP/R1BQKBNR","rnbqkb1r/pppppppp/7B/4n3/8/8/PPPPP2P/R2QK1NR","3qk1nr/p1Q1ppp1/7P/6NP/8/p1p5/1PPP1PpP/R3KBNR","3qk3/p1Pppb2/7p/1nP5/3p1Q1p/3P3B/2P5/1N2K3","1nb1kbn1/pp2pp2/8/P6p/8/8/3PPPPP/RQB1K1N1","rn1qk1n1/pp3Pp1/8/2r5/5p2/P7/PP1P1RP1/1NBQK1NR"], middle: 2, end: 3 },
  { p: ["r1bqk1nr/ppppppp1/3R3P/4p3/8/8/PPP1P1P1/1NBQKBNR","rnb1k1nr/4ppp1/8/8/8/7B/PP1PP1PP/4K1N1","rnbqkbnr/pppppppp/4B3/8/8/8/PPPPPPPP/RN1QKBNR","r2Bk2r/ppp1p2p/8/n7/6p1/b4PnN/1P1P1P1P/3QK1N1","2bqkbn1/ppp1ppP1/pP2Q3/8/2rn4/8/P2P1PpP/RNB1K1NR","1nb1kbnr/pppppppp/5P2/8/8/3P4/2PPPP1P/RN1QKBNR"], middle: 1, end: null },
  { p: ["r1bqkbnr/ppppp2p/B7/5R2/8/P2p4/1PPP1PP1/2BQK2R","rn2k1B1/p1pp1Bp1/5q1N/8/7p/P5P1/5PPP/RN1QK2R","r2qk3/ppp1p1pp/1n1P3b/5P2/2rb4/P7/1PP1P1PP/1NBQKBNR","rnbqkbnr/ppppp1pp/8/8/8/5p2/PPPPPPPP/RNBQKBNR","1nbqkbnr/ppp1pppp/8/8/8/8/PPPPPPPP/1NBQKBNR"], middle: 1, end: null },
  { p: ["rn1qk3/pp2p1p1/4B2b/8/2P5/Qrn4N/PPPP1P2/4K3","2bqk3/1pp1pBB1/N7/6p1/4R2N/4p3/1P4P1/4K3","2bqkbn1/ppP2ppp/7P/4n1Pr/3B4/3r4/PP1PP3/1N1QKB2","4k1nr/1b2pN2/rB6/3p4/p3Pp2/4n3/P1P5/R1q1K3","r3k2r/6pp/q4B2/R1p5/8/2p5/PP2PPPP/1NB1K1NR","Bnb1kbrr/ppp2p2/8/6p1/n4pN1/4R2p/PPP1PP2/1N2K2R","1n1qkbn1/p2ppppp/8/5P2/4R1N1/8/PPPPPPP1/2BQKB1R"], middle: 0, end: null },
];

test(`differential: ${POSITION_CASES.length} random positions agree with the reference on every measure`, () => {
  const mixedValues = new Set<number>();
  for (const c of POSITION_CASES) {
    const fen = fenOf(c.p);
    assert.equal(majorsAndMinors(fen), c.mm, `majorsAndMinors ${c.p}`);
    assert.equal(backrankSparse(fen), c.sparse, `backrankSparse ${c.p}`);
    assert.equal(mixedness(fen), c.mixed, `mixedness ${c.p}`);
    assert.equal(isMiddlegamePosition(fen), c.mid, `isMiddlegamePosition ${c.p}`);
    assert.equal(isEndgamePosition(fen), c.end, `isEndgamePosition ${c.p}`);
    mixedValues.add(c.mixed > 150 ? 1 : 0);
  }
  // The sample must exercise both sides of every line, or the check is hollow.
  assert.ok(POSITION_CASES.some((c) => c.mid) && POSITION_CASES.some((c) => !c.mid));
  assert.ok(POSITION_CASES.some((c) => c.end) && POSITION_CASES.some((c) => !c.end));
  assert.ok(POSITION_CASES.some((c) => c.sparse) && POSITION_CASES.some((c) => !c.sparse));
  assert.equal(mixedValues.size, 2, "both mixedness > 150 and <= 150 occur");
  assert.ok(
    POSITION_CASES.some((c) => c.mixed > 150 && !c.sparse && c.mm > 10),
    "some position is a middlegame by mixedness alone"
  );
});

test(`differential: ${GAME_CASES.length} random games divide the way the reference divides them`, () => {
  for (const g of GAME_CASES) {
    const division = divideGame(g.p.map(fenOf));
    assert.deepEqual(division, { middle: g.middle, end: g.end, positions: g.p.length }, g.p.join(" | "));
  }
  assert.ok(GAME_CASES.some((g) => g.middle !== null && g.end !== null));
  assert.ok(GAME_CASES.some((g) => g.middle === null && g.end !== null), "the middle == end case occurs");
  assert.ok(GAME_CASES.some((g) => g.middle !== null && g.end === null));
});
