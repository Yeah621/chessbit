/**
 * Lichess's own verdict on a move — the "?!" (Inaccuracy), "?" (Mistake) and
 * "??" (Blunder) of its computer analysis — ported from lila's `Advice.scala`
 * (`Advice.apply` = `CpAdvice(...)` first, then `MateAdvice(...)`).
 *
 * This is the part of the classification that follows Lichess to the letter.
 * Everything Chess.com adds on top (Brilliant, Great, Miss, Book, Best,
 * Excellent, Good) lives in classify-move.ts and only ever refines moves this
 * file does NOT flag.
 *
 * Provenance: the thresholds and mate rules were read from `Advice.scala` at
 * an older lila commit (the current file could not be fetched), and the
 * winning-chances scale and the ±1000cp ceiling from scalachess `eval.scala`.
 * If Lichess has retuned the numbers since, they are the constants below.
 */

import type { EngineLine } from "@/types/chess";
import { CP_CEILING, winningChances } from "./win-percent";

export type LichessJudgement = "inaccuracy" | "mistake" | "blunder";

/** What the engine said about a position, from the MOVER's own point of view
 *  (positive = good for the mover). Exactly one of the two is normally set. */
export interface PovScore {
  /** Centipawns; null when the score is a forced mate. */
  cp: number | null;
  /** Moves to mate; > 0 the mover mates, < 0 the mover gets mated; null when cp. */
  mate: number | null;
}

/**
 * lila `CpAdvice.winningChanceJudgements`: how much the mover's winning chances
 * (the -1..+1 scale, see winningChances) must have dropped. In win% points —
 * the scale this app uses elsewhere — that is 5, 10 and 15.
 */
export const WINNING_CHANCE_JUDGEMENTS: ReadonlyArray<readonly [delta: number, judgement: LichessJudgement]> = [
  [0.3, "blunder"],
  [0.2, "mistake"],
  [0.1, "inaccuracy"],
];

/** The same three thresholds as win% points lost (50 × the winning-chances delta). */
export const JUDGEMENT_WIN_PERCENT = {
  inaccuracy: 50 * 0.1,
  mistake: 50 * 0.2,
  blunder: 50 * 0.3,
} as const;

/** lila `MateAdvice`: after a created / lost mate the verdict depends on how
 *  good the position still was in centipawns — "just" an inaccuracy only when
 *  it was at the ceiling anyway, a mistake while still better than 7 pawns. */
const MATE_INACCURACY_BEYOND_CP = 999;
const MATE_MISTAKE_BEYOND_CP = 700;

function capped(cp: number): number {
  return Math.min(CP_CEILING, Math.max(-CP_CEILING, cp));
}

/** lila `CpAdvice`: only when both evaluations are plain centipawn scores. */
function cpJudgement(prev: PovScore, next: PovScore): LichessJudgement | null {
  if (prev.cp === null || next.cp === null) return null;
  const delta = winningChances(prev.cp) - winningChances(next.cp);
  for (const [threshold, judgement] of WINNING_CHANCE_JUDGEMENTS) {
    if (delta >= threshold) return judgement;
  }
  return null;
}

/**
 * lila `MateSequence` + `MateAdvice`:
 *  - MateCreated  — the move allows a forced mate against the mover
 *                   (judged by how the mover stood before: capped cp, 0 if none);
 *  - MateLost     — the mover had a forced mate and no longer does, or is now
 *                   the one being mated (judged by where the mover stands now);
 *  - MateDelayed  — a longer mate for the mover: never flagged.
 * Missing centipawns count as 0, as in lila.
 */
function mateJudgement(prev: PovScore, next: PovScore): LichessJudgement | null {
  const created = prev.mate === null && next.mate !== null && next.mate < 0;
  const lost = prev.mate !== null && prev.mate > 0 && (next.mate === null || next.mate < 0);

  if (created) {
    const cp = capped(prev.cp ?? 0);
    if (cp < -MATE_INACCURACY_BEYOND_CP) return "inaccuracy";
    if (cp < -MATE_MISTAKE_BEYOND_CP) return "mistake";
    return "blunder";
  }
  if (lost) {
    const cp = capped(next.cp ?? 0);
    if (cp > MATE_INACCURACY_BEYOND_CP) return "inaccuracy";
    if (cp > MATE_MISTAKE_BEYOND_CP) return "mistake";
    return "blunder";
  }
  return null;
}

/**
 * Lichess's judgement of a move, or null when Lichess would not flag it.
 * `prev` is the engine's best line BEFORE the move, `next` its evaluation of
 * the position AFTER the move actually played, both for the mover.
 */
export function lichessJudgement(prev: PovScore, next: PovScore): LichessJudgement | null {
  return cpJudgement(prev, next) ?? mateJudgement(prev, next);
}

/**
 * An engine line (always stored from White's point of view) as the mover sees
 * it. A finished game is read from the line's `terminal` field: checkmate
 * after a move is always the mover's own mate; stalemate is an exact draw.
 */
export function povScoreOf(line: EngineLine, mover: "w" | "b"): PovScore {
  // `value === 0 ? 0 : ...` keeps a Black 0cp from turning into -0.
  const signed = (value: number) => (value === 0 ? 0 : mover === "w" ? value : -value);
  const terminal = line.terminal;
  if (terminal) {
    if (terminal.kind === "stalemate") return { cp: 0, mate: null };
    return { cp: null, mate: terminal.winner === mover ? 1 : -1 };
  }
  if (line.mate !== null && line.mate !== 0) return { cp: null, mate: signed(line.mate) };
  return { cp: signed(line.cp ?? 0), mate: null };
}
