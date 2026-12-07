/**
 * Lichess parity: the numbers and verdicts this app takes from Lichess, pinned
 * against an independent reference.
 *
 * The expected numbers below (win chances, per-move accuracy, whole-game
 * accuracy) came from a separate Python implementation written from lila's and
 * scalachess's source, not from this app's TypeScript — so a slip in the port
 * (a wrong sign, a dropped "+1", a mis-built window) shows up as a number that
 * disagrees. The whole-game scores are also checked against the vectors in
 * lila's own `AccuracyPercentTest.scala`. What no test here can tell is whether
 * Lichess itself changed after that source was read (the last full re-read was
 * against lila master 2f7b7f5, 2026-12-03); the constants live in win-percent.ts
 * and lichess-judgement.ts if it did.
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
import { GAME_PHASES, phaseOfMove, type GamePhase } from "@/lib/analysis/game-phases";
import { phaseAccuracies } from "@/lib/analysis/game-stats";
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
  combineAccuracies,
  gameAccuracy,
  harmonicMean,
  isStandardStartFen,
  lineDisplayWinPercent,
  lineWhiteWinPercent,
  moveAccuracyFromLoss,
  powerMean,
  rawWinningChances,
  weightedMoveAccuracies,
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

/**
 * An independent restatement of lila's `WinPercent.winningChances`, for the
 * boundary searches below. It has NO ceiling: the ±1000cp cap belongs to
 * `WinPercent.fromCentiPawns` (win% and accuracy), not to the curve that
 * Inaccuracy / Mistake / Blunder are read on.
 */
