// scripts/openings-parse.mjs
//
// Pure helpers for reading the Lichess chess-openings TSV files
// (https://github.com/lichess-org/chess-openings, CC0). Kept free of any
// dependency so they can be tested on their own (openings-parse.test.mjs) and
// reused by build-openings.mjs.

/** Rows of `eco<TAB>name<TAB>pgn`, skipping the header line and anything malformed. */
export function parseOpeningsTsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    if (parts.length < 3) continue;
    const [eco, name, pgn] = parts.map((part) => part.trim());
    if (!/^[A-E]\d{2}$/.test(eco) || name === "" || pgn === "") continue;
    rows.push({ eco, name, pgn });
  }
  return rows;
}

/** The SAN moves of a PGN movetext: "1. e4 e5 2. Nf3" -> ["e4", "e5", "Nf3"]. Tolerates "1.e4" and comments. */
export function sansFromPgn(pgn) {
  return pgn
    .replace(/\{[^}]*\}/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^\d+\.+/, ""))
    .filter((token) => token !== "" && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(token));
}

/**
 * What identifies a position for opening lookup: piece placement, side to
 * move and castling rights. The en passant field is left out on purpose —
 * chess.js only prints it when a capture is possible, and the Lichess data
 * does the same, but ignoring it removes any chance of a mismatch.
 * (Mirrored by positionKey in src/lib/analysis/opening-names.ts.)
 */
export function positionKey(fen) {
  return fen.split(" ").slice(0, 3).join(" ");
}
