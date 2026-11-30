/**
 * Small, dependency-free board helpers for the classifier: who attacks a
 * square, is a king in check, is a piece "safe" or en prise. Works straight
 * off a FEN string — no move generation, no chess.js — so the Brilliant /
 * Great rules built on it are cheap, deterministic and testable on their own.
 *
 * Attack detection deliberately ignores pins and legality (a pinned piece
 * still "attacks"). Open-source Chess.com-style move classifiers make the
 * same simplification when they ask whether a piece is safe; the engine's
 * own evaluation, which every classification is also gated on, covers the
 * rest.
 */

export type Color = "w" | "b";
export type PieceType = "p" | "n" | "b" | "r" | "q" | "k";

export interface Piece {
  type: PieceType;
  color: Color;
}

export interface PlacedPiece extends Piece {
  /** 0 = a8 ... 7 = h8, 8 = a7 ... 63 = h1 (the order a FEN lists them in). */
  square: number;
}

export interface Board {
  squares: ReadonlyArray<Piece | null>;
  turn: Color;
}

/** Material value used to decide whether something is worth sacrificing or
 *  winning. The king is 0 here — see EXCHANGE_VALUE for its role as a capturer. */
export const PIECE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Value used to *order* capturers in an exchange: the king is the most
 *  valuable capturer of all, because it can only take when the square is
 *  otherwise undefended. */
const EXCHANGE_VALUE: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export function opposite(color: Color): Color {
  return color === "w" ? "b" : "w";
}

export function parseFen(fen: string): Board {
  const [placement = "", turn = "w"] = fen.trim().split(/\s+/);
  const squares: (Piece | null)[] = new Array<Piece | null>(64).fill(null);

  let index = 0;
  for (const char of placement) {
    if (char === "/") continue;
    if (char >= "1" && char <= "8") {
      index += Number(char);
      continue;
    }
    const lower = char.toLowerCase();
    if (!"pnbrqk".includes(lower)) continue;
    if (index > 63) break;
    squares[index] = { type: lower as PieceType, color: char === lower ? "b" : "w" };
    index++;
  }

  return { squares, turn: turn === "b" ? "b" : "w" };
}

/** "e4" -> 36. Returns -1 for anything that isn't a valid square name. */
export function squareIndex(name: string): number {
  if (!/^[a-h][1-8]$/.test(name)) return -1;
  const file = name.charCodeAt(0) - 97;
  const rank = Number(name[1]);
  return (8 - rank) * 8 + file;
}

export function squareName(index: number): string {
  return `${String.fromCharCode(97 + (index % 8))}${8 - (index >> 3)}`;
}

type Step = readonly [file: number, row: number];

const ORTHOGONAL: readonly Step[] = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
const DIAGONAL: readonly Step[] = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
const KNIGHT_JUMPS: readonly Step[] = [
  [1, -2],
  [2, -1],
  [2, 1],
  [1, 2],
  [-1, 2],
  [-2, 1],
  [-2, -1],
  [-1, -2],
];

function inBounds(file: number, row: number): boolean {
  return file >= 0 && file < 8 && row >= 0 && row < 8;
}

/**
 * Pieces of `by` that attack `square`.
 *
 * By default only DIRECT attackers (nothing in between). With `xray` the
 * batteries behind them count too — a rook behind a rook, a queen behind a
 * bishop on the same diagonal — since those join an exchange once the front
 * piece has captured. Whatever stands on `square` itself is ignored, so
 * called for a piece's own color this returns that piece's defenders.
 */
