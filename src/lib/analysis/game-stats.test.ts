/**
 * Tests for the game statistics: Lichess-style average centipawn loss and the
 * per-phase accuracy / ACPL breakdown (game-stats.ts).
 *
 * The per-phase accuracy is pinned against an independent port of lila's Scala
 * in lichess-parity.test.ts; the tests here check how it is put together (which
 * moves a phase holds, where its slice starts, what it leaves out) and that the
 * other per-phase numbers agree with it about which moves belong to a phase.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { GAME_PHASES } from "@/lib/analysis/game-phases";
import { centipawnLosses, computeGameInsights, phaseAccuracies, phaseMoveRanges } from "@/lib/analysis/game-stats";
import {
  INITIAL_WHITE_WIN_PERCENT,
  gameAccuracy,
  weightedMoveAccuracies,
  winPercent,
  winPercentFor,
} from "@/lib/analysis/win-percent";
import type { AnalyzedMove, EngineEvaluation, EngineLine } from "@/types/chess";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
// Positions that fall in different phases (see game-phases.ts); only the piece placement matters.
const OPENING_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const TEN_FEN = "rnbqk2r/pppppppp/8/8/8/8/PPPPPPPP/RNBQK2R w KQkq - 0 1"; // 10 majors and minors: a middlegame
const KPK_FEN = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"; // an endgame

const line = (cp: number | null, mate: number | null = null, extra: Partial<EngineLine> = {}): EngineLine => ({
  multipv: 1,
  cp,
  mate,
  depth: 18,
  pv: [],
  bestMoveUci: null,
  ...extra,
});

const evaluation = (fen: string, ...lines: EngineLine[]): EngineEvaluation => ({ fen, depth: 18, lines });

interface MoveSpec {
  color: "w" | "b";
  /** Position after the move (only the piece placement matters for phases). */
  fenAfter?: string;
  /** White's-perspective score of the position before / after the move; null = no line at all. */
  before: number | null;
  after: number | null;
  beforeMate?: number | null;
  afterMate?: number | null;
}

function analysed(spec: MoveSpec, index: number): AnalyzedMove {
  const fenAfter = spec.fenAfter ?? OPENING_FEN;
  const beforeLines = spec.before === null && !spec.beforeMate ? [] : [line(spec.before, spec.beforeMate ?? null)];
  const afterLines = spec.after === null && !spec.afterMate ? [] : [line(spec.after, spec.afterMate ?? null)];
  const whiteBefore = winPercent(spec.before, spec.beforeMate ?? null);
  const whiteAfter = winPercent(spec.after, spec.afterMate ?? null);
  return {
    moveNumber: Math.floor(index / 2) + 1,
    color: spec.color,
    san: "e4",
    fen: fenAfter,
    from: "e2",
    to: "e4",
    classification: "best",
    evalBefore: evaluation(START, ...beforeLines),
    evalAfter: evaluation(fenAfter, ...afterLines),
    winPercentBefore: winPercentFor(spec.color, whiteBefore),
    winPercentAfter: winPercentFor(spec.color, whiteAfter),
    winPercentLost: 0,
    moveAccuracy: 100,
    isBestMove: true,
    bestMoveSan: null,
  };
}

/**
 * A game from consecutive White's-perspective scores: scores[0] is the start
 * position, scores[i + 1] the position after move i, and every move's "before"
 * is the previous move's "after". Colours alternate from `firstColor`.
 */
function gameOf(scores: number[], fens: string[] = [], firstColor: "w" | "b" = "w"): AnalyzedMove[] {
  return scores.slice(1).map((after, i) => {
    const before = scores[i] as number;
    const color: "w" | "b" = (i % 2 === 0) === (firstColor === "w") ? "w" : "b";
    return analysed({ color, before, after, fenAfter: fens[i] }, i);
  });
}

// ---------------------------------------------------------------------------
// Centipawn loss
// ---------------------------------------------------------------------------

