"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import type { EngineFallback, EngineKey, EngineStrength, EngineThreading } from "./engine-build";
import { DEFAULT_BRIDGE_URL } from "./bridge-transport";
import type { BridgeEngineInfo } from "./engine-transport";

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

export type BridgeState = "unknown" | "checking" | "online" | "offline";

/** What was last learned about the local engine bridge (not saved: it is re-checked). */
export interface BridgeStatus {
  state: BridgeState;
  engines: BridgeEngineInfo[];
  error: string | null;
}

/** What an engine client is for: the review, live panel and what-if lines ("analysis"), or the opponent in Main ("play"). */
export type EnginePurpose = "analysis" | "play";

interface EngineSettingsState {
  strength: EngineStrength;
  threading: EngineThreading;
  active: ActiveEngine | null;
  /** Where the local engine bridge listens. */
  bridgeUrl: string;
  /** The local engine (an id from the bridge's engines.json) used for analysis, or null for the browser's Stockfish. */
  analysisEngine: string | null;
  /** The same for the opponent in Main. */
  playEngine: string | null;
  bridge: BridgeStatus;
  /** The local engine id each purpose is ACTUALLY running on right now (null = the browser's Stockfish, e.g. after a fallback). */
  localActive: Record<EnginePurpose, string | null>;
  setStrength: (strength: EngineStrength) => void;
  setThreading: (threading: EngineThreading) => void;
  setActive: (active: ActiveEngine | null) => void;
  setBridgeUrl: (url: string) => void;
  setAnalysisEngine: (id: string | null) => void;
  setPlayEngine: (id: string | null) => void;
  setBridge: (bridge: BridgeStatus) => void;
  setLocalActive: (purpose: EnginePurpose, id: string | null) => void;
}

/** The slice of the settings the engine-choice helpers read (so they can be called from a selector or on a plain object). */
export type EngineSettingsSnapshot = Pick<EngineSettingsState, "analysisEngine" | "playEngine" | "bridge" | "localActive">;

/** "wasm" or "local:<id>": which engine a purpose is set to use. Part of a saved review's key. */
export function engineKeyFor(state: Pick<EngineSettingsState, "analysisEngine" | "playEngine">, purpose: EnginePurpose): string {
  const id = purpose === "play" ? state.playEngine : state.analysisEngine;
  return id ? `local:${id}` : "wasm";
}

export const useEngineSettings = create<EngineSettingsState>()(
  persist(
    (set) => ({
      strength: "lite",
      threading: "single",
      active: null,
      bridgeUrl: DEFAULT_BRIDGE_URL,
      analysisEngine: null,
      playEngine: null,
      bridge: { state: "unknown", engines: [], error: null },
      localActive: { analysis: null, play: null },
      setStrength: (strength) => set({ strength }),
      setThreading: (threading) => set({ threading }),
      setActive: (active) => set({ active }),
      setBridgeUrl: (bridgeUrl) => set({ bridgeUrl: bridgeUrl.trim() || DEFAULT_BRIDGE_URL }),
      setAnalysisEngine: (analysisEngine) => set({ analysisEngine }),
      setPlayEngine: (playEngine) => set({ playEngine }),
      setBridge: (bridge) => set({ bridge }),
      setLocalActive: (purpose, id) => set((s) => ({ localActive: { ...s.localActive, [purpose]: id } })),
    }),
    {
      name: "chesslens-engine",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      version: 0,
      partialize: (s) => ({
        strength: s.strength,
        threading: s.threading,
        bridgeUrl: s.bridgeUrl,
        analysisEngine: s.analysisEngine,
        playEngine: s.playEngine,
      }),
    },
  ),
);
