/**
 * Tests for the per-phase grade (phase-grade.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { gradeOfAccuracy } from "./phase-grade";

test("gradeOfAccuracy follows the design's cut-offs, inclusive at the lower edge", () => {
  assert.equal(gradeOfAccuracy(100), "best");
  assert.equal(gradeOfAccuracy(97), "best");
  assert.equal(gradeOfAccuracy(96.9), "excellent");
  assert.equal(gradeOfAccuracy(92), "excellent");
  assert.equal(gradeOfAccuracy(80), "good");
  assert.equal(gradeOfAccuracy(79.9), "inaccuracy");
  assert.equal(gradeOfAccuracy(55), "inaccuracy");
  assert.equal(gradeOfAccuracy(30), "mistake");
  assert.equal(gradeOfAccuracy(29.9), "blunder");
  assert.equal(gradeOfAccuracy(0), "blunder");
});
