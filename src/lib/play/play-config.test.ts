/**
 * Tests for the rules of a game against the engine: how long the engine
 * thinks, the clock's text, how a game ends on the board and on the clock,
 * and that a finished game turns into a PGN the app reads back with its clocks.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Chess } from "chess.js";

import { parsePgnClocks } from "@/lib/chess/pgn-clocks";
import {
  LEVELS,
  TIME_OPTIONS,
  boardResult,
  buildPlayPgn,
  engineMoveTimeMs,
  formatPlayClock,
  hasMatingMaterial,
  levelById,
  playerTags,
  resultToken,
  timeoutResult,
} from "./play-config";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function moves(startFen: string, sans: string[]) {
  const chess = new Chess(startFen);
  return sans.map((san) => {
    const m = chess.move(san);
    return { from: m.from, to: m.to, promotion: m.promotion };
  });
}

test("time controls offered: 1, 3, 5 and 10 minutes", () => {
  assert.deepEqual(
    TIME_OPTIONS.map((t) => t.minutes),
    [1, 3, 5, 10]
  );
});

test("engine think time: short in bullet, capped by the level, never more than a third of what is left", () => {
  const menengah = levelById("menengah");
  const maks = levelById("maks");
  const bullet = engineMoveTimeMs(60_000, 0, menengah);
  assert.ok(bullet <= menengah.maxMoveMs);
  assert.ok(bullet >= 60);
  assert.ok(engineMoveTimeMs(600_000, 2000, maks) <= maks.maxMoveMs);
  // Nearly out of time but with a big increment: a third of the 900 ms left, not what the increment would allow.
  assert.equal(engineMoveTimeMs(900, 2000, maks), 300);
  // Never below the floor, even with almost nothing left.
  assert.equal(engineMoveTimeMs(50, 0, maks), 60);
});

test("every level has a sane rating or full strength", () => {
  for (const level of LEVELS) {
    if (level.elo !== null) assert.ok(level.elo >= 1320 && level.elo <= 3190, level.id);
  }
  assert.equal(levelById("tidak-ada").id, "menengah");
});

test("clock text: m:ss, then tenths under ten seconds", () => {
  assert.equal(formatPlayClock(180_000), "3:00");
  assert.equal(formatPlayClock(59_999), "0:59");
  assert.equal(formatPlayClock(10_000), "0:10");
  assert.equal(formatPlayClock(9_990), "0:09.9");
  assert.equal(formatPlayClock(7_400), "0:07.4");
  assert.equal(formatPlayClock(0), "0:00.0");
  assert.equal(formatPlayClock(-5), "0:00.0");
});

test("mating material: pawns, rooks, queens, or two minors", () => {
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/8/4K2k w - - 0 1", "w"), false);
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/8/3NK2k w - - 0 1", "w"), false);
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/8/2BNK2k w - - 0 1", "w"), true);
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/P7/4K2k w - - 0 1", "w"), true);
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/8/3QK2k w - - 0 1", "w"), true);
  // Only the named side's pieces count.
  assert.equal(hasMatingMaterial("8/8/8/8/8/8/8/3QK2k w - - 0 1", "b"), false);
});

test("a flag falls: the other side wins, unless it could never have mated", () => {
  assert.deepEqual(timeoutResult(START, "b"), { winner: "w", reason: "timeout" });
  assert.deepEqual(timeoutResult("8/8/8/8/8/8/8/3NK2k w - - 0 1", "b"), { winner: null, reason: "timeout-draw" });
});

test("the board ends a game: fool's mate, stalemate, repetition", () => {
  assert.equal(boardResult(START, []), null);
  assert.equal(boardResult(START, moves(START, ["e4", "e5"])), null);

  const mate = boardResult(START, moves(START, ["f3", "e5", "g4", "Qh4#"]));
  assert.deepEqual(mate, { winner: "b", reason: "checkmate" });


  const shuffle = ["Nf3", "Nf6", "Ng1", "Ng8", "Nf3", "Nf6", "Ng1", "Ng8"];
  assert.deepEqual(boardResult(START, moves(START, shuffle)), { winner: null, reason: "repetition" });
});

test("a position with no moves for the side to move and no check is a stalemate", () => {
  const start = "k7/8/1QK5/8/8/8/8/8 b - - 0 1";
  assert.deepEqual(boardResult(start, []), { winner: null, reason: "stalemate" });
});

test("result tokens", () => {
  assert.equal(resultToken({ winner: "w", reason: "checkmate" }), "1-0");
  assert.equal(resultToken({ winner: "b", reason: "resign" }), "0-1");
  assert.equal(resultToken({ winner: null, reason: "fifty" }), "1/2-1/2");
});

test("player tags: the person and the engine, with the engine's rating when it has one", () => {
  assert.deepEqual(playerTags("w", levelById("mudah")), { White: "Kamu", Black: "Stockfish 19", BlackElo: "1500" });
  assert.deepEqual(playerTags("b", levelById("maks")), { Black: "Kamu", White: "Stockfish 19" });
});

test("a finished game becomes a PGN that loads back with its clocks", () => {
  const sans = ["e4", "e5", "Nf3", "Nc6"];
  const pgn = buildPlayPgn({
    sans,
    clocksSec: [180, 180, 181.4, 179.3],
    humanColor: "w",
    level: levelById("menengah"),
    minutes: 3,
    incrementSeconds: 2,
    result: { winner: "w", reason: "resign" },
    date: new Date(2026, 11, 14),
  });

  assert.match(pgn, /\[White "Kamu"\]/);
  assert.match(pgn, /\[Black "Stockfish 19"\]/);
  assert.match(pgn, /\[BlackElo "1800"\]/);
  assert.match(pgn, /\[TimeControl "180\+2"\]/);
  assert.match(pgn, /\[Date "2026\.12\.14"\]/);
  assert.match(pgn, /\[Result "1-0"\]/);

  const chess = new Chess();
  chess.loadPgn(pgn);
  assert.deepEqual(chess.history(), sans);
  assert.deepEqual(parsePgnClocks(pgn), [180, 180, 181.4, 179.3]);
});

test("an opponent without UCI_Elo can only play at full strength; one with it plays inside its own range", async () => {
  const { LEVELS, availableLevels, effectiveElo, levelById, playerTags } = await import("./play-config");
  const noElo = { hasElo: false, eloMin: null, eloMax: null };
  const sf = { hasElo: true, eloMin: 1320, eloMax: 3190 };
  const narrow = { hasElo: true, eloMin: 1600, eloMax: 2400 };

  assert.equal(availableLevels(null), LEVELS, "the browser's Stockfish: every level");
  assert.deepEqual(availableLevels(sf).map((l) => l.id), LEVELS.map((l) => l.id));
  assert.deepEqual(availableLevels(noElo).map((l) => l.id), ["maks"]);

  assert.equal(effectiveElo(levelById("mudah"), null), 1500);
  assert.equal(effectiveElo(levelById("mudah"), sf), 1500);
  assert.equal(effectiveElo(levelById("mudah"), narrow), 1600, "pulled up into the engine's range");
  assert.equal(effectiveElo(levelById("ahli"), { hasElo: true, eloMin: 1000, eloMax: 2500 }), 2500, "and down");
  assert.equal(effectiveElo(levelById("maks"), sf), null, "full strength stays full strength");
  assert.equal(effectiveElo(levelById("mudah"), noElo), null, "no UCI_Elo: nothing to limit with");

  assert.equal(playerTags("w", levelById("menengah"))["Black"], "Stockfish 19");
  assert.equal(playerTags("w", levelById("menengah"), "Reckless 0.9")["Black"], "Reckless 0.9");
  assert.equal(playerTags("b", levelById("menengah"), "Reckless 0.9")["White"], "Reckless 0.9");
});
