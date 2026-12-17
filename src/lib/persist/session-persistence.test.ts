import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { START_FEN, useGameStore } from "@/lib/chess/game-store";
import { usePlayStore } from "@/lib/play/play-store";
import type { AnalyzedMove } from "@/types/chess";

import { createMemoryStorage } from "./analysis-cache";
import { persistAnalysis, persistLastGame, restoreAnalysis, restoreLastGame, startSessionPersistence } from "./session-persistence";

const PGN = '[White "Ana"]\n[Black "Budi"]\n\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *';

function pristineGame() {
  useGameStore.setState({
    gameId: "pristine", startFen: START_FEN, moveList: [], currentMoveIndex: -1, currentFen: START_FEN,
    variation: null, source: null, gameLabel: null, headers: {}, clocks: [], loadError: null, orientation: "white",
  });
}

function finishReviewOfCurrentGame(): AnalyzedMove[] {
  const g = useGameStore.getState();
  const evaluation = { fen: START_FEN, depth: 12, lines: [] };
  const moves = g.moveList.map(
    (m) => ({ ...m, classification: "good", evalBefore: evaluation, evalAfter: evaluation, winPercentBefore: 50, winPercentAfter: 50, winPercentLost: 0, moveAccuracy: 100, isBestMove: false, bestMoveSan: null }) as AnalyzedMove
  );
  useAnalysisStore.setState({
    phase: "done", completed: moves.length + 1, total: moves.length + 1, error: null,
    result: { gameId: g.gameId, startFen: g.startFen, moves, accuracy: { white: 80, black: 75 }, depth: 14 },
  });
  return moves;
}

beforeEach(() => {
  pristineGame();
  useAnalysisStore.getState().reset();
  usePlayStore.setState({ phase: "setup", mode: "analyze" });
});

test("a finished review comes back when the same game is loaded again", async () => {
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);
  finishReviewOfCurrentGame();
  assert.equal(await persistAnalysis(storage), true);

  useAnalysisStore.getState().reset();
  useGameStore.getState().loadPgn(PGN); // a new gameId, the same moves
  assert.equal(useAnalysisStore.getState().result, null);
  assert.equal(await restoreAnalysis(storage), true);

  const g = useGameStore.getState();
  const a = useAnalysisStore.getState();
  assert.equal(a.phase, "done");
  assert.ok(isAnalysisCurrent(a.result, g.gameId, g.moveList), "restored onto the new gameId");
  assert.equal(a.result!.moves.length, 6);
  assert.deepEqual(a.result!.accuracy, { white: 80, black: 75 });
});

test("a different game does not get someone else's review", async () => {
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);
  finishReviewOfCurrentGame();
  await persistAnalysis(storage);
  useAnalysisStore.getState().reset();
  useGameStore.getState().loadPgn("1. d4 d5 2. c4 e6 *");
  assert.equal(await restoreAnalysis(storage), false);
  assert.equal(useAnalysisStore.getState().result, null);
});

test("a review in progress is never overwritten by a stored one", async () => {
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);
  finishReviewOfCurrentGame();
  await persistAnalysis(storage);
  useAnalysisStore.getState().reset();
  useGameStore.getState().loadPgn(PGN);
  useAnalysisStore.setState({ phase: "quick" });
  assert.equal(await restoreAnalysis(storage), false);
  assert.equal(useAnalysisStore.getState().result, null);
});

test("an unfinished review is not saved", async () => {
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);
  finishReviewOfCurrentGame();
  useAnalysisStore.setState({ phase: "cancelled" });
  assert.equal(await persistAnalysis(storage), false);
});

test("the game on the board comes back after a refresh, on an empty board only", async () => {
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);
  useGameStore.getState().goToPly(2);
  await persistLastGame(storage);

  pristineGame(); // "refresh"
  assert.equal(await restoreLastGame(storage), true);
  const g = useGameStore.getState();
  assert.equal(g.moveList.length, 6);
  assert.equal(g.currentMoveIndex, 2);
  assert.equal(g.currentFen, g.moveList[2]!.fen);
  assert.equal(g.source, "pgn");
  assert.equal(g.gameLabel, "Ana vs Budi");

  // Something is already on the board: it is left alone.
  useGameStore.getState().loadPgn("1. d4 d5 *");
  assert.equal(await restoreLastGame(storage), false);
  assert.equal(useGameStore.getState().moveList.length, 2);
});

test("a game being played against the engine is never saved", async () => {
  const storage = createMemoryStorage();
  usePlayStore.getState().startGame();
  useGameStore.getState().makeMove("e2" as never, "e4" as never);
  await persistLastGame(storage);
  pristineGame();
  usePlayStore.setState({ phase: "setup" });
  assert.equal(await restoreLastGame(storage), false);
});

test("the wiring restores on start and saves a finished review on its own", async () => {
  const storage = createMemoryStorage();
  const stop = startSessionPersistence(storage, 5);
  useGameStore.getState().loadPgn(PGN);
  finishReviewOfCurrentGame();
  await new Promise((r) => setTimeout(r, 60));
  stop();

  pristineGame();
  useAnalysisStore.getState().reset();
  const stop2 = startSessionPersistence(storage, 5);
  await new Promise((r) => setTimeout(r, 60));
  stop2();
  const g = useGameStore.getState();
  assert.equal(g.moveList.length, 6, "the game is back");
  assert.ok(isAnalysisCurrent(useAnalysisStore.getState().result, g.gameId, g.moveList), "and so is its review");
});

test("a review is restored only for the engine that made it", async () => {
  const { useEngineSettings } = await import("@/lib/engine/engine-settings-store");
  const storage = createMemoryStorage();
  useGameStore.getState().loadPgn(PGN);

  // Reviewed on a local engine.
  useEngineSettings.setState({ analysisEngine: "sf19" });
  finishReviewOfCurrentGame();
  useAnalysisStore.setState({ engineKey: "local:sf19" });
  assert.equal(await persistAnalysis(storage), true);

  // Same game, but the browser's engine is selected: the local review is not offered.
  useAnalysisStore.getState().reset();
  useEngineSettings.setState({ analysisEngine: null });
  useGameStore.getState().loadPgn(PGN);
  assert.equal(await restoreAnalysis(storage), false);

  // Back on that local engine: it is.
  useEngineSettings.setState({ analysisEngine: "sf19" });
  assert.equal(await restoreAnalysis(storage), true);
  assert.equal(useAnalysisStore.getState().engineKey, "local:sf19");

  // Another local engine: not either.
  useAnalysisStore.getState().reset();
  useGameStore.getState().loadPgn(PGN);
  useEngineSettings.setState({ analysisEngine: "reckless" });
  assert.equal(await restoreAnalysis(storage), false);
  useEngineSettings.setState({ analysisEngine: null });
});
