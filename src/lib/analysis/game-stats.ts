/**
 * Game statistics a Lichess / Chess.com review shows besides the labels: the
 * average centipawn loss per player, and accuracy / centipawn loss broken
 * down by game phase (opening, middlegame, endgame).
 *
 * Pure functions over the stored analysis — no engine, no UI — so each number
 * can be checked in a test.
 *
 * ACPL follows Lichess's own definition (lila `AccuracyCP.diffsList`, checked
 * against the current source): along the one White's-perspective evaluation
 * sequence of the game (start position, then the result of each move), a move's
 * centipawn loss is how much the mover's score fell, floored at 0, with every
 * score capped at ±1000 and a forced mate counted as exactly that cap. The
 * start position is worth the engine's own reading of it, like in the accuracy
 * score (lila `initialScore`). Lichess rounds the average to a whole number
 * (`Math.round`), and so does the UI.
 *
 * Per-phase accuracy is lila's own, `AccuracyPercent.phaseAccuracies` (see
 * `phaseAccuracies` below). The per-phase ACPL, move counts and move ranges
 * assign a move to a phase the same way — by the position it arrives at, as
 * lila's Insight module does for its "ACPL by game phase" — so every number in
 * a phase's section is about the same moves.
 */

import type { AnalyzedMove } from "@/types/chess";
import { topLine } from "./engine-lines";
import { divideGame, phaseOfMove, GAME_PHASES, type GameDivision, type GamePhase } from "./game-phases";
import { povScoreOf } from "./lichess-judgement";
import {
  CP_CEILING,
  combineAccuracies,
  gameAccuracy,
  weightedMoveAccuracies,
  type AccuracyMoveInput,
  type WeightedMoveAccuracy,
} from "./win-percent";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** White's-perspective centipawns of an evaluation's best line, capped at
 *  ±1000, mates counted as the cap; null when the evaluation has no line. */
function whiteCentipawns(move: AnalyzedMove, which: "evalBefore" | "evalAfter"): number | null {
  const line = topLine(move[which]);
  if (!line) return null;
  const score = povScoreOf(line, "w");
  if (score.mate !== null) return score.mate > 0 ? CP_CEILING : -CP_CEILING;
  return clamp(score.cp ?? 0, -CP_CEILING, CP_CEILING);
}

/** The leading run of analysed moves (a scan in progress has holes after it). */
function analysedPrefix<T>(moves: ReadonlyArray<T | undefined>): T[] {
  const prefix: T[] = [];
  for (const move of moves) {
    if (!move) break;
    prefix.push(move);
  }
  return prefix;
}

/**
 * Each move's centipawn loss, in game order: how many centipawns the mover's
 * evaluation fell across the move, never below 0. `null` where the engine's
 * evaluation of either side of the move is missing.
 */
export function centipawnLosses(moves: ReadonlyArray<AnalyzedMove | undefined>): Array<number | null> {
  const analysed = analysedPrefix(moves);
  const first = analysed[0];
  if (!first) return [];

  // One evaluation per position: [start, after move 1, after move 2, ...]. The
  // start is the engine's own reading of it, as in lila's `initialScore`.
  const sequence: Array<number | null> = [whiteCentipawns(first, "evalBefore")];
  for (const move of analysed) sequence.push(whiteCentipawns(move, "evalAfter"));

  return analysed.map((move, i) => {
    const before = sequence[i];
    const after = sequence[i + 1];
    if (before === null || before === undefined || after === null || after === undefined) return null;
    return Math.max(0, move.color === "w" ? before - after : after - before);
  });
}

function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export interface PhaseStats {
  /** Moves this player made in the phase (a move belongs to the phase of the position it arrives at). */
  moves: number;
  /** Lichess's accuracy for the phase (lila `phaseAccuracies`, see below). Null where Lichess shows none:
   *  the game has no middlegame, no move arrived in the phase, or only one of the players moved in it. */
  accuracy: number | null;
  /** Average centipawn loss over those moves; null with no evaluated moves. */
  acpl: number | null;
  /** Mean win% the player gave up per move in the phase (the quantity the move labels are built from); null with no moves. */
  meanWinPercentLost: number | null;
}

export interface SideInsights {
  /** Moves analysed for this player. */
  moves: number;
  /** Whole-game accuracy (equals the headline number). */
  accuracy: number;
  acpl: number | null;
  phases: Record<GamePhase, PhaseStats>;
}

export interface GameInsights {
  division: GameDivision;
  white: SideInsights;
  black: SideInsights;
}

/** The moves a phase covers, for its label ("Middlegame · moves 13-31"). */
export interface PhaseMoveRange {
  /** Move numbers (as written in the game) of the first and the last move played in the phase. */
  firstMove: number;
  lastMove: number;
  /** How many plies (half-moves) were played in it. */
  plies: number;
}

/**
 * Which moves of the game fall in each phase (null for a phase no move was
 * played in). A move belongs to the phase of the position it arrives at, as in
 * lila (see phaseOfMove).
 */
