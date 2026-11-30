/**
 * Tests for the Deep Search half of the analysis store (analysis-store.ts):
 * the glue between the engine, the pure deep-search logic and what the screen
 * reads — result, accuracy, status, the live readout — and the rules that keep
 * one engine from serving two jobs at once.
 *
 * Runs against the scripted fake Stockfish worker (src/lib/engine/fake-stockfish.ts)
 * and the game 1. e4 e5 2. Qh5 (src/lib/analysis/queen-sortie-fixture.ts), whose
 * last move reads as fine shallow, a Mistake from depth 20 and a Blunder from 24.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { planDeepSearchStages } from "@/lib/analysis/deep-search";
import {
  AFTER_E5,
  AFTER_QH5,
  GAME,
  START,
  queenSortieScript,
  reply,
} from "@/lib/analysis/queen-sortie-fixture";
import { accuracyForGame } from "@/lib/analysis/win-percent";
import { IDLE_DEEP_SEARCH, useAnalysisStore } from "@/lib/chess/analysis-store";
import { fakeEngine, installFakeStockfish } from "@/lib/engine/fake-stockfish";
import type { AnalyzedMove } from "@/types/chess";

installFakeStockfish();

const GAME_ID = "g1";
const store = useAnalysisStore;

async function waitFor(condition: () => boolean, what: string, timeoutMs = 2000) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) assert.fail(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

function moveAt(ply: number): AnalyzedMove {
  const move = store.getState().result?.moves[ply];
  assert.ok(move, `ply ${ply} is in the result`);
  return move;
}

/** A fresh store, a scripted engine, and a finished review of the game. */
async function reviewed(script = queenSortieScript(), hold: (fen: string, depth: number) => boolean = () => false) {
  store.getState().reset();
  fakeEngine.reset(script, hold);
  await store.getState().runAnalysis(GAME_ID, START, GAME);
  assert.equal(store.getState().phase, "done");
  fakeEngine.goLog.length = 0;
}

const deepSearch = (ply: number, target: number) => store.getState().deepSearchMove(GAME_ID, START, GAME, ply, target);

/** Holds the one search that Stop will interrupt: the position after 2. Qh5 at depth 24. */
const holdQueenSearchAt24 = (fen: string, depth: number) => fen === AFTER_QH5 && depth === 24;
const queenSearchAt24Started = () => fakeEngine.goLog.some((go) => go.fen === AFTER_QH5 && go.depth === 24);

test("store: a Deep Search re-judges the move after every stage and the accuracy follows", async () => {
  await reviewed();
  const before = store.getState().result;
  assert.ok(before);
  assert.equal(moveAt(2).classification, "excellent", "the review's shallow look finds nothing wrong");
  const startDepth = Math.min(moveAt(2).evalBefore.depth, moveAt(2).evalAfter.depth);
  assert.deepEqual(planDeepSearchStages(startDepth, 28), [20, 24, 28]);

  const stages: Array<{
    label: string;
    depth: number;
    completedDepth: number;
    accuracy: { white: number; black: number };
    moves: AnalyzedMove[];
  }> = [];
  const unsubscribe = store.subscribe((state, previous) => {
    if (state.result === previous.result || !state.result) return;
    const move = state.result.moves[2] as AnalyzedMove;
    stages.push({
      label: move.classification,
      depth: move.evalAfter.depth,
      completedDepth: state.deepSearch.completedDepth,
      accuracy: state.result.accuracy,
      moves: state.result.moves,
    });
  });
  await deepSearch(2, 28);
  unsubscribe();

  // One update per stage, and each shows what that depth saw.
  assert.deepEqual(stages.map((s) => s.label), ["mistake", "blunder", "blunder"]);
  assert.deepEqual(stages.map((s) => s.depth), [20, 24, 28]);
  // The depth the verdict rests on is updated together with the verdict, not only when the search is over.
  assert.deepEqual(stages.map((s) => s.completedDepth), [20, 24, 28]);
  // The accuracy is recomputed from each stage's own moves, not left over from the review.
  for (const stage of stages) assert.deepEqual(stage.accuracy, accuracyForGame(START, stage.moves));
  const whiteAccuracy = stages.map((s) => s.accuracy.white);
  assert.ok(whiteAccuracy[0] !== undefined && whiteAccuracy[0] < before.accuracy.white, "a Mistake costs White accuracy");
  assert.ok(
    whiteAccuracy[1] !== undefined && whiteAccuracy[0] !== undefined && whiteAccuracy[1] < whiteAccuracy[0],
    "and the Blunder costs more"
  );
  assert.equal(new Set(stages.map((s) => s.moves)).size, 3, "every stage is its own array, as React state needs");

  const after = store.getState();
  assert.deepEqual(after.deepSearch, {
    status: "done",
    gameId: GAME_ID,
    plyIndex: 2,
    targetDepth: 28,
    stageIndex: 3,
    stageCount: 3,
    stageDepth: 28,
    completedDepth: 28,
    startClassification: "excellent",
    live: null,
    error: null,
  });
  assert.equal(moveAt(2).classification, "blunder");
  assert.equal(moveAt(2).evalBefore.depth, 28);
  assert.ok((after.result?.depth ?? 0) >= 28);
  assert.equal(after.phase, "done", "a Deep Search is not a scan: the review's own status is untouched");
  assert.equal(before.moves[2]?.classification, "excellent", "the result the review produced is not modified");
});

