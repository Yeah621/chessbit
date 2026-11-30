/**
 * Lichess parity: the numbers and verdicts this app takes from Lichess, pinned
 * against an independent reference.
 *
 * The expected numbers below (win chances, per-move accuracy, whole-game
 * accuracy) came from a separate Python implementation written from lila's and
 * scalachess's source, not from this app's TypeScript — so a slip in the port
 * (a wrong sign, a dropped "+1", a mis-built window) shows up as a number that
 * disagrees. What no test here can tell is whether Lichess itself changed after
 * that source was read; the constants live in win-percent.ts and
 * lichess-judgement.ts if it did.
 *
 * The second half checks how the verdicts reach a move's label (classify-move.ts)
 * and how a deeper search of one position reaches both moves around it
 * (harmonizeSharedEvaluations).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { harmonizeSharedEvaluations } from "@/lib/analysis/analyze-game";
import { classifyMove, type ClassifyDeps, type ClassifyMoveResult } from "@/lib/analysis/classify-move";
import {
  JUDGEMENT_WIN_PERCENT,
  WINNING_CHANCE_JUDGEMENTS,
  lichessJudgement,
  povScoreOf,
  type LichessJudgement,
  type PovScore,
} from "@/lib/analysis/lichess-judgement";
import {
  CP_CEILING,
  INITIAL_CP,
  INITIAL_WHITE_WIN_PERCENT,
  HARMONIC_FLOOR,
  accuracyForGame,
  combineAccuracies,
  gameAccuracy,
  harmonicMean,
  isStandardStartFen,
  lineDisplayWinPercent,
  lineWhiteWinPercent,
  moveAccuracyFromLoss,
  powerMean,
  winPercent,
  winPercentFor,
  winningChances,
  type AccuracyMoveInput,
} from "@/lib/analysis/win-percent";
import type { AnalyzedMove, EngineEvaluation, EngineLine, MoveListEntry } from "@/types/chess";

const NO_BOOK: ClassifyDeps = { isBookMove: () => false };

function near(actual: number, expected: number, what: string, tolerance = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${what}: expected ${expected}, got ${actual} (off by ${Math.abs(actual - expected)})`
  );
}

function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item at index ${index}`);
  return item;
}

/** An independent restatement of the Lichess curve, for the boundary searches below. */
function chancesOf(cp: number): number {
  const capped = Math.max(-1000, Math.min(1000, cp));
  return 2 / (1 + Math.exp(-0.00368208 * capped)) - 1;
}

/** Centipawns that give `percent` win% (rounded to the nearest centipawn). */
function cpForPercent(percent: number): number {
  const chances = (percent - 50) / 50;
  return Math.round(Math.log((1 + chances) / (1 - chances)) / 0.00368208);
}

const cp = (value: number): PovScore => ({ cp: value, mate: null });
const mate = (value: number): PovScore => ({ cp: null, mate: value });

function engineLine(over: Partial<EngineLine> = {}): EngineLine {
  return { multipv: 1, cp: 0, mate: null, depth: 14, pv: [], bestMoveUci: null, ...over };
}

// ---------------------------------------------------------------------------
// Win chances, win%, the ceiling and the mate mapping
// ---------------------------------------------------------------------------

// [centipawns, winning chances (-1..+1), win%] from the reference implementation.
const WIN_GOLDEN: ReadonlyArray<readonly [cp: number, chances: number, winPercent: number]> = [
  [0, 0.0, 50.0],
  [15, 0.027608582058630926, 51.380429102931544],
  [50, 0.09179287520599799, 54.5896437602999],
  [100, 0.1820517943832256, 59.10258971916128],
  [200, 0.35242327497010795, 67.6211637485054],
  [300, 0.5022510018766968, 75.11255009383484],
  [500, 0.7261433199363656, 86.30716599681827],
  [700, 0.85879303511488, 92.939651755744],
  [999, 0.9507181938997962, 97.53590969498981],
  [1000, 0.9508948726828645, 97.54474363414323],
  [1001, 0.9508948726828645, 97.54474363414323],
  [5000, 0.9508948726828645, 97.54474363414323],
  [-15, -0.027608582058630926, 48.619570897068456],
  [-100, -0.18205179438322583, 40.89741028083871],
  [-300, -0.5022510018766968, 24.88744990616516],
  [-1000, -0.9508948726828644, 2.4552563658567763],
  [-5000, -0.9508948726828644, 2.4552563658567763],
];

test("winningChances and winPercent match the Lichess curve, capped at +-1000cp", () => {
  for (const [centipawns, chances, percent] of WIN_GOLDEN) {
    near(winningChances(centipawns), chances, `winningChances(${centipawns})`);
    near(winPercent(centipawns, null), percent, `winPercent(${centipawns})`);
  }
  // The curve is symmetric: the same lead for the other side is the mirror image.
  for (const centipawns of [10, 120, 450, 900]) {
    near(winPercent(-centipawns, null), 100 - winPercent(centipawns, null), `symmetry at ${centipawns}`, 1e-12);
  }
  assert.equal(CP_CEILING, 1000);
});

test("a mate counts as exactly the ceiling — mate in 1 and mate in 40 are the same — with the mate's sign", () => {
  const up = winPercent(1000, null);
  const down = winPercent(-1000, null);
  near(up, 97.54474363414323, "mate for White");
  near(down, 2.4552563658567763, "mate against White");
  for (const moves of [1, 2, 7, 40]) {
    assert.equal(winPercent(null, moves), up, `mate in ${moves}`);
    assert.equal(winPercent(null, -moves), down, `mated in ${moves}`);
  }
  assert.equal(winPercent(123, 3), up, "the mate decides, not the centipawns riding along");
  assert.equal(winPercent(null, null), 50, "no score at all is not a win or a loss");
});

