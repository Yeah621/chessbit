"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Loader2 } from "lucide-react";

import { useGameStore } from "@/lib/chess/game-store";
import { formatLineEval } from "@/lib/engine/format-eval";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import { useStockfish } from "@/lib/engine/use-stockfish";
import { cn } from "@/lib/utils";

const DEPTHS = [14, 18, 22] as const;

/**
 * Boots its own Stockfish worker via useStockfish — kept out of
 * PositionExplorer itself so that worker only spins up once this is
 * actually mounted (i.e. once the section below is expanded), rather than
 * on every page load alongside the full-game scan's own worker.
 */
function ExplorerEngine() {
  const currentFen = useGameStore((s) => s.currentFen);
  const { status, evaluation, analyze, stop } = useStockfish();
  const [depth, setDepth] = useState<number>(18);

  useEffect(() => {
    analyze(currentFen, depth);
    return () => stop();
    // Re-analyzes whenever the viewed position or chosen depth changes;
    // analyze/stop are stable across renders (useCallback in the hook).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFen, depth]);

  const lines = [...(evaluation?.lines ?? [])].sort((a, b) => a.multipv - b.multipv);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-full bg-[var(--bg-elevated-2)] p-1">
          {DEPTHS.map((d) => (
            <button
              key={d}
              onClick={() => setDepth(d)}
              className={cn(
                "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                depth === d
                  ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              )}
            >
              d{d}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {evaluation && (
            <span
              className="font-mono text-xs tabular-nums text-[var(--ink-muted)]"
              title="Depth reached / depth requested"
            >
              d{evaluation.depth}/{depth}
            </span>
          )}
          {status === "analyzing" && <Loader2 className="size-3.5 animate-spin text-[var(--accent)]" />}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        {lines.length === 0 ? (
          <p className="text-xs text-[var(--ink-muted)]">
            {status === "error"
              ? "The engine failed to load."
              : status === "loading"
                ? "Loading engine\u2026"
                : "Thinking\u2026"}
          </p>
        ) : (
          lines.map((line) => (
            <div
              key={line.multipv}
              className="flex items-baseline gap-2.5 rounded-lg bg-[var(--bg-elevated-2)] px-2.5 py-1.5"
            >
              <span className="shrink-0 font-mono text-xs font-semibold text-[var(--ink)]">
                {formatLineEval(line)}
              </span>
              <span className="truncate font-mono text-xs text-[var(--ink-muted)]">
                {line.terminal
                  ? line.terminal.kind === "checkmate"
                    ? "Checkmate"
                    : "Stalemate"
                  : uciLineToSan(currentFen, line.pv)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** Collapsed by default — expanding it is what boots the on-demand engine
 *  (see ExplorerEngine). Useful for branches off the reviewed game, or for
 *  digging into a position before a full scan has reached it. */
export function PositionExplorer() {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-left"
      >
        <span className="text-sm font-medium">Explore this position</span>
        <ChevronDown
          className={cn("size-4 text-[var(--ink-muted)] transition-transform duration-200", open && "rotate-180")}
        />
      </button>
      {open && (
        <div className="border-t border-[var(--border)] px-4 py-3">
          <ExplorerEngine />
        </div>
      )}
    </div>
  );
}