test("centipawn loss along one evaluation sequence, by hand", () => {
  // Scores after each move, White's view, the start position first:
  //   1. w: 15 -> 40   the mover's score rose: loss 0
  //   2. b: 40 -> 90   Black's score fell by 50
  //   3. w: 90 -> 20   White's score fell by 70
  //   4. b: 20 -> -30  Black's score ROSE by 50: loss 0
  assert.deepEqual(centipawnLosses(gameOf([15, 40, 90, 20, -30])), [0, 50, 70, 0]);
});

test("the first move is measured from the engine's own reading of the start, not from a fixed +15", () => {
  // lila `Analysis.infosWithInitial` puts the engine's `initialScore` in front of the sequence;
  // the old fixed +15cp (`evals.legacyInitial`) is only a fallback for analyses stored without one.
  const engineSaysEqual = analysed({ color: "w", before: 15, after: 10 }, 0);
  assert.deepEqual(centipawnLosses([engineSaysEqual]), [5]);
  // Had the fixed +15 been used, this move would have lost 5; from the engine's +500 it lost 490.
  const engineSaysBetter = analysed({ color: "w", before: 500, after: 10 }, 0);
  assert.deepEqual(centipawnLosses([engineSaysBetter]), [490]);
});

test("scores are capped at ±1000 before the difference is taken", () => {
  // +1500 and then +2000 are both "+1000": uncapped, Black's move would have lost 500.
  assert.deepEqual(centipawnLosses(gameOf([15, 1500, 2000])), [0, 0]);
  // From a modest +30, White blunders into a 1500-for-Black position: the cap is applied to
  // each score, so the loss is measured between +1000 and -1000.
  assert.deepEqual(centipawnLosses(gameOf([15, 30, 1500, -1500])), [0, 970, 2000]);
  // The start position's reading is capped too.
  assert.deepEqual(centipawnLosses(gameOf([2500, 1000])), [0]);
});

test("a forced mate counts as exactly the cap, near or far, and a checkmate as a win", () => {
  const toMate: AnalyzedMove[] = [
    analysed({ color: "w", before: 15, after: 0, afterMate: 12 }, 0), // White finds a mate in 12: +1000
    analysed({ color: "b", before: 0, beforeMate: 12, after: 0, afterMate: 3 }, 1), // closer, still +1000 for White: no loss
    analysed({ color: "w", before: 0, beforeMate: 3, after: 0, afterMate: -2 }, 2), // White walks into a mate: -1000
  ];
  assert.deepEqual(centipawnLosses(toMate), [0, 0, 2000]);

  const checkmate = (winner: "w" | "b") =>
    evaluation(KPK_FEN, line(null, 0, { terminal: { kind: "checkmate", winner } }));
  const mating = analysed({ color: "w", before: 300, after: null }, 0);
  mating.evalAfter = checkmate("w");
  assert.deepEqual(centipawnLosses([mating]), [0]);
  const mated = analysed({ color: "b", before: 300, after: null }, 1);
  mated.evalAfter = checkmate("w");
  // Black is mated: the mover's score goes from -300 to -1000.
  assert.deepEqual(centipawnLosses([mated]), [700]);
});

test("a missing evaluation gives null for the moves it touches; a scan in progress counts only what it has", () => {
  const moves: Array<AnalyzedMove | undefined> = gameOf([15, 40, 90, 20]);
  const second = moves[1];
  assert.ok(second);
  moves[1] = { ...second, evalAfter: evaluation(OPENING_FEN) }; // no line after Black's move
  // Move 0 is fine; move 1 has no "after", and move 2 therefore has no "before".
  assert.deepEqual(centipawnLosses(moves), [0, null, null]);
  // Holes after the analysed prefix are ignored.
  assert.deepEqual(centipawnLosses([moves[0], undefined, moves[2]]), [0]);
  assert.deepEqual(centipawnLosses([]), []);
});

