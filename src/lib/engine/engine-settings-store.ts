"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { EngineFallback, EngineKey, EngineStrength, EngineThreading } from "./engine-build";

/**
 * Which Stockfish the person wants (Lite or Penuh, Single or Multi) and, for
 * the settings menu, which one is actually running. Only the choice is saved;
 * `active` is rewritten by the client every time it boots an engine.
 *
 * Hydration is manual for the same reason as board-ui-store.ts: the workspace
 * calls `persist.rehydrate()` after mount, and the client does too before it
 * reads the choice (engines can boot before that effect runs).
 *
 * Defaults are the lightest build, the one every browser can run.
 */
export interface ActiveEngine {
  key: EngineKey;
  requested: EngineKey;
  threads: number;
  fallback: EngineFallback | null;
}

interface EngineSettingsState {
  strength: EngineStrength;
  threading: EngineThreading;
  active: ActiveEngine | null;
  setStrength: (strength: EngineStrength) => void;
  setThreading: (threading: EngineThreading) => void;
  setActive: (active: ActiveEngine | null) => void;
}

export const useEngineSettings = create<EngineSettingsState>()(
  persist(
    (set) => ({
      strength: "lite",
      threading: "single",
      active: null,
      setStrength: (strength) => set({ strength }),
      setThreading: (threading) => set({ threading }),
      setActive: (active) => set({ active }),
    }),
    {
      name: "chesslens-engine",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      version: 0,
      partialize: (s) => ({ strength: s.strength, threading: s.threading }),
    },
  ),
);