export function attackersOf(
  board: Board,
  square: number,
  by: Color,
  options: { xray?: boolean } = {}
): PlacedPiece[] {
  const xray = options.xray ?? false;
  const file0 = square % 8;
  const row0 = square >> 3;
  const found: PlacedPiece[] = [];

  for (const [df, dr] of KNIGHT_JUMPS) {
    const file = file0 + df;
    const row = row0 + dr;
    if (!inBounds(file, row)) continue;
    const at = row * 8 + file;
    const piece = board.squares[at];
    if (piece && piece.color === by && piece.type === "n") found.push({ ...piece, square: at });
  }

  const scan = (directions: readonly Step[], sliders: readonly PieceType[], diagonal: boolean) => {
    for (const [df, dr] of directions) {
      let file = file0 + df;
      let row = row0 + dr;
      let distance = 1;
      while (inBounds(file, row)) {
        const at = row * 8 + file;
        const piece = board.squares[at];
        if (piece) {
          if (piece.color !== by) break; // the other side's piece blocks the line
          const isSlider = sliders.includes(piece.type);
          // A pawn attacks one square diagonally forward; seen from the
          // target square that is one step "back" toward the pawn's own side.
          const isPawn =
            diagonal && piece.type === "p" && distance === 1 && dr === (by === "w" ? 1 : -1);
          const isKing = piece.type === "k" && distance === 1;
          if (!isSlider && !isPawn && !isKing) break; // a piece that can't attack along this line blocks it
          found.push({ ...piece, square: at });
          if (!xray) break;
        }
        file += df;
        row += dr;
        distance++;
      }
    }
  };

  scan(ORTHOGONAL, ["r", "q"], false);
  scan(DIAGONAL, ["b", "q"], true);

  return found;
}

export function findKing(board: Board, color: Color): number {
  return board.squares.findIndex((piece) => piece?.type === "k" && piece.color === color);
}

/** Is `color`'s king attacked right now? (False when there is no such king.) */
export function isInCheck(board: Board, color: Color): boolean {
  const king = findKing(board, color);
  if (king < 0) return false;
  return attackersOf(board, king, opposite(color)).length > 0;
}

/**
 * Can the opponent win `piece` outright by capturing it — i.e. is it en
 * prise? Follows the rules the reference Chess.com-style classifiers use:
 *
 *  - attacked by anything cheaper than itself  -> unsafe (even if defended)
 *  - no more attackers than defenders           -> safe
 *  - cheaper than every attacker and defended by something cheaper still -> safe
 *  - defended by a pawn                         -> safe
 *  - otherwise                                  -> unsafe
 */
export function isPieceSafe(board: Board, piece: PlacedPiece): boolean {
  const attackerColor = opposite(piece.color);
  const direct = attackersOf(board, piece.square, attackerColor);
  const all = attackersOf(board, piece.square, attackerColor, { xray: true });
  const defenders = attackersOf(board, piece.square, piece.color, { xray: true });

  const value = PIECE_VALUE[piece.type];

  if (direct.some((attacker) => EXCHANGE_VALUE[attacker.type] < value)) return false;
  if (all.length <= defenders.length) return true;

  const cheapestAttacker = Math.min(...direct.map((attacker) => EXCHANGE_VALUE[attacker.type]));
  if (
    value < cheapestAttacker &&
    defenders.some((defender) => EXCHANGE_VALUE[defender.type] < cheapestAttacker)
  ) {
    return true;
  }

  return defenders.some((defender) => defender.type === "p");
}

/**
 * All of `color`'s pieces that are en prise. Pawns and kings are left out
 * (a pawn is too cheap for "sacrifice" to mean anything; a king can't be
 * captured), and so is anything worth `ignoreValueAtMost` or less — the
 * piece a capturing move just traded for is being given up willingly, not
 * sacrificed.
 */
export function unsafePieces(board: Board, color: Color, ignoreValueAtMost = 0): PlacedPiece[] {
  const result: PlacedPiece[] = [];
  board.squares.forEach((piece, square) => {
    if (!piece || piece.color !== color) return;
    if (piece.type === "p" || piece.type === "k") return;
    if (PIECE_VALUE[piece.type] <= ignoreValueAtMost) return;
    const placed: PlacedPiece = { ...piece, square };
    if (!isPieceSafe(board, placed)) result.push(placed);
  });
  return result;
}

/** Material value of whatever the UCI move captures on `board` (0 if
 *  nothing; a pawn for en passant). */
export function capturedValue(board: Board, uci: string): number {
  const from = squareIndex(uci.slice(0, 2));
  const to = squareIndex(uci.slice(2, 4));
  if (from < 0 || to < 0) return 0;
  const mover = board.squares[from];
  if (!mover) return 0;
  const target = board.squares[to];
  if (target) return PIECE_VALUE[target.type];
  // A pawn changing file onto an empty square can only be en passant.
  if (mover.type === "p" && from % 8 !== to % 8) return PIECE_VALUE.p;
  return 0;
}
