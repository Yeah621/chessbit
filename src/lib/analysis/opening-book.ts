import { Chess } from "chess.js";

/**
 * APPROXIMATION NOTE (per the brief: "use a lightweight opening database
 * or reasonable depth limit"): this is a large, hand-picked set of
 * well-established main lines — a broad sample of standard theory across
 * the common openings, each carried out to roughly move 6-10 — not a real
 * opening database. It will correctly recognize common theory and will
 * not recognize sidelines or anything genuinely outside what's listed
 * here. A move is only ever checked against this book up to
 * MAX_BOOK_PLY; a genuine theory novelty played move 15 will simply be
 * graded on its engine loss like any other move, never mislabeled.
 *
 * Matching is by *position*, not move text: every line below is replayed
 * once (at module load) into a set of position keys — board placement,
 * side to move, castling rights, and en-passant target, i.e. a FEN with
 * the halfmove clock and fullmove counter stripped, since those never
 * affect whether "this is a known position," only how many moves it took
 * to reach it. A played game is "book" at a given ply if the position
 * *after* that ply is in the set. This is a meaningful upgrade over
 * matching the SAN move sequence itself as a prefix string: two games
 * that transpose into the same position via a different move order (very
 * common in practice — e.g. 1.Nf3 d5 2.c4 vs. 1.c4 d5 2.Nf3) are now both
 * correctly recognized, which a move-order-string match can never do.
 */

export const MAX_BOOK_PLY = 20;

