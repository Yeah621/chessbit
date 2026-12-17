import { bestLineOf } from "@/lib/analysis/use-current-evaluation";
import { lineWhiteWinPercent, winPercentFor } from "@/lib/analysis/win-percent";
import type { AnalyzedMove, MoveClassification, MoveListEntry } from "@/types/chess";

/**
 * "Learn from your mistakes": the pure rules. Which of the player's moves
 * become questions, what counts as a good answer, and how an attempt is
 * judged. The session itself lives in training-store.ts.
 */

type Color = "w" | "b";

/** The labels that become questions; "inaccuracy" is added when asked for. */
export const TRAINING_CLASSIFICATIONS: readonly MoveClassification[] = ["blunder", "mistake", "miss"];

/** An answer other than the engine's first choice is accepted when it keeps the win chance within this many points of it. */
export const ACCEPTABLE_LOSS = 3;

export function uciOf(move: Pick<AnalyzedMove, "from" | "to" | "promotion">): string {
  return `${move.from}${move.to}${move.promotion ?? ""}`;
}

/** The engine's first choice before this move, in UCI; null when the position had no search to read it from. */
export function bestUciBefore(move: AnalyzedMove): string | null {
  const line = bestLineOf(move.evalBefore);
  return line && !line.terminal ? line.bestMoveUci : null;
}

/** The plies (0-based indexes) of `side`'s moves that become questions, in game order. */
export function findTrainingPlies(moves: ReadonlyArray<AnalyzedMove | null | undefined>, side: Color, includeInaccuracies = false): number[] {
  const labels: readonly MoveClassification[] = includeInaccuracies ? [...TRAINING_CLASSIFICATIONS, "inaccuracy"] : TRAINING_CLASSIFICATIONS;
  const plies: number[] = [];
  moves.forEach((move, ply) => {
    if (!move || move.color !== side || !labels.includes(move.classification)) return;
    const best = bestUciBefore(move);
    if (!best || best === uciOf(move)) return;
    plies.push(ply);
  });
  return plies;
}

/** How many questions each side would get — for the picker. */
export function countTrainingPlies(moves: ReadonlyArray<AnalyzedMove | null | undefined>, includeInaccuracies = false): { w: number; b: number } {
  return {
    w: findTrainingPlies(moves, "w", includeInaccuracies).length,
    b: findTrainingPlies(moves, "b", includeInaccuracies).length,
  };
}

/**
 * Every move that counts as a right answer: the engine's first choice, and
 * any other line it found that is nearly as good. The move that was actually
 * played is never one of them — it is the mistake.
 */
export function acceptableUcis(move: AnalyzedMove, tolerance = ACCEPTABLE_LOSS): string[] {
  const lines = [...move.evalBefore.lines].sort((a, b) => a.multipv - b.multipv).filter((l) => !l.terminal && l.bestMoveUci);
  const first = lines[0];
  if (!first) return [];
  const own = (line: typeof first) => winPercentFor(move.color, lineWhiteWinPercent(line));
  const top = own(first);
  const played = uciOf(move);
  const out: string[] = [];
  for (const line of lines) {
    if (top - own(line) > tolerance) continue;
    if (line.bestMoveUci === played) continue;
    out.push(line.bestMoveUci!);
  }
  return out;
}

export type Attempt = "correct" | "original" | "wrong";

export function judgeAttempt(move: AnalyzedMove, uci: string): Attempt {
  if (uci === uciOf(move)) return "original";
  return acceptableUcis(move).includes(uci) ? "correct" : "wrong";
}

export type QuestionStatus = "asking" | "correct" | "revealed" | "finished";

export interface QuestionResult {
  solved: boolean;
  attempts: number;
  usedHint: boolean;
  /** The answer was shown, or the question skipped. */
  gaveUp: boolean;
}

export interface TrainingSummary {
  total: number;
  /** Solved without a hint. */
  clean: number;
  /** Solved, but only after a hint. */
  hinted: number;
  /** Shown or skipped. */
  missed: number;
}

export function summarize(queue: readonly number[], results: Readonly<Record<number, QuestionResult>>): TrainingSummary {
  let clean = 0;
  let hinted = 0;
  let missed = 0;
  for (const ply of queue) {
    const r = results[ply];
    if (!r || !r.solved) missed++;
    else if (r.usedHint) hinted++;
    else clean++;
  }
  return { total: queue.length, clean, hinted, missed };
}

/** What the board shows to help: the piece to move first, then the whole move. */
export interface BoardHint {
  from: string;
  to: string | null;
}

export function hintFor(move: AnalyzedMove, level: 0 | 1 | 2): BoardHint | null {
  const best = bestUciBefore(move);
  if (!best || level === 0) return null;
  return { from: best.slice(0, 2), to: level >= 2 ? best.slice(2, 4) : null };
}

/** The part of the game store the board reports a played move through. */
export interface BoardSnapshot {
  moveList: readonly MoveListEntry[];
  currentMoveIndex: number;
  variation: { branchIndex: number; moves: readonly MoveListEntry[] } | null;
}

/**
 * The move the person just played on question `ply`'s position, read off how
 * the board changed — or null when nothing was played there. Playing the
 * game's own next move steps the board onto it; any other move opens a side
 * line branching off the position (see game-store's makeMove).
 */
export function attemptFromBoardChange(state: BoardSnapshot, previous: BoardSnapshot, ply: number): string | null {
  // Only a move played FROM the question's position counts, not the board being stepped or clicked onto that ply.
  if (state.variation === null && state.currentMoveIndex === ply && previous.currentMoveIndex === ply - 1 && previous.variation === null) {
    const played = state.moveList[ply];
    return played ? uciOf(played) : null;
  }
  const v = state.variation;
  if (v && v.branchIndex === ply - 1 && v.moves.length === 1 && previous.variation?.moves[0] !== v.moves[0]) {
    return uciOf(v.moves[0]!);
  }
  return null;
}
