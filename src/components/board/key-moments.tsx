"use client";

import { useMemo, type CSSProperties } from "react";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback } from "@/lib/chess/playback";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import {
  CLASSIFICATION_STYLES,
  ERROR_CLASSIFICATIONS,
  HIGHLIGHT_CLASSIFICATIONS,
  LOWLIGHT_CLASSIFICATIONS,
} from "@/lib/analysis/classification-style";
import { useReveal } from "@/lib/use-reveal";
import type { AnalyzedMove } from "@/types/chess";
import { ClassificationIcon } from "./classification-icon";

/** Labels worth a line in the list: the brilliant / great moves and the errors. */
const NOTABLE = new Set([...HIGHLIGHT_CLASSIFICATIONS, ...LOWLIGHT_CLASSIFICATIONS]);

/**
 * The moments the game turned on, in order; click one to jump the board to it.
 * `plyFilter` narrows the list (the Phases tab shows each phase's own moments).
 * Renders nothing until a review that belongs to this game has some.
 */
export function KeyMoments({ plyFilter, emptyText }: { plyFilter?: (ply: number) => boolean; emptyText?: string }) {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const result = useAnalysisStore((s) => s.result);
  const ref = useReveal<HTMLDivElement>();

  const moments = useMemo(() => {
    if (!isAnalysisCurrent(result, gameId, moveList) || !result) return [];
    const found: { move: AnalyzedMove; index: number }[] = [];
    result.moves.forEach((move, index) => {
      if (NOTABLE.has(move.classification) && (!plyFilter || plyFilter(index))) found.push({ move, index });
    });
    return found;
  }, [result, gameId, moveList, plyFilter]);

  if (moments.length === 0) return emptyText ? <p className="empty-note">{emptyText}</p> : null;

  return (
    <div ref={ref}>
      {moments.map(({ move, index }, order) => {
        const style = CLASSIFICATION_STYLES[move.classification];
        return (
          <button
            key={index}
            type="button"
            className={`moment${currentMoveIndex === index ? " on" : ""}`}
            style={{ "--r": order } as CSSProperties}
            onClick={() => {
              stopPlayback();
              goToPly(index);
              document.querySelector(".board-wrap")?.scrollIntoView?.({ block: "nearest" });
            }}
          >
            <ClassificationIcon classification={move.classification} size={22} flat decorative />
            <span className="min-w-0">
              <b className="block truncate text-[13px]">
                {move.moveNumber}
                {move.color === "w" ? "." : "..."} {move.san}
              </b>
              <span className="block truncate text-[11.5px]" style={{ color: `color-mix(in srgb, ${style.color} 60%, var(--tx))` }}>
                {style.label}
                {move.bestMoveSan && ERROR_CLASSIFICATIONS.includes(move.classification) && (
                  <span className="text-[var(--mu)]">
                    {" "}
                    · terbaik: <span className="font-mono">{move.bestMoveSan}</span>
                  </span>
                )}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