// Each line is the exact SAN move sequence from the game's start, exactly
// as chess.js's own SAN parser accepts it. These only need to be *legal*
// and *real, established theory* — they don't need to be the single "most
// standard" move order for a family, since transpositions are handled by
// the position-keying above, not by these strings matching each other.
const LINES: string[][] = [
  // ---- Open games (1.e4 e5) ----
  // Ruy Lopez
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Bb7".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5 Be6".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 d4 exd4 Qxd4 Qxd4 Nxd4".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 Re1 Nd6 Nxe5 Be7 Bf1 Nxe5 Rxe5 O-O".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 f5".split(" "),
  "e4 e5 Nf3 Nc6 Bb5 g6".split(" "),
  // Italian Game
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Nc3 Nxe4 O-O Bxc3".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 O-O d6".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 c3 d6".split(" "),
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Qe7".split(" "),
  // Scotch
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7".split(" "),
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6".split(" "),
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4 Nxc6 bxc6 Bd3 d5".split(" "),
  // Petrov / Russian Defense
  "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7".split(" "),
  "e4 e5 Nf3 Nf6 Nc3 Nc6 Bb5 Bb4".split(" "),
  // Four Knights
  "e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O".split(" "),
  "e4 e5 Nf3 Nc6 Nc3 Nf6 d4 exd4 Nxd4 Bb4".split(" "),
  // Vienna / Bishop's / King's Gambit
  "e4 e5 Nc3 Nf6 f4 d5".split(" "),
  "e4 e5 Nc3 Nc6 f4 exf4 Nf3 g5".split(" "),
  "e4 e5 Bc4 Nf6 d3 Nc6".split(" "),
  "e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5".split(" "),
  "e4 e5 f4 Bc5 Nf3 d6".split(" "),
  "e4 e5 f4 d5".split(" "),

  // ---- Other 1.e4 defenses ----
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5".split(" "),
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3".split(" "),
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O".split(" "),
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6 Be2 a6".split(" "),
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 d6 Bg5 e6".split(" "),
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5 Ndb5 d6 Bg5 a6".split(" "),
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e6 Nc3 Qc7".split(" "),
  "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Nc3 Qc7".split(" "),
  "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nb5 d6 c4".split(" "),
  "e4 c5 Nf3 Nc6 Bb5 g6".split(" "),
  "e4 c5 Nf3 Nc6 Bb5 e6".split(" "),
  "e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6".split(" "),
  "e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6".split(" "),
  "e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 d6".split(" "),
  "e4 c5 Nc3 e6 g3 d5 Bg2 Nf6".split(" "),
  "e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7".split(" "),
  "e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5 c3 Nc6".split(" "),
  "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3".split(" "),
  "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6".split(" "),
  "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7".split(" "),
  "e4 e6 d4 d5 Nc3 Nf6 Bg5 Bb4".split(" "),
  "e4 e6 d4 d5 Nc3 dxe4 Nxe4 Nd7".split(" "),
  "e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 Nd7".split(" "),
  "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3".split(" "),
  "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6".split(" "),
  "e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 Nc6 Bg5".split(" "),
  "e4 c6 Nc3 d5 Nf3 Bg4".split(" "),
  "e4 c6 c4 d5 exd5 cxd5 cxd5 Nf6".split(" "),
  "e4 d6 d4 Nf6 Nc3 g6 f4 Bg7".split(" "),
  "e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O".split(" "),
  "e4 g6 d4 Bg7 Nc3 d6 f4 Nf6".split(" "),
  "e4 g6 d4 Bg7 Nf3 d6 Bc4 Nf6".split(" "),
  "e4 Nf6 e5 Nd5 d4 d6 Nf3 g6 Bc4 Nb6 Bb3 Bg7 a4".split(" "),
  "e4 Nf6 e5 Nd5 c4 Nb6 d4 d6".split(" "),
  "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6".split(" "),
  "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 Bg4".split(" "),
  "e4 d5 exd5 Nf6 d4 Nxd5 Nf3 g6".split(" "),
  "e4 b6 d4 Bb7".split(" "),
  "e4 Nc6 d4 d5".split(" "),

  // ---- Queen's pawn: Queen's Gambit / Slav ----
  "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6".split(" "),
  "d4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 e3 c6 Nf3 Qa5".split(" "),
  "d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3 Be7".split(" "),
  "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 Be2 Bb7".split(" "),
  "d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5".split(" "),
  "d4 d5 c4 dxc4 e4 e5 Nf3 exd4".split(" "),
  "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5".split(" "),
  "d4 d5 c4 c6 Nc3 Nf6 Nf3 e6 e3 Nbd7 Bd3 dxc4 Bxc4 b5".split(" "),
  "d4 d5 c4 c6 cxd5 cxd5 Nc3 Nf6 Nf3 Nc6".split(" "),
  "d4 d5 c4 c6 Nf3 Nf6 e3 Bf5".split(" "),
  "d4 d5 Nf3 Nf6 c4 e6 Nc3 Be7".split(" "),
  "d4 d5 Nf3 Nf6 Bf4 e6 e3 Bd6 Bg3 O-O".split(" "),
  "d4 d5 Nf3 Nf6 c4 c6".split(" "),
  "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6".split(" "),
  "d4 d5 Nc3 Nf6 Bg5 Nbd7".split(" "),

  // ---- Indian systems / 1.d4 Nf6 ----
  "d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5".split(" "),
  "d4 Nf6 c4 e6 Nc3 Bb4 Qc2 O-O a3 Bxc3+ Qxc3 b6".split(" "),
  "d4 Nf6 c4 e6 Nc3 Bb4 e3 c5 Bd3 Nc6".split(" "),
  "d4 Nf6 c4 e6 Nf3 b6 g3 Bb7 Bg2 Be7 O-O O-O".split(" "),
  "d4 Nf6 c4 e6 Nf3 b6 a3 Bb7".split(" "),
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5".split(" "),
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 e5".split(" "),
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7".split(" "),
  "d4 Nf6 c4 g6 g3 Bg7 Bg2 O-O Nc3 d6".split(" "),
  "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5".split(" "),
  "d4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d5".split(" "),
  "d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6".split(" "),
  "d4 Nf6 c4 c5 d5 b5".split(" "),
  "d4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O".split(" "),
  "d4 Nf6 Nf3 g6 c4 Bg7 Nc3 d5".split(" "),
  "d4 Nf6 Nf3 e6 c4 b6".split(" "),
  "d4 f5 g3 Nf6 Bg2 e6 Nf3 Be7".split(" "),
  "d4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nc3 O-O".split(" "),
  "d4 g6 c4 Bg7 Nc3 d6 e4 Nf6".split(" "),
  "d4 e6 c4 Bb4+ Bd2 Qe7".split(" "),

  // ---- Flank openings ----
  "c4 c5 Nf3 Nf6 g3 b6 Bg2 Bb7 O-O e6".split(" "),
  "c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 Nf3 e6".split(" "),
  "c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5".split(" "),
  "c4 e5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6".split(" "),
  "c4 Nf6 Nc3 e5 Nf3 Nc6 g3 d5".split(" "),
  "c4 Nf6 Nc3 e5 g3 d5 cxd5 Nxd5 Bg2 Nb6".split(" "),
  "c4 Nf6 g3 g6 Bg2 Bg7 Nc3 d5".split(" "),
  "c4 e6 Nf3 d5 g3 Nf6 Bg2 Be7".split(" "),
  "c4 e6 Nc3 d5 d4 Nf6".split(" "),
  "c4 c6 Nf3 d5 e3 Nf6 b3".split(" "),
  "Nf3 d5 c4 c6 g3 Nf6 Bg2 Bf5".split(" "),
  "Nf3 d5 c4 e6 g3 Nf6 Bg2 Be7".split(" "),
  "Nf3 d5 d4 Nf6 c4 e6".split(" "),
  "Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6 d4 O-O".split(" "),
  "Nf3 Nf6 c4 c5 Nc3 Nc6 g3 g6".split(" "),
  "Nf3 Nf6 g3 g6 Bg2 Bg7 O-O O-O".split(" "),
  "f4 d5 Nf3 Nf6 e3 g6".split(" "),
  "f4 d5 e3 Nf6 Nf3 g6".split(" "),
  "b3 e5 Bb2 Nc6 e3 Nf6".split(" "),
  "g3 d5 Bg2 Nc6 Nf3 e5".split(" "),
];

