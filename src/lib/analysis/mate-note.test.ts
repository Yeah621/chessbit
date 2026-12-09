/**
 * mateNote: the one-line reason shown when a verdict comes from Lichess's
 * forced-mate rule (see lichess-judgement.ts) instead of from a big win% drop.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { analysed, line } from "@/lib/analysis/analyzed-move-fixture";
import { mateEvent } from "@/lib/analysis/lichess-judgement";
import { mateNote } from "@/lib/analysis/mate-note";
import type { AnalyzedMove, EngineLine, MoveClassification } from "@/types/chess";

/** A move by `color` with the engine's White-POV reading before and after, and a chosen win% change. */
function move(
  color: "w" | "b",
  classification: MoveClassification,
  before: EngineLine,
  after: EngineLine,
  winBefore: number,
  winAfter: number,
  isBestMove = false
): AnalyzedMove {
  const base = analysed({ moveNumber: 15, color, san: "Nxd7", classification, bestMoveSan: isBestMove ? null : "Kd8" }, before, after);
  return { ...base, winPercentBefore: winBefore, winPercentAfter: winAfter, isBestMove };
}

test("mateEvent: a created mate, a lost mate, and the cases that are neither", () => {
  assert.deepEqual(mateEvent({ cp: -800, mate: null }, { cp: null, mate: -3 }), { kind: "created", mateIn: 3 });
  assert.deepEqual(mateEvent({ cp: null, mate: 4 }, { cp: 900, mate: null }), { kind: "lost", mateIn: 4 });
  assert.deepEqual(mateEvent({ cp: null, mate: 4 }, { cp: null, mate: -2 }), { kind: "lost", mateIn: 4 });
  // a longer mate for the mover, or being mated either way, is not an event
  assert.equal(mateEvent({ cp: null, mate: 2 }, { cp: null, mate: 5 }), null);
  assert.equal(mateEvent({ cp: null, mate: -3 }, { cp: null, mate: -2 }), null);
  assert.equal(mateEvent({ cp: 50, mate: null }, { cp: -30, mate: null }), null);
});

test("a move that allows mate in a lost position says so, and admits the win% barely moved", () => {
  // Black to move was already -11 pawns (White +1150); after the move White mates in 2.
  const m = move("b", "inaccuracy", line({ cp: 1150 }), line({ cp: null, mate: 2 }), 2.4, 2.5);
  const note = mateNote(m);
  assert.ok(note);
  assert.match(note, /membuka jalan skakmat paksa untuk lawan \(mat dalam 2\)/);
  assert.match(note, /kurang dari 1%/);
});

test("a throw-away of a mate names the mate and, when the win% fell a lot, drops the caveat", () => {
  // White had mate in 3; now only +4 pawns.
  const m = move("w", "mistake", line({ cp: null, mate: 3 }), line({ cp: 400 }), 97.5, 80);
  const note = mateNote(m);
  assert.equal(note, "Langkah ini melewatkan skakmat paksa (mat dalam 3).");
});

test("no note for unflagged moves, the engine's own first choice, or when no mate is involved", () => {
  const mateAgainst = line({ cp: null, mate: 2 });
  assert.equal(mateNote(move("b", "good", line({ cp: 1150 }), mateAgainst, 2, 2)), null);
  assert.equal(mateNote(move("b", "blunder", line({ cp: 1150 }), mateAgainst, 2, 2, true)), null);
  assert.equal(mateNote(move("w", "blunder", line({ cp: 100 }), line({ cp: -300 }), 59, 28)), null);
});

test("a move missing either evaluation yields no note instead of throwing", () => {
  const m = analysed({ moveNumber: 1, color: "w", san: "e4", classification: "mistake", bestMoveSan: "d4" }, null, line({ cp: 0 }));
  assert.equal(mateNote({ ...m, winPercentBefore: 60, winPercentAfter: 40 }), null);
});
