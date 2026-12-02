import type { Square } from "chess.js";

export type Orientation = "white" | "black";

/**
 * Pixel offset (and size) of a square within a board of the given rendered
 * width — used to place overlays (the classification badge) on top of the
 * board without any hook into react-chessboard's own internals.
 */
export function squareOrigin(
  square: Square,
  orientation: Orientation,
  boardWidth: number
): { x: number; y: number; size: number } {
  const size = boardWidth / 8;
  const file = square.charCodeAt(0) - 97; // 'a' -> 0 .. 'h' -> 7
  const rank = Number(square[1]); // 1..8
  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 8 - rank : rank - 1;
  return { x: col * size, y: row * size, size };
}

/**
 * The square under a point, given in pixels from the board's top-left corner —
 * the inverse of squareOrigin. Null for a point outside the board. Worked out
 * from geometry alone, so a right-click can be mapped to a square whatever the
 * board component does (or does not) report about it.
 */
export function squareAtPoint(
  x: number,
  y: number,
  boardWidth: number,
  orientation: Orientation
): Square | null {
  if (!(boardWidth > 0)) return null;
  if (x < 0 || y < 0 || x >= boardWidth || y >= boardWidth) return null;
  const size = boardWidth / 8;
  const col = Math.floor(x / size);
  const row = Math.floor(y / size);
  const file = orientation === "white" ? col : 7 - col;
  const rank = orientation === "white" ? 8 - row : row + 1;
  return `${"abcdefgh"[file]}${rank}` as Square;
}
