/**
 * Tests for the per-phase grade (phase-grade.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { gradeOfPhase } from "./phase-grade";

test("a phase is graded on the same win%-lost scale as a single move", () => {
  assert.equal(gradeOfPhase(0), "best");
  assert.equal(gradeOfPhase(0.49), "best");
  assert.equal(gradeOfPhase(0.5), "excellent");
  assert.equal(gradeOfPhase(2), "excellent");
  assert.equal(gradeOfPhase(2.01), "good");
  assert.equal(gradeOfPhase(4.99), "good");
  assert.equal(gradeOfPhase(5), "inaccuracy"); // Lichess flags an inaccuracy from exactly 5 points
  assert.equal(gradeOfPhase(10), "mistake");
  assert.equal(gradeOfPhase(15), "blunder");
});

test("a negative average (rounding noise) never grades below Best", () => {
  assert.equal(gradeOfPhase(-0.3), "best");
});
