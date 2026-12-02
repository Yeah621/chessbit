/**
 * What each side has captured, read straight off a FEN's piece placement —
 * the little piece trays (and the "+3" material lead) beside each player's
 * name. No chess.js needed: it only counts the pieces still on the board
 * against the 16 each side starts with.
 *
 * Only meaningful for a game that began from the standard start position;
 * from a custom setup the "missing" pieces were never there to capture, so
 * callers must check isStandardStartFen() first (see player-row.tsx).
 */

export type CapturablePiece = "p" | "n" | "b" | "r" | "q";

/** Tray order: smallest first, the way Chess.com lays them out. */
export const TRAY_ORDER: readonly CapturablePiece[] = ["p", "n", "b", "r", "q"];

const INITIAL_COUNT: Record<CapturablePiece, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const POINT_VALUE: Record<CapturablePiece, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export interface CapturedPiece {
  /** Piece-set file code of the captured piece, e.g. "bP" (a black pawn). */
  code: string;
  count: number;
}

export interface CapturedSummary {
  /** Black pieces White has taken, smallest first. */
  byWhite: CapturedPiece[];
  /** White pieces Black has taken, smallest first. */
  byBlack: CapturedPiece[];
  /** Material on the board in points, White minus Black (kings excluded). */
  balance: number;
}

type Counts = Record<CapturablePiece, number>;

function emptyCounts(): Counts {
  return { p: 0, n: 0, b: 0, r: 0, q: 0 };
}

function countPieces(placement: string): { white: Counts; black: Counts } {
  const white = emptyCounts();
  const black = emptyCounts();
  for (const char of placement) {
    const lower = char.toLowerCase();
    if (lower !== "p" && lower !== "n" && lower !== "b" && lower !== "r" && lower !== "q") continue;
    (char === lower ? black : white)[lower] += 1;
  }
  return { white, black };
}

/**
 * Pieces of `own` that are gone from the board. A pawn that promoted is gone
 * too, but it was never captured — it is on the board as a second queen — so
 * every piece beyond a side's starting count is charged against its pawns.
 */
function missingPieces(own: Counts): Counts {
  let promotions = 0;
  for (const type of ["n", "b", "r", "q"] as const) {
    promotions += Math.max(0, own[type] - INITIAL_COUNT[type]);
  }
  const missing = emptyCounts();
  for (const type of TRAY_ORDER) {
    missing[type] = Math.max(0, INITIAL_COUNT[type] - own[type]);
  }
  missing.p = Math.max(0, missing.p - promotions);
  return missing;
}

function pointsOn(counts: Counts): number {
  return TRAY_ORDER.reduce((sum, type) => sum + counts[type] * POINT_VALUE[type], 0);
}

export function capturedPieces(fen: string): CapturedSummary {
  const placement = fen.split(" ")[0] ?? "";
  const { white, black } = countPieces(placement);
  const whiteMissing = missingPieces(white);
  const blackMissing = missingPieces(black);

  const tray = (missing: Counts, colorPrefix: "w" | "b"): CapturedPiece[] =>
    TRAY_ORDER.filter((type) => missing[type] > 0).map((type) => ({
      code: `${colorPrefix}${type.toUpperCase()}`,
      count: missing[type],
    }));

  return {
    byWhite: tray(blackMissing, "b"),
    byBlack: tray(whiteMissing, "w"),
    balance: pointsOn(white) - pointsOn(black),
  };
}
