"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback } from "@/lib/chess/playback";
import { useLiveEngineStore } from "@/lib/engine/live-engine-store";
import { opponentName } from "./opponent";
import {
  DEFAULT_LEVEL_ID,
  levelById,
  opposite,
  playerTags,
  timeControlTag,
  type ColorChoice,
  type PlayResult,
  type Side,
} from "./play-config";

export type PlayMode = "analyze" | "play";
export type PlayPhase = "setup" | "playing" | "over";

/** What the person picks on the setup card; the only part that is remembered between visits. */
export interface PlayConfig {
  color: ColorChoice;
  levelId: string;
  minutes: number;
  increment: number;
}

const DEFAULT_CONFIG: PlayConfig = { color: "white", levelId: DEFAULT_LEVEL_ID, minutes: 5, increment: 0 };

interface PlayState {
  /** Whether the right-hand panel is the review or a game against the engine. */
  mode: PlayMode;
  phase: PlayPhase;
  config: PlayConfig;
  humanColor: Side;
  /** Milliseconds left on each clock as of `since`. */
  remaining: Record<Side, number>;
  /**
   * performance.now() at the moment the side to move's clock began running, or
   * null while no clock runs (before both sides have moved once, and after the game).
   * That side's time left now is `remaining[side] - (performance.now() - since)`.
   */
  since: number | null;
  /** Seconds left on the mover's own clock after each ply — what the PGN's [%clk] comments are made from. */
  clockLog: number[];
  result: PlayResult | null;
  /** The engine is working on its move. */
  thinking: boolean;
  engineError: string | null;
  /** Bumped by retryEngine: the host starts a fresh engine and asks for the move again. */
  retryTick: number;

  setMode: (mode: PlayMode) => void;
  setConfig: (patch: Partial<PlayConfig>) => void;
  /** Puts a fresh game on the board and starts it. */
  startGame: () => void;
  /** Called once for every ply played while a game runs: moves the clocks on. */
  noteMove: (plyCount: number, mover: Side) => void;
  /** Ends the game and stops the clocks. `flagged` is the side whose time ran out, if one did. */
  finish: (result: PlayResult, flagged?: Side) => void;
  resign: () => void;
  /** Throws a game that has barely begun away (no result) and returns to the setup card. */
  abort: () => void;
  toSetup: () => void;
  setThinking: (thinking: boolean) => void;
  /** The engine could not move: the game stops (clocks too) and the panel says why. */
  setEngineError: (message: string) => void;
  /** After an engine error: clears it, restarts the clock and has the host try the engine again. */
  retryEngine: () => void;
  /**
   * Something else took the board while a game ran (a game was imported): the game ends
   * without a result and the setup card returns. The board is left as it is.
   */
  interrupt: () => void;
}

function sideToMove(fen: string): Side {
  return fen.split(" ")[1] === "b" ? "b" : "w";
}

export const usePlayStore = create<PlayState>()(
  persist(
    (set, get) => ({
      mode: "analyze",
      phase: "setup",
      config: DEFAULT_CONFIG,
      humanColor: "w",
      remaining: { w: 0, b: 0 },
      since: null,
      clockLog: [],
      result: null,
      thinking: false,
      engineError: null,
      retryTick: 0,

      setMode: (mode) => set({ mode }),
      setConfig: (patch) => set((s) => ({ config: { ...s.config, ...patch } })),

      startGame: () => {
        const { config } = get();
        const humanColor: Side =
          config.color === "random" ? (Math.random() < 0.5 ? "w" : "b") : config.color === "white" ? "w" : "b";
        const level = levelById(config.levelId);
        const baseMs = config.minutes * 60_000;

        // The board is about to hold a different game: stop whatever was using it.
        const analysis = useAnalysisStore.getState();
        if (analysis.phase === "quick" || analysis.phase === "deepen") analysis.cancelAnalysis();
        analysis.reset();
        stopPlayback();
        useLiveEngineStore.setState({ evaluation: null, status: "idle", paused: false });

        useGameStore.getState().newGame();
        useGameStore.setState({
          orientation: humanColor === "w" ? "white" : "black",
          gameLabel: `Kamu vs ${playerTags(humanColor, level, opponentName())[humanColor === "w" ? "Black" : "White"]}`,
          headers: {
            Event: "Main lawan engine",
            ...playerTags(humanColor, level, opponentName()),
            TimeControl: timeControlTag(config.minutes, config.increment),
          },
        });

        set({
          phase: "playing",
          humanColor,
          remaining: { w: baseMs, b: baseMs },
          since: null,
          clockLog: [],
          result: null,
          thinking: false,
          engineError: null,
        });
      },

      noteMove: (plyCount, mover) => {
        const { phase, remaining, since, config, clockLog } = get();
        if (phase !== "playing") return;
        const now = performance.now();
        const next = { ...remaining };
        if (since !== null) {
          const left = next[mover] - (now - since);
          // A flagged side gets no increment; the host sees the zero and ends the game.
          next[mover] = left > 0 ? left + config.increment * 1000 : 0;
        }
        set({
          remaining: next,
          // Nobody's clock runs until each side has made its first move.
          since: plyCount >= 2 ? now : null,
          clockLog: [...clockLog, next[mover] / 1000],
        });
      },

      finish: (result, flagged) => {
        const { phase, remaining, since } = get();
        if (phase !== "playing") return;
        const frozen = { ...remaining };
        if (since !== null) {
          const running = sideToMove(useGameStore.getState().currentFen);
          frozen[running] = Math.max(0, frozen[running] - (performance.now() - since));
        }
        if (flagged) frozen[flagged] = 0;
        set({ phase: "over", result, remaining: frozen, since: null, thinking: false });
      },

      resign: () => {
        const { humanColor } = get();
        get().finish({ winner: opposite(humanColor), reason: "resign" });
      },

      abort: () => {
        if (get().phase !== "playing") return;
        useGameStore.getState().newGame();
        set({ phase: "setup", since: null, result: null, thinking: false, engineError: null, clockLog: [] });
      },

      toSetup: () => set({ phase: "setup", result: null, since: null, thinking: false, engineError: null }),

      setThinking: (thinking) => {
        if (get().thinking !== thinking) set({ thinking });
      },

      setEngineError: (engineError) => set({ engineError, since: null, thinking: false }),

      retryEngine: () => {
        const { phase, engineError, retryTick } = get();
        if (phase !== "playing" || !engineError) return;
        const plies = useGameStore.getState().moveList.length;
        set({ engineError: null, retryTick: retryTick + 1, since: plies >= 2 ? performance.now() : null });
      },

      interrupt: () => {
        if (get().phase !== "playing") return;
        set({ phase: "setup", since: null, result: null, thinking: false, engineError: null, clockLog: [] });
      },
    }),
    {
      name: "chesslens-play",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      version: 0,
      partialize: (s) => ({ config: s.config }),
    },
  ),
);

/** True while a game is being played: the board is the game's, so it may not be stepped through or edited. */
export function isPlayLocked(): boolean {
  const { mode, phase } = usePlayStore.getState();
  return mode === "play" && phase === "playing";
}
