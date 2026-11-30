"use client";

import { Fragment, useMemo } from "react";

import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { SUMMARY_ORDER, countClassifications } from "@/lib/analysis/summary";
import type { AnalyzedMove } from "@/types/chess";
import { cn } from "@/lib/utils";
import { ClassificationIcon } from "./classification-icon";

/**
 * How many moves of each kind each side played — the same table Chess.com's
 * Game Review shows under the accuracy scores. Categories a side never
 * produced stay listed but dimmed, so the layout doesn't jump around as the
 * scan fills in.
 */
export function ClassificationSummary({ moves }: { moves: readonly (AnalyzedMove | undefined)[] }) {
  const counts = useMemo(() => countClassifications(moves), [moves]);

  return (
    <div className="rounded-2xl bg-[var(--bg-elevated-2)] px-3 py-2.5">
      <div className="grid grid-cols-[1fr_2.75rem_2.75rem] items-center gap-y-1 text-xs">
        <span />
        <span className="text-center text-[10px] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
          White
        </span>
        <span className="text-center text-[10px] font-medium uppercase tracking-wide text-[var(--ink-muted)]">
          Black
        </span>

        {SUMMARY_ORDER.map((classification) => {
          const style = CLASSIFICATION_STYLES[classification];
          const white = counts.w[classification];
          const black = counts.b[classification];
          return (
            <Fragment key={classification}>
              <span className="flex min-w-0 items-center gap-1.5">
                <ClassificationIcon classification={classification} size={16} flat decorative />
                <span className="truncate" style={{ color: style.color }}>
                  {style.label}
                </span>
              </span>
              <span className={cn("text-center font-medium tabular-nums", white === 0 && "opacity-30")}>{white}</span>
              <span className={cn("text-center font-medium tabular-nums", black === 0 && "opacity-30")}>{black}</span>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
