#!/usr/bin/env node
// scripts/build-openings.mjs
//
// Builds src/data/openings.json, the table the app uses to NAME the opening
// of any game (ECO code + name), from the Lichess chess-openings dataset —
// ~3,500 named openings, public domain (CC0):
//   https://github.com/lichess-org/chess-openings
//
// For each opening the moves are replayed with chess.js and the resulting
// position is stored as [eco, name, positionKey]. The app then names a game
// by finding the latest position of the game that is a named position, the
// way Lichess suggests ("play moves backwards until a named position is
// found"), which handles transpositions.
//
// Runs after `npm install` (see "postinstall" in package.json) and on demand
// with `npm run build:openings`. It NEVER fails an install: offline, or on any
// error, it leaves the existing file alone (the repo ships an empty `[]`) and
// the app falls back to the opening tags a PGN carries itself. Set
// CHESSLENS_SKIP_OPENINGS=1 to skip it entirely.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { parseOpeningsTsv, positionKey, sansFromPgn } from "./openings-parse.mjs";

const OUT = fileURLToPath(new URL("../src/data/openings.json", import.meta.url));
const BASE = "https://raw.githubusercontent.com/lichess-org/chess-openings/master/";
const FILES = ["a", "b", "c", "d", "e"];
/** The dataset has ~3,500 lines; far fewer than this means a download or parse went wrong. */
const MIN_EXPECTED = 1500;

function ensureFile() {
  if (existsSync(OUT)) return;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, "[]\n");
}

async function main() {
  if (process.env.CHESSLENS_SKIP_OPENINGS) {
    console.log("[openings] skipped (CHESSLENS_SKIP_OPENINGS is set).");
    return;
  }

  const { Chess } = await import("chess.js");

  const rows = [];
  for (const letter of FILES) {
    const response = await fetch(`${BASE}${letter}.tsv`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${letter}.tsv answered HTTP ${response.status}`);
    rows.push(...parseOpeningsTsv(await response.text()));
  }

  const seen = new Set();
  const table = [];
  let unreadable = 0;
  let duplicates = 0;
  for (const { eco, name, pgn } of rows) {
    try {
      const chess = new Chess();
      for (const san of sansFromPgn(pgn)) chess.move(san);
      const key = positionKey(chess.fen());
      if (seen.has(key)) {
        duplicates += 1; // a position keeps the first name it was given
        continue;
      }
      seen.add(key);
      table.push([eco, name, key]);
    } catch {
      // A line chess.js refuses is skipped rather than failing the whole build.
      unreadable += 1;
    }
  }

  if (table.length < MIN_EXPECTED) {
    throw new Error(`only ${table.length} openings could be read, expected at least ${MIN_EXPECTED}`);
  }

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(table) + "\n");
  console.log(
    `[openings] wrote ${table.length} named positions to src/data/openings.json ` +
      `(${rows.length} lines read, ${duplicates} sharing a position, ${unreadable} unreadable)`
  );
}

main()
  .catch((error) => {
    console.warn(
      `[openings] could not build the opening table (${error?.message ?? error}). ` +
        "Opening names will come from the PGN's own tags instead."
    );
  })
  .finally(() => {
    ensureFile();
    process.exit(0);
  });
