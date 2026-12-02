"use client";

import { create } from "zustand";

import type { EngineEvaluation, EngineStatus } from "@/types/chess";

/** Most positions kept; the oldest are dropped first. A what-if session is a
 *  handful of lines, so this is generous — it only bounds a very long one. */
export const MAX_CACHED_POSITIONS = 400;

interface VariationEvalState {
  /** Finished searches, by FEN — a position's whole identity, so this is shared
   *  by every line and survives stepping out of and back into one. An entry
   *  never changes once written. */
  final: Record<string, EngineEvaluation>;
  /** The latest snapshot of a search still running, by FEN (deepens as it
   *  runs; dropped once the finished result arrives). */
  live: Record<string, EngineEvaluation>;
  /** Status of the what-if engine (its own worker — see VariationEngine). */
  engine: EngineStatus;

  putPartial: (fen: string, evaluation: EngineEvaluation) => void;
  putFinal: (fen: string, evaluation: EngineEvaluation) => void;
  /** Takes over finished evaluations from elsewhere (the game review). */
  seed: (found: Record<string, EngineEvaluation>) => void;
  setEngine: (status: EngineStatus) => void;
  reset: () => void;
}

/** Adds `entries`, dropping the oldest positions beyond the cap. */
function withCap<T>(current: Record<string, T>, entries: Record<string, T>): Record<string, T> {
  const next = { ...current, ...entries };
  const keys = Object.keys(next);
  if (keys.length <= MAX_CACHED_POSITIONS) return next;
  for (const key of keys.slice(0, keys.length - MAX_CACHED_POSITIONS)) delete next[key];
  return next;
}

export const useVariationEvalStore = create<VariationEvalState>()((set) => ({
  final: {},
  live: {},
  engine: "idle",

  putPartial: (fen, evaluation) =>
    set((state) => (state.final[fen] ? state : { live: withCap(state.live, { [fen]: evaluation }) })),

  putFinal: (fen, evaluation) =>
    set((state) => {
      const { [fen]: _dropped, ...live } = state.live;
      void _dropped;
      return { final: withCap(state.final, { [fen]: evaluation }), live };
    }),

  seed: (found) =>
    set((state) => {
      const fresh: Record<string, EngineEvaluation> = {};
      for (const [fen, evaluation] of Object.entries(found)) {
        if (!state.final[fen]) fresh[fen] = evaluation;
      }
      return Object.keys(fresh).length === 0 ? state : { final: withCap(state.final, fresh) };
    }),

  setEngine: (engine) => set({ engine }),

  reset: () => set({ final: {}, live: {}, engine: "idle" }),
}));
