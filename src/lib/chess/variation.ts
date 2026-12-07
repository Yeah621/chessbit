import type { MoveListEntry } from "@/types/chess";

/**
 * A "what if" line: moves played from some position of the reviewed game that
 * the game itself did not go on to play — Chess.com's "alternative move".
 *
 * It lives BESIDE the game, never inside it: the game's move list, its stored
 * analysis and its accuracy stay exactly as they were, which is the whole
 * point. (Playing a different move used to truncate the move list, and with it
 * the review of every later ply.)
 *
 * Pure data and pure functions, deliberately free of chess.js, so the rules
 * for what a move on the board *does* can be tested without a rules engine —
 * the store computes the MoveListEntry (that is where chess.js lives) and
 * hands it here.
 */
export interface Variation {
  /** Ply of the main line the side line branches from; -1 = the start position. */
  branchIndex: number;
  /** FEN at the branch point — the position the first what-if move is played from. */
  baseFen: string;
  /** The what-if moves, in order. Never empty. */
  moves: MoveListEntry[];
  /** -1 = looking at the branch point itself; otherwise an index into `moves`. */
  cursor: number;
  /**
   * Set while the line is one the ENGINE suggested (opened from the explanation
   * of a Brilliant or Great move) rather than moves the person played. Such a
   * line is shown as the engine's, its moves are not given verdicts of their
   * own, and it stops being "the engine's" the moment the person plays a move
   * that is not the next one of it.
   */
  engine?: EngineLineInfo;
}

/** What marks a line as the engine's. */
export interface EngineLineInfo {
  /** Which line of the explanation this is, so the explanation can mark the one on show. */
  id: string;
  /** What the line shows, e.g. "Jika lawan memakannya". */
  title: string;
  /** The ply of the game that "back to the game" returns to: the move the line explains. */
  returnTo: number;
}

export function startVariation(branchIndex: number, baseFen: string, first: MoveListEntry): Variation {
  return { branchIndex, baseFen, moves: [first], cursor: 0 };
}

/** A line of engine moves to put on the board: what an explanation of a move offers (see explain-move.ts). */
export interface EngineLineRequest extends EngineLineInfo {
  /** Ply of the game the line branches from (-1 = the start position) and the position there. */
  branchIndex: number;
  baseFen: string;
  moves: readonly MoveListEntry[];
}

/** A line the engine suggested, ready at its branch point to be stepped through; null when it has no moves. */
export function startEngineLine(line: EngineLineRequest): Variation | null {
  if (line.moves.length === 0) return null;
  const { branchIndex, baseFen, id, title, returnTo } = line;
  return { branchIndex, baseFen, moves: [...line.moves], cursor: -1, engine: { id, title, returnTo } };
}

/** The ply of the game the person lands on when the line is closed. */
export function variationExitPly(variation: Variation): number {
  return variation.engine?.returnTo ?? variation.branchIndex;
}

/** The position on the board for the variation's current cursor. */
export function variationFen(variation: Variation): string {
  return variation.cursor < 0 ? variation.baseFen : (variation.moves[variation.cursor]?.fen ?? variation.baseFen);
}

/** Every position of the line, in order: the branch point, then the result of each move. */
export function variationPositions(variation: Variation): string[] {
  return [variation.baseFen, ...variation.moves.map((move) => move.fen)];
}

/** The position a variation move was played FROM. */
export function variationFenBefore(variation: Variation, index: number): string {
  return index <= 0 ? variation.baseFen : (variation.moves[index - 1]?.fen ?? variation.baseFen);
}

/**
 * Plays `entry` in the variation at its cursor. When the line already goes on
 * with the very same move, the cursor just steps onto it (so retracing a line
 * you already played does not rewrite it); otherwise anything after the cursor
 * is replaced — and a line that was the engine's becomes the person's own.
 */
export function playInVariation(variation: Variation, entry: MoveListEntry): Variation {
  const next = variation.moves[variation.cursor + 1];
  if (next && next.fen === entry.fen) return { ...variation, cursor: variation.cursor + 1 };
  const moves = [...variation.moves.slice(0, variation.cursor + 1), entry];
  const own: Variation = { ...variation, moves, cursor: moves.length - 1 };
  delete own.engine;
  return own;
}

export function setVariationCursor(variation: Variation, cursor: number): Variation {
  const clamped = Math.max(-1, Math.min(cursor, variation.moves.length - 1));
  return clamped === variation.cursor ? variation : { ...variation, cursor: clamped };
}

/**
 * Takes back the move under the cursor and everything after it. Returns null
 * once nothing is left (the line has been taken back to its branch point — the
 * caller then simply leaves the variation).
 */
export function takeBackInVariation(variation: Variation): Variation | null {
  if (variation.cursor < 0) return null;
  const moves = variation.moves.slice(0, variation.cursor);
  if (moves.length === 0) return null;
  return { ...variation, moves, cursor: moves.length - 1 };
}

/** Everything routeMove needs to know about the board's current state. */
export interface RouteContext {
  moveList: readonly MoveListEntry[];
  currentMoveIndex: number;
  currentFen: string;
  variation: Variation | null;
  /**
   * Whether the main line may be extended with new moves: only on a board that
   * holds no game to protect (a blank board or a bare FEN), and only at its
   * end. A loaded game is never extended or cut.
   */
  freePlay: boolean;
}

export type MoveRoute =
  /** The move IS the game's next move: just step onto it. */
  | { kind: "step-main"; index: number }
  /** Free play at the end of the main line: append to it. */
  | { kind: "extend-main" }
  /** A move the game did not play: open (or continue) a what-if line. */
  | { kind: "variation"; variation: Variation };

/** Decides what a legal move played on the board does to the game. */
export function routeMove(ctx: RouteContext, entry: MoveListEntry): MoveRoute {
  const { moveList, currentMoveIndex, currentFen, variation, freePlay } = ctx;

  if (variation) return { kind: "variation", variation: playInVariation(variation, entry) };

  const next = moveList[currentMoveIndex + 1];
  if (next && next.fen === entry.fen) return { kind: "step-main", index: currentMoveIndex + 1 };

  if (freePlay && currentMoveIndex === moveList.length - 1) return { kind: "extend-main" };

  return { kind: "variation", variation: startVariation(currentMoveIndex, currentFen, entry) };
}
