"use client";

import { useEngineSettings, type EngineSettingsSnapshot } from "@/lib/engine/engine-settings-store";

import { ENGINE_NAME, type OpponentCaps } from "./play-config";

/** Who the opponent is: the local engine actually playing (its own name), or the browser's Stockfish. */
export function opponentNameOf(s: EngineSettingsSnapshot): string {
  const id = s.localActive.play;
  if (!id) return ENGINE_NAME;
  const info = s.bridge.engines.find((e) => e.id === id);
  return info ? (info.engineName ?? info.name) : id;
}

export function opponentName(): string {
  return opponentNameOf(useEngineSettings.getState());
}

export function useOpponentName(): string {
  return useEngineSettings((s) => opponentNameOf(s));
}

/** What the chosen opponent can do for the levels, or null when the browser's Stockfish plays (all levels). */
export function opponentCapsOf(s: EngineSettingsSnapshot): OpponentCaps | null {
  if (!s.playEngine || s.bridge.state !== "online") return null;
  const info = s.bridge.engines.find((e) => e.id === s.playEngine && e.ok);
  return info ? { hasElo: info.hasElo, eloMin: info.eloMin, eloMax: info.eloMax } : null;
}

export function opponentCaps(): OpponentCaps | null {
  return opponentCapsOf(useEngineSettings.getState());
}
