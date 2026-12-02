/**
 * Geometry of the evaluation graph: which points it plots and where they go.
 * Pure functions with no React or DOM, so every coordinate can be checked in a test.
 *
 * The vertical axis is WIN PROBABILITY, not centipawns (as on Lichess's graph):
 * a +3 and a +8 advantage are both "winning", and a linear pawn axis squashes
 * everything that matters in a balanced game into a flat line. White's win% 100
 * is the top edge of the plot, 0 the bottom edge, 50 the middle line — so the
 * light area under the curve is White's share, as in the eval bar.
 *
 * Position indexes count the way the rest of the app does: 0 is the starting
 * position and `i` the position after ply `i`. The horizontal scale is fixed to
 * the WHOLE game (the last position), so while a review is still running the
 * curve grows from the left instead of the whole picture rescaling every move.
 */

import type { AnalyzedMove, EngineLine, MoveClassification } from "@/types/chess";
import { formatLineEval } from "@/lib/engine/format-eval";
import { topLine } from "./engine-lines";
import type { GameDivision, GamePhase } from "./game-phases";
import { lineDisplayWinPercent } from "./win-percent";

export interface GraphPoint {
  /** 0 = the starting position, i = the position after ply i. */
  position: number;
  /** White's win probability, 0-100. A forced mate or a checkmate reaches the edge. */
  whiteWinPercent: number;
  /** What the engine says here, for display: "+0.34", "-1.20", "M3", "1-0". */
  evalText: string;
  /** "Start", or the move that led here: "12. Nf3" / "12... Nf6". */
  moveText: string;
  /** The label of the move that led here (absent for the starting position). */
  classification?: MoveClassification;
}

function pointFromLine(line: EngineLine): { whiteWinPercent: number; evalText: string } {
  return { whiteWinPercent: lineDisplayWinPercent(line), evalText: formatLineEval(line) };
}

/**
 * The plotted points for the analysed moves: the starting position (read from
 * the first move's "before" evaluation), then the position after each move.
 * Stops at the first move that has no evaluation, so a review in progress plots
 * what it has so far. Empty when nothing is analysed yet.
 */
export function buildGraphPoints(moves: ReadonlyArray<AnalyzedMove | undefined>): GraphPoint[] {
  const first = moves[0];
  const startLine = first ? topLine(first.evalBefore) : null;
  if (!first || !startLine) return [];

  const points: GraphPoint[] = [{ position: 0, moveText: "Start", ...pointFromLine(startLine) }];
  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const line = move ? topLine(move.evalAfter) : null;
    if (!move || !line) break;
    points.push({
      position: i + 1,
      moveText: `${move.moveNumber}${move.color === "w" ? "." : "..."} ${move.san}`,
      classification: move.classification,
      ...pointFromLine(line),
    });
  }
  return points;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export interface GraphLayout {
  width: number;
  height: number;
  /** The drawable box inside the padding. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Y of the 50% line. */
  midY: number;
}

export interface GraphPadding {
  x: number;
  top: number;
  bottom: number;
}

/** Room above the plot for the phase names, and a little at the sides and below for the dots that sit on its edges. */
export const DEFAULT_GRAPH_PADDING: GraphPadding = { x: 6, top: 16, bottom: 6 };

