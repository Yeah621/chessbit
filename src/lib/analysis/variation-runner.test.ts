/**
 * Tests for the engine side of "what if" lines: searching a line's positions
 * (in order, stoppable without a stale result leaking out), reusing what the
 * game review already knows, the finished/partial bookkeeping in the store,
 * and judging the line's moves from finished searches only.
 *
 * Runs against the scripted fake Stockfish worker (src/lib/engine/fake-stockfish.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import { analysed, evaluation, line } from "@/lib/analysis/analyzed-move-fixture";
import { AFTER_E4, AFTER_E5, AFTER_QH5, GAME, START, reply } from "@/lib/analysis/queen-sortie-fixture";
import { analyzeVariation, WHATIF_DEPTH } from "@/lib/analysis/variation-analysis";
import { searchPositions, seedFromReview } from "@/lib/analysis/variation-runner";
import { MAX_CACHED_POSITIONS, useVariationEvalStore } from "@/lib/chess/variation-eval-store";
import { startVariation } from "@/lib/chess/variation";
import { fakeEngine, installFakeStockfish } from "@/lib/engine/fake-stockfish";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import type { EngineEvaluation, GameAnalysis } from "@/types/chess";

installFakeStockfish();

const evals = useVariationEvalStore;

async function waitFor(condition: () => boolean, what: string, timeoutMs = 2000) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) assert.fail(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

/** Engine answers (side to move's point of view): every position is a plain +30. */
const SCRIPT = {
  [START]: reply(30, 25, "e2e4", "d2d4"),
  [AFTER_E4]: reply(25, 20, "e7e5", "c7c5"),
  [AFTER_E5]: reply(30, 25, "g1f3", "b1c3"),
};

beforeEach(() => {
  evals.getState().reset();
  fakeEngine.reset(SCRIPT);
});

function sinkInto(log: string[]) {
  return {
    partial: (fen: string) => log.push(`partial ${fen}`),
    final: (fen: string, evaluation: EngineEvaluation) => {
      log.push(`final ${fen}`);
      evals.getState().putFinal(fen, evaluation);
    },
  };
}

test("positions are searched one after another, in the order given, each to the requested depth", async () => {
  const client = new StockfishClient();
  const log: string[] = [];
  await searchPositions({ client, fens: [AFTER_E4, START], depth: 9, isCancelled: () => false, sink: sinkInto(log) });

  assert.deepEqual(fakeEngine.goLog.map((go) => [go.fen, go.depth]), [
    [AFTER_E4, 9],
    [START, 9],
  ]);
  assert.deepEqual(log.filter((entry) => entry.startsWith("final")), [`final ${AFTER_E4}`, `final ${START}`]);
  // Snapshots of a position only ever come before its own finished result.
  assert.ok(log.indexOf(`partial ${AFTER_E4}`) < log.indexOf(`final ${AFTER_E4}`));
  assert.ok(evals.getState().final[START]);
  assert.equal(evals.getState().final[START]!.depth, 9);
  assert.equal(evals.getState().final[START]!.lines.length, 2);
  assert.equal(evals.getState().live[START], undefined, "a finished search leaves no snapshot behind");
});

test("stopping mid-search reports nothing further — not even the interrupted search's partial result", async () => {
  const client = new StockfishClient();
  // The second position's search is left running until stopped, like a long one.
  fakeEngine.reset(SCRIPT, (fen) => fen === AFTER_E4);
  let cancelled = false;
  const log: string[] = [];

  const run = searchPositions({
    client,
    fens: [START, AFTER_E4, AFTER_E5],
    depth: 12,
    isCancelled: () => cancelled,
    sink: sinkInto(log),
  });
  await waitFor(() => fakeEngine.goLog.length === 2, "the second search to start");

  cancelled = true;
  client.stop();
  await run;

  assert.deepEqual(log.filter((entry) => entry.startsWith("final")), [`final ${START}`]);
  assert.equal(log.filter((entry) => entry.includes(AFTER_E4)).length, 0, "no snapshot or result of the stopped search");
  assert.equal(evals.getState().final[AFTER_E4], undefined);
  assert.equal(fakeEngine.goLog.length, 2, "the third position is never started");
});

test("a run that was cancelled before it began does nothing", async () => {
  const client = new StockfishClient();
  await searchPositions({ client, fens: [START], isCancelled: () => true, sink: sinkInto([]) });
  assert.equal(fakeEngine.goLog.length, 0);
});

test("the default depth is the what-if depth", async () => {
  const client = new StockfishClient();
  await searchPositions({ client, fens: [START], isCancelled: () => false, sink: sinkInto([]) });
  assert.equal(fakeEngine.goLog[0]!.depth, WHATIF_DEPTH);
});

test("a finished search is never replaced by a later, shallower snapshot", () => {
  const { putFinal, putPartial } = evals.getState();
  putFinal("p", evaluation(line({ cp: 10 }), 16));
  putPartial("p", evaluation(line({ cp: 99 }), 4));
  assert.equal(evals.getState().final.p!.depth, 16);
  assert.equal(evals.getState().live.p, undefined);
});

test("the position cache is bounded, dropping the oldest first", () => {
  const { putFinal } = evals.getState();
  for (let i = 0; i < MAX_CACHED_POSITIONS + 25; i++) putFinal(`fen-${i}`, evaluation(line(), 16));
  const keys = Object.keys(evals.getState().final);
  assert.equal(keys.length, MAX_CACHED_POSITIONS);
  assert.equal(evals.getState().final["fen-0"], undefined);
  assert.ok(evals.getState().final[`fen-${MAX_CACHED_POSITIONS + 24}`]);
});