test("the standard starting position is worth +15cp, as in Lichess", () => {
  assert.equal(INITIAL_CP, 15);
  near(INITIAL_WHITE_WIN_PERCENT, 51.380429102931544, "INITIAL_WHITE_WIN_PERCENT");
});

test("winPercentFor flips a White win% to the mover's own", () => {
  assert.equal(winPercentFor("w", 62.5), 62.5);
  assert.equal(winPercentFor("b", 62.5), 37.5);
});

// ---------------------------------------------------------------------------
// Per-move accuracy
// ---------------------------------------------------------------------------

// [win% the move gave up, accuracy] from the reference implementation.
const ACCURACY_GOLDEN: ReadonlyArray<readonly [lost: number, accuracy: number]> = [
  [0, 100.0],
  [0.1, 100.0],
  [0.5, 98.7780048493899],
  [1, 96.60397651008962],
  [2, 92.39537613024598],
  [3, 88.36610303134249],
  [5, 80.81529992041436],
  [7.5, 72.25615010157537],
  [10, 64.57982845372067],
  [15, 51.52082682528332],
  [20, 41.016818741417126],
  [25, 32.567919739393716],
  [33.3, 22.032451791897802],
  [50, 9.527819142930593],
  [75, 1.77053450400363],
  [88, 0.0685679641492074],
  [88.5, 0.020422658473179922],
  [89, 0.0],
  [95.1, 0.0],
  [100, 0.0],
];

test("moveAccuracyFromLoss follows lila's formula, +1 bonus and the 0..100 clamp included", () => {
  for (const [lost, accuracy] of ACCURACY_GOLDEN) {
    near(moveAccuracyFromLoss(lost), accuracy, `accuracy after losing ${lost} win%`);
  }
  assert.equal(moveAccuracyFromLoss(-5), 100, "a move that gains ground is a perfect move");
  assert.equal(moveAccuracyFromLoss(0), 100);
  assert.equal(moveAccuracyFromLoss(95), 0, "losing nearly everything bottoms out at 0, never below");
});

// ---------------------------------------------------------------------------
// Lichess's verdict: Inaccuracy / Mistake / Blunder
// ---------------------------------------------------------------------------

test("the three thresholds are Lichess's winning-chance drops 0.1 / 0.2 / 0.3, i.e. 5 / 10 / 15 win%", () => {
  assert.deepEqual(WINNING_CHANCE_JUDGEMENTS, [
    [0.3, "blunder"],
    [0.2, "mistake"],
    [0.1, "inaccuracy"],
  ]);
  assert.deepEqual({ ...JUDGEMENT_WIN_PERCENT }, { inaccuracy: 5, mistake: 10, blunder: 15 });
});

test("centipawn verdicts flip exactly at the threshold — found by scanning whole centipawns", () => {
  const steps: Array<[threshold: number, hit: LichessJudgement, justBelow: LichessJudgement | null]> = [
    [0.1, "inaccuracy", null],
    [0.2, "mistake", "inaccuracy"],
    [0.3, "blunder", "mistake"],
  ];
  for (const before of [0, 150, 400, 650, -250, -500]) {
    for (const [threshold, hit, justBelow] of steps) {
      // The first (whole) centipawn score, going down from `before`, that drops the chances by the threshold.
      let crossing: number | null = null;
      for (let after = before; after >= -1000; after--) {
        if (chancesOf(before) - chancesOf(after) >= threshold) {
          crossing = after;
          break;
        }
      }
      if (crossing === null) {
        // Not reachable from here (the ceiling stops the fall): nothing may be flagged that severely.
        assert.notEqual(lichessJudgement(cp(before), cp(-1000)), hit, `from ${before}cp a ${hit} is out of reach`);
        continue;
      }
      assert.equal(lichessJudgement(cp(before), cp(crossing)), hit, `${before}cp -> ${crossing}cp`);
      assert.equal(lichessJudgement(cp(before), cp(crossing + 1)), justBelow, `${before}cp -> ${crossing + 1}cp`);
    }
  }
});

test("the verdict on the winning-chances scale agrees with 5 / 10 / 15 points of win%", () => {
  let compared = 0;
  for (let before = -600; before <= 600; before += 25) {
    for (let after = before - 900; after <= before + 40; after += 7) {
      const lost = winPercent(before, null) - winPercent(after, null);
      if ([5, 10, 15].some((edge) => Math.abs(lost - edge) < 1e-9)) continue; // a knife-edge, not a disagreement
      const expected: LichessJudgement | null = lost >= 15 ? "blunder" : lost >= 10 ? "mistake" : lost >= 5 ? "inaccuracy" : null;
      assert.equal(lichessJudgement(cp(before), cp(after)), expected, `${before}cp -> ${after}cp loses ${lost.toFixed(3)}`);
      compared++;
    }
  }
  assert.ok(compared > 2000, "the sweep covered a real range of positions");
});

test("a move that gains ground is never flagged, whatever the scale", () => {
  assert.equal(lichessJudgement(cp(-300), cp(200)), null);
  assert.equal(lichessJudgement(cp(0), cp(0)), null);
});

