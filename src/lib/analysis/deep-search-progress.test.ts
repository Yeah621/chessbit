/**
 * Tests for the Deep Search progress bars (deep-search-progress.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { deepSearchStageFills, type DeepSearchProgressInput } from "@/lib/analysis/deep-search-progress";

const running = (over: Partial<DeepSearchProgressInput> = {}): DeepSearchProgressInput => ({
  status: "running",
  stageIndex: 2,
  stageCount: 3,
  stageDepth: 24,
  completedDepth: 20,
  live: { role: "before", depth: 12 },
  ...over,
});

test("progress: finished stages are full, the one in flight is part-way, the rest are empty", () => {
  // Stage 2 of 3, the first of its two searches at depth 12 of 24: half of half.
  assert.deepEqual(deepSearchStageFills(running()), [1, 0.25, 0]);
});

test("progress: the second search of a stage starts from half", () => {
  assert.deepEqual(deepSearchStageFills(running({ live: { role: "after", depth: 0 } })), [1, 0.5, 0]);
  assert.deepEqual(deepSearchStageFills(running({ live: { role: "after", depth: 18 } })), [1, 0.875, 0]);
});

test("progress: a search that reports a depth beyond the stage's cannot overfill the bar", () => {
  assert.deepEqual(deepSearchStageFills(running({ live: { role: "before", depth: 99 } })), [1, 0.5, 0]);
  assert.deepEqual(deepSearchStageFills(running({ live: { role: "after", depth: 99 } })), [1, 1, 0]);
});

test("progress: before the first search starts everything is empty", () => {
  assert.deepEqual(deepSearchStageFills(running({ stageIndex: 0, stageDepth: 0, completedDepth: 18, live: null })), [0, 0, 0]);
});

test("progress: between two searches, with nothing reported yet, the stage in flight is empty", () => {
  assert.deepEqual(deepSearchStageFills(running({ live: null })), [1, 0, 0]);
});

test("progress: a finished search shows every stage full", () => {
  assert.deepEqual(deepSearchStageFills(running({ status: "done", stageIndex: 3, stageDepth: 28, completedDepth: 28, live: null })), [1, 1, 1]);
});

test("progress: a finished search shows every stage full even if it ended before the last planned stage", () => {
  assert.deepEqual(deepSearchStageFills(running({ status: "done", stageIndex: 1, stageDepth: 20, completedDepth: 20, live: null })), [1, 1, 1]);
});

test("progress: only a running search shows live progress", () => {
  const live = { role: "after" as const, depth: 12 };
  assert.deepEqual(deepSearchStageFills(running({ status: "running", live })), [1, 0.75, 0]);
  assert.deepEqual(deepSearchStageFills(running({ status: "stopped", live })), [1, 0, 0]);
  assert.deepEqual(deepSearchStageFills(running({ status: "error", live })), [1, 0, 0]);
});

test("progress: a stop discards the stage in flight but keeps the ones before it", () => {
  assert.deepEqual(deepSearchStageFills(running({ status: "stopped", live: null })), [1, 0, 0]);
});

test("progress: a stop right after a stage finished keeps that stage", () => {
  // The next stage had not started, so the last one started is the one that finished (completedDepth reached its depth).
  assert.deepEqual(deepSearchStageFills(running({ status: "stopped", stageIndex: 2, stageDepth: 24, completedDepth: 24, live: null })), [1, 1, 0]);
});

test("progress: an error shows what was completed", () => {
  assert.deepEqual(deepSearchStageFills(running({ status: "error", live: null })), [1, 0, 0]);
});

test("progress: no stages, no bars; nonsense depths do not produce NaN", () => {
  assert.deepEqual(deepSearchStageFills(running({ stageCount: 0 })), []);
  assert.deepEqual(deepSearchStageFills(running({ stageDepth: 0, live: { role: "before", depth: 5 } })), [1, 0, 0]);
  assert.deepEqual(deepSearchStageFills(running({ live: { role: "before", depth: Number.NaN } })), [1, 0, 0]);
});
