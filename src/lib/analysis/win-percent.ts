/**
 * Win probability, per-move accuracy and whole-game accuracy — the same
 * numbers Lichess computes, so a game scored here lines up with the same game
 * on lichess.org (given the same engine evaluations).
 *
 * Everything below was read from Lichess's open-source code:
 *  - scalachess `eval.scala`: centipawns are capped at ±1000 (`Cp.CEILING`)
 *    before they become win chances; a mate counts as exactly that ceiling,
 *    with the mate's sign, no matter how far away the mate is
 *    (`WinPercent.fromMate`); and the standard starting position is worth
 *    +15cp (`Cp.initial`).
 *  - lila `AccuracyPercent.scala`: the per-move accuracy formula
 *    (`fromWinPercents`) and the game-level aggregation (`gameAccuracy`).
 *
 * Two things this app does NOT take from Lichess: its Stockfish (Lichess's
 * servers search about two million nodes per position; the browser engine
 * searches to a depth), and Chess.com's accuracy formula, which is private.
 * So the maths is the same as Lichess's, while the evaluations feeding it are
 * the browser engine's — expect close numbers, not identical ones.
 */

import type { EngineLine } from "@/types/chess";

/** scalachess `Cp.CEILING`: centipawns are capped at ±1000 before they are
 *  turned into win chances. */
export const CP_CEILING = 1000;

/** scalachess `Cp.initial`: the evaluation Lichess assumes for the standard
 *  starting position, instead of asking the engine about it. */
export const INITIAL_CP = 15;

/** lila's logistic steepness (`WinPercent.MULTIPLIER`). */
const WIN_CHANCES_MULTIPLIER = -0.00368208;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Winning chances in [-1, +1] for the side a centipawn score is expressed for
 * (lila `WinPercent.winningChances`, applied to a cp already capped at the
 * ceiling). Lichess judges Inaccuracy / Mistake / Blunder on this scale (see
 * lichess-judgement.ts); win% is simply `50 + 50 * winningChances`.
 */
export function winningChances(cp: number): number {
  const capped = clamp(cp, -CP_CEILING, CP_CEILING);
  return clamp(2 / (1 + Math.exp(WIN_CHANCES_MULTIPLIER * capped)) - 1, -1, 1);
}

/**
 * Win probability (0-100) for the side the score is expressed for — i.e. pass
 * a White's-perspective cp/mate to get White's win%.
 *
 * A mate is the ceiling with the mate's sign, so mate-in-1 and mate-in-40 are
 * the same ~97.5%, exactly like +10 pawns (Lichess does this too). Lichess's
 * own number is what an accuracy score has to be built from; the eval bar
 * shows a mate as a full bar through lineDisplayWinPercent instead.
 *
 * `mate === 0` (an already-checkmated position) is deliberately NOT
 * meaningful here: zero has no sign, so it reads as 0cp (50%). Use
 * lineWhiteWinPercent, which reads the winner from the line's `terminal`
 * field instead.
 */
export function winPercent(cp: number | null, mate: number | null): number {
  const effectiveCp = mate !== null ? Math.sign(mate) * CP_CEILING : (cp ?? 0);
  return 50 + 50 * winningChances(effectiveCp);
}

/** White's win% for the standard starting position under Lichess's assumed +15cp. */
export const INITIAL_WHITE_WIN_PERCENT = winPercent(INITIAL_CP, null);

const STANDARD_START_PLACEMENT = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR";

/** Is this the ordinary starting position (move counters don't matter)? */
export function isStandardStartFen(fen: string): boolean {
  const [placement, turn, castling, enPassant] = fen.trim().split(/\s+/);
  return (
    placement === STANDARD_START_PLACEMENT && turn === "w" && castling === "KQkq" && (enPassant ?? "-") === "-"
  );
}

/**
 * White's win probability (0-100) for one engine line — the entry point
 * everything that holds a whole EngineLine should use instead of calling
 * winPercent(cp, mate) directly, because it also understands a position that
 * is already over: checkmate is a decided result (100 for the side that
 * delivered it, 0 for the side that was mated) and stalemate is a draw (50).
 * Reading such a line through winPercent(cp, mate) alone would silently
 * turn "the game was just won" into "no idea" (50%) — which is exactly how a
 * mating move used to get labelled a Blunder.
 */
export function lineWhiteWinPercent(line: EngineLine): number {
  const terminal = line.terminal;
  if (terminal) {
    if (terminal.kind === "checkmate") return terminal.winner === "w" ? 100 : 0;
    return 50;
  }
  return winPercent(line.cp, line.mate);
}

/**
 * What the eval bar fills to. Same as lineWhiteWinPercent except a mate fills
 * the bar completely: Lichess's analysis numbers put a mate at the +10 pawns
 * ceiling (~97.5%), which would leave a visible sliver of the loser's colour
 * on a bar that is announcing "#3".
 */
export function lineDisplayWinPercent(line: EngineLine): number {
  if (!line.terminal && line.mate !== null && line.mate !== 0) return line.mate > 0 ? 100 : 0;
  return lineWhiteWinPercent(line);
}

