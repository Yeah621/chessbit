"use client";

import { useId, useMemo, useRef, useState } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import {
  analysedExtent,
  graphLayout,
  phaseBands,
  positionAtX,
  smoothAreaPath,
  xAt,
  yAt,
  buildGraphPoints,
  type GraphPoint,
} from "@/lib/analysis/eval-graph-geometry";
import { divideGame, type GameDivision } from "@/lib/analysis/game-phases";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback } from "@/lib/chess/playback";
import { useElementWidth } from "@/lib/use-element-width";
import type { MoveClassification } from "@/types/chess";

/** The white area; the plate behind it is the dark `--g0`, so the line between them is the evaluation. */
const WHITE_FILL = "#f4f4f4";
const MARKER_COLOR = "#81b64c";

export const EVAL_GRAPH_HEIGHT = 112;

/** Labels worth a dot on the line: the moments the game turned on. */
const DOTTED = new Set<MoveClassification>(["brilliant", "great", "mistake", "blunder", "miss"]);

/** The plate fills the whole box; no padding. */
const PADDING = { x: 0, top: 0, bottom: 0 } as const;

export interface EvalGraphViewProps {
  /** One point per plotted position (see buildGraphPoints). */
  points: readonly GraphPoint[];
  /** The last position of the whole game, which sets the x scale (so the curve grows from the left during a scan). */
  lastPosition: number;
  /** The game's phase division, for the faint separators; null hides them. */
  division: GameDivision | null;
  /** The position shown on the board: 0 = start, i = after ply i. */
  currentPosition: number;
  width: number;
  height?: number;
  onSelectPosition?: (position: number) => void;
  /** Starts the pointer-hover readout at this position — for the static preview and tests. */
  initialHover?: number | null;
}

/**
 * The evaluation graph: White's winning chances over the game, drawn as a
 * smooth white area on a dark plate — whoever the line favors is the color
 * that fills that side. Dots mark brilliant / great moves and the errors; a
 * green marker follows the position on the board. Hovering (or pressing and
 * dragging, on a touch screen) shows a tooltip for the position under the
 * pointer, and dragging scrubs through the game.
 *
 * Presentational: everything is a prop, so it can be rendered on its own.
 * <EvalGraph> below wires it to the stores.
 */
