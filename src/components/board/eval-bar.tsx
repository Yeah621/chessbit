"use client";

import type { CSSProperties } from "react";

import { useGameStore } from "@/lib/chess/game-store";
import { bestLineOf, useCurrentPositionEvaluation } from "@/lib/analysis/use-current-evaluation";
import { lineDisplayWinPercent } from "@/lib/analysis/win-percent";
import { formatLineEvalShort } from "@/lib/engine/format-eval";
import { useLiveEvaluation } from "@/lib/engine/live-engine-store";

/**
 * The bar that hangs off the board's left edge. Reads whatever the current
 * position's stored analysis says (see use-current-evaluation.ts) — neutral
 * and dimmed until a game scan has covered this ply, since this deliberately
 * doesn't fall back to a separate live search (that's the Engine tab's job).
 *
 * Positioned by CSS (`.eval-bar`) relative to the board wrapper, so the
 * wrapper must be `position: relative` and leave room on its left.
 */
export function EvalBar() {
  const orientation = useGameStore((s) => s.orientation);
  const evaluation = useCurrentPositionEvaluation();
  const live = useLiveEvaluation();
  // The review's stored evaluation for this ply when there is one; otherwise
  // (a side line, a loaded FEN, a game not reviewed yet) the live engine's.
  const best = bestLineOf(evaluation) ?? bestLineOf(live);

  const hasEval = best !== null;
  const whitePercent = best ? lineDisplayWinPercent(best) : 50;
  const label = best ? formatLineEvalShort(best) : "";

  // White's portion always anchors to White's actual side of the board, so
  // flipping the board flips which edge it fills from too.
  const whiteAtBottom = orientation === "white";
  const whiteAhead = whitePercent >= 50;
  // The number sits inside the leading side's portion, at the edge furthest
  // from the middle line: bottom when White leads on an unflipped board, and
  // so on around.
  const labelAtBottom = whiteAhead === whiteAtBottom;

  const fillStyle: CSSProperties = {
    height: `${whitePercent}%`,
    top: whiteAtBottom ? "auto" : 0,
    bottom: whiteAtBottom ? 0 : "auto",
  };
  const labelStyle: CSSProperties = {
    top: labelAtBottom ? "auto" : 5,
    bottom: labelAtBottom ? 5 : "auto",
    color: whiteAhead ? "#222" : "#fff",
  };

  return (
    <div
      className="eval-bar"
      role="img"
      aria-label={hasEval ? `Evaluasi: ${label}` : "Evaluasi belum tersedia"}
      style={hasEval ? undefined : { opacity: 0.55 }}
    >
      <div className="eval-bar-fill" style={fillStyle} />
      <span className="eval-bar-label" style={labelStyle}>
        {hasEval ? label.replace(/^[+-]/, "") : ""}
      </span>
    </div>
  );
}
