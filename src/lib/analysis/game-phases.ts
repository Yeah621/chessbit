/**
 * Opening / middlegame / endgame, divided the way Lichess does it.
 *
 * This is a port of scalachess's `Divider` (`core/src/main/scala/Divider.scala`),
 * the code behind the "Opening / Middlegame / Endgame" markers on Lichess's
 * advantage chart. Its rules, in its own words, are:
 *
 *  - the middlegame starts at the FIRST position where any of these holds:
 *      · ten or fewer majors and minors are left on the board (both sides
 *        together; pawns and kings do not count),
 *      · the back ranks are sparse: White has fewer than four pieces on rank 1,
 *        or Black fewer than four on rank 8, or
 *      · the board is "mixed" — the mixedness score below is above 150;
 *  - the endgame starts at the first position with six or fewer majors and
 *    minors (and is only looked for once a middlegame exists);
 *  - the middlegame marker is dropped when it would not come strictly before
 *    the endgame marker.
 *
 * The mixedness score slides a 2x2 window over every square of the board
 * (49 windows) and adds up a score per window from how many White and Black
 * pieces sit in it and how far up the board it is (`score` below).
 *
 * PROVENANCE: compared arm by arm with the CURRENT scalachess source
 * (`Divider.scala` at master 19e9ef9, 2026-12-01, read from a checkout, not a
 * summary): every arm of the `score` table — including `(1, 1) => 5 + (4 - y).abs`
 * — the 2x2 window scan over the 49 windows, the sparse-back-rank test, the
 * 10 and 6 majors-and-minors lines, and how `Division` is built from them
 * (endgame only after a middlegame; middlegame dropped unless strictly before
 * the endgame). The port agrees on every point. It has not been run against
 * Lichess's own output for a real game.
 *
 * WHICH PHASE A MOVE BELONGS TO is decided in `phaseOfMove` below, by the
 * position the move ARRIVES at — the rule lila itself uses, both for the
 * per-phase accuracy on its analysis page (`AccuracyPercent.phaseAccuracies`)
 * and for the phase column of its Insight module (`Phase.of(division, ply)`
 * with the ply after the move).
 */

export type GamePhase = "opening" | "middlegame" | "endgame";

export interface GameDivision {
  /** Index of the first middlegame POSITION (0 = the start position, i = the
   *  position after i plies), or null when there is no middlegame marker. */
  middle: number | null;
  /** Index of the first endgame position, or null. */
  end: number | null;
  /** How many positions were divided (moves + 1). */
  positions: number;
}

/** `Divider.isMidGame`: this many majors and minors or fewer. */
export const MIDDLEGAME_MAX_MAJORS_AND_MINORS = 10;
/** `Divider.isEndGame`: this many majors and minors or fewer. */
export const ENDGAME_MAX_MAJORS_AND_MINORS = 6;
/** `Divider.isMidGame`: a mixedness score ABOVE this means a middlegame. */
export const MIDDLEGAME_MIN_MIXEDNESS = 150;
/** `Divider.backrankSparse`: fewer than this many pieces on the home rank. */
export const BACKRANK_SPARSE_BELOW = 4;

/** 64 squares, index = rank * 8 + file, rank 0 = rank 1 (White's home rank). */
type Squares = Array<string | null>;

function parsePlacement(fen: string): Squares {
  const squares: Squares = new Array<string | null>(64).fill(null);
  const rows = (fen.trim().split(/\s+/)[0] ?? "").split("/");
  for (let row = 0; row < rows.length && row < 8; row++) {
    const rank = 7 - row;
    let file = 0;
    for (const ch of rows[row] ?? "") {
      if (ch >= "1" && ch <= "8") {
        file += Number(ch);
      } else {
        if (file < 8) squares[rank * 8 + file] = ch;
        file++;
      }
    }
  }
  return squares;
}

function isWhitePiece(piece: string): boolean {
  return piece === piece.toUpperCase();
}

/** `Divider.majorsAndMinors`: every piece that is not a pawn or a king. */
export function majorsAndMinors(fen: string): number {
  let count = 0;
  for (const piece of parsePlacement(fen)) {
    if (piece && !"pPkK".includes(piece)) count++;
  }
  return count;
}

/** `Divider.backrankSparse`: White has fewer than four pieces on rank 1, or
 *  Black fewer than four on rank 8. */
export function backrankSparse(fen: string): boolean {
  const squares = parsePlacement(fen);
  let white = 0;
  let black = 0;
  for (let file = 0; file < 8; file++) {
    const home = squares[file];
    if (home && isWhitePiece(home)) white++;
    const far = squares[56 + file];
    if (far && !isWhitePiece(far)) black++;
  }
  return white < BACKRANK_SPARSE_BELOW || black < BACKRANK_SPARSE_BELOW;
}