test("store: the live readout shows each search in flight, from White's point of view", async () => {
  await reviewed();
  const seen: Array<{ stage: number; role: string; fen: string; depth: number; cp: number | null }> = [];
  const unsubscribe = store.subscribe((state, previous) => {
    const live = state.deepSearch.live;
    if (!live?.line || live === previous.deepSearch.live) return;
    seen.push({ stage: state.deepSearch.stageDepth, role: live.role, fen: live.fen, depth: live.depth, cp: live.line.cp });
  });
  await deepSearch(2, 24);
  unsubscribe();

  // The first report of every search gets through: both positions, at both stage depths.
  assert.deepEqual(
    seen.map((s) => [s.stage, s.role, s.fen, s.depth]),
    [
      [20, "before", AFTER_E5, 20],
      [20, "after", AFTER_QH5, 20],
      [24, "before", AFTER_E5, 24],
      [24, "after", AFTER_QH5, 24],
    ]
  );
  // After 2. Qh5 Black is +120 at depth 20 (scripted) — shown as White's -120, not the engine's own sign.
  assert.equal(seen[1]?.cp, -120);
  assert.equal(seen[3]?.cp, -300);
  assert.equal(store.getState().deepSearch.live, null, "nothing is 'live' once the search is over");
});

test("store: Stop keeps the last finished stage and ends the search as 'stopped'", async () => {
  await reviewed(queenSortieScript(), holdQueenSearchAt24);
  const running = deepSearch(2, 28);
  await waitFor(queenSearchAt24Started, "the depth-24 search of the position after Qh5");
  assert.equal(store.getState().deepSearch.status, "running");
  assert.equal(store.getState().deepSearch.live?.role, "after");

  store.getState().stopDeepSearch();
  await running;

  const state = store.getState();
  assert.equal(state.deepSearch.status, "stopped");
  assert.equal(state.deepSearch.completedDepth, 20);
  assert.equal(state.deepSearch.stageIndex, 2, "it was part-way through the second stage");
  assert.equal(state.deepSearch.live, null);
  assert.equal(state.deepSearch.error, null);
  assert.equal(moveAt(2).classification, "mistake", "the verdict of the last complete stage stands");
  assert.equal(moveAt(2).evalAfter.depth, 20, "not the 3-ply partial the stop produced");
  assert.equal(moveAt(2).evalBefore.depth, 20, "the depth-24 'before' search finished but was not committed on its own");
});

test("store: the review's own Stop button also stops a Deep Search instead of feeding it a half result", async () => {
  await reviewed(queenSortieScript(), holdQueenSearchAt24);
  const running = deepSearch(2, 28);
  await waitFor(queenSearchAt24Started, "the depth-24 search of the position after Qh5");
  store.getState().cancelAnalysis();
  await running;
  assert.equal(store.getState().deepSearch.status, "stopped");
  assert.equal(moveAt(2).evalAfter.depth, 20);
});

test("store: starting a review while a Deep Search runs stops it first, then the review has the engine to itself", async () => {
  await reviewed(queenSortieScript(), holdQueenSearchAt24);
  const running = deepSearch(2, 28);
  await waitFor(queenSearchAt24Started, "the depth-24 search of the position after Qh5");
  const goesBeforeReview = fakeEngine.goLog.length;

  await store.getState().runAnalysis(GAME_ID, START, GAME);
  await running;

  const state = store.getState();
  assert.equal(state.phase, "done");
  assert.deepEqual(state.deepSearch, IDLE_DEEP_SEARCH, "a new review wipes the old Deep Search summary");
  assert.equal(moveAt(2).classification, "excellent", "this is the fresh shallow review, not the deep result");
  assert.ok(moveAt(2).evalAfter.depth <= 18);
  const reviewGoes = fakeEngine.goLog.slice(goesBeforeReview);
  assert.ok(reviewGoes.length > 0);
  assert.ok(reviewGoes.every((go) => go.depth <= 18), "after the stop, only the review's own searches ran");
});

