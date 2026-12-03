/**
 * Naming the opening of a game from the Lichess chess-openings dataset (CC0),
 * prepared by scripts/build-openings.mjs into src/data/openings.json as rows
 * of [eco, name, positionKey].
 *
 * A game is named by its LATEST position that is a named position — the
 * approach Lichess recommends — so a game that leaves the book early is still
 * called by the last opening it was in, and transpositions are found because
 * positions, not move orders, are compared.
 */

export interface OpeningName {
  eco: string;
  name: string;
}

export type OpeningTable = ReadonlyMap<string, OpeningName>;

/**
 * Piece placement, side to move and castling rights: what identifies a
 * position here. The en passant field is ignored on purpose so it can never
 * cause a mismatch. (Mirrored by positionKey in scripts/openings-parse.mjs.)
 */
export function positionKey(fen: string): string {
  return fen.split(" ").slice(0, 3).join(" ");
}

/** Rows of [eco, name, positionKey]; when two rows share a position the first one wins. */
export function buildOpeningTable(rows: ReadonlyArray<readonly [string, string, string]>): OpeningTable {
  const table = new Map<string, OpeningName>();
  for (const [eco, name, key] of rows) {
    if (!table.has(key)) table.set(key, { eco, name });
  }
  return table;
}

/** `fens` are the positions after each ply of the game, in order. Null when none is a named position. */
export function findOpening(table: OpeningTable, fens: readonly string[]): OpeningName | null {
  for (let index = fens.length - 1; index >= 0; index--) {
    const fen = fens[index];
    if (fen === undefined) continue;
    const found = table.get(positionKey(fen));
    if (found) return found;
  }
  return null;
}
