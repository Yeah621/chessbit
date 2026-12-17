/**
 * Only standard chess can be analysed (chess.js and the engine play nothing
 * else), so account imports leave variants out of the list instead of
 * offering games that then fail to open.
 */

/** Chess.com's `rules` field: "chess" for standard; "chess960", "bughouse", "crazyhouse", … otherwise. */
export function isStandardChessComGame(game: Record<string, unknown>): boolean {
  const rules = game.rules;
  if (rules === undefined || rules === null) {
    // No field: fall back on the PGN's own tag.
    const pgn = typeof game.pgn === "string" ? game.pgn : "";
    const tag = /\[Variant\s+"([^"]+)"\]/i.exec(pgn)?.[1]?.toLowerCase();
    return tag === undefined || tag === "standard" || tag === "chess";
  }
  return rules === "chess";
}

/** Lichess's `variant` field: "standard" and "fromPosition" are ordinary chess. */
export function isStandardLichessGame(game: Record<string, unknown>): boolean {
  const variant = game.variant;
  return variant === undefined || variant === null || variant === "standard" || variant === "fromPosition";
}

/** Asking Lichess for these speeds only keeps Chess960, Crazyhouse and the rest out of the 20 games requested. */
export const LICHESS_STANDARD_PERF_TYPES = "ultraBullet,bullet,blitz,rapid,classical,correspondence";