test("store: a Deep Search never lowers the depth the result reports", async () => {
  store.getState().reset();
  fakeEngine.reset(queenSortieScript());
  await store.getState().runAnalysis(GAME_ID, START, GAME, { thorough: true }); // quick pass at 15, critical moves at 21
  fakeEngine.goLog.length = 0;
  const reviewDepth = store.getState().result?.depth ?? 0;
  assert.ok(reviewDepth > 20);
  assert.ok(moveAt(0).evalAfter.depth < 20, "the first move was only scanned shallowly");

  await deepSearch(0, 20); // a stage shallower than what the review reached elsewhere
  assert.equal(store.getState().deepSearch.status, "done");
  assert.equal(moveAt(0).evalAfter.depth, 20);
  assert.equal(store.getState().result?.depth, reviewDepth);
});

test("store: a scan in progress keeps Deep Search out", async () => {
  await reviewed();
  store.setState({ phase: "quick" });
  await deepSearch(2, 28);
  assert.equal(fakeEngine.goLog.length, 0);
  assert.deepEqual(store.getState().deepSearch, IDLE_DEEP_SEARCH);
  store.setState({ phase: "done" });
});

test("store: Deep Search needs the result of that very game and an analysed move", async () => {
  await reviewed();
  await store.getState().deepSearchMove("some-other-game", START, GAME, 2, 28);
  await deepSearch(3, 28); // there is no ply 3
  await deepSearch(-1, 28);
  assert.equal(fakeEngine.goLog.length, 0);
  assert.deepEqual(store.getState().deepSearch, IDLE_DEEP_SEARCH);
});

test("store: asking for a depth the move already has does nothing", async () => {
  await reviewed();
  await deepSearch(2, 24);
  assert.equal(store.getState().deepSearch.status, "done");
  fakeEngine.goLog.length = 0;
  const snapshot = store.getState().deepSearch;
  await deepSearch(2, 24);
  await deepSearch(2, 20);
  assert.equal(fakeEngine.goLog.length, 0);
  assert.equal(store.getState().deepSearch, snapshot);
});

test("store: a second Deep Search cannot start while one is running", async () => {
  await reviewed(queenSortieScript(), holdQueenSearchAt24);
  const first = deepSearch(2, 28);
  await waitFor(queenSearchAt24Started, "the depth-24 search of the position after Qh5");
  const goes = fakeEngine.goLog.length;
  await deepSearch(1, 28); // returns at once: the engine is busy
  assert.equal(fakeEngine.goLog.length, goes);
  assert.equal(store.getState().deepSearch.plyIndex, 2);
  store.getState().stopDeepSearch();
  await first;
});

test("store: reset() during a Deep Search stops it and nothing it finishes afterwards lands in the store", async () => {
  await reviewed(queenSortieScript(), holdQueenSearchAt24);
  const running = deepSearch(2, 28);
  await waitFor(queenSearchAt24Started, "the depth-24 search of the position after Qh5");
  store.getState().reset();
  await running;
  const state = store.getState();
  assert.equal(state.result, null);
  assert.deepEqual(state.deepSearch, IDLE_DEEP_SEARCH);
  assert.equal(state.phase, "idle");
});

test("store: an engine that answers nothing ends the search as an error and keeps the finished stages", async () => {
  const broken = queenSortieScript();
  broken[AFTER_QH5] = (depth) =>
    depth >= 24 ? { info: [], bestmove: "bestmove (none)" } : depth < 20 ? reply(-10, -15, "g8f6", "d7d6") : reply(120, 100, "g8f6", "d7d6");
  await reviewed(broken);
  await deepSearch(2, 28);
  const state = store.getState();
  assert.equal(state.deepSearch.status, "error");
  assert.ok(state.deepSearch.error);
  assert.equal(state.deepSearch.completedDepth, 20);
  assert.equal(moveAt(2).classification, "mistake");
  assert.equal(state.deepSearch.live, null);
});