export function phaseMoveRanges(
  division: GameDivision,
  moveList: ReadonlyArray<{ moveNumber: number }>
): Record<GamePhase, PhaseMoveRange | null> {
  const ranges: Record<GamePhase, PhaseMoveRange | null> = { opening: null, middlegame: null, endgame: null };
  moveList.forEach((entry, ply) => {
    const phase = phaseOfMove(division, ply);
    const range = ranges[phase];
    ranges[phase] = range
      ? { firstMove: range.firstMove, lastMove: entry.moveNumber, plies: range.plies + 1 }
      : { firstMove: entry.moveNumber, lastMove: entry.moveNumber, plies: 1 };
  });
  return ranges;
}

/** Both players' accuracy in one phase, the way lila's `ByColor[AccuracyPercent]` holds it. */
export interface PhaseAccuracy {
  white: number;
  black: number;
}

/** White's win% of the position a move was played from (`which: "before"`) or left behind (`"after"`). */
function whiteWinPercentOf(move: AccuracyMoveInput, which: "before" | "after"): number {
  const own = which === "before" ? move.winPercentBefore : move.winPercentAfter;
  return move.color === "w" ? own : 100 - own;
}

/**
 * Lichess's accuracy per game phase, ported from lila's
 * `AccuracyPercent.phaseAccuracies` (lila master 2f7b7f5, 2026-12-03):
 *
 *  - Nothing at all unless the game has a middlegame (`div.middle.so`): a game
 *    that never leaves the opening, or starts in an endgame, gets no phase
 *    accuracy.
 *  - A phase's slice is every position that is in the phase PLUS the position
 *    just before it begins (`phaseOf(p) == phase || phaseOf(p + 1) == phase`),
 *    i.e. the moves that arrive in the phase, together with the position the
 *    first of them was played from. That first position is worth the
 *    evaluation the previous phase ended on.
 *  - The slice is then scored on its own with the whole-game algorithm
 *    (`gameAccuracy`): its own window size (moves in the slice / 10, clamped
 *    to 2..8), its own padded first windows and its own volatility weights.
 *  - `gameAccuracy` has no answer unless BOTH players moved in the slice; such
 *    a phase is left out for both players.
 *
 * Only the leading run of analysed moves is read (a scan in progress has holes
 * after it), so a phase still being scanned is scored on what is there so far.
 */
export function phaseAccuracies(
  division: GameDivision,
  moves: ReadonlyArray<AccuracyMoveInput | undefined>
): Record<GamePhase, PhaseAccuracy | null> {
  const result: Record<GamePhase, PhaseAccuracy | null> = { opening: null, middlegame: null, endgame: null };
  if (division.middle === null) return result;

  const analysed = analysedPrefix(moves);
  for (const phase of GAME_PHASES) {
    // The moves arriving in the phase are one unbroken run, since phases only ever advance.
    let first = -1;
    let last = -1;
    analysed.forEach((_, i) => {
      if (phaseOfMove(division, i) !== phase) return;
      if (first === -1) first = i;
      last = i;
    });
    if (first === -1) continue;

    const slice = analysed.slice(first, last + 1);
    if (!slice.some((move) => move.color === "w") || !slice.some((move) => move.color === "b")) continue;

    // Position `first` is also where the previous phase's last move left the game.
    const previous = analysed[first - 1];
    result[phase] = gameAccuracy(
      slice,
      previous ? { startWhiteWinPercent: whiteWinPercentOf(previous, "after") } : {}
    );
  }
  return result;
}

/**
 * Everything the "Game insights" card shows. `positions` are the game's
 * positions in order — the starting FEN, then the FEN after each ply — so the
 * phase division never depends on how far the scan has got.
 */
export function computeGameInsights(
  startFen: string,
  moveList: ReadonlyArray<{ fen: string }>,
  moves: ReadonlyArray<AnalyzedMove | undefined>
): GameInsights {
  const division = divideGame([startFen, ...moveList.map((entry) => entry.fen)]);
  const analysed = analysedPrefix(moves);
  const losses = centipawnLosses(analysed);
  const weighted: WeightedMoveAccuracy[] = weightedMoveAccuracies(analysed);
  const phaseAccuracy = phaseAccuracies(division, analysed);

  function sideInsights(color: "w" | "b"): SideInsights {
    const phaseMoves: Record<GamePhase, number> = { opening: 0, middlegame: 0, endgame: 0 };
    const phaseLosses: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] };
    const phaseWinLost: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] };
    const ownItems: WeightedMoveAccuracy[] = [];
    const ownLosses: number[] = [];

    analysed.forEach((move, i) => {
      if (move.color !== color) return;
      const phase = phaseOfMove(division, i);
      phaseMoves[phase] += 1;
      phaseWinLost[phase].push(move.winPercentLost);
      const item = weighted[i];
      if (item) ownItems.push(item);
      const loss = losses[i];
      if (loss !== null && loss !== undefined) {
        ownLosses.push(loss);
        phaseLosses[phase].push(loss);
      }
    });

    const phases = {} as Record<GamePhase, PhaseStats>;
    for (const phase of GAME_PHASES) {
      const accuracy = phaseAccuracy[phase];
      phases[phase] = {
        moves: phaseMoves[phase],
        accuracy: accuracy ? (color === "w" ? accuracy.white : accuracy.black) : null,
        acpl: mean(phaseLosses[phase]),
        meanWinPercentLost: mean(phaseWinLost[phase]),
      };
    }
    return { moves: ownItems.length, accuracy: combineAccuracies(ownItems), acpl: mean(ownLosses), phases };
  }

  return { division, white: sideInsights("w"), black: sideInsights("b") };
}