/** Flips a White's-perspective win% to the given color's own perspective. */
export function winPercentFor(color: "w" | "b", whiteWinPercent: number): number {
  return color === "w" ? whiteWinPercent : 100 - whiteWinPercent;
}

/**
 * Per-move accuracy from the win% a move gave up, via lila's
 * `AccuracyPercent.fromWinPercents`: a move that doesn't lose win% is 100;
 * otherwise `103.1668100711649 * exp(-0.04354415386753951 * winDiff) -
 * 3.166924740191411`, PLUS the "+1 uncertainty bonus (due to imperfect
 * analysis)" their source adds before the final [0, 100] clamp — a fixed
 * per-move point that is easy to drop by only porting the exponential part
 * (an earlier version of this file did exactly that), and whose absence
 * compounds into a visibly lower game-wide score across a whole game.
 */
export function moveAccuracyFromLoss(winPercentLost: number): number {
  if (winPercentLost <= 0) return 100;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * winPercentLost) - 3.166924740191411;
  return clamp(raw + 1, 0, 100);
}

/**
 * Generalized (Hölder) power mean of a list of non-negative numbers.
 * p = 1 is the arithmetic mean; p = -1 is the harmonic mean (pulled down
 * hard by any low values); p = 0 is the geometric mean.
 *
 * A zero in the list takes a harmonic or geometric mean all the way to 0 (its
 * mathematical limit). Note that this is NOT what Lichess's accuracy uses for
 * its harmonic term — see `harmonicMean` (which floors each value) for that.
 */
export function powerMean(values: number[], p: number): number {
  if (values.length === 0) return 0;
  if (p <= 0 && values.some((v) => v <= 0)) return 0;
  if (p === 0) {
    const logSum = values.reduce((sum, v) => sum + Math.log(v), 0);
    return Math.exp(logSum / values.length);
  }
  const sum = values.reduce((acc, v) => acc + Math.pow(Math.max(v, 0), p), 0);
  return Math.pow(sum / values.length, 1 / p);
}

/**
 * The value every move accuracy is floored at inside the harmonic mean.
 *
 * Provenance, so it can be re-checked: lila's `AccuracyPercent.gameAccuracy`
 * takes `Maths.harmonicMean` from the separate `scalalib` library, and that
 * file could not be opened while building this (searches and fetches for it
 * all failed). Two third-party ports of Lichess's accuracy report that it
 * floors each value at 1 before taking reciprocals: FrankieBiz/ChessBot#8
 * quotes the Scala line `a.size / a.foldLeft(0d)((acc, v) => acc + 1 /
 * Math.max(1, v))` as scalalib's, and Infinite-Chess/infinitechess.org#1177
 * says the same in its description. Both are secondhand (neither links the
 * file), so treat the floor as probable, not proven. This does the same. It only matters for a
 * move that gave up almost the whole game (accuracy below 1, i.e. a win%
 * drop of roughly 80+): without the floor that single move would force the
 * player's whole-game score to exactly 0 in the harmonic half. Set this to 0
 * to get the plain mathematical harmonic mean back.
 */
export const HARMONIC_FLOOR = 1;

/**
 * Harmonic mean n / Σ(1/max(v, floor)). With the default floor a zero (or any
 * value under 1) counts as 1, so one catastrophic move drags the mean down hard
 * without annihilating it. Empty input gives 0; a floor of 0 restores the
 * plain harmonic mean (any zero then gives exactly 0).
 */
export function harmonicMean(values: readonly number[], floor: number = HARMONIC_FLOOR): number {
  if (values.length === 0) return 0;
  let reciprocalSum = 0;
  for (const v of values) {
    const x = Math.max(v, floor);
    if (x <= 0) return 0;
    reciprocalSum += 1 / x;
  }
  return values.length / reciprocalSum;
}

/**
 * Population standard deviation (divides by n). The lila source for this
 * helper was not re-read, so n versus n-1 is unconfirmed; if Lichess uses n-1
 * the game accuracy moves by about 0.1 point on average (see the README).
 */
function standardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

/** The minimum a whole-game accuracy function needs per move — deliberately
 *  a subset of AnalyzedMove (rather than importing that type from
 *  types/chess.ts) so this module has no dependency on the app's move
 *  shape beyond what the algorithm actually reads. */
export interface AccuracyMoveInput {
  color: "w" | "b";
  /** This move's own mover-perspective win% before it was played. Only read
   *  for the very first move, and only when no start win% is given. */
  winPercentBefore: number;
  /** This move's own mover-perspective win% after it was played. */
  winPercentAfter: number;
}

export interface GameAccuracyOptions {
  /** White's win% for the position the game started from. Lichess uses a
   *  fixed +15cp for the standard starting position (`Cp.initial`) rather
   *  than what the engine says about it, so pass INITIAL_WHITE_WIN_PERCENT for
   *  such games (see accuracyForGame). Left out, the first move's own "before"
   *  evaluation is used. */
  startWhiteWinPercent?: number;
}

/** One move's accuracy together with the volatility weight of the window it
 *  falls in — everything `combineAccuracies` needs, so a game can be summed up
 *  as a whole or in parts (per player, per phase). */