// lila's MateAdvice, as a table: [description, before, after, verdict], scores from the mover's side.
const MATE_CASES: Array<[string, PovScore, PovScore, LichessJudgement | null]> = [
  // A mate against the mover appears (MateCreated): judged by how the mover stood before, capped at +-1000cp.
  ["allowing mate from an equal position", cp(0), mate(-3), "blunder"],
  ["allowing mate while a pawn up", cp(300), mate(-1), "blunder"],
  ["allowing mate from -700cp", cp(-700), mate(-2), "blunder"],
  ["allowing mate from -701cp", cp(-701), mate(-2), "mistake"],
  ["allowing mate from -999cp", cp(-999), mate(-2), "mistake"],
  ["allowing mate from -1000cp, already hopeless", cp(-1000), mate(-2), "inaccuracy"],
  ["allowing mate from far below the cap", cp(-4000), mate(-2), "inaccuracy"],
  // A forced mate for the mover is let go (MateLost): judged by where the mover stands now.
  ["throwing away a mate for +1000cp", mate(3), cp(1000), "inaccuracy"],
  ["throwing away a mate for +4000cp (capped)", mate(3), cp(4000), "inaccuracy"],
  ["throwing away a mate for +999cp", mate(3), cp(999), "mistake"],
  ["throwing away a mate for +701cp", mate(3), cp(701), "mistake"],
  ["throwing away a mate for +700cp", mate(3), cp(700), "blunder"],
  ["throwing away a mate for equality", mate(1), cp(0), "blunder"],
  ["throwing away a mate for a worse position", mate(5), cp(-200), "blunder"],
  ["throwing away a mate and getting mated instead", mate(2), mate(-4), "blunder"],
  // Not flagged.
  ["a longer mate for the mover (MateDelayed)", mate(2), mate(7), null],
  ["a shorter mate for the mover", mate(5), mate(2), null],
  ["being mated either way", mate(-4), mate(-2), null],
  ["being mated, and it takes longer", mate(-2), mate(-9), null],
  ["escaping a mate", mate(-4), cp(-300), null],
  ["finding a mate", cp(300), mate(2), null],
  ["no change", cp(50), cp(50), null],
];

test("lila's MateAdvice: created / lost / delayed mates, with the 999 and 700 centipawn lines", () => {
  for (const [what, before, after, expected] of MATE_CASES) {
    assert.equal(lichessJudgement(before, after), expected, what);
  }
});

test("povScoreOf reads a White's-perspective line from either side of the board", () => {
  assert.deepEqual(povScoreOf(engineLine({ cp: 120 }), "w"), cp(120));
  assert.deepEqual(povScoreOf(engineLine({ cp: 120 }), "b"), cp(-120));
  assert.deepEqual(povScoreOf(engineLine({ cp: null, mate: 3 }), "w"), mate(3));
  assert.deepEqual(povScoreOf(engineLine({ cp: null, mate: 3 }), "b"), mate(-3));
  assert.deepEqual(povScoreOf(engineLine({ cp: null, mate: -3 }), "b"), mate(3));
  // deepEqual is strict about -0, so this also proves Black's zero stays +0.
  assert.deepEqual(povScoreOf(engineLine({ cp: 0 }), "b"), cp(0));
  assert.deepEqual(povScoreOf(engineLine({ cp: 0 }), "w"), cp(0));
});

test("povScoreOf reads a finished game from its terminal field, not from the unsigned mate 0", () => {
  const whiteMated = engineLine({ cp: null, mate: 0, terminal: { kind: "checkmate", winner: "b" } });
  assert.deepEqual(povScoreOf(whiteMated, "b"), mate(1), "Black delivered it");
  assert.deepEqual(povScoreOf(whiteMated, "w"), mate(-1), "White was mated");
  const stalemate = engineLine({ cp: 0, mate: null, terminal: { kind: "stalemate" } });
  assert.deepEqual(povScoreOf(stalemate, "w"), cp(0));
  assert.deepEqual(povScoreOf(stalemate, "b"), cp(0));
});

// ---------------------------------------------------------------------------
// What the eval bar and the accuracy maths read from one engine line
// ---------------------------------------------------------------------------

test("the eval bar fills completely for a mate; the accuracy maths keeps Lichess's ceiling", () => {
  const mateIn3 = engineLine({ cp: null, mate: 3 });
  const matedIn3 = engineLine({ cp: null, mate: -3 });
  assert.equal(lineDisplayWinPercent(mateIn3), 100);
  assert.equal(lineDisplayWinPercent(matedIn3), 0);
  near(lineWhiteWinPercent(mateIn3), 97.54474363414323, "accuracy maths, mate for White");
  near(lineWhiteWinPercent(matedIn3), 2.4552563658567763, "accuracy maths, mate against White");

  const plain = engineLine({ cp: 100 });
  assert.equal(lineDisplayWinPercent(plain), lineWhiteWinPercent(plain));
  near(lineWhiteWinPercent(plain), 59.10258971916128, "plain +100cp");
});

test("a finished game is a decided result on both readings: checkmate 100/0, stalemate 50", () => {
  const whiteWon = engineLine({ cp: null, mate: 0, terminal: { kind: "checkmate", winner: "w" } });
  const blackWon = engineLine({ cp: null, mate: 0, terminal: { kind: "checkmate", winner: "b" } });
  const drawn = engineLine({ cp: 0, mate: null, terminal: { kind: "stalemate" } });
  for (const read of [lineWhiteWinPercent, lineDisplayWinPercent]) {
    assert.equal(read(whiteWon), 100);
    assert.equal(read(blackWon), 0);
    assert.equal(read(drawn), 50);
  }
});

// ---------------------------------------------------------------------------
// Whole-game accuracy
// ---------------------------------------------------------------------------

interface GameCase {
  name: string;
  startColor: "w" | "b";
  standardStart: boolean;
  /** White's-perspective centipawns of every position, the start included. */
  cps: number[];
  white: number;
  black: number;
}