// ---------------------------------------------------------------------------
// Insights per phase
// ---------------------------------------------------------------------------

// Positions 0..6 are START, then these FENs: TEN_FEN first appears at position 3 (the middlegame
// starts there) and KPK_FEN at position 5 (the endgame). A move belongs to the phase of the position
// it ARRIVES at (lila's rule), so plies 0-1 are opening moves, plies 2-3 middlegame moves and plies
// 4-5 endgame moves; colours alternate w b w b w b.
const PHASED_FENS = [OPENING_FEN, OPENING_FEN, TEN_FEN, TEN_FEN, KPK_FEN, KPK_FEN];
// White's-view scores of those seven positions, chosen so every phase has real losses:
//   ply0 w 15 -> 0    loss 15      ply1 b 0 -> 50     loss 50      ply2 w 50 -> 20   loss 30
//   ply3 b 20 -> 120  loss 100     ply4 w 120 -> 60   loss 60      ply5 b 60 -> 160  loss 100
const PHASED_SCORES = [15, 0, 50, 20, 120, 60, 160];
const PHASED_DIVISION = { middle: 3, end: 5, positions: 7 };

function insightsFor(moves: AnalyzedMove[], startFen = START) {
  return computeGameInsights(
    startFen,
    PHASED_FENS.map((fen) => ({ fen })),
    moves
  );
}

