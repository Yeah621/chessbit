"use client";

import { useMemo } from "react";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import {
  CLASSIFICATION_STYLES,
  ERROR_CLASSIFICATIONS,
  HIGHLIGHT_CLASSIFICATIONS,
  LOWLIGHT_CLASSIFICATIONS,
} from "@/lib/analysis/classification-style";
import type { AnalyzedMove } from "@/types/chess";
import { cn } from "@/lib/utils";
import { ClassificationIcon } from "./classification-icon";

const NOTABLE = new Set([...HIGHLIGHT_CLASSIFICATIONS, ...LOWLIGHT_CLASSIFICATIONS]);

export function KeyMoments() {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const result = useAnalysisStore((s) => s.result);

  const moments = useMemo(() => {
    if (!isAnalysisCurrent(result, gameId, moveList) || !result) return [];
    const found: { move: AnalyzedMove; index: number }[] = [];
    result.moves.forEach((move, index) => {
      if (NOTABLE.has(move.classification)) found.push({ move, index });
    });
    return found;
  }, [result, gameId, moveList]);

  if (moments.length === 0) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="px-1 text-xs font-medium uppercase tracking-wide text-[var(--ink-faint)]">
        Key moments
      </h3>
      <div className="flex flex-col gap-1">
        {moments.map(({ move, index }) => {
          const style = CLASSIFICATION_STYLES[move.classification];
          const isActive = currentMoveIndex === index;
          return (
            <button
              key={index}
              onClick={() => goToPly(index)}
              className={cn(
                "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors",
                isActive ? "bg-[var(--bg-elevated-2)]" : "hover:bg-[var(--bg-elevated-2)]/60"
              )}
            >
              <ClassificationIcon classification={move.classification} size={22} decorative />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium">
                  {move.moveNumber}
                  {move.color === "w" ? "." : "..."} {move.san}
                </p>
                <p className="truncate text-[11px]" style={{ color: style.color }}>
                  {style.label}
                  {move.bestMoveSan && ERROR_CLASSIFICATIONS.includes(move.classification) && (
                    <span className="text-[var(--ink-muted)]">
                      {" "}
                      · best was <span className="font-mono">{move.bestMoveSan}</span>
                    </span>
                  )}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