// Seeded games (a few with blunders and one with a mate) scored by the reference implementation.
const GAME_CASES: GameCase[] = [
  {
    name: "one move",
    startColor: "w",
    standardStart: true,
    cps: [15, 60],
    white: 100.0,
    black: 100.0,
  },
  {
    name: "two moves",
    startColor: "w",
    standardStart: true,
    cps: [15, -423, -446],
    white: 21.32626187950181,
    black: 100.0,
  },
  {
    name: "three moves",
    startColor: "w",
    standardStart: true,
    cps: [15, 18, 61, 467],
    white: 100.0,
    black: 84.7528456399289,
  },
  {
    name: "twelve moves",
    startColor: "w",
    standardStart: true,
    cps: [15, 16, 32, 64, 78, 80, 56, 63, 77, 107, 52, 34, 79],
    white: 98.9681093853632,
    black: 94.54485070268296,
  },
  {
    name: "twenty-five moves",
    startColor: "w",
    standardStart: true,
    cps: [15, -26, -66, 334, 256, 269, 259, -352, -364, -313, -342, -311, -638, -625, -712, -721, -700, -662, -579, -584, -580, -582, -551, -133, -164, -180],
    white: 65.4345010419412,
    black: 98.93341769053094,
  },
  {
    name: "sixty moves",
    startColor: "w",
    standardStart: true,
    cps: [15, 32, -30, 21, 21, -20, 22, 18, -17, -2, 39, 56, 6, 58, 92, 111, 123, 167, 153, 102, 164, 131, 89, 121, 126, 114, 106, 144, 178, 160, 161, 160, 618, 588, 618, 596, 597, 628, 649, 593, 551, 541, 550, 583, 507, 454, 63, 35, 18, 42, 31, 10, -7, 14, 40, 18, 63, 30, 63, 2, 6],
    white: 95.53158078902882,
    black: 90.29996598803542,
  },
  {
    name: "ninety-five moves (window capped at 8)",
    startColor: "w",
    standardStart: true,
    cps: [15, 7, 24, -196, -203, -225, -591, -422, -455, -389, -370, -348, -328, -371, -395, -384, -380, -407, -394, -413, -354, -392, -411, -434, -339, -339, -830, -847, -820, -806, -800, -748, -726, -741, -775, -822, -754, -778, -778, -840, -794, -817, -801, -853, -870, -888, -871, -873, -877, -880, -861, -868, -852, -884, -931, -881, -896, -927, -903, -866, -869, -833, -806, -816, -824, -881, -946, -916, -890, -897, -879, -932, -925, -894, -903, -902, -931, -908, -942, -935, -892, -938, -978, -976, -941, -997, -995, -1017, -1014, -994, -1046, -1032, -1025, -1126, -879, -871],
    white: 94.27316807554578,
    black: 98.30907075273335,
  },
  {
    name: "forty moves from a custom start",
    startColor: "w",
    standardStart: false,
    cps: [70, 83, 171, 193, 206, 182, 152, 175, 236, 263, 266, 254, 265, 309, 327, 299, 344, 381, -295, -300, -318, -350, -369, -387, -378, -390, -360, -381, -402, -437, -490, -520, -528, -527, -519, -529, -563, -958, -986, -977, -1009],
    white: 95.78803200330134,
    black: 95.80164110158162,
  },
  {
    name: "twenty moves, Black to move first",
    startColor: "b",
    standardStart: false,
    cps: [-60, -92, -85, -44, -43, 235, 219, 166, 182, 213, 239, 244, 210, 197, 247, 270, 284, 292, 271, 303, 578],
    white: 98.2469360543798,
    black: 71.02627005744587,
  },
  {
    name: "a mate allowed from +10 pawns (a zero-accuracy move)",
    startColor: "w",
    standardStart: true,
    cps: [15, 20, 1000, -1000, -900, -800, -700, -650, -600, -300, 0, 40],
    white: 27.029965841320035,
    black: 31.30975589421059,
  },
];

const STANDARD_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_FIRST_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1";
const CUSTOM_START_FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";

function startFenOf(game: GameCase): string {
  if (game.standardStart) return STANDARD_START_FEN;
  return game.startColor === "w" ? CUSTOM_START_FEN : BLACK_FIRST_FEN;
}

/** The per-move inputs the app derives from a list of White's-perspective position scores. */
function movesFromCps(cps: readonly number[], startColor: "w" | "b"): AccuracyMoveInput[] {
  const white = cps.map((centipawns) => winPercent(centipawns, null));
  const moves: AccuracyMoveInput[] = [];
  for (let i = 0; i + 1 < white.length; i++) {
    const color: "w" | "b" = (i % 2 === 0) === (startColor === "w") ? "w" : "b";
    const before = at(white, i);
    const after = at(white, i + 1);
    moves.push({
      color,
      winPercentBefore: color === "w" ? before : 100 - before,
      winPercentAfter: color === "w" ? after : 100 - after,
    });
  }
  return moves;
}

test("whole-game accuracy matches the independent reference, game after game", () => {
  assert.ok(GAME_CASES.length >= 9);
  for (const game of GAME_CASES) {
    const got = accuracyForGame(startFenOf(game), movesFromCps(game.cps, game.startColor));
    near(got.white, game.white, `${game.name}: White`);
    near(got.black, game.black, `${game.name}: Black`);
  }
});

test("the standard starting position is scored at +15cp whatever the engine says about it", () => {
  const game = GAME_CASES.find((g) => g.name === "twelve moves");
  assert.ok(game, "case present");
  const moves = movesFromCps(game.cps, game.startColor);
  const expected = accuracyForGame(STANDARD_START_FEN, moves);

  // The engine thought the start was +90cp: Lichess ignores that, so must we...
  const opinionated = moves.map((m, i) => (i === 0 ? { ...m, winPercentBefore: winPercent(90, null) } : m));
  assert.deepEqual(accuracyForGame(STANDARD_START_FEN, opinionated), expected);

  // ...but from any other start there is no such convention: the engine's own number is used.
  const elsewhere = accuracyForGame(CUSTOM_START_FEN, opinionated);
  assert.notEqual(elsewhere.white, expected.white);
});

