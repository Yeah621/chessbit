"use client";

import { useId, useMemo, useState } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import {
  analysedExtent,
  areaPath,
  buildGraphPoints,
  curvePath,
  graphLayout,
  phaseBands,
  positionAtX,
  xAt,
  yAt,
  type GraphPoint,
} from "@/lib/analysis/eval-graph-geometry";
import { PHASE_LABEL, divideGame, type GameDivision } from "@/lib/analysis/game-phases";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { useElementWidth } from "@/lib/use-element-width";
import type { MoveClassification } from "@/types/chess";

/** The same two colours as the eval bar, so the graph reads as the bar laid on its side. */
const WHITE_FILL = "#f1ede2";
const BLACK_FILL = "#26241f";

export const EVAL_GRAPH_HEIGHT = 112;

/** Only the labels that explain a swing get a dot — every move would be noise (same set as "Key moments"). */
const DOTTED = new Set<MoveClassification>(["brilliant", "great", "mistake", "blunder", "miss"]);

/** A phase name is only written when its band is wide enough to hold it. */
const MIN_BAND_WIDTH_FOR_LABEL = 64;

export interface EvalGraphViewProps {
  points: readonly GraphPoint[];
  /** The game's last position (= its number of plies): the right edge of the plot. */
  lastPosition: number;
  /** Where the opening / middlegame / endgame begin; null draws no phase markers. */
  division: GameDivision | null;
  /** The position on the board right now (0 = the start). */
  currentPosition: number;
  /** Pixel width of the graph (measured by the caller). */
  width: number;
  height?: number;
  /** A click or tap on the graph, as a position index. */
  onSelectPosition?: (position: number) => void;
  /** Start with this position hovered (for static previews and tests). */
  initialHover?: number | null;
}

