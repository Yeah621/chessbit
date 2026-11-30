/**
 * TEST SUPPORT — nothing in the app imports this file.
 *
 * The game 1. e4 e5 2. Qh5 and a scripted engine for it (see
 * src/lib/engine/fake-stockfish.ts), built so that ONE move changes its verdict
 * with the depth the engine is asked for — exactly what Deep Search is for:
 *
 *   After 2. Qh5 Black (to move) is, as seen at each depth:
 *     below 20: fine for White (Black -10), so the move reads as an ordinary Excellent;
 *     20-23:    Black +120, a Mistake;
 *     24 and up: Black +300, a Blunder.
 */
import type { FakeReply, FakeScript } from "@/lib/engine/fake-stockfish";
import type { MoveListEntry } from "@/types/chess";

export const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
export const AFTER_E5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
export const AFTER_QH5 = "rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2";

export const GAME: MoveListEntry[] = [
  { moveNumber: 1, color: "w", san: "e4", fen: AFTER_E4, from: "e2", to: "e4" },
  { moveNumber: 1, color: "b", san: "e5", fen: AFTER_E5, from: "e7", to: "e5" },
  { moveNumber: 2, color: "w", san: "Qh5", fen: AFTER_QH5, from: "d1", to: "h5" },
];

/** Scores are from the side to move's point of view, like real UCI output. */
export const reply = (best: number, second: number, bestMove: string, secondMove: string): FakeReply => ({
  info: [
    `info depth {d} multipv 1 score cp ${best} pv ${bestMove}`,
    `info depth {d} multipv 2 score cp ${second} pv ${secondMove}`,
  ],
  bestmove: `bestmove ${bestMove}`,
});

export function queenSortieScript(): FakeScript {
  return {
    [START]: reply(30, 25, "e2e4", "d2d4"),
    [AFTER_E4]: reply(25, 20, "e7e5", "c7c5"),
    [AFTER_E5]: reply(30, 25, "g1f3", "b1c3"),
    [AFTER_QH5]: (depth) =>
      depth < 20 ? reply(-10, -15, "g8f6", "d7d6") : depth < 24 ? reply(120, 100, "g8f6", "d7d6") : reply(300, 250, "g8f6", "d7d6"),
  };
}
