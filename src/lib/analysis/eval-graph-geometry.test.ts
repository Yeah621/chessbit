/**
 * Tests for the evaluation graph's geometry (eval-graph-geometry.ts): which
 * points are plotted, where they land, how the fill is built, where the phase
 * bands fall. Every expected coordinate below is worked out by hand from the
 * layout stated in LAYOUT.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  analysedExtent,
  areaPath,
  smoothAreaPath,
  buildGraphPoints,
  curvePath,
  graphLayout,
  phaseBands,
  positionAtX,
  xAt,
  yAt,
  type GraphPoint,
} from "@/lib/analysis/eval-graph-geometry";
import { analysed as analysedFacts, line } from "@/lib/analysis/analyzed-move-fixture";
import type { EngineLine } from "@/types/chess";

// 300 x 100 with 4px at the sides and 6px above and below:
// drawable box x 4..296 (292 wide), y 6..94 (88 high), middle line at y = 50.
const LAYOUT = graphLayout(300, 100, { x: 4, top: 6, bottom: 6 });

function near(actual: number, expected: number, message?: string, epsilon = 1e-9) {
  assert.ok(Math.abs(actual - expected) < epsilon, `${message ?? "value"}: ${actual} is not ${expected}`);
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

test("layout: the drawable box and the middle line", () => {
  assert.deepEqual(LAYOUT, { width: 300, height: 100, left: 4, right: 296, top: 6, bottom: 94, midY: 50 });
});

test("layout: a box smaller than its padding collapses instead of going negative", () => {
  const tiny = graphLayout(5, 10, { x: 4, top: 6, bottom: 6 });
  assert.ok(tiny.right >= tiny.left);
  assert.ok(tiny.bottom >= tiny.top);
});

test("x: positions spread evenly from the left edge to the right edge", () => {
  assert.equal(xAt(LAYOUT, 0, 10), 4);
  assert.equal(xAt(LAYOUT, 10, 10), 296);
  assert.equal(xAt(LAYOUT, 5, 10), 150);
  near(xAt(LAYOUT, 3, 10), 91.6);
  assert.equal(xAt(LAYOUT, -3, 10), 4, "before the start clamps to the left edge");
  assert.equal(xAt(LAYOUT, 99, 10), 296, "past the end clamps to the right edge");
  assert.equal(xAt(LAYOUT, 0, 0), 4, "a game with no moves has nothing to divide by");
});

test("y: win% 100 at the top edge, 0 at the bottom edge, 50 on the middle line", () => {
  assert.equal(yAt(LAYOUT, 100), 6);
  assert.equal(yAt(LAYOUT, 0), 94);
  assert.equal(yAt(LAYOUT, 50), 50);
  assert.equal(yAt(LAYOUT, 75), 28);
  assert.equal(yAt(LAYOUT, 25), 72);
  assert.equal(yAt(LAYOUT, 130), 6, "above 100 stays on the chart");
  assert.equal(yAt(LAYOUT, -5), 94, "below 0 stays on the chart");
});

test("hover: the nearest position to an x coordinate", () => {
  assert.equal(positionAtX(LAYOUT, 4, 10), 0);
  assert.equal(positionAtX(LAYOUT, 296, 10), 10);
  assert.equal(positionAtX(LAYOUT, 150, 10), 5);
  assert.equal(positionAtX(LAYOUT, 100, 10), 3, "(100-4)/292*10 = 3.29 rounds down");
  assert.equal(positionAtX(LAYOUT, 110, 10), 4, "(110-4)/292*10 = 3.63 rounds up");
  assert.equal(positionAtX(LAYOUT, -50, 10), 0);
  assert.equal(positionAtX(LAYOUT, 999, 10), 10);
  assert.equal(positionAtX(LAYOUT, 150, 0), 0);
});

test("hover is the inverse of x for every position", () => {
  for (const last of [1, 2, 17, 80]) {
    for (let position = 0; position <= last; position++) {
      assert.equal(positionAtX(LAYOUT, xAt(LAYOUT, position, last), last), position, `position ${position} of ${last}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Curve and fill
// ---------------------------------------------------------------------------

const point = (position: number, whiteWinPercent: number): GraphPoint => ({
  position,
  whiteWinPercent,
  evalText: "",
  moveText: "",
});

test("curve: one straight segment between neighbouring points", () => {
  const points = [point(0, 50), point(1, 75), point(2, 25)];
  assert.equal(curvePath(LAYOUT, points, 2), "M4,50 L150,28 L296,72");
});

test("curve: coordinates are rounded to two decimals", () => {
  // x = 4 + 3/10 * 292 = 91.6; y = 6 + (1 - 0.333) * 88 = 64.696
  assert.equal(curvePath(LAYOUT, [point(3, 33.3)], 10), "M91.6,64.7");
});

test("curve: a game still being reviewed only reaches as far as it has got", () => {
  // Positions 0..2 of a 10-position game: the curve stops a fifth of the way across.
  assert.equal(curvePath(LAYOUT, [point(0, 50), point(1, 50), point(2, 50)], 10), "M4,50 L33.2,50 L62.4,50");
});

test("fill: one closed polygon from the curve down to the bottom edge (White's share)", () => {
  const points = [point(0, 50), point(1, 75), point(2, 25)];
  assert.equal(areaPath(LAYOUT, points, 2), "M4,94 L4,50 L150,28 L296,72 L296,94 Z");
});

test("fill: a win% of 100 fills the whole height, 0 nothing", () => {
  assert.equal(areaPath(LAYOUT, [point(0, 100), point(1, 0)], 1), "M4,94 L4,6 L296,94 L296,94 Z");
});

test("fill: nothing to draw without points", () => {
  assert.equal(areaPath(LAYOUT, [], 10), "");
  assert.equal(curvePath(LAYOUT, [], 10), "");
});

test("extent: the dark plate covers only where there are points", () => {
  const extent = analysedExtent(LAYOUT, [point(0, 50), point(1, 50), point(2, 50)], 10);
  assert.ok(extent);
  assert.equal(extent.x1, 4);
  near(extent.x2, 62.4);
  assert.equal(analysedExtent(LAYOUT, [], 10), null);
});

// ---------------------------------------------------------------------------
// Phase bands
// ---------------------------------------------------------------------------

test("phases: three bands, each ending where the next begins", () => {
  const bands = phaseBands(LAYOUT, { middle: 4, end: 8, positions: 11 }, 10);
  assert.deepEqual(
    bands.map((b) => [b.phase, b.startPosition, b.endPosition]),
    [
      ["opening", 0, 4],
      ["middlegame", 4, 8],
      ["endgame", 8, 10],
    ]
  );
  near(bands[0]?.x1 ?? NaN, 4);
  near(bands[0]?.x2 ?? NaN, 120.8);
  near(bands[1]?.x1 ?? NaN, 120.8);
  near(bands[1]?.x2 ?? NaN, 237.6);
  near(bands[2]?.x2 ?? NaN, 296);
  near(bands[0]?.labelX ?? NaN, 62.4);
  near(bands[1]?.labelX ?? NaN, 179.2);
  near(bands[2]?.labelX ?? NaN, 266.8);
});

test("phases: a game that goes straight from the opening to an endgame has two bands", () => {
  const bands = phaseBands(LAYOUT, { middle: null, end: 6, positions: 11 }, 10);
  assert.deepEqual(
    bands.map((b) => [b.phase, b.startPosition, b.endPosition]),
    [
      ["opening", 0, 6],
      ["endgame", 6, 10],
    ]
  );
});

test("phases: no markers at all is one opening band across the whole game", () => {
  const bands = phaseBands(LAYOUT, { middle: null, end: null, positions: 11 }, 10);
  assert.deepEqual(
    bands.map((b) => [b.phase, b.startPosition, b.endPosition]),
    [["opening", 0, 10]]
  );
});

test("phases: a middlegame that starts at the very first position leaves no opening band", () => {
  const bands = phaseBands(LAYOUT, { middle: 0, end: null, positions: 11 }, 10);
  assert.deepEqual(
    bands.map((b) => [b.phase, b.startPosition, b.endPosition]),
    [["middlegame", 0, 10]]
  );
});

test("phases: a marker beyond the end of the game is clamped, not drawn off the chart", () => {
  const bands = phaseBands(LAYOUT, { middle: 15, end: null, positions: 11 }, 10);
  assert.deepEqual(
    bands.map((b) => [b.phase, b.startPosition, b.endPosition]),
    [["opening", 0, 10]]
  );
});

test("phases: no moves, no bands", () => {
  assert.deepEqual(phaseBands(LAYOUT, { middle: null, end: null, positions: 1 }, 0), []);
});

// ---------------------------------------------------------------------------
// The plotted points
// ---------------------------------------------------------------------------

test("points: the start comes from the first move's 'before', then one point per move", () => {
  const moves = [
    analysedFacts({ moveNumber: 1, color: "w", san: "e4", classification: "best" }, line({ cp: 30 }), line({ cp: 25 })),
    analysedFacts({ moveNumber: 1, color: "b", san: "e5", classification: "excellent" }, line({ cp: 25 }), line({ cp: -300 })),
  ];
  const points = buildGraphPoints(moves);
  assert.deepEqual(
    points.map((p) => [p.position, p.moveText, p.evalText, p.classification]),
    [
      [0, "Start", "+0.30", undefined],
      [1, "1. e4", "+0.25", "best"],
      [2, "1... e5", "-3.00", "excellent"],
    ]
  );
  // White's win%: 52.76 for +0.30, 50+50*(2/(1+exp(0.00368208*300))-1) = 24.9 for -3.00.
  near(points[0]?.whiteWinPercent ?? NaN, 52.76, "start", 0.01);
  near(points[2]?.whiteWinPercent ?? NaN, 24.9, "after 1...e5", 0.1);
});

test("points: a forced mate and a checkmate reach the edge of the graph; a stalemate sits on the middle line", () => {
  const move = (after: EngineLine) => analysedFacts({ moveNumber: 1, color: "w", san: "x", classification: "best" }, line(), after);
  const mateIn3 = buildGraphPoints([move(line({ cp: null, mate: 3 }))])[1];
  assert.equal(mateIn3?.whiteWinPercent, 100);
  assert.equal(mateIn3?.evalText, "M3");

  const matedIn2 = buildGraphPoints([move(line({ cp: null, mate: -2 }))])[1];
  assert.equal(matedIn2?.whiteWinPercent, 0);
  assert.equal(matedIn2?.evalText, "-M2");

  const whiteWon = buildGraphPoints([move(line({ cp: null, mate: 0, pv: [], bestMoveUci: null, terminal: { kind: "checkmate", winner: "w" } }))])[1];
  assert.equal(whiteWon?.whiteWinPercent, 100);
  assert.equal(whiteWon?.evalText, "1-0");

  const blackWon = buildGraphPoints([move(line({ cp: null, mate: 0, pv: [], bestMoveUci: null, terminal: { kind: "checkmate", winner: "b" } }))])[1];
  assert.equal(blackWon?.whiteWinPercent, 0);
  assert.equal(blackWon?.evalText, "0-1");

  const draw = buildGraphPoints([move(line({ cp: 0, pv: [], bestMoveUci: null, terminal: { kind: "stalemate" } }))])[1];
  assert.equal(draw?.whiteWinPercent, 50);
  assert.equal(draw?.evalText, "½-½");
});

test("points: a review in progress plots what it has, and stops at the first move without an evaluation", () => {
  const done = analysedFacts({ moveNumber: 1, color: "w", san: "e4", classification: "best" }, line({ cp: 30 }), line({ cp: 25 }));
  const blank = analysedFacts({ moveNumber: 1, color: "b", san: "e5", classification: "best" }, line(), null);
  const later = analysedFacts({ moveNumber: 2, color: "w", san: "Nf3", classification: "best" }, line(), line());
  assert.deepEqual(buildGraphPoints([done, blank, later]).map((p) => p.position), [0, 1]);
  assert.deepEqual(buildGraphPoints([done, undefined, later]).map((p) => p.position), [0, 1]);
});

test("points: nothing analysed, nothing plotted", () => {
  assert.deepEqual(buildGraphPoints([]), []);
  assert.deepEqual(buildGraphPoints([undefined]), []);
  const noStart = analysedFacts({ moveNumber: 1, color: "w", san: "e4", classification: "best" }, null, line());
  assert.deepEqual(buildGraphPoints([noStart]), [], "without the starting evaluation there is no first point to anchor the curve");
});

test("smoothAreaPath starts and ends on the baseline, passes through every point, and is empty with none", () => {
  const layout = graphLayout(100, 100, { x: 0, top: 0, bottom: 0 });
  const points = [
    { position: 0, whiteWinPercent: 50, evalText: "0.00", moveText: "Start" },
    { position: 1, whiteWinPercent: 75, evalText: "+1.00", moveText: "1. e4" },
    { position: 2, whiteWinPercent: 25, evalText: "-1.00", moveText: "1... e5" },
  ];
  const path = smoothAreaPath(layout, points, 2);
  assert.ok(path.startsWith("M0,100 L0,50 C"), path);
  assert.ok(path.endsWith("L100,100 Z"), path);
  // Two segments between three points, each ending exactly on a plotted point.
  assert.equal(path.split("C").length - 1, 2);
  assert.ok(path.includes(" 50,25 "), path);
  assert.ok(path.includes(" 100,75 L"), path);
  assert.equal(smoothAreaPath(layout, [], 2), "");
});