/**
 * `Divider.score(y)(white, black)`: what one 2x2 window is worth. `y` is the
 * 1-based number of the window's LOWER rank (1..7); `white` and `black` count
 * every piece of that colour in the window, pawns and kings included. A pair
 * that is not listed scores 0.
 */
export function mixednessScore(y: number, white: number, black: number): number {
  switch (white) {
    case 0:
      switch (black) {
        case 1:
          return 1 + y;
        case 2:
          return y < 6 ? 2 + (6 - y) : 0;
        case 3:
        case 4:
          return y < 7 ? 3 + (7 - y) : 0;
        default:
          return 0;
      }
    case 1:
      switch (black) {
        case 0:
          return 1 + (8 - y);
        case 1:
          return 5 + Math.abs(4 - y);
        case 2:
          return 4 + (7 - y);
        case 3:
          return 5 + (7 - y);
        default:
          return 0;
      }
    case 2:
      switch (black) {
        case 0:
          return y > 2 ? 2 + (y - 2) : 0;
        case 1:
          return 4 + (y - 1);
        case 2:
          return 7;
        default:
          return 0;
      }
    case 3:
      switch (black) {
        case 0:
          return y > 1 ? 3 + (y - 1) : 0;
        case 1:
          return 5 + (y - 1);
        default:
          return 0;
      }
    case 4:
      // "group of 4 on the homerow = 0" (the source's own comment on this arm).
      return black === 0 && y > 1 ? 3 + (y - 1) : 0;
    default:
      return 0;
  }
}

/** `Divider.mixedness`: the sum of `mixednessScore` over all 49 2x2 windows. */
export function mixedness(fen: string): number {
  const squares = parsePlacement(fen);
  let total = 0;
  for (let y = 0; y <= 6; y++) {
    for (let x = 0; x <= 6; x++) {
      let white = 0;
      let black = 0;
      for (const [dx, dy] of WINDOW_OFFSETS) {
        const piece = squares[(y + dy) * 8 + x + dx];
        if (!piece) continue;
        if (isWhitePiece(piece)) white++;
        else black++;
      }
      total += mixednessScore(y + 1, white, black);
    }
  }
  return total;
}

const WINDOW_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

/** `Divider.isMidGame`. */
export function isMiddlegamePosition(fen: string): boolean {
  return (
    majorsAndMinors(fen) <= MIDDLEGAME_MAX_MAJORS_AND_MINORS ||
    backrankSparse(fen) ||
    mixedness(fen) > MIDDLEGAME_MIN_MIXEDNESS
  );
}

/** `Divider.isEndGame`. */
export function isEndgamePosition(fen: string): boolean {
  return majorsAndMinors(fen) <= ENDGAME_MAX_MAJORS_AND_MINORS;
}

/**
 * `Divider.apply`: where the middlegame and the endgame begin, given every
 * position of the game in order — `fens[0]` is the starting position and
 * `fens[i]` the position after ply `i`.
 */
export function divideGame(fens: readonly string[]): GameDivision {
  const middleIndex = fens.findIndex(isMiddlegamePosition);
  // The endgame is only looked for once there is a middlegame, and is the
  // first endgame-like position anywhere in the list.
  const endIndex = middleIndex === -1 ? -1 : fens.findIndex(isEndgamePosition);
  const end = endIndex === -1 ? null : endIndex;
  const middle = middleIndex !== -1 && (end === null || middleIndex < end) ? middleIndex : null;
  return { middle, end, positions: fens.length };
}

/** The phase a POSITION belongs to (0 = the start position). */
export function phaseOfPosition(division: GameDivision, position: number): GamePhase {
  if (division.end !== null && position >= division.end) return "endgame";
  if (division.middle !== null && position >= division.middle) return "middlegame";
  return "opening";
}

/**
 * The phase a MOVE belongs to: that of the position it ARRIVES at, the way
 * lila assigns it (`AccuracyPercent.phaseAccuracies` and Insight's
 * `Phase.of(division, ply)`). `plyIndex` is 0-based, so move 0 is played from
 * position 0 and arrives at position 1; the first move into the middlegame is
 * the move that creates its first position, and the opening holds the moves
 * before it.
 */
export function phaseOfMove(division: GameDivision, plyIndex: number): GamePhase {
  return phaseOfPosition(division, plyIndex + 1);
}

export const GAME_PHASES: readonly GamePhase[] = ["opening", "middlegame", "endgame"];

export const PHASE_LABEL: Record<GamePhase, string> = {
  opening: "Opening",
  middlegame: "Middlegame",
  endgame: "Endgame",
};
