"use client";

import { useMemo } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";

import { hintFor, type BoardHint } from "./mistake-training";
import { currentTrainingPly, useTrainingStore } from "./training-store";

/**
 * What the board draws for the question on show: the piece to move after a
 * first hint, the whole move after a second one or once the answer is shown.
 * Null whenever the board is not on the question's position.
 */
export function useTrainingBoardHint(): BoardHint | null {
  const ply = useTrainingStore((s) => currentTrainingPly(s));
  const status = useTrainingStore((s) => s.status);
  const hint = useTrainingStore((s) => s.hint);
  const result = useAnalysisStore((s) => s.result);
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const variation = useGameStore((s) => s.variation);

  return useMemo(() => {
    if (ply === null || !isAnalysisCurrent(result, gameId, moveList)) return null;
    if (variation !== null || currentMoveIndex !== ply - 1) return null;
    const move = result?.moves[ply];
    if (!move) return null;
    if (status === "revealed") return hintFor(move, 2);
    if (status === "asking") return hintFor(move, hint);
    return null;
  }, [ply, status, hint, result, gameId, moveList, currentMoveIndex, variation]);
}

/** True while a question is waiting for its answer — the board must not hand it out (engine arrows off). */
export function useTrainingHidesHints(): boolean {
  return useTrainingStore((s) => s.active && s.status === "asking");
}
