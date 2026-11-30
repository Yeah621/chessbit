/**
 * Tests for the game statistics: Lichess-style average centipawn loss and the
 * per-phase accuracy / ACPL breakdown (game-stats.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { centipawnLosses, computeGameInsights, phaseMoveRanges } from "@/lib/analysis/game-stats";
import {
  INITIAL_WHITE_WIN_PERCENT,
  accuracyForGame,
  combineAccuracies,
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
  // The standard start counts as +15. Scores after each move, White's view:
  //   1. w: 15 -> 40   the mover's score rose: loss 0
  //   2. b: 40 -> 90   Black's score fell by 50
  //   3. w: 90 -> 20   White's score fell by 70
  //   4. b: 20 -> -30  Black's score ROSE by 50: loss 0
  assert.deepEqual(centipawnLosses(START, gameOf([15, 40, 90, 20, -30])), [0, 50, 70, 0]);
});

test("the first move of a standard game is measured from +15, whatever the engine said about the start", () => {
  const first = analysed({ color: "w", before: 500, after: 10 }, 0); // the engine's "before" is ignored
  assert.deepEqual(centipawnLosses(START, [first]), [5]); // 15 - 10
});

test("a custom start position uses the engine's own evaluation of it", () => {
  const first = analysed({ color: "w", before: 80, after: 60 }, 0);
  assert.deepEqual(centipawnLosses(KPK_FEN, [first]), [20]);
});

test("scores are capped at ±1000 before the difference is taken", () => {
  // +1500 and then +2000 are both "+1000": uncapped, Black's move would have lost 500.
  assert.deepEqual(centipawnLosses(START, gameOf([15, 1500, 2000])), [0, 0]);
  // From a modest +30, White blunders into a 1500-for-Black position: the cap is applied to
  // each score, so the loss is measured between +1000 and -1000.
  assert.deepEqual(centipawnLosses(START, gameOf([15, 30, 1500, -1500])), [0, 970, 2000]);
});

test("a forced mate counts as exactly the cap, near or far, and a checkmate as a win", () => {
  const toMate: AnalyzedMove[] = [
    analysed({ color: "w", before: 15, after: 0, afterMate: 12 }, 0), // White finds a mate in 12: +1000
    analysed({ color: "b", before: 0, beforeMate: 12, after: 0, afterMate: 3 }, 1), // closer, still +1000 for White: no loss
    analysed({ color: "w", before: 0, beforeMate: 3, after: 0, afterMate: -2 }, 2), // White walks into a mate: -1000
  ];
  assert.deepEqual(centipawnLosses(START, toMate), [0, 0, 2000]);

  const checkmate = (winner: "w" | "b") =>
    evaluation(KPK_FEN, line(null, 0, { terminal: { kind: "checkmate", winner } }));
  const mating = analysed({ color: "w", before: 300, after: null }, 0);
  mating.evalAfter = checkmate("w");
  assert.deepEqual(centipawnLosses(KPK_FEN, [mating]), [0]);
  const mated = analysed({ color: "b", before: 300, after: null }, 1);
  mated.evalAfter = checkmate("w");
  // Black is mated: the mover's score goes from -300 to -1000.
  assert.deepEqual(centipawnLosses(KPK_FEN, [mated]), [700]);
});

test("a missing evaluation gives null for the moves it touches; a scan in progress counts only what it has", () => {
  const moves: Array<AnalyzedMove | undefined> = gameOf([15, 40, 90, 20]);
  const second = moves[1];
  assert.ok(second);
  moves[1] = { ...second, evalAfter: evaluation(OPENING_FEN) }; // no line after Black's move
  // Move 0 is fine; move 1 has no "after", and move 2 therefore has no "before".
  assert.deepEqual(centipawnLosses(START, moves), [0, null, null]);
  // Holes after the analysed prefix are ignored.
  assert.deepEqual(centipawnLosses(START, [moves[0], undefined, moves[2]]), [0]);
  assert.deepEqual(centipawnLosses(START, []), []);
});

// ---------------------------------------------------------------------------
// Insights per phase
// ---------------------------------------------------------------------------

// Positions 0..6 are START, then these FENs: TEN_FEN first appears at position 3 (the middlegame
// starts there) and KPK_FEN at position 5 (the endgame). Plies 0-2 are opening moves, 3-4
// middlegame, 5 endgame; colours alternate w b w b w b.
const PHASED_FENS = [OPENING_FEN, OPENING_FEN, TEN_FEN, TEN_FEN, KPK_FEN, KPK_FEN];
// White's-view scores of those seven positions, chosen so every phase has real losses:
//   ply0 w 15 -> 0    loss 15      ply1 b 0 -> 50     loss 50      ply2 w 50 -> 20   loss 30
//   ply3 b 20 -> 120  loss 100     ply4 w 120 -> 60   loss 60      ply5 b 60 -> 160  loss 100
const PHASED_SCORES = [15, 0, 50, 20, 120, 60, 160];

function insightsFor(moves: AnalyzedMove[], startFen = START) {
  return computeGameInsights(
    startFen,
    PHASED_FENS.map((fen) => ({ fen })),
    moves
  );
}

test("insights put every move in the phase of the position it was played from", () => {
  const insights = insightsFor(gameOf(PHASED_SCORES, PHASED_FENS));
  assert.deepEqual(insights.division, { middle: 3, end: 5, positions: 7 });
  const counts = (side: typeof insights.white) => [
    side.phases.opening.moves,
    side.phases.middlegame.moves,
    side.phases.endgame.moves,
  ];
  assert.deepEqual(counts(insights.white), [2, 1, 0]); // plies 0 and 2 | 4 | -
  assert.deepEqual(counts(insights.black), [1, 1, 1]); // ply 1 | 3 | 5
  assert.equal(insights.white.moves, 3);
  assert.equal(insights.black.moves, 3);
});

test("insights: ACPL is the mean loss of exactly the moves in its group", () => {
  const insights = insightsFor(gameOf(PHASED_SCORES, PHASED_FENS));
  assert.equal(insights.white.acpl, 35); // (15 + 30 + 60) / 3
  assert.equal(insights.white.phases.opening.acpl, 22.5); // (15 + 30) / 2
  assert.equal(insights.white.phases.middlegame.acpl, 60);
  assert.equal(insights.white.phases.endgame.acpl, null, "no White move was played in the endgame");
  assert.equal(insights.black.acpl, (50 + 100 + 100) / 3);
  assert.deepEqual(
    [insights.black.phases.opening.acpl, insights.black.phases.middlegame.acpl, insights.black.phases.endgame.acpl],
    [50, 100, 100]
  );
});

test("insights: whole-game accuracy is the same number the review shows", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const insights = insightsFor(moves);
  const headline = accuracyForGame(START, moves);
  assert.equal(insights.white.accuracy, headline.white);
  assert.equal(insights.black.accuracy, headline.black);
});

test("insights: a standard game's accuracy starts from +15cp whatever the engine said about the start, exactly like the headline", () => {
  // The engine's reading of the start (+3.00) is ignored for the ordinary start position, so White's
  // first move (to +1.00) loses nothing; reading it would make that move a 16-point drop.
  const moves = gameOf([300, 100, 110, 100, 120, 100, 130], PHASED_FENS);
  const insights = insightsFor(moves);
  const headline = accuracyForGame(START, moves);
  assert.equal(insights.white.accuracy, headline.white);
  assert.equal(insights.black.accuracy, headline.black);
  const first = weightedMoveAccuracies(moves, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT })[0];
  assert.equal(first?.accuracy, 100, "the first move did not lose anything measured from +15cp");

  // A game from another position keeps the engine's own reading of it, again like the headline.
  const custom = "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1";
  const fromCustom = insightsFor(moves, custom);
  const customHeadline = accuracyForGame(custom, moves);
  assert.equal(fromCustom.white.accuracy, customHeadline.white);
  assert.equal(fromCustom.black.accuracy, customHeadline.black);
  assert.notEqual(fromCustom.white.accuracy, insights.white.accuracy, "so the two starts really are told apart");
});

test("insights: phase accuracy sums up exactly that phase's moves, with the game's own weights", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS);
  const insights = insightsFor(moves);
  const items = weightedMoveAccuracies(moves, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT });
  const pick = (...plies: number[]) => combineAccuracies(plies.map((ply) => items[ply] as { accuracy: number; weight: number }));
  assert.equal(insights.white.phases.opening.accuracy, pick(0, 2));
  assert.equal(insights.white.phases.middlegame.accuracy, pick(4));
  assert.equal(insights.black.phases.opening.accuracy, pick(1));
  assert.equal(insights.black.phases.middlegame.accuracy, pick(3));
  assert.equal(insights.black.phases.endgame.accuracy, pick(5));
  assert.equal(insights.white.phases.endgame.accuracy, null, "a phase without moves has no accuracy");
  // The three phases really do differ here, so the grouping is being exercised.
  const opening = insights.white.phases.opening.accuracy as number;
  const middlegame = insights.white.phases.middlegame.accuracy as number;
  assert.notEqual(Math.round(opening), Math.round(middlegame));
});

test("insights: a game that stays in one phase has that phase's accuracy and ACPL equal to the whole game's", () => {
  const moves = gameOf([15, 40, 90, 20, -30]); // every FEN is OPENING_FEN
  const insights = computeGameInsights(
    START,
    moves.map((m) => ({ fen: m.fen })),
    moves
  );
  assert.deepEqual(insights.division, { middle: null, end: null, positions: 5 });
  for (const side of [insights.white, insights.black]) {
    assert.equal(side.phases.opening.accuracy, side.accuracy);
    assert.equal(side.phases.opening.acpl, side.acpl);
    assert.equal(side.phases.middlegame.moves + side.phases.endgame.moves, 0);
  }
});

test("insights while a scan is still running: the phases come from the whole game, the numbers from what is analysed", () => {
  const moves = gameOf(PHASED_SCORES, PHASED_FENS).slice(0, 3); // plies 0-2 only
  const insights = insightsFor(moves);
  assert.deepEqual(insights.division, { middle: 3, end: 5, positions: 7 });
  assert.equal(insights.white.moves, 2);
  assert.equal(insights.black.moves, 1);
  assert.equal(insights.white.phases.middlegame.moves, 0);
  assert.equal(insights.white.acpl, 22.5);
});

test("insights for a game with no analysed moves: perfect-by-default accuracy, no ACPL", () => {
  const insights = insightsFor([]);
  assert.equal(insights.white.accuracy, 100);
  assert.equal(insights.white.acpl, null);
  assert.equal(insights.white.moves, 0);
  assert.deepEqual(insights.black.phases.opening, { moves: 0, accuracy: null, acpl: null });
});

// ---------------------------------------------------------------------------
// Which moves each phase covers
// ---------------------------------------------------------------------------

/** Ten plies, moves 1 to 5. */
const TEN_PLIES = Array.from({ length: 10 }, (_, ply) => ({ moveNumber: Math.floor(ply / 2) + 1 }));