export function EvalGraphView({
  points,
  lastPosition,
  division,
  currentPosition,
  width,
  height = EVAL_GRAPH_HEIGHT,
  onSelectPosition,
  initialHover = null,
}: EvalGraphViewProps) {
  const clipId = `eval-plate-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tipRef = useRef<HTMLDivElement | null>(null);
  const scrubbing = useRef(false);
  const [scrub, setScrub] = useState(false);
  const [hover, setHover] = useState<number | null>(initialHover);

  const layout = useMemo(() => graphLayout(width, height, PADDING), [width, height]);
  const area = useMemo(() => smoothAreaPath(layout, points, lastPosition), [layout, points, lastPosition]);
  const extent = useMemo(() => analysedExtent(layout, points, lastPosition), [layout, points, lastPosition]);
  const bands = useMemo(
    () => (division ? phaseBands(layout, division, lastPosition) : []),
    [layout, division, lastPosition]
  );

  const lastPlotted = points.length - 1;
  const clampedCurrent = Math.min(currentPosition, lastPlotted);
  const currentPoint = points[clampedCurrent];
  const described = points[Math.min(hover ?? currentPosition, lastPlotted)] ?? null;

  function positionOf(event: { clientX: number; currentTarget: Element }): number {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(positionAtX(layout, event.clientX - box.left, lastPosition), lastPlotted);
  }

  const markerX = xAt(layout, clampedCurrent, lastPosition);
  const markerY = currentPoint ? yAt(layout, currentPoint.whiteWinPercent) : layout.midY;
  const hoverX = hover !== null ? xAt(layout, Math.min(hover, lastPlotted), lastPosition) : null;

  // The tooltip hangs above the hovered position but never past either edge.
  const tipHalf = (tipRef.current?.offsetWidth ?? 110) / 2;
  const tipX = Math.max(tipHalf + 4, Math.min(width - tipHalf - 4, hoverX ?? markerX));
  const tipMove = described ? (described.position === 0 ? "Posisi awal" : described.moveText) : "";

  return (
    <div
      className={`chart-box${scrub ? " scrubbing" : ""}`}
      style={{ width, height }}
      role="slider"
      tabIndex={0}
      aria-label="Grafik evaluasi. Geser untuk pindah langkah"
      aria-valuemin={0}
      aria-valuemax={Math.max(0, lastPlotted)}
      aria-valuenow={clampedCurrent}
      aria-valuetext={
        currentPoint ? `${currentPoint.position === 0 ? "Posisi awal" : currentPoint.moveText}, ${currentPoint.evalText}` : undefined
      }
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        scrubbing.current = true;
        setScrub(true);
        const position = positionOf(event);
        setHover(position);
        onSelectPosition?.(position);
      }}
      onPointerMove={(event) => {
        const position = positionOf(event);
        setHover(position);
        if (scrubbing.current) onSelectPosition?.(position);
      }}
      onPointerUp={() => {
        scrubbing.current = false;
        setScrub(false);
      }}
      onPointerCancel={() => {
        scrubbing.current = false;
        setScrub(false);
        setHover(null);
      }}
      onPointerLeave={() => {
        if (!scrubbing.current) setHover(null);
      }}
    >
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block select-none" aria-hidden="true">
        <defs>
          <clipPath id={clipId}>
            <rect x={layout.left} y={layout.top} width={layout.right - layout.left} height={layout.bottom - layout.top} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <rect x={layout.left} y={layout.top} width={layout.right - layout.left} height={layout.bottom - layout.top} fill="var(--p3)" />
          {extent && (
            <rect
              x={extent.x1}
              y={layout.top}
              width={Math.max(0, extent.x2 - extent.x1)}
              height={layout.bottom - layout.top}
              fill="var(--g0)"
            />
          )}
          {area && <path d={area} fill={WHITE_FILL} />}
        </g>
        <line
          x1={layout.left}
          x2={layout.right}
          y1={layout.midY}
          y2={layout.midY}
          stroke="#999"
          strokeDasharray="2 3"
          opacity={0.6}
        />
        {bands.slice(1).map((band) => (
          <line
            key={band.phase}
            x1={band.x1}
            x2={band.x1}
            y1={layout.top}
            y2={layout.bottom}
            stroke="#999"
            strokeDasharray="2 3"
            opacity={0.5}
          />
        ))}
        {points.map(
          (point) =>
            point.classification &&
            DOTTED.has(point.classification) && (
              <circle
                key={point.position}
                className="graph-dot"
                style={{ animationDelay: `${(0.3 + (point.position / Math.max(lastPosition, 1)) * 0.6).toFixed(2)}s` }}
                cx={xAt(layout, point.position, lastPosition)}
                cy={yAt(layout, point.whiteWinPercent)}
                r={3.6}
                fill={CLASSIFICATION_STYLES[point.classification].color}
                stroke="#fff"
                strokeWidth={1.2}
              />
            )
        )}
        {hoverX !== null && (
          <line x1={hoverX} x2={hoverX} y1={layout.top} y2={layout.bottom} stroke="#8d96ab" strokeOpacity={0.9} strokeDasharray="2 2" pointerEvents="none" />
        )}
        <g className="graph-marker" style={{ transform: `translateX(${markerX}px)` }}>
          <line x1={0} x2={0} y1={layout.top} y2={layout.bottom} stroke={MARKER_COLOR} strokeWidth={1.6} />
        </g>
        <circle
          className="graph-marker"
          r={4}
          cx={0}
          cy={0}
          fill={MARKER_COLOR}
          stroke="#fff"
          strokeWidth={1.5}
          style={{ transform: `translate(${markerX}px, ${markerY}px)` }}
        />
      </svg>
      <div ref={tipRef} className="graph-tip" style={{ left: tipX }} aria-hidden="true">
        {described && (
          <>
            <b>{tipMove}</b>
            <span>{described.evalText}</span>
          </>
        )}
      </div>
    </div>
  );
}

export function EvalGraph() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const result = useAnalysisStore((s) => s.result);
  const [containerRef, width] = useElementWidth<HTMLDivElement>();

  // Plotted only for a result that belongs to THIS game; a stale result from
  // the previously loaded game is never drawn over a new one.
  const points = useMemo(() => {
    if (!isAnalysisCurrent(result, gameId, moveList) || !result) return [];
    return buildGraphPoints(result.moves);
  }, [result, gameId, moveList]);

  const division = useMemo(
    () => (moveList.length > 0 ? divideGame([startFen, ...moveList.map((entry) => entry.fen)]) : null),
    [startFen, moveList]
  );

  return (
    <div ref={containerRef} className="w-full">
      {points.length < 2 ? (
        <div className="flex h-28 w-full items-center justify-center rounded-xl border border-dashed border-[var(--bd)] text-center">
          <p className="px-4 text-[12px] text-[var(--mu)]">Grafik evaluasi muncul setelah analisis dimulai.</p>
        </div>
      ) : (
        width > 0 && (
          <EvalGraphView
            points={points}
            lastPosition={moveList.length}
            division={division}
            currentPosition={currentMoveIndex + 1}
            width={width}
            onSelectPosition={(position) => {
              stopPlayback();
              goToPly(position - 1);
            }}
          />
        )
      )}
    </div>
  );
}