function near(actual: number, expected: number, what: string, tolerance = 1e-9): void {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected}, got ${actual}`);
}

test("insights put every move in the phase of the position it arrives at", () => {
  const insights = insightsFor(gameOf(PHASED_SCORES, PHASED_FENS));
  assert.deepEqual(insights.division, PHASED_DIVISION);
  const counts = (side: typeof insights.white) => [
    side.phases.opening.moves,
    side.phases.middlegame.moves,
    side.phases.endgame.moves,
  ];
  // Plies 0-1 arrive in the opening (positions 1-2), plies 2-3 in the middlegame (3-4), plies 4-5 in the endgame (5-6).
  assert.deepEqual(counts(insights.white), [1, 1, 1]); // plies 0 | 2 | 4
  assert.deepEqual(counts(insights.black), [1, 1, 1]); // plies 1 | 3 | 5
  assert.equal(insights.white.moves, 3);
  assert.equal(insights.black.moves, 3);
});

test("insights: ACPL is the mean loss of exactly the moves in its group", () => {
  const insights = insightsFor(gameOf(PHASED_SCORES, PHASED_FENS));
  const acpl = (side: typeof insights.white) => [
    side.phases.opening.acpl,
    side.phases.middlegame.acpl,
    side.phases.endgame.acpl,
  ];
  assert.equal(insights.white.acpl, 35); // (15 + 30 + 60) / 3
  // Ply 2 (loss 30) is the move INTO the middlegame, so it is a middlegame move, not an opening one.
  assert.deepEqual(acpl(insights.white), [15, 30, 60]);
  assert.equal(insights.black.acpl, (50 + 100 + 100) / 3);
  assert.deepEqual(acpl(insights.black), [50, 100, 100]);
});

test("insights: whole-game accuracy is the same number the review shows", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const insights = insightsFor(moves);
  const headline = gameAccuracy(moves);
  assert.equal(insights.white.accuracy, headline.white);
  assert.equal(insights.black.accuracy, headline.black);
});

test("insights: accuracy starts from the engine's own reading of the start position, exactly like the headline", () => {
  // The engine reads the start as +3.00 and White's first move takes it to +1.00: a 16-point drop.
  // (Lichess's old fixed +15cp start, which would have made that move free, is no longer used.)
  const moves = gameOf([300, 100, 110, 100, 120, 100, 130], PHASED_FENS);
  const insights = insightsFor(moves);
  const headline = gameAccuracy(moves);
  assert.equal(insights.white.accuracy, headline.white);
  assert.equal(insights.black.accuracy, headline.black);

  const first = weightedMoveAccuracies(moves)[0];
  assert.ok(first && first.accuracy < 60, `the first move gave up real ground (accuracy ${first?.accuracy})`);

  // Measured from the legacy +15cp instead, that same move would have cost nothing — so the two
  // readings really are told apart.
  const legacy = weightedMoveAccuracies(moves, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT })[0];
  assert.equal(legacy?.accuracy, 100);
  assert.notEqual(
    gameAccuracy(moves, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT }).white,
    headline.white,
    "the engine's start reading is what the score is built on"
  );

  // The start position does not matter to the number itself, only to the phase division.
  const custom = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
  assert.equal(insightsFor(moves, custom).white.accuracy, insights.white.accuracy);
});

test("insights: a phase's accuracy is scored on that phase's own moves, from where the previous phase ended", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const insights = insightsFor(moves);

  // The opening is plies 0-1, started from the engine's reading of the start position (+15).
  const opening = gameAccuracy(moves.slice(0, 2));
  // The middlegame is plies 2-3, started from the position the opening left behind (+50, White's view).
  const middlegame = gameAccuracy(moves.slice(2, 4), { startWhiteWinPercent: winPercent(50, null) });
  // The endgame is plies 4-5, started from the position after ply 3 (+120).
  const endgame = gameAccuracy(moves.slice(4, 6), { startWhiteWinPercent: winPercent(120, null) });

  assert.deepEqual(phaseAccuracies(insights.division, moves), { opening, middlegame, endgame });
  for (const [color, side] of [
    ["white", insights.white],
    ["black", insights.black],
  ] as const) {
    assert.equal(side.phases.opening.accuracy, opening[color]);
    assert.equal(side.phases.middlegame.accuracy, middlegame[color]);
    assert.equal(side.phases.endgame.accuracy, endgame[color]);
  }
  // The three phases really do differ here, so the grouping is being exercised.
  const rounded = [opening.white, middlegame.white, endgame.white].map(Math.round);
  assert.equal(new Set(rounded).size, 3, `phases should differ: ${rounded.join(", ")}`);
});

test("phaseAccuracies: the first move of a phase is judged from the evaluation the previous phase ended on", () => {
  // Lichess has ONE evaluation per position, so the slice for the middlegame begins with the evaluation
  // of the last opening position, not with whatever the first middlegame move says about its own "before".
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const second = moves[2];
  assert.ok(second);
  moves[2] = { ...second, winPercentBefore: winPercent(900, null) }; // an inconsistent "before": +900 instead of +50

  const got = phaseAccuracies(PHASED_DIVISION, moves).middlegame;
  const fromPreviousPhase = gameAccuracy(moves.slice(2, 4), { startWhiteWinPercent: winPercent(50, null) });
  const fromOwnBefore = gameAccuracy(moves.slice(2, 4));
  assert.deepEqual(got, fromPreviousPhase);
  assert.notDeepEqual(got, fromOwnBefore, "the inconsistent 'before' must not be what the phase is built on");
});

test("phaseAccuracies: a phase needs a move from each player, or neither player gets a number for it", () => {
  // 12 moves, the middlegame from position 2 and the endgame from position 12: ply 0 is the only opening
  // move (White's), ply 11 the only endgame move (Black's) and the plies between are the middlegame.
  const moves = gameOf([15, 20, 10, 30, 25, 40, 35, 50, 45, 60, 55, 70, 65]);
  const got = phaseAccuracies({ middle: 2, end: 12, positions: 13 }, moves);
  assert.equal(got.opening, null);
  assert.equal(got.endgame, null);
  assert.notEqual(got.middlegame, null);

  // With one more move in each, both players have moved in the opening and in the endgame.
  const wider = phaseAccuracies({ middle: 3, end: 11, positions: 13 }, moves);
  assert.notEqual(wider.opening, null);
  assert.notEqual(wider.middlegame, null);
  assert.notEqual(wider.endgame, null);
});

test("phaseAccuracies: no middlegame, no per-phase accuracy at all (Lichess: `div.middle.so`)", () => {
  const moves = gameOf([15, 40, 90, 20, -30]);
  const none = { opening: null, middlegame: null, endgame: null };
  assert.deepEqual(phaseAccuracies({ middle: null, end: null, positions: 5 }, moves), none);
  // An endgame marker without a middlegame one (the divider drops a middlegame that would not come
  // before the endgame) does not make up for it.
  assert.deepEqual(phaseAccuracies({ middle: null, end: 2, positions: 5 }, moves), none);
  assert.deepEqual(phaseAccuracies(PHASED_DIVISION, []), none);
});

test("phaseAccuracies: moves after the first hole are not read (a scan in progress)", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const holey = [moves[0], moves[1], moves[2], moves[3], undefined, moves[5]];
  assert.deepEqual(phaseAccuracies(PHASED_DIVISION, holey), phaseAccuracies(PHASED_DIVISION, moves.slice(0, 4)));
  assert.equal(phaseAccuracies(PHASED_DIVISION, holey).endgame, null);
});

test("phaseAccuracies: a game where Black moves first is the same game with the colours swapped", () => {
  const scores = [-60, -92, -85, -44, -43, 235, 219, 166, 182, 213, 239, 244, 210, 197, 247]; // 14 moves
  const division = { middle: 5, end: 11, positions: 15 };
  const blackFirst = phaseAccuracies(division, gameOf(scores, [], "b"));
  // The mirror image: White moves first and every score changes sign, so each mover sees the same numbers.
  const mirrored = phaseAccuracies(
    division,
    gameOf(
      scores.map((score) => -score),
      [],
      "w"
    )
  );
  for (const phase of GAME_PHASES) {
    const a = blackFirst[phase];
    const b = mirrored[phase];
    assert.ok(a && b, `${phase} is scored in both games`);
    near(a.white, b.black, `${phase}: White in the Black-first game`);
    near(a.black, b.white, `${phase}: Black in the Black-first game`);
  }
});

test("insights: a game that never leaves the opening has no per-phase accuracy, as on Lichess, but keeps its other numbers", () => {
  const moves = gameOf([15, 40, 90, 20, -30]); // every FEN is OPENING_FEN
  const insights = computeGameInsights(
    START,
    moves.map((m) => ({ fen: m.fen })),
    moves
  );
  assert.deepEqual(insights.division, { middle: null, end: null, positions: 5 });
  const headline = gameAccuracy(moves);
  assert.equal(insights.white.accuracy, headline.white);
  assert.equal(insights.black.accuracy, headline.black);
  for (const side of [insights.white, insights.black]) {
    assert.equal(side.phases.opening.accuracy, null, "Lichess shows no phase accuracy without a middlegame");
    assert.equal(side.phases.opening.moves, side.moves);
    assert.equal(side.phases.opening.acpl, side.acpl);
    assert.equal(side.phases.middlegame.moves + side.phases.endgame.moves, 0);
  }
});

test("insights while a scan is still running: the phases come from the whole game, the numbers from what is analysed", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS).slice(0, 3); // plies 0-2 only
  const insights = insightsFor(moves);
  assert.deepEqual(insights.division, PHASED_DIVISION);
  assert.equal(insights.white.moves, 2);
  assert.equal(insights.black.moves, 1);
  // Ply 2 is the move into the middlegame; nothing after it has been analysed yet.
  assert.equal(insights.white.phases.middlegame.moves, 1);
  assert.equal(insights.black.phases.middlegame.moves, 0);
  assert.equal(insights.white.acpl, 22.5); // (15 + 30) / 2
  assert.equal(insights.white.phases.middlegame.acpl, 30);
  // Lichess scores a phase once both players have moved in it: the opening is complete, but the middlegame
  // has only White's move so far.
  assert.notEqual(insights.white.phases.opening.accuracy, null);
  assert.notEqual(insights.black.phases.opening.accuracy, null);
  assert.equal(insights.white.phases.middlegame.accuracy, null);
  assert.equal(insights.black.phases.middlegame.accuracy, null);
});

test("insights for a game with no analysed moves: perfect-by-default accuracy, no ACPL", () => {
  const insights = insightsFor([]);
  assert.equal(insights.white.accuracy, 100);
  assert.equal(insights.white.acpl, null);
  assert.equal(insights.white.moves, 0);
  assert.deepEqual(insights.black.phases.opening, { moves: 0, accuracy: null, acpl: null, meanWinPercentLost: null });
});

// ---------------------------------------------------------------------------
// Which moves each phase covers
// ---------------------------------------------------------------------------

/** Ten plies, moves 1 to 5. */
const TEN_PLIES = Array.from({ length: 10 }, (_, ply) => ({ moveNumber: Math.floor(ply / 2) + 1 }));

test("phase ranges: the moves played in each phase, by the position each one arrives at", () => {
  // Positions 1-3 are the opening, 4-7 the middlegame, 8-10 the endgame (position 0 is the start, which no
  // move arrives at): plies 0-2, 3-6 and 7-9.
  const ranges = phaseMoveRanges({ middle: 4, end: 8, positions: 11 }, TEN_PLIES);
  assert.deepEqual(ranges.opening, { firstMove: 1, lastMove: 2, plies: 3 });
  assert.deepEqual(ranges.middlegame, { firstMove: 2, lastMove: 4, plies: 4 });
  assert.deepEqual(ranges.endgame, { firstMove: 4, lastMove: 5, plies: 3 });
});

test("phase ranges: a phase can start in the middle of a move", () => {
  // The middlegame begins at position 4: ply 3 (Black's 2nd move) is the first move that arrives in it.
  const ranges = phaseMoveRanges({ middle: 4, end: null, positions: 11 }, TEN_PLIES);
  assert.deepEqual(ranges.opening, { firstMove: 1, lastMove: 2, plies: 3 });
  assert.deepEqual(ranges.middlegame, { firstMove: 2, lastMove: 5, plies: 7 });
  assert.equal(ranges.endgame, null);
});

test("phase ranges: a phase that never happened is null", () => {
  const noMarkers = phaseMoveRanges({ middle: null, end: null, positions: 11 }, TEN_PLIES);
  assert.deepEqual(noMarkers.opening, { firstMove: 1, lastMove: 5, plies: 10 });
  assert.equal(noMarkers.middlegame, null);
  assert.equal(noMarkers.endgame, null);

  // A game that starts in a middlegame position has no opening move at all.
  const fromTheStart = phaseMoveRanges({ middle: 0, end: null, positions: 11 }, TEN_PLIES);
  assert.equal(fromTheStart.opening, null);
  assert.deepEqual(fromTheStart.middlegame, { firstMove: 1, lastMove: 5, plies: 10 });
});

test("phase ranges: move numbers are the game's own, so a game from a custom position keeps its numbering", () => {
  const late = [{ moveNumber: 31 }, { moveNumber: 31 }, { moveNumber: 32 }];
  // Ply 0 arrives at position 1 (the middlegame), plies 1-2 at positions 2-3 (the endgame).
  const ranges = phaseMoveRanges({ middle: 0, end: 2, positions: 4 }, late);
  assert.deepEqual(ranges.middlegame, { firstMove: 31, lastMove: 31, plies: 1 });
  assert.deepEqual(ranges.endgame, { firstMove: 31, lastMove: 32, plies: 2 });
});

test("phase ranges: no moves, no ranges", () => {
  assert.deepEqual(phaseMoveRanges({ middle: null, end: null, positions: 1 }, []), {
    opening: null,
    middlegame: null,
    endgame: null,
  });
});