export function graphLayout(width: number, height: number, padding: GraphPadding = DEFAULT_GRAPH_PADDING): GraphLayout {
  const left = padding.x;
  const right = Math.max(left, width - padding.x);
  const top = padding.top;
  const bottom = Math.max(top, height - padding.bottom);
  return { width, height, left, right, top, bottom, midY: (top + bottom) / 2 };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Rounds to two decimals so path strings are stable and short. */
function fmt(value: number): string {
  return String(Math.round(value * 100) / 100);
}

/** X of a position. `lastPosition` is the game's final position (the right edge). */
export function xAt(layout: GraphLayout, position: number, lastPosition: number): number {
  if (lastPosition <= 0) return layout.left;
  return layout.left + (clamp(position, 0, lastPosition) / lastPosition) * (layout.right - layout.left);
}

/** Y of a White win%: 100 at the top edge, 0 at the bottom edge, 50 on the middle line. */
export function yAt(layout: GraphLayout, whiteWinPercent: number): number {
  return layout.top + (1 - clamp(whiteWinPercent, 0, 100) / 100) * (layout.bottom - layout.top);
}

/** The position nearest to an x coordinate (for hover and click), clamped to 0..lastPosition. */
export function positionAtX(layout: GraphLayout, x: number, lastPosition: number): number {
  if (lastPosition <= 0 || layout.right <= layout.left) return 0;
  const fraction = (x - layout.left) / (layout.right - layout.left);
  return clamp(Math.round(fraction * lastPosition), 0, lastPosition);
}

/** `M x,y L x,y ...` through the points (straight segments, like Lichess's graph). */
export function curvePath(layout: GraphLayout, points: readonly GraphPoint[], lastPosition: number): string {
  return points
    .map((p, i) => `${i === 0 ? "M" : "L"}${fmt(xAt(layout, p.position, lastPosition))},${fmt(yAt(layout, p.whiteWinPercent))}`)
    .join(" ");
}

/**
 * The part of the plot BELOW the curve, as one closed polygon: White's share of
 * the win probability at every point, exactly what the eval bar shows (light
 * for White, dark for Black), laid on its side. Painted light over a dark plate,
 * it needs no second shape for Black and no crossing-point maths.
 */
export function areaPath(layout: GraphLayout, points: readonly GraphPoint[], lastPosition: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  const bottom = fmt(layout.bottom);
  const body = points.map((p) => `L${fmt(xAt(layout, p.position, lastPosition))},${fmt(yAt(layout, p.whiteWinPercent))}`).join(" ");
  return `M${fmt(xAt(layout, first.position, lastPosition))},${bottom} ${body} L${fmt(xAt(layout, last.position, lastPosition))},${bottom} Z`;
}

/** The horizontal extent the plotted points cover (the dark plate is only drawn behind this); null without points. */
/**
 * The same filled region as areaPath(), but with the line through the points
 * drawn as a smooth curve (Catmull-Rom, converted to cubic Béziers) instead of
 * straight segments between them. The curve passes through every point, so
 * where a point is plotted never changes; it can overshoot between points, so
 * draw it inside the plate's clip.
 */
export function smoothAreaPath(layout: GraphLayout, points: readonly GraphPoint[], lastPosition: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return "";
  const xy = points.map((p) => [xAt(layout, p.position, lastPosition), yAt(layout, p.whiteWinPercent)] as const);
  let curve = "";
  for (let i = 0; i < xy.length - 1; i++) {
    const a = xy[Math.max(0, i - 1)]!;
    const b = xy[i]!;
    const c = xy[i + 1]!;
    const d = xy[Math.min(xy.length - 1, i + 2)]!;
    curve += ` C${fmt(b[0] + (c[0] - a[0]) / 6)},${fmt(b[1] + (c[1] - a[1]) / 6)} ${fmt(c[0] - (d[0] - b[0]) / 6)},${fmt(c[1] - (d[1] - b[1]) / 6)} ${fmt(c[0])},${fmt(c[1])}`;
  }
  const bottom = fmt(layout.bottom);
  return `M${fmt(xy[0]![0])},${bottom} L${fmt(xy[0]![0])},${fmt(xy[0]![1])}${curve} L${fmt(xy[xy.length - 1]![0])},${bottom} Z`;
}

export function analysedExtent(
  layout: GraphLayout,
  points: readonly GraphPoint[],
  lastPosition: number
): { x1: number; x2: number } | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  return { x1: xAt(layout, first.position, lastPosition), x2: xAt(layout, last.position, lastPosition) };
}

// ---------------------------------------------------------------------------
// Game phases
// ---------------------------------------------------------------------------

export interface PhaseBand {
  phase: GamePhase;
  /** First position of the phase and the position where the next one starts (or the game ends). */
  startPosition: number;
  endPosition: number;
  x1: number;
  x2: number;
  /** Where to centre the phase's name. */
  labelX: number;
}

/** The phases of the game as horizontal bands (only those with some width). */
export function phaseBands(layout: GraphLayout, division: GameDivision, lastPosition: number): PhaseBand[] {
  if (lastPosition <= 0) return [];
  const starts: Array<[GamePhase, number]> = [["opening", 0]];
  if (division.middle !== null) starts.push(["middlegame", division.middle]);
  if (division.end !== null) starts.push(["endgame", division.end]);

  const bands: PhaseBand[] = [];
  starts.forEach(([phase, start], i) => {
    const next = starts[i + 1];
    const startPosition = clamp(start, 0, lastPosition);
    const endPosition = next ? clamp(next[1], 0, lastPosition) : lastPosition;
    if (endPosition <= startPosition) return;
    const x1 = xAt(layout, startPosition, lastPosition);
    const x2 = xAt(layout, endPosition, lastPosition);
    bands.push({ phase, startPosition, endPosition, x1, x2, labelX: (x1 + x2) / 2 });
  });
  return bands;
}
