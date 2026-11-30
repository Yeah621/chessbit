"use client";

import { motion } from "framer-motion";

import { useGameStore } from "@/lib/chess/game-store";
import { bestLineOf, useCurrentPositionEvaluation } from "@/lib/analysis/use-current-evaluation";
import { lineDisplayWinPercent } from "@/lib/analysis/win-percent";
import { formatLineEval } from "@/lib/engine/format-eval";
import { cn } from "@/lib/utils";

/**
 * Reads whatever the current position's stored analysis says (see
 * use-current-evaluation.ts) — empty/neutral until a full-game scan has
 * covered this ply, since this deliberately doesn't fall back to a
 * separate live single-position search (that's the position explorer's
 * job — see engine-panel.tsx).
 */
export function EvalBar() {
  const orientation = useGameStore((s) => s.orientation);
  const evaluation = useCurrentPositionEvaluation();
  const best = bestLineOf(evaluation);

  const hasEval = best !== null;
  const whiteWinPercent = best ? lineDisplayWinPercent(best) : 50;
  const label = best ? formatLineEval(best) : "";

  // The bar's White portion always anchors to White's actual side of the
  // board, so flipping the board flips which edge it fills from too.
  const whiteAtBottom = orientation === "white";

  return (
    <div className="flex h-full w-8 shrink-0 flex-col items-center gap-2 sm:w-9">
      <div
        className={cn(
          "relative w-full flex-1 overflow-hidden rounded-full border border-[var(--border)]",
          !hasEval && "bg-[var(--bg-elevated-2)]"
        )}
        style={hasEval ? { backgroundColor: "#26241f" } : undefined}
        role="img"
        aria-label={hasEval ? `Evaluation: ${label}` : "Evaluation not yet available"}
      >
        {hasEval && (
          <motion.div
            className="absolute inset-x-0 bg-[#f1ede2]"
            initial={false}
            animate={{
              height: `${whiteWinPercent}%`,
              top: whiteAtBottom ? "auto" : 0,
              bottom: whiteAtBottom ? 0 : "auto",
            }}
            transition={{ type: "spring", stiffness: 170, damping: 26 }}
          />
        )}
      </div>
      <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--ink-muted)]">
        {hasEval ? label : "\u2013"}
      </span>
    </div>
  );
}
