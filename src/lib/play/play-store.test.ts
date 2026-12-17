/**
 * Tests for the game's bookkeeping: what starting a game puts on the board,
 * when the clocks begin to run, how the increment is paid, and that finishing
 * freezes them. `performance.now` is replaced so time can be moved by hand.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { useGameStore } from "@/lib/chess/game-store";
import { convertFinishedGame } from "./play-actions";
import { isPlayLocked, usePlayStore } from "./play-store";

let clock = 1_000;

beforeEach(() => {
  clock = 1_000;
  mock.method(performance, "now", () => clock);
  usePlayStore.setState({
    mode: "play",
    phase: "setup",
    config: { color: "white", levelId: "menengah", minutes: 3, increment: 2 },
    since: null,
    result: null,
    clockLog: [],
    thinking: false,
    engineError: null,
  });
});

function play(from: string, to: string) {
  assert.equal(useGameStore.getState().makeMove(from as never, to as never), true);
}

test("starting a game puts a fresh game on the board, tagged with both players and the time control", () => {
  usePlayStore.getState().setConfig({ color: "black" });
  usePlayStore.getState().startGame();

  const play = usePlayStore.getState();
  const game = useGameStore.getState();
  assert.equal(play.phase, "playing");
  assert.equal(play.humanColor, "b");
  assert.deepEqual(play.remaining, { w: 180_000, b: 180_000 });
  assert.equal(play.since, null);
  assert.equal(game.orientation, "black");
  assert.equal(game.moveList.length, 0);
  assert.equal(game.headers.Black, "Kamu");
  assert.equal(game.headers.White, "Stockfish 19");
  assert.equal(game.headers.WhiteElo, "1800");
  assert.equal(game.headers.TimeControl, "180+2");
});

test("no clock runs until each side has moved once, and the first moves earn no increment", () => {
  usePlayStore.getState().startGame();

  play("e2", "e4");
  clock += 5_000;
  usePlayStore.getState().noteMove(1, "w");
  assert.equal(usePlayStore.getState().since, null);
  assert.equal(usePlayStore.getState().remaining.w, 180_000);

  play("e7", "e5");
  clock += 5_000;
  usePlayStore.getState().noteMove(2, "b");
  assert.equal(usePlayStore.getState().since, clock);
  assert.deepEqual(usePlayStore.getState().remaining, { w: 180_000, b: 180_000 });
});

test("from the third ply on, the mover pays for their thinking and gets the increment", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");

  clock += 10_000; // White thinks for ten seconds…
  play("g1", "f3");
  usePlayStore.getState().noteMove(3, "w");

  const state = usePlayStore.getState();
  assert.equal(state.remaining.w, 180_000 - 10_000 + 2_000);
  assert.equal(state.remaining.b, 180_000);
  assert.equal(state.since, clock);
  assert.deepEqual(state.clockLog, [180, 180, 172]);
});

test("a move that lands after the clock hit zero leaves zero, with no increment", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");

  clock += 200_000;
  play("g1", "f3");
  usePlayStore.getState().noteMove(3, "w");
  assert.equal(usePlayStore.getState().remaining.w, 0);
});

test("finishing freezes the clock of the side that was running", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");

  clock += 30_000; // White (to move) has used 30 s
  usePlayStore.getState().finish({ winner: "b", reason: "resign" });

  const state = usePlayStore.getState();
  assert.equal(state.phase, "over");
  assert.equal(state.since, null);
  assert.equal(state.remaining.w, 150_000);
  assert.deepEqual(state.result, { winner: "b", reason: "resign" });

  // Finishing twice changes nothing.
  clock += 10_000;
  usePlayStore.getState().finish({ winner: "w", reason: "checkmate" });
  assert.deepEqual(usePlayStore.getState().result, { winner: "b", reason: "resign" });
});

test("a flagged side is shown at zero", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");
  clock += 1_000;
  usePlayStore.getState().finish({ winner: "b", reason: "timeout" }, "w");
  assert.equal(usePlayStore.getState().remaining.w, 0);
});

test("resigning loses for the person; aborting returns to setup with a clean board", () => {
  usePlayStore.getState().setConfig({ color: "white" });
  usePlayStore.getState().startGame();
  usePlayStore.getState().resign();
  assert.deepEqual(usePlayStore.getState().result, { winner: "b", reason: "resign" });

  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().abort();
  assert.equal(usePlayStore.getState().phase, "setup");
  assert.equal(useGameStore.getState().moveList.length, 0);
});

test("an engine error stops the clocks", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");
  usePlayStore.getState().setEngineError("Engine gagal dimuat.");
  assert.equal(usePlayStore.getState().since, null);
  assert.equal(usePlayStore.getState().engineError, "Engine gagal dimuat.");
});

test("retrying after an engine error clears it, restarts the clock and asks the host for a fresh engine", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  usePlayStore.getState().noteMove(1, "w");
  play("e7", "e5");
  usePlayStore.getState().noteMove(2, "b");
  usePlayStore.getState().setEngineError("Engine gagal dimuat.");
  const tick = usePlayStore.getState().retryTick;
  clock += 5_000;
  usePlayStore.getState().retryEngine();
  const after = usePlayStore.getState();
  assert.equal(after.engineError, null);
  assert.equal(after.since, clock);
  assert.equal(after.retryTick, tick + 1);
  assert.equal(after.phase, "playing");
  // Nothing to retry: no change.
  usePlayStore.getState().retryEngine();
  assert.equal(usePlayStore.getState().retryTick, tick + 1);
});

test("interrupting a game (another game was put on the board) ends it without a result and keeps the board", () => {
  usePlayStore.getState().startGame();
  play("e2", "e4");
  useGameStore.getState().loadPgn('[Event "x"]\n\n1. d4 d5 2. c4 *');
  const loadedId = useGameStore.getState().gameId;
  usePlayStore.getState().interrupt();
  const after = usePlayStore.getState();
  assert.equal(after.phase, "setup");
  assert.equal(after.result, null);
  assert.equal(after.since, null);
  assert.equal(useGameStore.getState().gameId, loadedId);
  assert.equal(useGameStore.getState().moveList.length, 3);
  assert.equal(isPlayLocked(), false);
});

test("a finished game turns into a loaded game with names, result and clocks, once", () => {
  usePlayStore.getState().setConfig({ color: "white", minutes: 3, increment: 2 });
  usePlayStore.getState().startGame();

  const ply = (from: string, to: string, color: "w" | "b", ms: number) => {
    clock += ms;
    play(from, to);
    usePlayStore.getState().noteMove(useGameStore.getState().moveList.length, color);
  };
  ply("f2", "f3", "w", 1_000);
  ply("e7", "e5", "b", 1_000);
  ply("g2", "g4", "w", 4_000);
  ply("d8", "h4", "b", 2_000);
  usePlayStore.getState().finish({ winner: "b", reason: "checkmate" });

  assert.equal(convertFinishedGame(), true);
  const game = useGameStore.getState();
  assert.equal(game.source, "pgn");
  assert.equal(game.moveList.length, 4);
  assert.equal(game.headers.White, "Kamu");
  assert.equal(game.headers.Black, "Stockfish 19");
  assert.equal(game.headers.Result, "0-1");
  assert.equal(game.headers.TimeControl, "180+2");
  assert.equal(game.clocks.length, 4);
  assert.equal(game.clocks[0], 180); // first moves are free
  assert.equal(game.clocks[2], 180 - 4 + 2); // White's third ply: spent 4 s, got +2

  // Asking again leaves the loaded game alone.
  const id = game.gameId;
  assert.equal(convertFinishedGame(), true);
  assert.equal(useGameStore.getState().gameId, id);
});
