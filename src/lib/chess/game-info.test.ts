/**
 * Tests for the PGN tag readers (game-info.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseOpening, formatPgnDate, openingFromHeaders, playerName, playerRating, timeControlLabel } from "./game-info";

test("player names and ratings fall back sensibly when tags are missing or unknown", () => {
  const headers = { White: "Rizky_Pawn", WhiteElo: "1612", Black: "?", BlackElo: "?" };
  assert.equal(playerName(headers, "w"), "Rizky_Pawn");
  assert.equal(playerName(headers, "b"), "Hitam");
  assert.equal(playerRating(headers, "w"), 1612);
  assert.equal(playerRating(headers, "b"), null);
  assert.equal(playerName({}, "w"), "Putih");
});

test("formatPgnDate", () => {
  assert.equal(formatPgnDate("2026.12.01"), "1 Des 2026");
  assert.equal(formatPgnDate("2026.05.??"), "Mei 2026");
  assert.equal(formatPgnDate("2026.??.??"), "2026");
  assert.equal(formatPgnDate("????.??.??"), null);
  assert.equal(formatPgnDate(undefined), null);
});

test("timeControlLabel uses Chess.com's lines when the [Site] is Chess.com", () => {
  assert.equal(timeControlLabel("300+5", "Chess.com"), "Blitz 5+5"); // 500 s: Blitz on Chess.com, Rapid on Lichess
  assert.equal(timeControlLabel("300+5", "Lichess.org"), "Rapid 5+5");
  assert.equal(timeControlLabel("300+5"), "Rapid 5+5");
  assert.equal(timeControlLabel("120+12", "Chess.com"), "Rapid 2+12"); // 600 s
  assert.equal(timeControlLabel("179", "Chess.com"), "Bullet 3+0"); // just under 3 minutes
  assert.equal(timeControlLabel("180", "Chess.com"), "Blitz 3+0");
  assert.equal(timeControlLabel("600", "Chess.com"), "Rapid 10+0");
});

test("timeControlLabel classifies by base + 40 x increment", () => {
  assert.equal(timeControlLabel("600"), "Rapid 10+0");
  assert.equal(timeControlLabel("180+2"), "Blitz 3+2");
  assert.equal(timeControlLabel("60"), "Bullet 1+0");
  assert.equal(timeControlLabel("900+10"), "Rapid 15+10");
  assert.equal(timeControlLabel("1/86400"), "Daily");
  assert.equal(timeControlLabel("-"), null);
});

test("openingFromHeaders prefers [Opening] and otherwise reads Chess.com's ECOUrl", () => {
  assert.deepEqual(openingFromHeaders({ ECO: "B20", Opening: "Sicilian Defense" }), { eco: "B20", name: "Sicilian Defense" });
  assert.deepEqual(
    openingFromHeaders({ ECO: "C54", ECOUrl: "https://www.chess.com/openings/Italian-Game-Giuoco-Piano-4.c3-Nf6" }),
    { eco: "C54", name: "Italian Game Giuoco Piano" }
  );
  assert.deepEqual(openingFromHeaders({}), { eco: null, name: null });
});

test("chooseOpening prefers an [Opening] tag, then the looked-up name, then Chess.com's URL", () => {
  const looked = { eco: "C54", name: "Italian Game: Giuoco Piano" };
  assert.deepEqual(chooseOpening({ ECO: "B20", Opening: "Sicilian Defense" }, looked), { eco: "B20", name: "Sicilian Defense" });
  assert.deepEqual(chooseOpening({ ECO: "C50", ECOUrl: "https://www.chess.com/openings/Italian-Game" }, looked), looked);
  assert.deepEqual(chooseOpening({ ECO: "C50", ECOUrl: "https://www.chess.com/openings/Italian-Game" }, null), {
    eco: "C50",
    name: "Italian Game",
  });
  assert.deepEqual(chooseOpening({}, null), { eco: null, name: null });
});