// ---- seeding from the game review -----------------------------------------------------------------

function review(depthOf: (index: number) => number): GameAnalysis {
  const moves = GAME.map((entry, index) => ({
    ...analysed(
      { moveNumber: entry.moveNumber, color: entry.color, san: entry.san, classification: "best" },
      line(),
      line()
    ),
    fen: entry.fen,
    evalBefore: { fen: "b", depth: depthOf(index), lines: [line({ cp: 11 })] },
    evalAfter: { fen: entry.fen, depth: depthOf(index), lines: [line({ cp: 22 })] },
  }));
  return { gameId: "g", startFen: START, moves, accuracy: { white: 100, black: 100 }, depth: 12 };
}

test("the review's readings are reused only when they are as deep as a what-if search", () => {
  const found = seedFromReview([START, AFTER_E4, AFTER_E5, "unrelated"], review((i) => (i === 1 ? WHATIF_DEPTH : 12)));
  assert.deepEqual(Object.keys(found), [AFTER_E5], "only the one ply searched deep enough, and only if wanted");

  const deep = seedFromReview([START, AFTER_E4, "unrelated"], review(() => WHATIF_DEPTH + 2));
  assert.deepEqual(Object.keys(deep).sort(), [AFTER_E4, START].sort(), "the start position comes from the first ply's 'before'");
  assert.equal(deep[START]!.lines[0]!.cp, 11);
  assert.equal(deep[AFTER_E4]!.lines[0]!.cp, 22);
});

test("seeding with no review, or with nothing wanted, finds nothing; seeded positions count as finished", () => {
  assert.deepEqual(seedFromReview([START], null), {});
  assert.deepEqual(seedFromReview([], review(() => 30)), {});

  evals.getState().seed(seedFromReview([START], review(() => 30)));
  assert.ok(evals.getState().final[START]);
  const before = evals.getState().final;
  evals.getState().seed(seedFromReview([START], review(() => 30)));
  assert.equal(evals.getState().final, before, "seeding what is already finished changes nothing");
});

// ---- judging the line ----------------------------------------------------------------------------

/** Evaluations are from White's point of view. */
const readingOf = (fen: string, cp: number, bestUci: string): EngineEvaluation => ({
  fen,
  depth: WHATIF_DEPTH,
  lines: [line({ cp, pv: [bestUci], bestMoveUci: bestUci }), line({ multipv: 2, cp: cp - 5, pv: ["b1c3"], bestMoveUci: "b1c3" })],
});

test("a move is judged only once BOTH of its positions have a finished search", () => {
  // The line: from the position after 1. e4 e5, White plays 2. Qh5 — far from the book (ply 40).
  const variation = startVariation(40, AFTER_E5, GAME[2]!);

  assert.deepEqual(analyzeVariation(variation, {}), [null]);
  assert.deepEqual(analyzeVariation(variation, { [AFTER_E5]: readingOf(AFTER_E5, 30, "g1f3") }), [null]);
  assert.deepEqual(analyzeVariation(variation, { [AFTER_QH5]: readingOf(AFTER_QH5, -400, "g8f6") }), [null]);
});

test("a finished pair of searches is judged exactly as the game review judges a move", () => {
  const variation = startVariation(40, AFTER_E5, GAME[2]!);
  const [move] = analyzeVariation(variation, {
    [AFTER_E5]: readingOf(AFTER_E5, 30, "g1f3"),
    [AFTER_QH5]: readingOf(AFTER_QH5, -400, "g8f6"), // White went from +0.3 to -4.0
  });

  assert.ok(move);
  assert.equal(move.san, "Qh5");
  assert.ok(ERROR_CLASSIFICATIONS.includes(move.classification), `a large loss reads as an error, got ${move.classification}`);
  assert.ok(move.winPercentLost > 20);
  assert.equal(move.isBestMove, false);

  const [good] = analyzeVariation(variation, {
    [AFTER_E5]: readingOf(AFTER_E5, 30, "d1h5"),
    [AFTER_QH5]: readingOf(AFTER_QH5, 28, "g8f6"),
  });
  assert.ok(good);
  assert.ok(good.winPercentLost < 2);
  assert.ok(!ERROR_CLASSIFICATIONS.includes(good.classification), `got ${good.classification}`);
});

test("a long line is judged move by move, each against the position before it", () => {
  // 2. Qh5 (a blunder) then Black replies — the reply is judged against the position AFTER Qh5.
  const reply1 = { ...GAME[1]!, color: "b" as const, san: "Nf6", fen: "after-nf6", from: "g8" as const, to: "f6" as const };
  let variation = startVariation(40, AFTER_E5, GAME[2]!);
  variation = { ...variation, moves: [...variation.moves, reply1], cursor: 1 };

  const judged = analyzeVariation(variation, {
    [AFTER_E5]: readingOf(AFTER_E5, 30, "g1f3"),
    [AFTER_QH5]: readingOf(AFTER_QH5, -400, "g8f6"),
  });
  assert.ok(judged[0], "the first move has both of its positions");
  assert.equal(judged[1], null, "the reply is waiting for the search of the position after it");
});
