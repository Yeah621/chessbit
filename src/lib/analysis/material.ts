export const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

/** Returns {white, black} total material (piece values only, no pawns-structure
 *  weighting) counted directly from a FEN's board field. */
export function materialFromFen(fen: string): { white: number; black: number } {
  const board = fen.trim().split(/\s+/)[0] ?? "";
  let white = 0;
  let black = 0;
  for (const char of board) {
    const lower = char.toLowerCase();
    const value = PIECE_VALUES[lower];
    if (value === undefined) continue;
    if (char === lower) black += value;
    else white += value;
  }
  return { white, black };
}

/** Material balance (white - black), positive favors White. */
export function materialBalance(fen: string): number {
  const { white, black } = materialFromFen(fen);
  return white - black;
}

/** Total non-king material still on the board, both sides combined. The
 *  start position totals 78 (2 x (8 pawns + 6+6+10 minor/rook + 9 queen)). */
export function totalMaterial(fen: string): number {
  const { white, black } = materialFromFen(fen);
  return white + black;
}

/** Rough game-phase heuristic: once total material drops below this, few
 *  enough pieces remain that individual tempi and precise calculation
 *  matter much more — worth the adaptive-depth scan's extra scrutiny. */
export const ENDGAME_MATERIAL_THRESHOLD = 24;

export function isEndgamePhase(fen: string): boolean {
  return totalMaterial(fen) <= ENDGAME_MATERIAL_THRESHOLD;
}
