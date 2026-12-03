/**
 * Game statistics a Lichess / Chess.com review shows besides the labels: the
 * average centipawn loss per player, and accuracy / centipawn loss broken
 * down by game phase (opening, middlegame, endgame).
 *
 * Pure functions over the stored analysis — no engine, no UI — so each number
 * can be checked in a test.
 *
 * ACPL follows Lichess's own definition (lila `Accuracy.diffsList` /
 * `AccuracyPercent`'s sibling): along the one White's-perspective evaluation
 * sequence of the game (start position, then the result of each move), a move's
 * centipawn loss is how much the mover's score fell, floored at 0, with every
 * score capped at ±1000 and a forced mate counted as exactly that cap. The
 * standard start position counts as +15cp, like in the accuracy score. The
 * average is shown rounded; Lichess may truncate instead, a difference of
 * under one centipawn.
 */

import type { AnalyzedMove } from "@/types/chess";
import { topLine } from "./engine-lines";
import { divideGame, phaseOfMove, GAME_PHASES, type GameDivision, type GamePhase } from "./game-phases";
import { povScoreOf } from "./lichess-judgement";
import {
  CP_CEILING,
  INITIAL_CP,
  INITIAL_WHITE_WIN_PERCENT,
  combineAccuracies,
  isStandardStartFen,
  weightedMoveAccuracies,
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
function analysedPrefix(moves: ReadonlyArray<AnalyzedMove | undefined>): AnalyzedMove[] {
  const prefix: AnalyzedMove[] = [];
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
export function centipawnLosses(startFen: string, moves: ReadonlyArray<AnalyzedMove | undefined>): Array<number | null> {
  const analysed = analysedPrefix(moves);
  const first = analysed[0];
  if (!first) return [];

  // One evaluation per position: [start, after move 1, after move 2, ...].
  const sequence: Array<number | null> = [
    isStandardStartFen(startFen) ? INITIAL_CP : whiteCentipawns(first, "evalBefore"),
  ];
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
  /** Moves this player made in the phase. */
  moves: number;
  /** Accuracy over just those moves (same weights as the game accuracy); null with no moves. */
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
 * played in). A move belongs to the phase of the position it was played from.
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
  const losses = centipawnLosses(startFen, analysed);
  const weighted: WeightedMoveAccuracy[] = weightedMoveAccuracies(analysed, {
    startWhiteWinPercent: isStandardStartFen(startFen) ? INITIAL_WHITE_WIN_PERCENT : undefined,
  });

  function sideInsights(color: "w" | "b"): SideInsights {
    const phaseItems: Record<GamePhase, WeightedMoveAccuracy[]> = { opening: [], middlegame: [], endgame: [] };
    const phaseLosses: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] };
    const phaseWinLost: Record<GamePhase, number[]> = { opening: [], middlegame: [], endgame: [] };
    const ownItems: WeightedMoveAccuracy[] = [];
    const ownLosses: number[] = [];

    analysed.forEach((move, i) => {
      if (move.color !== color) return;
      const phase = phaseOfMove(division, i);
      phaseWinLost[phase].push(move.winPercentLost);
      const item = weighted[i];
      if (item) {
        ownItems.push(item);
        phaseItems[phase].push(item);
      }
      const loss = losses[i];
      if (loss !== null && loss !== undefined) {
        ownLosses.push(loss);
        phaseLosses[phase].push(loss);
      }
    });

    const phases = {} as Record<GamePhase, PhaseStats>;
    for (const phase of GAME_PHASES) {
      const items = phaseItems[phase];
      phases[phase] = {
        moves: items.length,
        accuracy: items.length > 0 ? combineAccuracies(items) : null,
        acpl: mean(phaseLosses[phase]),
        meanWinPercentLost: mean(phaseWinLost[phase]),
      };
    }
    return { moves: ownItems.length, accuracy: combineAccuracies(ownItems), acpl: mean(ownLosses), phases };
  }

  return { division, white: sideInsights("w"), black: sideInsights("b") };
}