export interface WeightedMoveAccuracy {
  color: "w" | "b";
  accuracy: number;
  weight: number;
}

/**
 * Every move's accuracy and volatility weight, ported from lila's
 * `AccuracyPercent.gameAccuracy` (the part before the two players' scores are
 * summed up):
 *
 * 1. Build one White's-perspective win% sequence for the whole game (n+1
 *    values for n moves: the starting position, then the result of each
 *    move). Every move's accuracy comes from two neighbouring values of this
 *    one sequence — one evaluation per position, the way Lichess has it.
 * 2. Window size = total plies / 10, clamped to [2, 8]. The first
 *    `windowSize - 2` windows are all just the game's very first window
 *    (Lichess's own padding for the sliding window's start-of-game edge
 *    effect), followed by the real sliding windows — this produces
 *    exactly one window per move, in order.
 * 3. Each window's standard deviation, clamped to [0.5, 12], is that
 *    stretch's volatility weight — quiet, stable stretches count for less;
 *    sharp, swingy ones count for more.
 */
export function weightedMoveAccuracies(
  moves: readonly AccuracyMoveInput[],
  options: GameAccuracyOptions = {}
): WeightedMoveAccuracy[] {
  const first = moves[0];
  if (!first) return [];

  const whiteOf = (color: "w" | "b", moverWinPercent: number) =>
    color === "w" ? moverWinPercent : 100 - moverWinPercent;

  const sequence: number[] = [options.startWhiteWinPercent ?? whiteOf(first.color, first.winPercentBefore)];
  for (const m of moves) sequence.push(whiteOf(m.color, m.winPercentAfter));

  const windowSize = clamp(Math.floor(moves.length / 10), 2, 8);
  const n = sequence.length;
  const padCount = Math.max(0, Math.min(windowSize, n) - 2);
  const firstWindow = sequence.slice(0, windowSize);

  const windows: number[][] = [];
  for (let i = 0; i < padCount; i++) windows.push(firstWindow);
  for (let start = 0; start + windowSize <= n; start++) {
    windows.push(sequence.slice(start, start + windowSize));
  }
  // Defensive fallback for degenerate very-short sequences where the loops
  // above produce no windows at all (shouldn't happen given the clamps
  // above, but never worth a crash over) — treat the whole thing as one.
  if (windows.length === 0) windows.push(sequence);

  const weights = windows.map((w) => clamp(standardDeviation(w), 0.5, 12));
  const fallbackWeight = weights[weights.length - 1] ?? 1;

  return moves.map((m, i) => {
    const before = sequence[i] ?? 50;
    const after = sequence[i + 1] ?? before;
    // `fromWinPercents(color.fold(prev, next), color.fold(next, prev))`: for
    // White the drop is prev - next, for Black (whose win% is 100 - White's)
    // it is next - prev.
    const accuracy = moveAccuracyFromLoss(m.color === "w" ? before - after : after - before);
    return { color: m.color, accuracy, weight: weights[i] ?? fallbackWeight };
  });
}

/**
 * A player's score from their moves' accuracies: the average of (a) the
 * volatility-weighted mean and (b) the harmonic mean with Lichess's floor of 1
 * (see `harmonicMean`; one bad move drags it down hard — the way real accuracy
 * scores behave). 100 when there are no moves. Used for a whole game and, over just a phase's moves, for a phase.
 */
export function combineAccuracies(items: ReadonlyArray<{ accuracy: number; weight: number }>): number {
  if (items.length === 0) return 100;
  const plain = items.map((item) => item.accuracy);
  const weightSum = items.reduce((s, item) => s + item.weight, 0);
  const weightedMean =
    weightSum > 0
      ? items.reduce((s, item) => s + item.accuracy * item.weight, 0) / weightSum
      : powerMean(plain, 1);
  const harmonic = harmonicMean(plain);
  return clamp((weightedMean + harmonic) / 2, 0, 100);
}

/**
 * Game-level accuracy for both players in one pass, ported from lila's
 * `AccuracyPercent.gameAccuracy` — each color's final score is
 * `combineAccuracies` of their own moves (see `weightedMoveAccuracies` for the
 * windowing and weights).
 */
export function gameAccuracy(
  moves: readonly AccuracyMoveInput[],
  options: GameAccuracyOptions = {}
): { white: number; black: number } {
  const items = weightedMoveAccuracies(moves, options);
  return {
    white: combineAccuracies(items.filter((item) => item.color === "w")),
    black: combineAccuracies(items.filter((item) => item.color === "b")),
  };
}

/**
 * gameAccuracy for a game that started from `startFen`: the standard starting
 * position gets Lichess's fixed +15cp, any other start uses the engine's own
 * evaluation of it.
 */
export function accuracyForGame(
  startFen: string,
  moves: readonly AccuracyMoveInput[]
): { white: number; black: number } {
  return gameAccuracy(moves, {
    startWhiteWinPercent: isStandardStartFen(startFen) ? INITIAL_WHITE_WIN_PERCENT : undefined,
  });
}