test("every position is evaluated once: a move's own 'before' is ignored, the previous 'after' is used", () => {
  for (const game of GAME_CASES) {
    const moves = movesFromCps(game.cps, game.startColor);
    const scrambled = moves.map((m, i) => (i === 0 ? m : { ...m, winPercentBefore: (i * 37) % 100 }));
    const expected = accuracyForGame(startFenOf(game), moves);
    const got = accuracyForGame(startFenOf(game), scrambled);
    near(got.white, expected.white, `${game.name}: White`, 1e-12);
    near(got.black, expected.black, `${game.name}: Black`, 1e-12);
  }
});

test("accuracy edge cases: no moves, one side without moves, all-equal and all-decisive games", () => {
  assert.deepEqual(gameAccuracy([]), { white: 100, black: 100 });

  const oneMove = accuracyForGame(STANDARD_START_FEN, movesFromCps([15, 40], "w"));
  assert.equal(oneMove.black, 100, "a side that never moved has nothing to be inaccurate about");

  const flat = accuracyForGame(STANDARD_START_FEN, movesFromCps(Array(21).fill(15), "w"));
  near(flat.white, 100, "flat game, White");
  near(flat.black, 100, "flat game, Black");

  // Every move hands the whole game back and forth: all accuracies are 0. The weighted half is 0 and the
  // (floored) harmonic half is 1, so each side ends on (0 + 1) / 2 — a number, not NaN, not 0/0.
  const swinging = accuracyForGame(
    CUSTOM_START_FEN,
    movesFromCps(Array.from({ length: 31 }, (_, i) => (i % 2 === 0 ? 1000 : -1000)), "w")
  );
  near(swinging.white, 0.5, "all-zero game, White");
  near(swinging.black, 0.5, "all-zero game, Black");
});

test("powerMean: arithmetic, harmonic and geometric; a zero takes the harmonic and geometric means to exactly 0", () => {
  near(powerMean([2, 4, 8], 1), 14 / 3, "arithmetic mean");
  near(powerMean([1, 4, 4], -1), 2, "harmonic mean");
  near(powerMean([2, 4, 8], 0), 4, "geometric mean");
  assert.equal(powerMean([100, 0, 100], -1), 0, "the plain mathematical harmonic mean: a zero gives exactly 0");
  assert.equal(powerMean([100, 0, 100], 0), 0);
  near(powerMean([100, 0, 100], 1), 200 / 3, "the arithmetic mean simply averages it in");
  assert.equal(powerMean([], -1), 0);
});

test("harmonicMean floors each value at 1 (Lichess's scalalib behaviour) instead of letting one zero annihilate it", () => {
  assert.equal(HARMONIC_FLOOR, 1);
  near(harmonicMean([1, 4, 4]), 2, "values at or above the floor are untouched");
  near(harmonicMean([100, 0, 100]), 3 / (1 / 100 + 1 + 1 / 100), "a zero counts as 1");
  near(harmonicMean([100, 0.25, 100]), harmonicMean([100, 1, 100]), "anything under the floor counts as the floor");
  assert.equal(harmonicMean([0, 0, 0]), 1, "all-zero accuracies bottom out at the floor, not at 0");
  assert.equal(harmonicMean([100, 0, 100], 0), 0, "a floor of 0 restores the plain harmonic mean");
  assert.equal(harmonicMean([]), 0);
});

test("combineAccuracies: one zero-accuracy move hurts a lot but no longer forces the harmonic half to 0", () => {
  // 39 moves at 92 and one at 0, equal weights: the weighted mean is 89.7; the floored harmonic mean is about 28.1
  // (without the floor it would be exactly 0 and the whole score would be 44.9 instead of 58.9).
  const items = [...Array.from({ length: 39 }, () => ({ accuracy: 92, weight: 1 })), { accuracy: 0, weight: 1 }];
  const weighted = (39 * 92) / 40;
  const expected = (weighted + 40 / (39 / 92 + 1)) / 2;
  near(combineAccuracies(items), expected, "average of the weighted mean and the floored harmonic mean");
  assert.ok(combineAccuracies(items) > 50 && combineAccuracies(items) < weighted, "well below the weighted mean, far from 0");
  assert.equal(combineAccuracies([{ accuracy: 0, weight: 1 }, { accuracy: 0, weight: 1 }]), 0.5, "all zeros: (0 + 1) / 2");
  assert.equal(combineAccuracies([]), 100);
});