test("phase ranges: the moves played in each phase, by the position each was played from", () => {
  // Positions 0-3 are the opening, 4-7 the middlegame, 8-10 the endgame: plies 0-3, 4-7 and 8-9.
  const ranges = phaseMoveRanges({ middle: 4, end: 8, positions: 11 }, TEN_PLIES);
  assert.deepEqual(ranges.opening, { firstMove: 1, lastMove: 2, plies: 4 });
  assert.deepEqual(ranges.middlegame, { firstMove: 3, lastMove: 4, plies: 4 });
  assert.deepEqual(ranges.endgame, { firstMove: 5, lastMove: 5, plies: 2 });
});

test("phase ranges: a phase can start in the middle of a move", () => {
  // The middlegame begins at position 3: ply 3 (Black's 2nd move) is the first move played in it.
  const ranges = phaseMoveRanges({ middle: 3, end: null, positions: 11 }, TEN_PLIES);
  assert.deepEqual(ranges.opening, { firstMove: 1, lastMove: 2, plies: 3 });
  assert.deepEqual(ranges.middlegame, { firstMove: 2, lastMove: 5, plies: 7 });
  assert.equal(ranges.endgame, null);
});

test("phase ranges: a phase that never happened is null", () => {
  const noMarkers = phaseMoveRanges({ middle: null, end: null, positions: 11 }, TEN_PLIES);
  assert.deepEqual(noMarkers.opening, { firstMove: 1, lastMove: 5, plies: 10 });
  assert.equal(noMarkers.middlegame, null);
  assert.equal(noMarkers.endgame, null);

  const fromTheStart = phaseMoveRanges({ middle: 0, end: null, positions: 11 }, TEN_PLIES);
  assert.equal(fromTheStart.opening, null);
  assert.deepEqual(fromTheStart.middlegame, { firstMove: 1, lastMove: 5, plies: 10 });
});

test("phase ranges: move numbers are the game's own, so a game from a custom position keeps its numbering", () => {
  const late = [{ moveNumber: 31 }, { moveNumber: 31 }, { moveNumber: 32 }];
  const ranges = phaseMoveRanges({ middle: 0, end: 2, positions: 4 }, late);
  assert.deepEqual(ranges.middlegame, { firstMove: 31, lastMove: 31, plies: 2 });
  assert.deepEqual(ranges.endgame, { firstMove: 32, lastMove: 32, plies: 1 });
});

test("phase ranges: no moves, no ranges", () => {
  assert.deepEqual(phaseMoveRanges({ middle: null, end: null, positions: 1 }, []), {
    opening: null,
    middlegame: null,
    endgame: null,
  });
});