function chancesOf(cp: number): number {
  return 2 / (1 + Math.exp(-0.00368208 * cp)) - 1;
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

test("the curve itself has no ceiling: only win% and accuracy cap the score at ±1000cp", () => {
  // Inside the ceiling the raw curve and the capped one are the same function...
  for (const [centipawns, chances] of WIN_GOLDEN) {
    if (Math.abs(centipawns) <= CP_CEILING) near(rawWinningChances(centipawns), chances, `rawWinningChances(${centipawns})`);
  }
  // ...beyond it only the raw one keeps climbing (lila `WinPercent.winningChances`, no `ceiled`).
  assert.equal(winningChances(3000), winningChances(1000));
  assert.equal(winningChances(-3000), winningChances(-1000));
  assert.ok(rawWinningChances(3000) > rawWinningChances(1000));
  near(rawWinningChances(3000), 0.9999681065138935, "raw winning chances at +3000cp", 1e-12);
  near(rawWinningChances(-3000), -0.9999681065138935, "raw winning chances at -3000cp", 1e-12);
  // The [-1, +1] clamp is still there for absurd inputs.
  assert.equal(rawWinningChances(1e9), 1);
  assert.equal(rawWinningChances(-1e9), -1);
});

test("+15cp is only lila's legacy fallback for the start position (evals.legacyInitial), kept for reproducing old analyses", () => {
  // A review made today starts from the engine's own reading of the start position
  // (`Analysis.initialScore`), as this app does; see the game-accuracy tests below.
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
  // 1000 and 3000 sit at or beyond the ±1000cp ceiling: the verdict reads the raw centipawns, so the
  // crossing from there is found on the uncapped curve, well below where a capped one would put it.
  for (const before of [0, 150, 400, 650, 1000, 3000, -250, -500]) {
    for (const [threshold, hit, justBelow] of steps) {
      // The first (whole) centipawn score, going down from `before`, that drops the chances by the threshold.
      let crossing: number | null = null;
      for (let after = before; after >= -6000; after--) {
        if (chancesOf(before) - chancesOf(after) >= threshold) {
          crossing = after;
          break;
        }
      }
      if (crossing === null) {
        // Not reachable from here (the curve flattens out towards -1): nothing may be flagged that severely.
        assert.notEqual(lichessJudgement(cp(before), cp(-6000)), hit, `from ${before}cp a ${hit} is out of reach`);
        continue;
      }
      assert.equal(lichessJudgement(cp(before), cp(crossing)), hit, `${before}cp -> ${crossing}cp`);
      assert.equal(lichessJudgement(cp(before), cp(crossing + 1)), justBelow, `${before}cp -> ${crossing + 1}cp`);
    }
  }
});

test("inside the ±1000cp ceiling the verdict agrees with 5 / 10 / 15 points of win%", () => {
  let compared = 0;
  for (let before = -600; before <= 600; before += 25) {
    // Both scores stay inside the ceiling: that is where win% and the raw curve are the same scale.
    for (let after = Math.max(before - 900, -CP_CEILING); after <= before + 40; after += 7) {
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

test("the verdict reads the engine's RAW centipawns — a fall from far above the ±1000cp ceiling is still caught", () => {
  // lila's CpAdvice hands `WinPercent.winningChances` the raw score; only win% / accuracy ceil it at ±1000cp.
  // From +30 pawns the winning chances fall by 0.1, 0.2 and 0.3 at +7.99, +5.96 and +4.71 pawns (found on the
  // uncapped curve); with the score capped first, none of these falls would register.
  const table: Array<[after: number, expected: LichessJudgement | null]> = [
    [800, null],
    [799, "inaccuracy"],
    [597, "inaccuracy"],
    [596, "mistake"],
    [472, "mistake"],
    [471, "blunder"],
  ];
  for (const [after, expected] of table) {
    assert.equal(lichessJudgement(cp(3000), cp(after)), expected, `+3000cp -> ${after}cp`);
  }
  // The same fall seen through win% (what accuracy uses) is small: both ends sit near the ceiling.
  assert.ok(winPercent(3000, null) - winPercent(799, null) < 3);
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
    cps: [15, 60],
    white: 100.0,
    black: 100.0,
  },
  {
    name: "two moves",
    startColor: "w",
    cps: [15, -423, -446],
    white: 21.32626187950181,
    black: 100.0,
  },
  {
    name: "three moves",
    startColor: "w",
    cps: [15, 18, 61, 467],
    white: 100.0,
    black: 84.7528456399289,
  },
  {
    name: "twelve moves",
    startColor: "w",
    cps: [15, 16, 32, 64, 78, 80, 56, 63, 77, 107, 52, 34, 79],
    white: 98.9681093853632,
    black: 94.54485070268296,
  },
  {
    name: "twenty-five moves",
    startColor: "w",
    cps: [15, -26, -66, 334, 256, 269, 259, -352, -364, -313, -342, -311, -638, -625, -712, -721, -700, -662, -579, -584, -580, -582, -551, -133, -164, -180],
    white: 65.4345010419412,
    black: 98.93341769053094,
  },
  {
    name: "sixty moves",
    startColor: "w",
    cps: [15, 32, -30, 21, 21, -20, 22, 18, -17, -2, 39, 56, 6, 58, 92, 111, 123, 167, 153, 102, 164, 131, 89, 121, 126, 114, 106, 144, 178, 160, 161, 160, 618, 588, 618, 596, 597, 628, 649, 593, 551, 541, 550, 583, 507, 454, 63, 35, 18, 42, 31, 10, -7, 14, 40, 18, 63, 30, 63, 2, 6],
    white: 95.53158078902882,
    black: 90.29996598803542,
  },
  {
    name: "ninety-five moves (window capped at 8)",
    startColor: "w",
    cps: [15, 7, 24, -196, -203, -225, -591, -422, -455, -389, -370, -348, -328, -371, -395, -384, -380, -407, -394, -413, -354, -392, -411, -434, -339, -339, -830, -847, -820, -806, -800, -748, -726, -741, -775, -822, -754, -778, -778, -840, -794, -817, -801, -853, -870, -888, -871, -873, -877, -880, -861, -868, -852, -884, -931, -881, -896, -927, -903, -866, -869, -833, -806, -816, -824, -881, -946, -916, -890, -897, -879, -932, -925, -894, -903, -902, -931, -908, -942, -935, -892, -938, -978, -976, -941, -997, -995, -1017, -1014, -994, -1046, -1032, -1025, -1126, -879, -871],
    white: 94.27316807554578,
    black: 98.30907075273335,
  },
  {
    name: "forty moves from a custom start",
    startColor: "w",
    cps: [70, 83, 171, 193, 206, 182, 152, 175, 236, 263, 266, 254, 265, 309, 327, 299, 344, 381, -295, -300, -318, -350, -369, -387, -378, -390, -360, -381, -402, -437, -490, -520, -528, -527, -519, -529, -563, -958, -986, -977, -1009],
    white: 95.78803200330134,
    black: 95.80164110158162,
  },
  {
    name: "twenty moves, Black to move first",
    startColor: "b",
    cps: [-60, -92, -85, -44, -43, 235, 219, 166, 182, 213, 239, 244, 210, 197, 247, 270, 284, 292, 271, 303, 578],
    white: 98.2469360543798,
    black: 71.02627005744587,
  },
  {
    name: "a mate allowed from +10 pawns (a zero-accuracy move)",
    startColor: "w",
    cps: [15, 20, 1000, -1000, -900, -800, -700, -650, -600, -300, 0, 40],
    white: 27.029965841320035,
    black: 31.30975589421059,
  },
];

// Start positions for the isStandardStartFen checks further down (the accuracy no longer depends on which
// position a game started from: it always begins at the engine's own reading of it).
const STANDARD_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_FIRST_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1";
const CUSTOM_START_FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";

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
    const got = gameAccuracy(movesFromCps(game.cps, game.startColor));
    near(got.white, game.white, `${game.name}: White`);
    near(got.black, game.black, `${game.name}: Black`);
  }
});

/**
 * The vectors of lila's own `modules/analyse/src/test/AccuracyPercentTest.scala`. lila feeds its
 * `gameAccuracy` the +15cp start (`evals.legacyInitial`) in front of the scores after each move; the
 * targets are `isCloseTo(actual, value, tolerance)`, i.e. |actual - value| <= tolerance.
 */
const LILA_VECTORS: ReadonlyArray<{
  name: string;
  startColor: "w" | "b";
  /** White's-view centipawns after each move (the +15cp start is put in front of them). */
  after: number[];
  white: readonly [value: number, tolerance: number];
  black: readonly [value: number, tolerance: number];
}> = [
  { name: "two good moves", startColor: "w", after: [15, 15], white: [100, 1], black: [100, 1] },
  { name: "white blunders on its first move", startColor: "w", after: [-900, -900], white: [10, 5], black: [100, 1] },
  { name: "black blunders on its first move", startColor: "w", after: [15, 900], white: [100, 1], black: [10, 5] },
  { name: "both blunder on their first move", startColor: "w", after: [-900, 0], white: [10, 5], black: [10, 5] },
  { name: "20 perfect moves", startColor: "w", after: Array(20).fill(15), white: [100, 1], black: [100, 1] },
  {
    name: "20 perfect moves, then a white blunder",
    startColor: "w",
    after: [...Array(20).fill(15), -900],
    white: [50, 5],
    black: [100, 1],
  },
  {
    name: "21 perfect moves, then a black blunder",
    startColor: "w",
    after: [...Array(21).fill(15), 900],
    white: [100, 1],
    black: [50, 5],
  },
  {
    name: "5 average moves (65 cpl) a side",
    startColor: "w",
    after: Array.from({ length: 5 }, () => [-50, 15]).flat(),
    white: [76, 8],
    black: [76, 8],
  },
  {
    name: "50 average moves (65 cpl) a side",
    startColor: "w",
    after: Array.from({ length: 50 }, () => [-50, 15]).flat(),
    white: [76, 8],
    black: [76, 8],
  },
  {
    name: "50 mediocre moves (150 cpl) a side",
    startColor: "w",
    after: Array.from({ length: 50 }, () => [-135, 15]).flat(),
    white: [54, 8],
    black: [54, 8],
  },
  {
    name: "50 terrible moves (500 cpl) a side",
    startColor: "w",
    after: Array.from({ length: 50 }, () => [-435, 15]).flat(),
    white: [20, 8],
    black: [20, 8],
  },
  { name: "Black first: two good moves", startColor: "b", after: [15, 15], white: [100, 1], black: [100, 1] },
  { name: "Black first: black blunders on its first move", startColor: "b", after: [900, 900], white: [100, 1], black: [10, 5] },
  { name: "Black first: white blunders on its first move", startColor: "b", after: [15, -900], white: [10, 5], black: [100, 1] },
  { name: "Black first: both blunder on their first move", startColor: "b", after: [900, 0], white: [10, 5], black: [10, 5] },
];

test("whole-game accuracy lands inside the tolerances of lila's own AccuracyPercentTest vectors", () => {
  for (const vector of LILA_VECTORS) {
    const got = gameAccuracy(movesFromCps([INITIAL_CP, ...vector.after], vector.startColor));
    const [whiteValue, whiteTolerance] = vector.white;
    const [blackValue, blackTolerance] = vector.black;
    assert.ok(
      Math.abs(got.white - whiteValue) <= whiteTolerance,
      `${vector.name}: White ${got.white} not within ${whiteTolerance} of ${whiteValue}`
    );
    assert.ok(
      Math.abs(got.black - blackValue) <= blackTolerance,
      `${vector.name}: Black ${got.black} not within ${blackTolerance} of ${blackValue}`
    );
  }
});

test("the first position is scored from the engine's own reading of it, not from a fixed +15cp", () => {
  const game = GAME_CASES.find((g) => g.name === "twelve moves");
  assert.ok(game, "case present");
  const moves = movesFromCps(game.cps, game.startColor);
  const expected = gameAccuracy(moves); // that game happens to start at +15cp

  // The engine thought the start was +90cp (White already clearly better). That reading is what the
  // first move is measured from — exactly as if the whole sequence had begun at +90cp (lila `initialScore`).
  const opinionated = moves.map((m, i) => (i === 0 ? { ...m, winPercentBefore: winPercent(90, null) } : m));
  const fromNinety = gameAccuracy(movesFromCps([90, ...game.cps.slice(1)], game.startColor));
  assert.deepEqual(gameAccuracy(opinionated), fromNinety);
  assert.notEqual(gameAccuracy(opinionated).white, expected.white);

  // The old fixed +15cp stays reachable, for reproducing an analysis that was stored without a start reading.
  assert.deepEqual(gameAccuracy(opinionated, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT }), expected);
});

test("every position is evaluated once: a move's own 'before' is ignored, the previous 'after' is used", () => {
  for (const game of GAME_CASES) {
    const moves = movesFromCps(game.cps, game.startColor);
    const scrambled = moves.map((m, i) => (i === 0 ? m : { ...m, winPercentBefore: (i * 37) % 100 }));
    const expected = gameAccuracy(moves);
    const got = gameAccuracy(scrambled);
    near(got.white, expected.white, `${game.name}: White`, 1e-12);
    near(got.black, expected.black, `${game.name}: Black`, 1e-12);
  }
});

test("per-move weights follow lila's windows: size (moves / 10) clamped to 2..8, deviations clamped to 0.5..12", () => {
  // A flat game: every window has deviation 0, so every weight is the 0.5 floor.
  const flat = weightedMoveAccuracies(movesFromCps(Array(41).fill(15), "w"));
  assert.equal(flat.length, 40);
  for (const item of flat) assert.equal(item.weight, 0.5);

  // A wild game: the deviation of any window is far above 12, so every weight is the 12 ceiling.
  const wild = weightedMoveAccuracies(movesFromCps(Array.from({ length: 41 }, (_, i) => (i % 2 === 0 ? 900 : -900)), "w"));
  for (const item of wild) assert.equal(item.weight, 12);

  // One lone spike in a 40-move game (window size 40 / 10 = 4) lies inside exactly 4 sliding windows; those
  // reach the 12 ceiling, every other window — the padded copies of the first one included — keeps the floor.
  const cps = Array(41).fill(15);
  cps[20] = 600;
  const spike = weightedMoveAccuracies(movesFromCps(cps, "w"));
  const heavy = spike.map((item, i) => (item.weight > 0.5 ? i : -1)).filter((i) => i >= 0);
  assert.deepEqual(heavy, [19, 20, 21, 22], "two padded windows come first, then the sliding ones (starts 17..20)");
  for (const i of heavy) assert.equal(spike[i]?.weight, 12);
});

test("accuracy edge cases: no moves, one side without moves, all-equal and all-decisive games", () => {
  assert.deepEqual(gameAccuracy([]), { white: 100, black: 100 });

  const oneMove = gameAccuracy(movesFromCps([15, 40], "w"));
  assert.equal(oneMove.black, 100, "a side that never moved has nothing to be inaccurate about");

  const flat = gameAccuracy(movesFromCps(Array(21).fill(15), "w"));
  near(flat.white, 100, "flat game, White");
  near(flat.black, 100, "flat game, Black");

  // Every move hands the whole game back and forth: all accuracies are 0. The weighted half is 0 and the
  // (floored) harmonic half is 1, so each side ends on (0 + 1) / 2 — a number, not NaN, not 0/0.
  const swinging = gameAccuracy(movesFromCps(Array.from({ length: 31 }, (_, i) => (i % 2 === 0 ? 1000 : -1000)), "w"));
  near(swinging.white, 0.5, "all-zero game, White");
  near(swinging.black, 0.5, "all-zero game, Black");
});

// ---------------------------------------------------------------------------
// Per-phase accuracy
// ---------------------------------------------------------------------------

interface PhaseCase {
  name: string;
  /** White's-perspective centipawns of every position, the start included (the game starts with White to move). */
  cps: number[];
  /** Where the game's middlegame / endgame begin (index of the first such position), as `divideGame` gives them. */
  middle: number | null;
  end: number | null;
  /** What lila's `phaseAccuracies` returns for each phase; null where it returns nothing. */
  expected: Record<GamePhase, { white: number; black: number } | null>;
}

// Seeded games (quiet wobble plus periodic blunders, some with scores past the +-1000 cap) divided at
// different places and scored by a literal Python port of lila's `AccuracyPercent.phaseAccuracies`, not by
// this app's TypeScript. Re-derive them with `python3 scripts/lila-reference.py`.
const PHASE_CASES: PhaseCase[] = [
  {
    name: "lila test: phase accuracy uses previous phase eval",
    cps: [15, 15, 900, 0, 0],
    middle: 3,
    end: null,
    expected: {
      opening: { white: 100.0, black: 12.303138647232768 },
      middlegame: { white: 11.45897404122671, black: 100.0 },
      endgame: null,
    },
  },
  {
    name: "nine moves, three short phases",
    cps: [15, -12, 16, 38, 219, 201, 191, 193, 708, 736],
    middle: 3,
    end: 7,
    expected: {
      opening: { white: 90.41977340290961, black: 90.04969941658253 },
      middlegame: { white: 97.56960409762749, black: 59.874157493384644 },
      endgame: { white: 100.0, black: 30.977681022511106 },
    },
  },
  {
    name: "a hundred moves, three phases",
    cps: [15, 13, 15, 31, 55, 48, 59, 44, -9, -323, -289, -303, -324, -344, -348, -404, -389, -415, 136, 123, 84, 88, 76, 114, 66, 56, 7, -492, -473, -467, -447, -395, -419, -375, -334, -345, -124, -113, -87, -126, -80, -48, 1, -39, -12, -443, -403, -400, -413, -459, -470, -419, -448, -490, -113, -127, -113, -31, -27, -13, -25, 51, 76, -462, -458, -454, -442, -363, -310, -216, -204, -136, 203, 227, 203, 257, 265, 247, 275, 289, 272, -189, -155, -82, -95, -104, -49, -22, 31, 85, 288, 361, 403, 489, 564, 573, 659, 725, 769, 344, 369],
    middle: 24,
    end: 70,
    expected: {
      opening: { white: 70.34760770673715, black: 55.68937105353267 },
      middlegame: { white: 69.0946246451996, black: 84.5649981228772 },
      endgame: { white: 74.2722728664776, black: 74.28677822193174 },
    },
  },
  {
    name: "a long game, windows capped at 8",
    cps: [15, 22, -20, -65, -27, -9, 37, 28, -15, 7, 66, -453, -458, -447, -472, -479, -466, -415, -407, -406, -374, -373, -182, -221, -169, -111, -71, -57, -46, 7, 12, 25, -13, -329, -346, -347, -317, -295, -268, -315, -338, -303, -321, -290, 247, 296, 353, 309, 368, 409, 469, 503, 508, 453, 486, -81, -80, -66, -88, -104, -83, -78, -82, -86, -133, -190, 209, 185, 225, 273, 317, 330, 319, 300, 244, 224, 264, 108, 164, 143, 108, 111, 144, 163, 173, 184, 175, 215, 392, 358, 355, 390, 390, 418, 424, 483, 465, 503, 501, 87, 63, 25, 57, 38, 24, 11, -10, -17, -27, -93, 352, 355, 314, 290, 264, 260, 236, 266, 279, 249, 261, -5, -16, -47, -61, -65, -93, -97, -136, -180, -247, -208, -10, -68, -128, -111, -174, -141, -175, -189, -187, -253, -214, -567, -625, -591, -594, -672, -639, -613, -647, -644, -668, -633, -41, -80, -81, -64, -80, -87, -151, -146, -113, -113, -143, -333, -366, -379, -458, -535, -504, -502, -495, -470, -462, -471, -273, -274, -321, -288, -250, -216, -224, -189, -209, -268, -293, -826, -836, -854, -895],
    middle: 40,
    end: 95,
    expected: {
      opening: { white: 68.18091148397767, black: 90.40639516732531 },
      middlegame: { white: 82.02584021287423, black: 72.58543671360867 },
      endgame: { white: 85.36905034813813, black: 86.58116550982595 },
    },
  },
  {
    name: "sixty moves, no endgame",
    cps: [15, -10, -31, -8, 35, 52, 46, -5, 25, -186, -207, -155, -130, -100, -160, -153, -137, -185, 277, 332, 319, 279, 323, 291, 277, 327, 307, -6, 14, -24, 17, -4, -17, -68, -97, -87, 277, 334, 379, 325, 274, 259, 263, 314, 326, -127, -75, -90, -149, -137, -172, -202, -149, -152, 405, 453, 415, 387, 327, 300, 360],
    middle: 18,
    end: null,
    expected: {
      opening: { white: 76.76014648980596, black: 94.52710206047863 },
      middlegame: { white: 76.31031561870583, black: 64.33009794795825 },
      endgame: null,
    },
  },
  {
    name: "an endgame of a single ply, scores past the cap",
    cps: [15, 15, -32, -15, 11, 25, 239, 214, 167, 193, 146, 172, 445, 458, 418, 386, 404, 446, 1007, 1041, 1063, 1085, 1138, 1136, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1496, 1500, 1500, 1500, 1476, 1500, 1500, 1465, 1459, 1500, 1461, 1500, 1453, 1462],
    middle: 10,
    end: 44,
    expected: {
      opening: { white: 98.31499915959023, black: 69.15641618920623 },
      middlegame: { white: 99.58773920170913, black: 77.93212286482895 },
      endgame: null,
    },
  },
  {
    name: "an endgame of just two plies",
    cps: [15, -33, -77, -47, -106, -154, -145, -143, -151, -102, 102, 131, 113, 161, 134, 115, 164, 215, 163, 186, 726, 674, 685, 736, 756, 745, 722, 694, 709, 730, 1267],
    middle: 9,
    end: 29,
    expected: {
      opening: { white: 89.68645358987519, black: 99.58919272208445 },
      middlegame: { white: 98.95865559459831, black: 62.244609566121234 },
      endgame: { white: 100.0, black: 84.83466302798476 },
    },
  },
  {
    name: "only one move in the opening",
    cps: [15, 72, 99, 42, 46, 58, 41, 22, -10, -336, -309, -330, -333, -336, -304, -316, -310, -369, 200, 242, 216, 188, 225, 203, 190, 207, 154, -314, -370, -324, -353],
    middle: 2,
    end: 20,
    expected: {
      opening: null,
      middlegame: { white: 66.08519251800456, black: 47.05889644531352 },
      endgame: { white: 42.28671188505781, black: 97.8712627246419 },
    },
  },
  {
    name: "a game that never leaves the opening",
    cps: [15, 24, 22, -22, 18, 57, 115, 154, 139, -285, -287, -337, -384, -330, -338, -329, -363, -389, -132, -180, -227, -208, -182, -206, -197, -160, -214, -620, -576, -566, -537, -508, -549, -583, -617, -564, -61, -76, -102, -80, -126],
    middle: null,
    end: null,
    expected: {
      opening: null,
      middlegame: null,
      endgame: null,
    },
  },
  {
    name: "an endgame mark without a middlegame",
    cps: [15, -8, 43, 67, 112, 150, 188, 185, 243, -114, -63, -92, -109, -68, -111, -88, -87, -91, 108, 83, 143, 121, 110, 125, 68, 97, 72, -275, -264, -297, -240, -194, -178, -124, -81, -138, 85, 132, 77, 68, 57],
    middle: null,
    end: 25,
    expected: {
      opening: null,
      middlegame: null,
      endgame: null,
    },
  },
  {
    name: "middlegame from the first position",
    cps: [15, -24, -23, 35, 22, -1, 11, -13, 21, -554, -553, -511, -513, -523, -539, -509, -462, -455, -60, -45, 8, 42, 57, -1, 30, 87, 32, -312, -257, -251, -285, -291, -339, -394, -341, -332, 201, 142, 133, 169, 131],
    middle: 0,
    end: 30,
    expected: {
      opening: null,
      middlegame: { white: 57.48153753279506, black: 71.39262905630544 },
      endgame: { white: 91.25941801920692, black: 43.86979197636103 },
    },
  },
];

/** The `Division` a case describes, in the shape this app uses. */
function divisionOf(game: PhaseCase) {
  return { middle: game.middle, end: game.end, positions: game.cps.length };
}

test("per-phase accuracy matches the independent port of lila's phaseAccuracies, game after game", () => {
  assert.ok(PHASE_CASES.length >= 10);
  for (const game of PHASE_CASES) {
    const got = phaseAccuracies(divisionOf(game), movesFromCps(game.cps, "w"));
    for (const phase of GAME_PHASES) {
      const want = game.expected[phase];
      const have = got[phase];
      if (want === null) {
        assert.equal(have, null, `${game.name}: Lichess gives no accuracy for the ${phase}`);
        continue;
      }
      assert.ok(have, `${game.name}: Lichess scores the ${phase}`);
      near(have.white, want.white, `${game.name}: ${phase}, White`);
      near(have.black, want.black, `${game.name}: ${phase}, Black`);
    }
  }
});

test("lila's own phase test: the middlegame is judged from the evaluation the opening ended on", () => {
  // AccuracyPercentTest "phase accuracy uses previous phase eval": the scores after the moves are
  // [15, 900, 0, 0] behind the +15cp start, the division is `Division(Some(Ply(3)), None, Ply(4))`, and
  // lila asserts `phaseAccuracies(...).white("middlegame").value < 20`.
  const moves = movesFromCps([INITIAL_CP, 15, 900, 0, 0], "w");
  const got = phaseAccuracies({ middle: 3, end: null, positions: 5 }, moves);
  assert.ok(got.middlegame, "the middlegame has both players' moves");
  assert.ok(got.middlegame.white < 20, `White threw away +9.00 on the first middlegame move: ${got.middlegame.white}`);
  assert.equal(got.endgame, null, "no endgame marker, no endgame");
  // Had the middlegame been scored without the position it starts from, White's move would have vanished:
  // the two moves [900 -> 0, 0 -> 0] are only a 900cp collapse together with their starting evaluation.
  const aloneFrom = gameAccuracy(moves.slice(2), { startWhiteWinPercent: winPercent(0, null) });
  assert.ok(aloneFrom.white > 99, "judged from its own result alone that move would look perfect");
});

test("per-phase accuracy is scored on each phase's own windows, not by regrouping the whole game's weights", () => {
  const game = PHASE_CASES.find((g) => g.name === "a hundred moves, three phases");
  assert.ok(game, "case present");
  const division = divisionOf(game);
  const moves = movesFromCps(game.cps, "w");
  const whole = weightedMoveAccuracies(moves);
  const got = phaseAccuracies(division, moves);

  // The shortcut this replaces: take a phase's moves with the weights they had in the whole game's windows.
  const regrouped = (phase: GamePhase, color: "w" | "b") =>
    combineAccuracies(whole.filter((item, i) => item.color === color && phaseOfMove(division, i) === phase));

  let different = 0;
  for (const phase of GAME_PHASES) {
    const phaseScore = got[phase];
    assert.ok(phaseScore, `${phase} is scored`);
    for (const [color, key] of [
      ["w", "white"],
      ["b", "black"],
    ] as const) {
      if (Math.abs(phaseScore[key] - regrouped(phase, color)) > 0.01) different += 1;
    }
  }
  assert.ok(different >= 3, `Lichess's per-phase numbers are not the regrouped whole-game ones (${different} of 6 differ)`);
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

test("an Inaccuracy that win% alone could not see still reaches the label, because the verdict reads raw centipawns", () => {
  const slip = classifyLines(QUIET, [cpLine(1, 3000, ["e2e4"])], [cpLine(1, 799, ["h7h6"])]);
  assert.equal(slip.classification, "inaccuracy");
  assert.ok(slip.winPercentLost < 3, `win% lost ${slip.winPercentLost}`);
  // One centipawn less of a fall and Lichess says nothing; neither do we.
  const fine = classifyLines(QUIET, [cpLine(1, 3000, ["e2e4"])], [cpLine(1, 800, ["h7h6"])]);
  assert.equal(fine.classification, "good", "a fall of under 3 win%: not flagged, so it keeps the Chess.com-style label");
});

test("the engine's own top move is never flagged (lila's `hasVariation` rule) — yet its accuracy still reads the raw drop", () => {
  // lila only asks for an Inaccuracy / Mistake / Blunder when the engine's best move for the position
  // differs from the move played (`info.hasVariation`), so the top move carries no mark whatever the
  // evaluations around it say. The accuracy is built from the evaluation sequence alone, flag or not.
  const topMove = [cpLine(1, 0, ["e1d2"])]; // the played Kd2 IS the engine's choice
  const otherMove = [cpLine(1, 0, ["e2e3"])]; // the engine preferred something else
  const table: Array<[afterWhitePercent: number, ifNotTheTopMove: string]> = [
    [46, "good"], // a 4-point drop: below Lichess's Inaccuracy line
    [38, "mistake"], // 12 points
    [20, "blunder"], // 30 points
  ];
  for (const [afterPercent, ifNotTheTopMove] of table) {
    const after = [cpLine(1, cpForPercent(afterPercent), ["h7h6"])];

    const top = classifyLines(QUIET, topMove, after);
    assert.equal(top.isBestMove, true);
    assert.equal(top.classification, "best", `a ${50 - afterPercent}-point drop on the engine's own move`);
    assert.equal(top.winPercentLost, 0, "nothing is charged to the label");
    const raw = top.winPercentBefore - top.winPercentAfter;
    assert.ok(Math.abs(raw - (50 - afterPercent)) < 0.5, `raw drop ${raw}`);
    near(top.moveAccuracy, moveAccuracyFromLoss(raw), `accuracy after a raw drop of ${raw.toFixed(2)}`);
    assert.ok(top.moveAccuracy < 90, `accuracy ${top.moveAccuracy} was not flattered`);

    // The very same scores on a move that is NOT the engine's first choice are judged in the usual way.
    const other = classifyLines(QUIET, otherMove, after);
    assert.equal(other.isBestMove, false);
    assert.equal(other.classification, ifNotTheTopMove, `a ${50 - afterPercent}-point drop on another move`);
    near(other.moveAccuracy, top.moveAccuracy, "the accuracy is the same either way", 1e-12);
  }
});

test("the Inaccuracy line sits exactly where Lichess puts it, on whole centipawns", () => {
  // Scan down from equality for the first score that Lichess calls an inaccuracy.
  let crossing = 0;
  while (chancesOf(0) - chancesOf(crossing) < 0.1) crossing--;

  const notBest = [cpLine(1, 0, ["e2e3"])]; // the played Kd2 is not the engine's move
  const at5 = classifyLines(QUIET, notBest, [cpLine(1, crossing, ["h7h6"])]);
  const below5 = classifyLines(QUIET, notBest, [cpLine(1, crossing + 1, ["h7h6"])]);
  assert.equal(at5.classification, "inaccuracy");
  assert.equal(below5.classification, "good");
  assert.ok(at5.winPercentLost >= 5 && below5.winPercentLost < 5);

  // The engine's own move, given those same two scores, is never flagged — on either side of the line.
  const best = [cpLine(1, 0, ["e1d2"])];
  assert.equal(classifyLines(QUIET, best, [cpLine(1, crossing, ["h7h6"])]).classification, "best");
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