/** Board placement + side to move + castling rights + en-passant target —
 *  a FEN with the halfmove clock and fullmove counter (the last two
 *  fields) stripped, since two identical positions reached at different
 *  move counts are still the same position for "is this book" purposes. */
function positionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(" ");
}

/** Built once at module load: every position reachable within the first
 *  MAX_BOOK_PLY plies of any line above, keyed by position rather than
 *  move text (see the module doc comment for why). A malformed entry
 *  simply stops contributing positions from the point of the error
 *  onward rather than throwing — this book is only ever a classification
 *  aid, never something that should be able to crash a game scan. */
const BOOK_POSITIONS: ReadonlySet<string> = (() => {
  const keys = new Set<string>();
  keys.add(positionKey(new Chess().fen()));

  for (const line of LINES) {
    const chess = new Chess();
    for (let ply = 0; ply < line.length && ply < MAX_BOOK_PLY; ply++) {
      try {
        const move = chess.move(line[ply] as string);
        if (!move) break;
        keys.add(positionKey(chess.fen()));
      } catch {
        break;
      }
    }
  }

  return keys;
})();

/**
 * Positions of the Lichess chess-openings dataset (~3,500 named openings, CC0),
 * keyed by placement + side to move + castling. Empty until the app loads it
 * (setExtraBookPositions), which is why nothing here — and no test — depends
 * on the dataset being present: with it empty, the hand-written lines above
 * decide alone, exactly as before.
 */
let extraBookPositions: ReadonlySet<string> = new Set();
let bookLoader: (() => Promise<void>) | null = null;
let bookLoaded = false;

/** Same 3-field key as src/data/openings.json (see opening-names.ts). */
function datasetKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 3).join(" ");
}

export function setExtraBookPositions(keys: ReadonlySet<string>): void {
  extraBookPositions = keys;
}

/** The app registers how to load the dataset; a review awaits it before it classifies anything. */
export function registerBookLoader(loader: () => Promise<void>): void {
  bookLoader = loader;
  bookLoaded = false;
}

/** True while a loader is registered and has not finished — callers only await then, so tests without a loader stay synchronous. */
export function bookNeedsLoading(): boolean {
  return bookLoader !== null && !bookLoaded;
}

export async function ensureBookLoaded(): Promise<void> {
  if (!bookLoader || bookLoaded) return;
  try {
    await bookLoader();
  } catch {
    // No dataset (offline install, blocked fetch): the hand-written lines still apply.
  }
  bookLoaded = true;
}

/** Whether the position reached after `plyIndex` (0-based) is a known
 *  book position — i.e. "still in theory" at that point in the game.
 *  A position is book when it is on one of the hand-written lines (within the
 *  first MAX_BOOK_PLY plies) or is a named opening position in the dataset. */
export function isBookMove(fenAfter: string, plyIndex: number): boolean {
  if (plyIndex < 0) return false;
  if (plyIndex < MAX_BOOK_PLY && BOOK_POSITIONS.has(positionKey(fenAfter))) return true;
  return extraBookPositions.has(datasetKey(fenAfter));
}
