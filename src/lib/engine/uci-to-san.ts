import { Chess, type Square } from "chess.js";

/** Converts a UCI move list (e.g. ["e2e4", "e7e5", "g1f3"]) starting from
 *  `fen` into a space-separated SAN string (e.g. "e4 e5 Nf3"), stopping
 *  early and returning whatever converted cleanly if a move turns out to
 *  be illegal (which shouldn't happen for engine output, but a display
 *  helper should never throw). */
export function uciLineToSan(fen: string, uciMoves: string[], maxMoves = 8): string {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return uciMoves.slice(0, maxMoves).join(" ");
  }

  const sanMoves: string[] = [];
  for (const uci of uciMoves.slice(0, maxMoves)) {
    const from = uci.slice(0, 2) as Square;
    const to = uci.slice(2, 4) as Square;
    const promotion = uci.length > 4 ? uci.slice(4) : undefined;
    try {
      const move = chess.move({ from, to, promotion });
      if (!move) break;
      sanMoves.push(move.san);
    } catch {
      break;
    }
  }
  return sanMoves.join(" ");
}
