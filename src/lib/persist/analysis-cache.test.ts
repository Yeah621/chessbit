import assert from "node:assert/strict";
import { test } from "node:test";

import { Chess } from "chess.js";

import type { AnalyzedMove, MoveListEntry } from "@/types/chess";
import {
  MAX_CACHED_GAMES,
  createMemoryStorage,
  gameFingerprint,
  loadAnalysis,
  loadLastGame,
  saveAnalysis,
  saveLastGame,
} from "./analysis-cache";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function movesOf(sans: string[]): MoveListEntry[] {
  const chess = new Chess();
  return sans.map((san, i) => {
    const m = chess.move(san);
    return { moveNumber: Math.floor(i / 2) + 1, color: m.color, san: m.san, fen: chess.fen(), from: m.from, to: m.to };
  });
}

function analysisOf(list: MoveListEntry[]) {
  const evaluation = { fen: START, depth: 12, lines: [] };
  const moves = list.map(
    (m) =>
      ({
        ...m,
        classification: "best",
        evalBefore: evaluation,
        evalAfter: evaluation,
        winPercentBefore: 50,
        winPercentAfter: 50,
        winPercentLost: 0,
        moveAccuracy: 100,
        isBestMove: true,
        bestMoveSan: null,
      }) as AnalyzedMove
  );
  return { moves, accuracy: { white: 91.2, black: 88.4 }, depth: 14 };
}

const GAME = movesOf(["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"]);

test("a game's fingerprint depends on where it starts and which moves were played", () => {
  const a = gameFingerprint(START, GAME);
  assert.equal(a, gameFingerprint(START, GAME));
  assert.notEqual(a, gameFingerprint(START, GAME.slice(0, 5)));
  assert.notEqual(a, gameFingerprint("8/8/8/8/8/8/8/K6k w - - 0 1", GAME));
  assert.notEqual(a, gameFingerprint(START, movesOf(["d4", "d5", "c4", "e6", "Nc3", "Nf6"])));
});

test("a finished review is restored for the same game, moves and all", async () => {
  const storage = createMemoryStorage();
  const key = gameFingerprint(START, GAME);
  assert.equal(await saveAnalysis(storage, key, analysisOf(GAME), GAME), true);
  const back = await loadAnalysis(storage, key, GAME);
  assert.ok(back);
  assert.equal(back.moves.length, GAME.length);
  assert.deepEqual(back.accuracy, { white: 91.2, black: 88.4 });
  assert.equal(back.depth, 14);
});

test("nothing is restored when the stored moves do not match the game", async () => {
  const storage = createMemoryStorage();
  const key = gameFingerprint(START, GAME);
  await saveAnalysis(storage, key, analysisOf(GAME), GAME);
  const other = movesOf(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"]);
  assert.equal(await loadAnalysis(storage, key, other), null, "same key, different moves");
  assert.equal(await loadAnalysis(storage, "g1-unknown", GAME), null, "unknown key");
});

test("a partial review (a hole, or fewer plies than the game) is never saved", async () => {
  const storage = createMemoryStorage();
  const key = gameFingerprint(START, GAME);
  const full = analysisOf(GAME);
  const holed = { ...full, moves: full.moves.map((m, i) => (i === 3 ? (undefined as unknown as AnalyzedMove) : m)) };
  assert.equal(await saveAnalysis(storage, key, holed, GAME), false);
  assert.equal(await saveAnalysis(storage, key, { ...full, moves: full.moves.slice(0, 4) }, GAME), false);
  assert.equal(await saveAnalysis(storage, key, { ...full, moves: [] }, []), false);
  assert.equal(storage.size(), 0);
});

test("only the newest reviews are kept", async () => {
  const storage = createMemoryStorage();
  const keys: string[] = [];
  for (let i = 0; i < MAX_CACHED_GAMES + 3; i++) {
    const key = `g1-fake${i}`;
    keys.push(key);
    await saveAnalysis(storage, key, analysisOf(GAME), GAME, 1000 + i);
  }
  assert.equal(await loadAnalysis(storage, keys[0]!, GAME), null, "the oldest is gone");
  assert.equal(await loadAnalysis(storage, keys[2]!, GAME), null);
  assert.ok(await loadAnalysis(storage, keys[3]!, GAME), "the 20 newest stay");
  assert.ok(await loadAnalysis(storage, keys[keys.length - 1]!, GAME));
});

test("the last game on the board comes back after a refresh", async () => {
  const storage = createMemoryStorage();
  await saveLastGame(storage, {
    source: "pgn",
    startFen: START,
    moveList: GAME,
    currentMoveIndex: 2,
    orientation: "black",
    gameLabel: "A vs B",
    headers: { White: "A", Black: "B" },
    clocks: [],
  });
  const back = await loadLastGame(storage);
  assert.ok(back);
  assert.equal(back.moveList.length, GAME.length);
  assert.equal(back.currentMoveIndex, 2);
  assert.equal(back.orientation, "black");
  assert.equal(back.gameLabel, "A vs B");
});

test("an empty or damaged snapshot is ignored", async () => {
  const storage = createMemoryStorage();
  assert.equal(await loadLastGame(storage), null);
  await saveLastGame(storage, { source: "pgn", startFen: START, moveList: [], currentMoveIndex: -1, orientation: "white", gameLabel: null, headers: {}, clocks: [] });
  assert.equal(await loadLastGame(storage), null, "an empty game is not stored");
  await storage.set("last-game", { v: 1, source: "pgn", startFen: START, moveList: [{ san: 5 }], currentMoveIndex: 0 });
  assert.equal(await loadLastGame(storage), null, "a malformed move list");
  await storage.set("last-game", { v: 99, source: "pgn", startFen: START, moveList: GAME, currentMoveIndex: 0 });
  assert.equal(await loadLastGame(storage), null, "an unknown version");
});

test("reviews by different engines never share a key; the browser engine keeps the old key", () => {
  const plain = gameFingerprint(START, GAME);
  assert.equal(gameFingerprint(START, GAME, "wasm"), plain, "reviews saved before engines could be chosen stay valid");
  const local = gameFingerprint(START, GAME, "local:sf19");
  assert.notEqual(local, plain);
  assert.notEqual(local, gameFingerprint(START, GAME, "local:reckless"));
  assert.equal(local, gameFingerprint(START, GAME, "local:sf19"));
});
