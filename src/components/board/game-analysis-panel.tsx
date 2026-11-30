"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { Loader2, Sparkles, Square as StopIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import {
  DEEP_DEPTH,
  MAX_DEPTH,
  QUICK_DEPTH,
  THOROUGH_DEPTH_BUMP,
  isAnalysisCurrent,
  selectDeepenTargets,
} from "@/lib/analysis/analyze-game";
import { cn } from "@/lib/utils";
import { ClassificationSummary } from "./classification-summary";

function AccuracyReadout({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-0.5 rounded-2xl bg-[var(--bg-elevated-2)] py-3">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
        <span className="size-2 rounded-full" style={{ backgroundColor: color }} />
        {label}
      </div>
      <motion.span
        key={Math.round(value * 10)}
        initial={{ opacity: 0.4, y: 2 }}
        animate={{ opacity: 1, y: 0 }}
        className="font-display text-2xl font-medium tabular-nums"
      >
        {value.toFixed(1)}
      </motion.span>
    </div>
  );
}

export function GameAnalysisPanel() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);

  const phase = useAnalysisStore((s) => s.phase);
  const completed = useAnalysisStore((s) => s.completed);
  const total = useAnalysisStore((s) => s.total);
  const scanDepth = useAnalysisStore((s) => s.scanDepth);
  const error = useAnalysisStore((s) => s.error);
  const result = useAnalysisStore((s) => s.result);
  const runAnalysis = useAnalysisStore((s) => s.runAnalysis);
  const deepenFurther = useAnalysisStore((s) => s.deepenFurther);
  const cancelAnalysis = useAnalysisStore((s) => s.cancelAnalysis);

  const [thorough, setThorough] = useState(false);

  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  const scanning = phase === "quick" || phase === "deepen";
  // How many critical moves "Deepen analysis" would actually re-check at
  // MAX_DEPTH — the same targeting the pass itself uses, so the button only
  // shows when clicking it will do something (and says how much).
  const deepenCount =
    phase === "done" && current !== null && current.moves.length > 0
      ? selectDeepenTargets(current.moves, MAX_DEPTH).length
      : 0;
  const canDeepenFurther = deepenCount > 0;
  const depthBump = thorough ? THOROUGH_DEPTH_BUMP : 0;

  if (moveList.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border)] px-4 py-6 text-center">
        <p className="text-sm text-[var(--ink-muted)]">Load a game to run a review.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {current && current.moves.length > 0 && (
        <>
          <div className="flex gap-2">
            <AccuracyReadout label="White" value={current.accuracy.white} color="#f1ede2" />
            <AccuracyReadout label="Black" value={current.accuracy.black} color="#26241f" />
          </div>
          <ClassificationSummary moves={current.moves} />
        </>
      )}

      {scanning ? (
        <div className="flex flex-col gap-2 rounded-2xl bg-[var(--bg-elevated-2)] px-4 py-3">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
              <Loader2 className="size-3.5 animate-spin text-[var(--accent)]" />
              {phase === "quick" ? "Scanning moves" : "Refining critical moments"}
              {scanDepth > 0 && <span className="font-normal text-[var(--ink-muted)]"> · depth {scanDepth}</span>}
            </span>
            <span className="tabular-nums text-[var(--ink-muted)]">
              {completed}/{Math.max(total, 1)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--border)]">
            <motion.div
              className="h-full rounded-full bg-[var(--accent)]"
              initial={false}
              animate={{ width: `${total > 0 ? (completed / total) * 100 : 0}%` }}
              transition={{ ease: "easeOut", duration: 0.25 }}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={cancelAnalysis} className="self-end">
            <StopIcon className="size-3" />
            Stop
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Button className="w-full" onClick={() => runAnalysis(gameId, startFen, moveList, { thorough })}>
            <Sparkles className="size-4" />
            {phase === "done" && current ? "Review again" : "Review game"}
          </Button>

          <div className="flex items-center justify-between px-1">
            <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={thorough}
                onChange={(e) => setThorough(e.target.checked)}
                className="size-3.5 rounded accent-[var(--accent)]"
              />
              Thorough pass
            </label>

            {canDeepenFurther && (
              <button
                onClick={() => deepenFurther(gameId, startFen, moveList)}
                title={`Re-check ${deepenCount} critical move${deepenCount === 1 ? "" : "s"} at depth ${MAX_DEPTH}`}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Deepen analysis · {deepenCount}
              </button>
            )}
          </div>

          <p className="px-1 text-[11px] leading-snug text-[var(--ink-faint)]">
            Every move at depth {QUICK_DEPTH + depthBump}; critical moments re-checked at depth{" "}
            {DEEP_DEPTH + depthBump}.
          </p>
        </div>
      )}

      {phase === "error" && error && (
        <p className={cn("rounded-xl px-3 py-2 text-xs")} style={{ color: "var(--danger)", backgroundColor: "var(--danger-soft)" }}>
          {error}
        </p>
      )}
    </div>
  );
}
