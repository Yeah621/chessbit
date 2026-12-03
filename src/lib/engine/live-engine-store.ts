"use client";

import { create } from "zustand";

import { useGameStore } from "@/lib/chess/game-store";
import type { EngineEvaluation, EngineStatus } from "@/types/chess";

/**
 * What the live engine (components/board/live-engine.tsx) currently knows,
 * shared so the board's arrows, the eval bar and the Engine tab all read ONE
 * search instead of each starting an engine of their own.
 */
interface LiveEngineState {
  /** The latest evaluation; may belong to a position that has just been left — check `fen` (see useLiveEvaluation). */
  evaluation: EngineEvaluation | null;
  status: EngineStatus;
  /** Switched on, but waiting because a game review or Deep Search is using the CPU. */
  paused: boolean;
}

export const useLiveEngineStore = create<LiveEngineState>()(() => ({
  evaluation: null,
  status: "idle",
  paused: false,
}));

/** The live evaluation of the position on the board, or null when there is none for THIS position yet. */
export function useLiveEvaluation(): EngineEvaluation | null {
  const evaluation = useLiveEngineStore((s) => s.evaluation);
  const currentFen = useGameStore((s) => s.currentFen);
  return evaluation !== null && evaluation.fen === currentFen ? evaluation : null;
}
