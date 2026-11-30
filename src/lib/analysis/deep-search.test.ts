/**
 * Tests for Deep Search (deep-search.ts): the stages it climbs through, that it
 * searches both positions of the move, re-judges the move after every stage,
 * and what Stop / an engine failure leave behind.
 *
 * Uses the scripted fake Stockfish worker (src/lib/engine/fake-stockfish.ts),
 * whose answers can depend on the depth it is asked for (so a move can look
 * fine shallow and turn out to be a blunder deep), and which can "hang" a
 * search until stop() arrives.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { analyzeGame, selectDeepenTargets } from "@/lib/analysis/analyze-game";
import {
  DEEP_SEARCH_MILESTONES,
  DEEP_SEARCH_TARGETS,
  MAX_DEEP_SEARCH_DEPTH,
  deepSearchMove,
  planDeepSearchStages,
  type DeepSearchStage,
  type DeepSearchStep,
} from "@/lib/analysis/deep-search";
import { AFTER_QH5, AFTER_E5, GAME, START, queenSortieScript, reply } from "@/lib/analysis/queen-sortie-fixture";
import { fakeEngine, installFakeStockfish, type FakeScripted } from "@/lib/engine/fake-stockfish";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import type { AnalyzedMove, MoveClassification, MoveListEntry } from "@/types/chess";

// ---------------------------------------------------------------------------
// Fake Stockfish worker (src/lib/engine/fake-stockfish.ts)
// ---------------------------------------------------------------------------

type Scripted = FakeScripted;

const goLog = fakeEngine.goLog;
installFakeStockfish();

function resetEngine(next: Record<string, Scripted>, holdWhen: (fen: string, depth: number) => boolean = () => false) {
  fakeEngine.reset(next, holdWhen);
}

async function scan(client: StockfishClient): Promise<AnalyzedMove[]> {
  const result = await analyzeGame({
    gameId: "deep-search",
    startFen: START,
    moveList: GAME,
    client,
    quickDepth: 9,
    deepDepth: 9, // no automatic deepen pass: every ply stays at depth 9
  });
  return result.moves;
}

const labels = (stages: DeepSearchStage[], ply: number): MoveClassification[] =>
  stages.map((stage) => (stage.moves[ply] as AnalyzedMove).classification);

// ---------------------------------------------------------------------------
// Stage planning
// ---------------------------------------------------------------------------

test("stages: every milestone between where the move is and the target, then the target", () => {
  assert.deepEqual(planDeepSearchStages(18, 24), [20, 24]);
  assert.deepEqual(planDeepSearchStages(18, 32), [20, 24, 28, 32]);
  assert.deepEqual(planDeepSearchStages(12, 20), [20]);
  assert.deepEqual(planDeepSearchStages(19, 22), [20, 22], "a target between milestones is still the last stage");
  assert.deepEqual(planDeepSearchStages(20, 24), [24], "a milestone the move already has is not repeated");
  assert.deepEqual(planDeepSearchStages(9, 40), [20, 24, 28, 32, 36, 40]);
});

test("stages: nothing to do when the move is already at least that deep", () => {
  assert.deepEqual(planDeepSearchStages(24, 24), []);
  assert.deepEqual(planDeepSearchStages(30, 24), []);
});

test("the offered targets climb, end at the maximum, and each leaves something to search from a normal review", () => {
  assert.deepEqual([...DEEP_SEARCH_TARGETS], [...DEEP_SEARCH_TARGETS].sort((a, b) => a - b));
  assert.equal(DEEP_SEARCH_TARGETS[DEEP_SEARCH_TARGETS.length - 1], MAX_DEEP_SEARCH_DEPTH);
  assert.equal(MAX_DEEP_SEARCH_DEPTH, DEEP_SEARCH_MILESTONES[DEEP_SEARCH_MILESTONES.length - 1]);
  for (const target of DEEP_SEARCH_TARGETS) {
    assert.ok(planDeepSearchStages(24 - 1, target).length > 0, `d${target} must be deeper than a review reaches (23)`);
    // Every stage strictly deeper than the last.
    const stages = planDeepSearchStages(12, target);
    assert.deepEqual(stages, [...new Set(stages)].sort((a, b) => a - b));
  }
});

// ---------------------------------------------------------------------------
// The staged search
// ---------------------------------------------------------------------------

test("deep search climbs stage by stage, searching both positions each time, and re-judges the move", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  assert.equal((scanned[2] as AnalyzedMove).classification, "excellent", "at depth 9 the queen sortie looks fine");
  assert.equal((scanned[2] as AnalyzedMove).evalAfter.depth, 9);

  goLog.length = 0;
  const steps: DeepSearchStep[] = [];
  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 28,
    onSearch: (step) => steps.push(step),
    onStage: (stage) => stages.push(stage),
  });

  // Engine side: three stages, each one search of the position before the move and one of the position after it.
  assert.deepEqual(
    goLog.map((go) => [go.fen, go.depth]),
    [
      [AFTER_E5, 20], [AFTER_QH5, 20],
      [AFTER_E5, 24], [AFTER_QH5, 24],
      [AFTER_E5, 28], [AFTER_QH5, 28],
    ]
  );
  assert.deepEqual(
    steps.map((s) => [s.stage, s.stageCount, s.depth, s.role]),
    [
      [1, 3, 20, "before"], [1, 3, 20, "after"],
      [2, 3, 24, "before"], [2, 3, 24, "after"],
      [3, 3, 28, "before"], [3, 3, 28, "after"],
    ]
  );

  // Result side: the verdict follows what each depth saw.
  assert.deepEqual(stages.map((s) => s.depth), [20, 24, 28]);
  assert.deepEqual(stages.map((s) => s.completedDepth), [20, 24, 28]);
  assert.deepEqual(labels(stages, 2), ["mistake", "blunder", "blunder"]);
  // Every stage hands over its own snapshot: reading them after the search is over still shows what each stage saw.
  assert.equal(new Set(stages.map((stage) => stage.moves)).size, 3, "a new array per stage");
  assert.deepEqual(
    stages.map((stage) => (stage.moves[2] as AnalyzedMove).evalAfter.depth),
    [20, 24, 28]
  );
  const [firstStage] = stages;
  assert.ok(firstStage);
  assert.equal(firstStage.changed[0], 2, "the searched move comes first");
  assert.ok(firstStage.changed.includes(1), "the move before it shares a position with it and is re-judged too");

  assert.equal(result.cancelled, false);
  assert.equal(result.failed, false);
  assert.equal(result.stagesCompleted, 3);
  assert.equal(result.completedDepth, 28);
  const searched = result.moves[2] as AnalyzedMove;
  assert.equal(searched.evalBefore.depth, 28);
  assert.equal(searched.evalAfter.depth, 28);
  assert.equal(searched.classification, "blunder");
  assert.ok(searched.winPercentLost > 20);

  // One position, one evaluation: the neighbour holds the very same deep reading of the shared position.
  assert.equal((result.moves[1] as AnalyzedMove).evalAfter, searched.evalBefore);
  // A move that shares nothing with the search is left alone, identity and all.
  assert.equal(result.moves[0], scanned[0]);
  assert.equal(scanned[2]?.classification, "excellent", "the input array is not modified");
});

test("an evaluation that is already deep enough is re-used instead of searched again", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  const deepened = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 24,
  });

  // Nothing left to do at the same target...
  goLog.length = 0;
  const again = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: deepened.moves,
    plyIndex: 2,
    client,
    targetDepth: 24,
  });
  assert.equal(goLog.length, 0);
  assert.equal(again.stagesCompleted, 0);
  assert.equal(again.completedDepth, 24);
  assert.equal(again.moves[2], deepened.moves[2], "nothing was rebuilt");

  // ...and a move whose "before" is deep but whose "after" is shallow only has its "after" searched.
  const deep = deepened.moves[2] as AnalyzedMove;
  const lopsided: AnalyzedMove[] = [...deepened.moves];
  lopsided[2] = { ...deep, evalAfter: (scanned[2] as AnalyzedMove).evalAfter }; // before: 24, after: 9
  goLog.length = 0;
  const fixed = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: lopsided,
    plyIndex: 2,
    client,
    targetDepth: 24,
  });
  assert.deepEqual(
    goLog.map((go) => [go.fen, go.depth]),
    [
      [AFTER_QH5, 20],
      [AFTER_QH5, 24],
    ],
    "only the shallow position is searched, once per stage"
  );
  assert.equal(fixed.completedDepth, 24);
});

test("a move whose 'after' is deep but whose 'before' is shallow climbs from the shallow one", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  const deepened = await deepSearchMove({ startFen: START, moveList: GAME, moves: scanned, plyIndex: 2, client, targetDepth: 24 });

  // Before: depth 9, after: depth 24 (and the neighbour that shares the 'before' position is as shallow as it was).
  const lopsided: AnalyzedMove[] = [...deepened.moves];
  lopsided[1] = scanned[1] as AnalyzedMove;
  lopsided[2] = { ...(deepened.moves[2] as AnalyzedMove), evalBefore: (scanned[2] as AnalyzedMove).evalBefore };

  goLog.length = 0;
  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: lopsided,
    plyIndex: 2,
    client,
    targetDepth: 28,
    onStage: (stage) => stages.push(stage),
  });
  // The stages start from the SHALLOWER of the two (9), so the 'before' position climbs through all of them,
  // while the 'after' position is re-used until it is the one that is too shallow (28).
  assert.deepEqual(
    goLog.map((go) => [go.fen, go.depth]),
    [
      [AFTER_E5, 20],
      [AFTER_E5, 24],
      [AFTER_E5, 28],
      [AFTER_QH5, 28],
    ]
  );
  assert.deepEqual(stages.map((stage) => stage.completedDepth), [20, 24, 28]);
  assert.equal(result.completedDepth, 28);
});

test("a shallower reading never replaces a deeper one, and a stage only counts as deep as its shallowest position", async () => {
  // The engine answers the position before the move at depth 12 whatever it is asked for (a search that ends early).
  const stubborn = queenSortieScript();
  stubborn[AFTER_E5] = {
    info: ["info depth 12 multipv 1 score cp 30 pv g1f3", "info depth 12 multipv 2 score cp 25 pv b1c3"],
    bestmove: "bestmove g1f3",
  };
  resetEngine(stubborn);
  const client = new StockfishClient();
  const scanned = await scan(client);

  // That position is already at depth 15 in the move (the 'after' one at 9).
  const start: AnalyzedMove[] = [...scanned];
  const first = scanned[2] as AnalyzedMove;
  start[2] = { ...first, evalBefore: { ...first.evalBefore, depth: 15 } };

  goLog.length = 0;
  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: start,
    plyIndex: 2,
    client,
    targetDepth: 24,
    onStage: (stage) => stages.push(stage),
  });

  const kept = result.moves[2] as AnalyzedMove;
  assert.equal(kept.evalBefore.depth, 15, "the depth-12 answer did not replace the depth-15 reading");
  assert.equal(kept.evalAfter.depth, 20);
  assert.equal(stages.length, 1);
  assert.equal(stages[0]?.completedDepth, 15, "the stage is only as deep as its shallowest position");
  // The second stage could not improve on that (the 'before' position stayed at 15), so it is not committed.
  assert.equal(result.stagesCompleted, 1);
  assert.equal(result.completedDepth, 15);
  assert.deepEqual(
    goLog.map((go) => [go.fen, go.depth]),
    [
      [AFTER_E5, 20],
      [AFTER_QH5, 20],
      [AFTER_E5, 24],
      [AFTER_QH5, 24],
    ]
  );
});

test("an engine that cannot get any deeper ends the search instead of repeating it for nothing", async () => {
  const shallowOnly = queenSortieScript();
  const answer = { info: ["info depth 5 multipv 1 score cp 30 pv g1f3", "info depth 5 multipv 2 score cp 25 pv b1c3"], bestmove: "bestmove g1f3" };
  shallowOnly[AFTER_E5] = answer;
  shallowOnly[AFTER_QH5] = { info: ["info depth 5 multipv 1 score cp -10 pv g8f6"], bestmove: "bestmove g8f6" };
  // The scan itself runs against the normal script...
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  // ...and the Deep Search against an engine that only ever gets to depth 5.
  resetEngine(shallowOnly);

  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 28,
    onStage: (stage) => stages.push(stage),
  });
  assert.equal(goLog.length, 2, "one attempt at the first stage, then it gives up");
  assert.equal(stages.length, 0);
  assert.equal(result.stagesCompleted, 0);
  assert.equal(result.completedDepth, 9);
  assert.equal(result.failed, false);
  assert.equal(result.cancelled, false);
  assert.equal(result.moves[2], scanned[2], "nothing was rebuilt");
});

test("Stop keeps the last COMPLETE stage and discards the half-finished one", async () => {
  // Stage 24's "after" search never finishes by itself; it is stopped.
  resetEngine(queenSortieScript(), (fen, depth) => fen === AFTER_QH5 && depth === 24);
  const client = new StockfishClient();
  const scanned = await scan(client);

  goLog.length = 0;
  let cancelled = false;
  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 28,
    onSearch: (step) => {
      if (step.depth === 24 && step.role === "after") {
        setTimeout(() => {
          cancelled = true;
          client.stop();
        }, 5);
      }
    },
    onStage: (stage) => stages.push(stage),
    isCancelled: () => cancelled,
  });

  assert.equal(result.cancelled, true);
  assert.equal(result.failed, false);
  assert.equal(result.stagesCompleted, 1);
  assert.equal(result.completedDepth, 20);
  assert.equal(stages.length, 1);
  // The "before" position WAS searched at 24 before the stop — but it must not have been committed on its own.
  assert.deepEqual(
    goLog.map((go) => go.depth),
    [20, 20, 24, 24]
  );
  const kept = result.moves[2] as AnalyzedMove;
  assert.equal(kept.evalBefore.depth, 20);
  assert.equal(kept.evalAfter.depth, 20, "not the 3-ply partial the stop produced");
  assert.equal(kept.classification, "mistake", "the verdict of the last complete stage stands");
});

test("a search that is already cancelled never touches the engine", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  goLog.length = 0;
  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 28,
    isCancelled: () => true,
  });
  assert.equal(goLog.length, 0);
  assert.equal(result.cancelled, true);
  assert.equal(result.stagesCompleted, 0);
  assert.equal(result.moves[2], scanned[2]);
});

test("an engine that returns nothing usable ends the search and keeps what was finished", async () => {
  const broken = queenSortieScript();
  broken[AFTER_QH5] = (depth) =>
    depth >= 24 ? { info: [], bestmove: "bestmove (none)" } : depth < 20 ? reply(-10, -15, "g8f6", "d7d6") : reply(120, 100, "g8f6", "d7d6");
  resetEngine(broken);
  const client = new StockfishClient();
  const scanned = await scan(client);

  const result = await deepSearchMove({
    startFen: START,
    moveList: GAME,
    moves: scanned,
    plyIndex: 2,
    client,
    targetDepth: 28,
  });
  assert.equal(result.failed, true);
  assert.equal(result.cancelled, false);
  assert.equal(result.stagesCompleted, 1);
  assert.equal(result.completedDepth, 20);
  assert.equal((result.moves[2] as AnalyzedMove).classification, "mistake");
  assert.equal((result.moves[2] as AnalyzedMove).evalAfter.depth, 20, "the empty answer replaced nothing");
});

test("a ply that is not in the result is a no-op", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  for (const plyIndex of [3, 7, -1]) {
    const result = await deepSearchMove({ startFen: START, moveList: GAME, moves: scanned, plyIndex, client, targetDepth: 28 });
    assert.equal(result.stagesCompleted, 0, `ply ${plyIndex}`);
    assert.deepEqual(result.moves, scanned);
  }
  assert.equal(goLog.length, 4, "only the four scan searches ever reached the engine");
});

// ---------------------------------------------------------------------------
// A checkmating move must stay a good move at every depth
// ---------------------------------------------------------------------------

const MATE_START = "7k/5Q2/6K1/8/8/8/8/8 w - - 0 1";
const MATE_AFTER = "7k/6Q1/6K1/8/8/8/8/8 b - - 1 1";
const MATE_GAME: MoveListEntry[] = [
  { moveNumber: 1, color: "w", san: "Qg7#", fen: MATE_AFTER, from: "f7", to: "g7" },
];

test("deep search of a mating move: the game-over position needs no search and the move is never flagged", async () => {
  resetEngine({
    [MATE_START]: {
      info: ["info depth {d} multipv 1 score mate 1 pv f7g7", "info depth {d} multipv 2 score cp 900 pv f7f8"],
      bestmove: "bestmove f7g7",
    },
    // Stockfish's answer for a checkmated position: depth 0, mate 0, no PV.
    [MATE_AFTER]: { info: ["info depth 0 score mate 0"], bestmove: "bestmove (none)" },
  });
  const client = new StockfishClient();
  const scanned = (
    await analyzeGame({ gameId: "mate", startFen: MATE_START, moveList: MATE_GAME, client, quickDepth: 9, deepDepth: 9 })
  ).moves;
  const initial = (scanned[0] as AnalyzedMove).classification;
  assert.notEqual(initial, "blunder");

  const stages: DeepSearchStage[] = [];
  const result = await deepSearchMove({
    startFen: MATE_START,
    moveList: MATE_GAME,
    moves: scanned,
    plyIndex: 0,
    client,
    targetDepth: 24,
    onStage: (stage) => stages.push(stage),
  });
  assert.deepEqual(stages.map((s) => s.depth), [20, 24]);
  for (const label of labels(stages, 0)) {
    assert.ok(!["blunder", "mistake", "inaccuracy", "miss"].includes(label), `a mating move was labelled ${label}`);
  }
  assert.equal(result.completedDepth, 24, "a finished game counts as searched to the depth asked for");
  assert.equal((result.moves[0] as AnalyzedMove).winPercentAfter, 100);
});

test("after a deep search the 'Deepen analysis' targeting no longer picks the move", async () => {
  resetEngine(queenSortieScript());
  const client = new StockfishClient();
  const scanned = await scan(client);
  const result = await deepSearchMove({ startFen: START, moveList: GAME, moves: scanned, plyIndex: 2, client, targetDepth: 24 });
  // The blunder is at depth 24 now: asking for 24 again skips it, asking for more does not.
  assert.deepEqual(selectDeepenTargets(result.moves, 24), []);
  assert.deepEqual(selectDeepenTargets(result.moves, 25), [2]);
});