/**
 * The evaluation graph: White's win probability over the game, drawn as the
 * eval bar laid on its side — light under the curve is White's share, the dark
 * above it Black's. Phase names along the top, a dot on every brilliant, great,
 * mistake, miss and blunder, the position on the board marked, and the point
 * under the pointer described in the header (move, engine score, label) —
 * including "M3" for a mate, which a numeric axis could not say.
 *
 * Presentational: everything arrives as props, so it can be previewed and
 * tested without the stores (EvalGraph below connects it).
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
  const [hover, setHover] = useState<number | null>(initialHover);
  const layout = useMemo(() => graphLayout(width, height), [width, height]);

  const curve = useMemo(() => curvePath(layout, points, lastPosition), [layout, points, lastPosition]);
  const area = useMemo(() => areaPath(layout, points, lastPosition), [layout, points, lastPosition]);
  const extent = useMemo(() => analysedExtent(layout, points, lastPosition), [layout, points, lastPosition]);
  const bands = useMemo(() => (division ? phaseBands(layout, division, lastPosition) : []), [layout, division, lastPosition]);

  const lastPlotted = points.length - 1;
  const described = points[Math.min(hover ?? currentPosition, lastPlotted)] ?? null;
  const describedStyle = described?.classification ? CLASSIFICATION_STYLES[described.classification] : null;
  const plateWidth = layout.right - layout.left;
  const plateHeight = layout.bottom - layout.top;

  function positionOf(event: { clientX: number; currentTarget: Element }): number {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(positionAtX(layout, event.clientX - box.left, lastPosition), lastPlotted);
  }

  const markerX = xAt(layout, currentPosition, lastPosition);
  const currentPoint = points[currentPosition];
  const hoverPoint = hover !== null ? points[hover] : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-h-[18px] items-baseline justify-between gap-3 px-0.5">
        <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--ink-faint)]">Evaluation</h3>
        {described && (
          <p className="flex min-w-0 items-baseline gap-2 text-xs text-[var(--ink-muted)]">
            <span className="truncate font-mono">{described.moveText}</span>
            <span className="font-mono font-semibold tabular-nums text-[var(--ink)]">{described.evalText}</span>
            {describedStyle && (
              <span className="hidden shrink-0 sm:inline" style={{ color: describedStyle.color }}>
                {describedStyle.label}
              </span>
            )}
          </p>
        )}
      </div>

      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`Evaluation graph: White's winning chances over ${Math.max(0, lastPlotted)} analysed moves. Click a point to jump to that move.`}
        className="block cursor-pointer touch-pan-y select-none"
        onPointerMove={(event: { clientX: number; currentTarget: Element }) => setHover(positionOf(event))}
        onPointerDown={(event: { clientX: number; currentTarget: Element }) => setHover(positionOf(event))}
        onPointerLeave={() => setHover(null)}
        onClick={(event: { clientX: number; currentTarget: Element }) => onSelectPosition?.(positionOf(event))}
      >
        <defs>
          <clipPath id={clipId}>
            <rect x={layout.left} y={layout.top} width={plateWidth} height={plateHeight} rx={8} />
          </clipPath>
        </defs>

        {/* Phase names, above the plot */}
        {bands.map(
          (band) =>
            band.x2 - band.x1 >= MIN_BAND_WIDTH_FOR_LABEL && (
              <text
                key={band.phase}
                x={band.labelX}
                y={11}
                textAnchor="middle"
                fontSize={9}
                letterSpacing="0.08em"
                fill="var(--ink-faint)"
              >
                {PHASE_LABEL[band.phase].toUpperCase()}
              </text>
            )
        )}

        <g clipPath={`url(#${clipId})`}>
          {/* Not analysed yet: neutral. Analysed: dark (Black's share) with White's share in light over it. */}
          <rect x={layout.left} y={layout.top} width={plateWidth} height={plateHeight} fill="var(--bg-elevated-2)" />
          {extent && (
            <rect x={extent.x1} y={layout.top} width={Math.max(0, extent.x2 - extent.x1)} height={plateHeight} fill={BLACK_FILL} />
          )}
          {area && <path d={area} fill={WHITE_FILL} />}

          {/* The 50% line and the phase boundaries */}
          <line x1={layout.left} x2={layout.right} y1={layout.midY} y2={layout.midY} stroke="#8f8a7a" strokeOpacity={0.7} strokeWidth={1} strokeDasharray="3 3" />
          {bands.slice(1).map((band) => (
            <line
              key={band.phase}
              x1={band.x1}
              x2={band.x1}
              y1={layout.top}
              y2={layout.bottom}
              stroke="#8f8a7a"
              strokeOpacity={0.8}
              strokeWidth={1}
              strokeDasharray="2 3"
            />
          ))}

          {curve && <path d={curve} fill="none" stroke="#8f8a7a" strokeWidth={1.25} strokeLinejoin="round" strokeLinecap="round" />}
        </g>
        <rect x={layout.left} y={layout.top} width={plateWidth} height={plateHeight} rx={8} fill="none" stroke="var(--border-strong)" />

        {/* The labels that explain a swing */}
        {points.map(
          (point) =>
            point.classification &&
            DOTTED.has(point.classification) && (
              <circle
                key={point.position}
                cx={xAt(layout, point.position, lastPosition)}
                cy={yAt(layout, point.whiteWinPercent)}
                r={3.5}
                fill={CLASSIFICATION_STYLES[point.classification].color}
                stroke="var(--bg-elevated)"
                strokeWidth={1.5}
              />
            )
        )}

        {/* The position on the board */}
        <line x1={markerX} x2={markerX} y1={layout.top} y2={layout.bottom} stroke="var(--accent)" strokeWidth={1.5} strokeDasharray="3 3" />
        {currentPoint && (
          <circle
            cx={markerX}
            cy={yAt(layout, currentPoint.whiteWinPercent)}
            r={4.5}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2}
          />
        )}

        {/* The point under the pointer: a ring, so a label's dot underneath stays visible */}
        {hoverPoint && hover !== currentPosition && (
          <g pointerEvents="none">
            <line
              x1={xAt(layout, hoverPoint.position, lastPosition)}
              x2={xAt(layout, hoverPoint.position, lastPosition)}
              y1={layout.top}
              y2={layout.bottom}
              stroke="var(--ink-muted)"
              strokeWidth={1}
            />
            <circle
              cx={xAt(layout, hoverPoint.position, lastPosition)}
              cy={yAt(layout, hoverPoint.whiteWinPercent)}
              r={5.5}
              fill="none"
              stroke="var(--ink)"
              strokeWidth={1.5}
            />
          </g>
        )}
      </svg>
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

  const points = useMemo(() => {
    if (!isAnalysisCurrent(result, gameId, moveList) || !result) return [];
    return buildGraphPoints(result.moves);
  }, [result, gameId, moveList]);

  // Computed from the whole game, not from how much of it has been analysed, so the
  // phase markers stay where they are while a review is still running.
  const division = useMemo(
    () => (moveList.length > 0 ? divideGame([startFen, ...moveList.map((entry) => entry.fen)]) : null),
    [startFen, moveList]
  );

  // The measured container is ALWAYS rendered (the empty state goes inside it): the width
  // observer attaches once, when this component mounts, so a container that only appeared
  // after the first results arrived would never be measured and the graph would stay blank.
  return (
    <div ref={containerRef} className="w-full">
      {points.length < 2 ? (
        <div className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[var(--border)] text-center">
          <p className="text-xs text-[var(--ink-muted)]">The evaluation graph appears once analysis starts.</p>
        </div>
      ) : (
        width > 0 && (
          <EvalGraphView
            points={points}
            lastPosition={moveList.length}
            division={division}
            currentPosition={currentMoveIndex + 1}
            width={width}
            onSelectPosition={(position) => goToPly(position - 1)}
          />
        )
      )}
    </div>
  );
}
