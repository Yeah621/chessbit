import type { Square } from "chess.js";

/** A single played ply, with the resulting position already computed. */
export interface MoveListEntry {
  /** 1-based full-move number (shared by the White and Black ply of that move). */
  moveNumber: number;
  color: "w" | "b";
  /** Standard Algebraic Notation, e.g. "Nf3", "O-O", "exd5+". */
  san: string;
  /** FEN of the position immediately after this ply. */
  fen: string;
  from: Square;
  to: Square;
  /** Present when the ply was a capture. */
  captured?: string;
  /** Present when the ply was a promotion. */
  promotion?: string;
}

export type BoardOrientation = "white" | "black";

export type GameSource = "pgn" | "fen" | "sample" | "new-game";

/** Live status of the Stockfish Web Worker. */
export type EngineStatus = "idle" | "loading" | "ready" | "analyzing" | "error";

/**
 * How a game-over position ended. A checkmated position has no search to
 * run, so the engine gives back no PV and a `mate 0` score that carries no
 * sign — who won therefore has to be recorded explicitly (see
 * EngineLine.terminal).
 */
export type TerminalResult = { kind: "checkmate"; winner: "w" | "b" } | { kind: "stalemate" };

/** A single line (principal variation) reported by the engine. */
export interface EngineLine {
  /** 1-based PV index (1 = best line) as reported by Stockfish's MultiPV. */
  multipv: number;
  /**
   * Centipawn score from WHITE's perspective (the engine client flips the
   * side-to-move-relative UCI score, see stockfish-client.ts), when not a
   * mate score.
   */
  cp: number | null;
  /**
   * Moves-to-mate from WHITE's perspective (positive = White mates), when
   * the line forces mate. `0` only ever appears together with `terminal`.
   */
  mate: number | null;
  /** Search depth this line was last reported at. */
  depth: number;
  /** Principal variation as a list of UCI moves, e.g. ["e2e4", "e7e5", ...]. */
  pv: string[];
  /** The PV's first move in UCI form, e.g. "g1f3". Convenience accessor. */
  bestMoveUci: string | null;
  /**
   * Present only on the synthetic line for a position that is already over
   * (checkmate or stalemate — no legal moves). Consumers must read the
   * outcome from here rather than from `cp`/`mate`: `mate 0` has no sign, so
   * it cannot say which side won.
   */
  terminal?: TerminalResult;
}

export interface EngineEvaluation {
  fen: string;
  depth: number;
  lines: EngineLine[];
}

/**
 * Move classification labels, in the priority order classify-move.ts applies
 * when more than one could qualify — modelled on Chess.com's definitions, with
 * a book move recognised before the engine is consulted at all:
 * book > brilliant > great > best/excellent/good > miss > inaccuracy/mistake/blunder.
 */
export type MoveClassification =
  | "brilliant"
  | "great"
  | "best"
  | "excellent"
  | "good"
  | "book"
  | "miss"
  | "inaccuracy"
  | "mistake"
  | "blunder";

/** A single played ply, enriched with everything the classifier needs and produces. */
export interface AnalyzedMove extends MoveListEntry {
  classification: MoveClassification;
  /** Engine evaluation of the position before this move (best line = what was achievable). */
  evalBefore: EngineEvaluation;
  /** Engine evaluation of the position after this move (what actually resulted). */
  evalAfter: EngineEvaluation;
  /** Win% (0-100) from the mover's own perspective, before the move, at the engine's best line. */
  winPercentBefore: number;
  /** Win% (0-100) from the mover's own perspective, after the move actually played. */
  winPercentAfter: number;
  /** How many percentage points of win probability this move gave up vs. the best available move
   *  (the figure the labels use; 0 for the engine's own top move, which Lichess never flags —
   *  see ClassifyMoveResult). */
  winPercentLost: number;
  /** Per-move accuracy (0-100) by Lichess's formula, from the raw before-minus-after win% difference.
   *  Informational: the game accuracy is recomputed from the win% sequence (see gameAccuracy). */
  moveAccuracy: number;
  isBestMove: boolean;
  /** The engine's top choice at this position, in SAN, when it differs from what was played. */
  bestMoveSan: string | null;
}

export type AnalysisStatus = "idle" | "analyzing" | "done" | "cancelled" | "error";

/**
 * Adaptive analysis runs in up to two passes: a fast "quick" scan across
 * every position, then a "deepen" pass that re-verifies whichever plies
 * came out critical (see isCriticalPly in analyze-game.ts) at higher depth.
 * "deepen" is also reused for the user-triggered "go deeper" action.
 */
export type AnalysisPhase = "idle" | "quick" | "deepen" | "done" | "cancelled" | "error";

export interface AnalysisProgress {
  status: AnalysisStatus;
  /** Positions analyzed so far (0..total). */
  completed: number;
  /** Total positions to analyze (plies + 1, for the starting position). */
  total: number;
  error: string | null;
}

export interface GameAnalysis {
  /** Identifies which "load a game" action this analysis belongs to (see
   *  game-store's gameId) — not the position itself, so two different games
   *  that happen to start from the same FEN (e.g. two standard-start games)
   *  are never confused with each other. */
  gameId: string;
  /** The game's starting FEN this analysis was run against, kept for
   *  display/reference. */
  startFen: string;
  moves: AnalyzedMove[];
  accuracy: { white: number; black: number };
  /** Depth of the most recent pass to touch this result (quick-pass depth
   *  until deepening finishes, then the deepen depth). Individual moves may
   *  be shallower or deeper — see move.evalAfter.depth for the true
   *  per-move figure. */
  depth: number;
}