test("isStandardStartFen recognises only the ordinary start, whatever the move counters say", () => {
  assert.equal(isStandardStartFen(STANDARD_START_FEN), true);
  assert.equal(isStandardStartFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 12 40"), true);
  assert.equal(isStandardStartFen("  rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR   w   KQkq   -  "), true);
  assert.equal(isStandardStartFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq"), true);
  assert.equal(isStandardStartFen(BLACK_FIRST_FEN), false, "Black to move");
  assert.equal(isStandardStartFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w Kkq - 0 1"), false, "castling rights differ");
  assert.equal(isStandardStartFen("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e3 0 1"), false, "pawn moved");
  assert.equal(isStandardStartFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq e3 0 1"), false, "en passant square");
  assert.equal(isStandardStartFen(CUSTOM_START_FEN), false);
  assert.equal(isStandardStartFen(""), false);
});

// ---------------------------------------------------------------------------
// How the verdicts reach a move's label (classify-move.ts)
// ---------------------------------------------------------------------------

function evaluation(fen: string, lines: EngineLine[], depth = 14): EngineEvaluation {
  return { fen, depth, lines };
}

/** A line in WHITE's perspective, as the engine client stores them. */
function cpLine(multipv: number, whiteCp: number, pv: string[], depth = 14): EngineLine {
  return { multipv, depth, cp: whiteCp, mate: null, pv, bestMoveUci: pv[0] ?? null };
}
function mateLine(multipv: number, whiteMate: number, pv: string[], depth = 14): EngineLine {
  return { multipv, depth, cp: null, mate: whiteMate, pv, bestMoveUci: pv[0] ?? null };
}

interface Position {
  fenBefore: string;
  fenAfter: string;
  playedUci: string;
  moverColor?: "w" | "b";
}

// A quiet king move in K+P v K: nothing hanging, no check — nothing for Brilliant / Great to latch onto.
const QUIET: Position = {
  fenBefore: "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1",
  fenAfter: "4k3/8/8/8/8/8/3KP3/8 b - - 1 1",
  playedUci: "e1d2",
};

// The bishop takes f7 with check and the king can simply take it back: a textbook sacrifice shape.
const SACRIFICE: Position = {
  fenBefore: "4k3/5p2/8/8/2B5/8/8/4K3 w - - 0 1",
  fenAfter: "4k3/5B2/8/8/8/8/8/4K3 b - - 0 1",
  playedUci: "c4f7",
};

function classifyLines(
  position: Position,
  before: EngineLine[],
  after: EngineLine[],
  previousLoss: number | null = null
): ClassifyMoveResult {
  return classifyMove(
    {
      moverColor: position.moverColor ?? "w",
      fenBefore: position.fenBefore,
      fenAfter: position.fenAfter,
      playedUci: position.playedUci,
      evalBefore: evaluation(position.fenBefore, before),
      evalAfter: evaluation(position.fenAfter, after),
      plyIndex: 10,
      previousMoveWinPercentLost: previousLoss,
    },
    NO_BOOK
  );
}

test("a forced mate that slips away is flagged by Lichess's rule, even where the win% barely moves", () => {
  const table: Array<[afterCp: number, expected: string]> = [
    [1000, "inaccuracy"], // still +10 pawns: only an inaccuracy
    [800, "mistake"],
    [300, "blunder"],
    [-200, "blunder"],
  ];
  for (const [afterCp, expected] of table) {
    const result = classifyLines(QUIET, [mateLine(1, 4, ["e2e4"])], [cpLine(1, afterCp, ["h7h6"])]);
    assert.equal(result.classification, expected, `mate in 4 -> ${afterCp}cp`);
  }
  // The win% alone would have called the +1000 case perfect (mate and +10 pawns are the same ceiling).
  const ceiling = classifyLines(QUIET, [mateLine(1, 4, ["e2e4"])], [cpLine(1, 1000, ["h7h6"])]);
  assert.equal(ceiling.winPercentLost, 0);

  const intoMate = classifyLines(QUIET, [mateLine(1, 4, ["e2e4"])], [mateLine(1, -3, ["h7h6"])]);
  assert.equal(intoMate.classification, "blunder");
});

test("a mate allowed against the mover is a Blunder from any ordinary position — Black included", () => {
  const white = classifyLines(QUIET, [cpLine(1, 0, ["e2e4"])], [mateLine(1, -3, ["h7h6"])]);
  assert.equal(white.classification, "blunder");

  const blackMove: Position = {
    fenBefore: "4k3/8/8/8/8/8/3KP3/8 b - - 1 1",
    fenAfter: "3k4/8/8/8/8/8/3KP3/8 w - - 2 2",
    playedUci: "e8d8",
    moverColor: "b",
  };
  // White's-perspective scores: Black was fine (0cp), now White mates in 3.
  const black = classifyLines(blackMove, [cpLine(1, 0, ["e8e7"])], [mateLine(1, 3, ["e2e4"])]);
  assert.equal(black.classification, "blunder");

  // And the Black version of a thrown-away mate: Black had mate in 3, now stands at +800 (White's view: -800).
  const lost = classifyLines(blackMove, [mateLine(1, -3, ["e8e7"])], [cpLine(1, -800, ["e2e4"])]);
  assert.equal(lost.classification, "mistake");
});

test("a longer mate for the mover is not flagged at all", () => {
  const delayed = classifyLines(QUIET, [mateLine(1, 2, ["e2e4"])], [mateLine(1, 6, ["h7h6"])]);
  assert.equal(delayed.classification, "best");
});

test("a move Lichess flags can never also be Brilliant or Great", () => {
  // Shaped exactly like a Brilliant move — a piece left en prise, the engine's reply takes it, second-best far
  // behind — except that the forced mate that was on offer is gone.
  const before = [mateLine(1, 3, ["e1d2"]), cpLine(2, 300, ["a1a2"])];
  const after = [cpLine(1, 1000, ["e8f7"])];
  const result = classifyLines(SACRIFICE, before, after);
  assert.equal(result.winPercentLost, 0, "no win% was lost");
  assert.equal(result.classification, "inaccuracy");

  // Sanity: with the mate intact (the mate line IS the move played) the same shape is Brilliant.
  const intact = classifyLines(
    SACRIFICE,
    [mateLine(1, 3, ["c4f7"]), cpLine(2, 300, ["a1a2"])],
    [mateLine(1, 2, ["e8f7"])]
  );
  assert.equal(intact.classification, "brilliant");
});

test("the engine's own top move is forgiven search noise in its LABEL only — never in its accuracy", () => {
  const before = [cpLine(1, 0, ["e1d2"])]; // played move IS the engine's choice
  const afterCp = cpForPercent(46); // a 4-point drop between the two searches
  const forgiven = classifyLines(QUIET, before, [cpLine(1, afterCp, ["h7h6"])]);
  assert.equal(forgiven.isBestMove, true);
  assert.equal(forgiven.classification, "best");
  assert.equal(forgiven.winPercentLost, 0, "the label reads the drop as noise");
  const raw = forgiven.winPercentBefore - forgiven.winPercentAfter;
  assert.ok(raw > 3 && raw < 5, `raw drop ${raw}`);
  near(forgiven.moveAccuracy, moveAccuracyFromLoss(raw), "accuracy is built from the raw drop");
  assert.ok(forgiven.moveAccuracy < 95, `accuracy ${forgiven.moveAccuracy} was not flattered`);

  // From the inaccuracy line up, nothing is forgiven: it is a real discrepancy, and Lichess would flag it.
  const real = classifyLines(QUIET, before, [cpLine(1, cpForPercent(44), ["h7h6"])]);
  assert.equal(real.classification, "inaccuracy");
  assert.ok(real.winPercentLost > 5, `loss ${real.winPercentLost}`);
});

test("the Inaccuracy line sits exactly where Lichess puts it, on whole centipawns", () => {
  // Scan down from equality for the first score that Lichess calls an inaccuracy.
  let crossing = 0;
  while (chancesOf(0) - chancesOf(crossing) < 0.1) crossing--;

  const notBest = [cpLine(1, 0, ["e2e3"])]; // the played Kd2 is not the engine's move: no forgiveness
  const at5 = classifyLines(QUIET, notBest, [cpLine(1, crossing, ["h7h6"])]);
  const below5 = classifyLines(QUIET, notBest, [cpLine(1, crossing + 1, ["h7h6"])]);
  assert.equal(at5.classification, "inaccuracy");
  assert.equal(below5.classification, "good");
  assert.ok(at5.winPercentLost >= 5 && below5.winPercentLost < 5);

  // The same two scores for the engine's own move: the first is real, the second is noise.
  const best = [cpLine(1, 0, ["e1d2"])];
  assert.equal(classifyLines(QUIET, best, [cpLine(1, crossing, ["h7h6"])]).classification, "inaccuracy");
  assert.equal(classifyLines(QUIET, best, [cpLine(1, crossing + 1, ["h7h6"])]).classification, "best");
});

// ---------------------------------------------------------------------------
// One evaluation per position: a deeper search of one ply reaches its neighbours
// ---------------------------------------------------------------------------

const KPK_START = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
const KPK_AFTER_1 = "4k3/8/8/8/8/8/3KP3/8 b - - 1 1"; // 1. Kd2
const KPK_AFTER_2 = "8/3k4/8/8/8/8/3KP3/8 w - - 2 2"; // 1... Kd7

const KPK_MOVES: MoveListEntry[] = [
  { moveNumber: 1, color: "w", san: "Kd2", fen: KPK_AFTER_1, from: "e1", to: "d2" },
  { moveNumber: 1, color: "b", san: "Kd7", fen: KPK_AFTER_2, from: "e8", to: "d7" },
];

/** What the app's own buildMove produces: the entry plus its classification and figures. */
function analyzed(
  entry: MoveListEntry,
  fenBefore: string,
  evalBefore: EngineEvaluation,
  evalAfter: EngineEvaluation,
  plyIndex: number,
  previousLoss: number | null
): AnalyzedMove {
  const result = classifyMove(
    {
      moverColor: entry.color,
      fenBefore,
      fenAfter: entry.fen,
      playedUci: `${entry.from}${entry.to}${entry.promotion ?? ""}`,
      evalBefore,
      evalAfter,
      plyIndex,
      previousMoveWinPercentLost: previousLoss,
    },
    NO_BOOK
  );
  return {
    ...entry,
    classification: result.classification,
    evalBefore,
    evalAfter,
    winPercentBefore: result.winPercentBefore,
    winPercentAfter: result.winPercentAfter,
    winPercentLost: result.winPercentLost,
    moveAccuracy: result.moveAccuracy,
    isBestMove: result.isBestMove,
    bestMoveSan: result.bestMoveSan,
  };
}

// The engine's choice at each position is a move that was NOT played, so nothing counts as "the engine's move".
const kpk = {
  p0: (whiteCp: number, depth: number) => evaluation(KPK_START, [cpLine(1, whiteCp, ["e2e3"], depth)], depth),
  p1: (whiteCp: number, depth: number) => evaluation(KPK_AFTER_1, [cpLine(1, whiteCp, ["e8e7"], depth)], depth),
  p2: (whiteCp: number, depth: number) => evaluation(KPK_AFTER_2, [cpLine(1, whiteCp, ["d2e3"], depth)], depth),
};

function twoPlies(p0: EngineEvaluation, p1ForPly0: EngineEvaluation, p1ForPly1: EngineEvaluation, p2: EngineEvaluation) {
  const first = analyzed(at(KPK_MOVES, 0), KPK_START, p0, p1ForPly0, 0, null);
  const second = analyzed(at(KPK_MOVES, 1), KPK_AFTER_1, p1ForPly1, p2, 1, first.winPercentLost);
  return [first, second];
}

test("a deeper search of ply 1 is handed back to ply 0, which is re-judged against it", () => {
  // Shallow: White's Kd2 appears to throw away half the game (0cp -> -300cp)...
  const shallow = twoPlies(kpk.p0(0, 9), kpk.p1(-300, 9), kpk.p1(-300, 9), kpk.p2(-100, 9));
  assert.equal(at(shallow, 0).classification, "blunder");

  // ...then ply 1 is re-searched deeper and finds the position after Kd2 is only -30cp.
  const deepP1 = kpk.p1(-30, 13);
  const stale = [at(shallow, 0), analyzed(at(KPK_MOVES, 1), KPK_AFTER_1, deepP1, kpk.p2(-100, 13), 1, at(shallow, 0).winPercentLost)];

  const { moves, changed } = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, stale);
  assert.equal(at(moves, 0).evalAfter, deepP1, "ply 0 now holds the deeper evaluation of the position it created");
  assert.ok(changed.includes(0));
  assert.notEqual(at(moves, 0).classification, "blunder");
  assert.ok(at(moves, 0).winPercentLost < 5, `loss ${at(moves, 0).winPercentLost}`);
});

test("a deeper search of ply 0 is handed forward to ply 1, and Miss follows the refreshed loss", () => {
  // Shallow: White's Kd2 looks like a 25-point error, and Black's reply then lets most of the edge go.
  const shallow = twoPlies(kpk.p0(0, 9), kpk.p1(-300, 9), kpk.p1(-300, 9), kpk.p2(-100, 9));
  assert.equal(at(shallow, 0).classification, "blunder");
  assert.equal(at(shallow, 1).classification, "miss", "opponent erred, a win was on offer, and it slipped");

  // Ply 0 alone is re-searched deeper: White was already worse (-250cp), so Kd2 cost only a few points.
  const deepP0 = kpk.p0(-250, 13);
  const deepP1 = kpk.p1(-300, 13); // same score as before, deeper
  const stale = [analyzed(at(KPK_MOVES, 0), KPK_START, deepP0, deepP1, 0, null), at(shallow, 1)];
  assert.ok(at(stale, 0).winPercentLost < 5);
  assert.equal(at(stale, 1).classification, "miss", "ply 1 still carries the verdict from the old loss");

  const { moves, changed } = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, stale);
  assert.equal(at(moves, 1).evalBefore, deepP1, "ply 1 starts from the deeper evaluation of that position");
  assert.deepEqual(changed, [1]);
  assert.equal(at(moves, 0), at(stale, 0), "ply 0 had nothing to change and keeps its identity");
  assert.equal(at(moves, 1).classification, "blunder", "the opponent had not erred after all, so no Miss");

  // Running it again changes nothing.
  assert.deepEqual(harmonizeSharedEvaluations(KPK_START, KPK_MOVES, moves).changed, []);
});

test("when a deeper search of ply 1 re-judges ply 0, ply 1's Miss follows the new verdict on ply 0", () => {
  // Shallow: Kd2 looks like an 11-point slip (-150cp -> -300cp), and Black's reply then lets most of the edge go.
  const shallow = twoPlies(kpk.p0(-150, 9), kpk.p1(-300, 9), kpk.p1(-300, 9), kpk.p2(-100, 9));
  assert.ok(at(shallow, 0).winPercentLost >= 10, `shallow loss ${at(shallow, 0).winPercentLost}`);
  assert.equal(at(shallow, 1).classification, "miss");

  // Ply 1 alone is re-searched deeper — judged, as the app does it, against ply 0's OLD loss — and finds the
  // position after Kd2 is -240cp, not -300cp.
  const deepP1 = kpk.p1(-240, 13);
  const stale = [
    at(shallow, 0),
    analyzed(at(KPK_MOVES, 1), KPK_AFTER_1, deepP1, kpk.p2(-100, 13), 1, at(shallow, 0).winPercentLost),
  ];
  assert.equal(at(stale, 1).classification, "miss");

  const { moves, changed } = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, stale);
  // Ply 0 now sees -240cp: its slip shrinks to about 7 points, no longer a 10-point error for Black to have
  // "missed" a reply to — so ply 1 is judged on its own merits: still a flagged move, but not a Miss.
  assert.ok(at(moves, 0).winPercentLost < 10, `new loss ${at(moves, 0).winPercentLost}`);
  assert.equal(at(moves, 0).classification, "inaccuracy");
  assert.deepEqual(changed, [0, 1]);
  assert.equal(at(moves, 1).classification, "mistake");
});

test("a deeper reading that changes no label is still handed over and reported", () => {
  const shallow = twoPlies(kpk.p0(0, 9), kpk.p1(-300, 9), kpk.p1(-300, 9), kpk.p2(-100, 9));
  // Ply 0 is re-searched deeper and agrees with the shallow numbers exactly.
  const deepP1 = kpk.p1(-300, 13);
  const stale = [analyzed(at(KPK_MOVES, 0), KPK_START, kpk.p0(0, 13), deepP1, 0, null), at(shallow, 1)];

  const { moves, changed } = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, stale);
  assert.deepEqual(changed, [1]);
  assert.equal(at(moves, 1).evalBefore, deepP1);
  assert.equal(at(moves, 1).classification, at(stale, 1).classification, "same verdict, deeper evidence");
});

test("equally deep evaluations of a shared position are left alone — a tie keeps what each ply has", () => {
  const moves = twoPlies(kpk.p0(0, 9), kpk.p1(-300, 9), kpk.p1(-250, 9), kpk.p2(-100, 9)); // two different 9-deep readings
  const result = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, moves);
  assert.deepEqual(result.changed, []);
  assert.equal(at(result.moves, 0), at(moves, 0));
  assert.equal(at(result.moves, 1), at(moves, 1));
});

test("an unfinished scan is harmonized as far as it goes, and never beyond it", () => {
  const first = analyzed(at(KPK_MOVES, 0), KPK_START, kpk.p0(0, 9), kpk.p1(-30, 9), 0, null);
  const result = harmonizeSharedEvaluations(KPK_START, KPK_MOVES, [first]);
  assert.deepEqual(result.changed, []);
  assert.equal(result.moves.length, 1);
  assert.equal(at(result.moves, 0), first);
});
