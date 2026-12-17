"use client";

import { create } from "zustand";

import { engineKeyFor, useEngineSettings } from "@/lib/engine/engine-settings-store";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import type {
  AnalyzedMove,
  AnalysisPhase,
  EngineLine,
  GameAnalysis,
  MoveClassification,
  MoveListEntry,
} from "@/types/chess";
import {
  DEEP_DEPTH,
  MAX_DEPTH,
  QUICK_DEPTH,
  THOROUGH_DEPTH_BUMP,
  analyzeGame,
  deepenMoves,
  selectDeepenTargets,
} from "@/lib/analysis/analyze-game";
import { deepSearchMove as runDeepSearch, planDeepSearchStages, type DeepSearchRole } from "@/lib/analysis/deep-search";
import { topLine } from "@/lib/analysis/engine-lines";
import { bookNeedsLoading, ensureBookLoaded } from "@/lib/analysis/opening-book";
import { gameAccuracy } from "@/lib/analysis/win-percent";

interface RunOptions {
  /** Raises both the quick and deepen depth a few plies — the "thorough"
   *  option surfaced next to the main Review button. */
  thorough?: boolean;
}

export type DeepSearchStatus = "idle" | "running" | "done" | "stopped" | "error";

/** What the engine is saying right now, for the search in flight. */
export interface DeepSearchLive {
  /** Which of the move's two positions is being searched. */
  role: DeepSearchRole;
  fen: string;
  /** Depth the best line has reached so far (0 until the engine reports anything). */
  depth: number;
  /** The engine's current best line, from White's point of view. */
  line: EngineLine | null;
}

/** The Deep Search of one move (see lib/analysis/deep-search.ts). */
export interface DeepSearchState {
  status: DeepSearchStatus;
  /** Which game and which ply (0-based) the search is for. */
  gameId: string | null;
  plyIndex: number | null;
  targetDepth: number;
  /** The stage in flight (1-based; 0 before the first search starts), how many there are, and the depth it searches to. */
  stageIndex: number;
  stageCount: number;
  stageDepth: number;
  /** How deep BOTH of the move's positions have got: the depth its current verdict rests on. */
  completedDepth: number;
  /** The move's label when the search began, to show what the deeper look changed. */
  startClassification: MoveClassification | null;
  live: DeepSearchLive | null;
  error: string | null;
}

export const IDLE_DEEP_SEARCH: DeepSearchState = {
  status: "idle",
  gameId: null,
  plyIndex: null,
  targetDepth: 0,
  stageIndex: 0,
  stageCount: 0,
  stageDepth: 0,
  completedDepth: 0,
  startClassification: null,
  live: null,
  error: null,
};

/** How often the live readout may refresh while the engine streams `info` lines. */
const LIVE_READOUT_INTERVAL_MS = 120;

interface AnalysisState {
  /** The engine that made the review on screen: "wasm" or "local:<id>". Reviews by different engines are not interchangeable. */
  engineKey: string;
  phase: AnalysisPhase;
  completed: number;
  total: number;
  /** Search depth of the pass currently running (0 when nothing is). */
  scanDepth: number;
  error: string | null;
  result: GameAnalysis | null;
  deepSearch: DeepSearchState;

  runAnalysis: (
    gameId: string,
    startFen: string,
    moveList: MoveListEntry[],
    opts?: RunOptions
  ) => Promise<void>;
  /** Re-verifies whatever's still below MAX_DEPTH among the critical plies
   *  of the current result — the user-facing "Deepen analysis" action. Only
   *  meaningful once a scan has finished, so it no-ops otherwise. */
  deepenFurther: (gameId: string, startFen: string, moveList: MoveListEntry[]) => Promise<void>;
  /** Looks at ONE move much harder than the review did, stage by stage up to
   *  `targetDepth`, re-judging it after every stage (see deep-search.ts). Needs
   *  a finished or stopped review of that game; no-ops while a scan or another
   *  Deep Search is running. Resolves when the search has ended (or was stopped). */
  deepSearchMove: (
    gameId: string,
    startFen: string,
    moveList: MoveListEntry[],
    plyIndex: number,
    targetDepth: number
  ) => Promise<void>;
  /** Stops a running Deep Search; the stages already finished stay applied. */
  stopDeepSearch: () => void;
  cancelAnalysis: () => void;
  reset: () => void;
}

function accuracyOf(moves: AnalyzedMove[]) {
  return gameAccuracy(moves);
}

/**
 * Runs the full-game scan on its own dedicated Stockfish worker, separate
 * from the manual position-explorer panel's (see engine-panel.tsx) —
 * simpler than sharing one engine across two independent UI surfaces, at
 * the cost of a second worker if both happen to run at once. Client and the
 * cancel flag live in this closure (created once, when the store module
 * loads) rather than as store state, since neither needs to trigger a
 * re-render.
 */
export const useAnalysisStore = create<AnalysisState>()((set, get) => {
  let client: StockfishClient | null = null;
  let cancelRequested = false;
  // Deep Search has its own cancel flag (Stop must never be mistaken for the
  // scan's), and a token: a search that was reset or replaced must not write
  // its late results over whatever the store holds now.
  let deepSearchCancelRequested = false;
  let deepSearchToken = 0;
  let deepSearchRun: Promise<void> | null = null;

  // The engine the shared client was made for. When the person picks another engine in the
  // settings, the next scan starts a client for it (never while a scan or Deep Search is running).
  let clientEngine = "wasm";

  function getClient(): StockfishClient {
    const wanted = engineKeyFor(useEngineSettings.getState(), "analysis");
    if (client && wanted !== clientEngine && !isScanning() && deepSearchRun === null) {
      client.terminate();
      client = null;
    }
    if (!client) {
      client = new StockfishClient("analysis");
      clientEngine = wanted;
    }
    return client;
  }

  function isScanning(): boolean {
    const { phase } = get();
    return phase === "quick" || phase === "deepen";
  }

  /** The one engine is needed by a scan: stops a running Deep Search (keeping
   *  its finished stages) and waits for it to let go of the engine. */
  async function settleDeepSearch(): Promise<void> {
    const run = deepSearchRun;
    if (!run) return;
    deepSearchCancelRequested = true;
    client?.stop();
    await run;
  }

  /** Applies one (re)computed move to the in-progress result, keyed to the
   *  game it belongs to so a late callback from a just-abandoned scan (the
   *  person loaded a new game mid-analysis) can never land on the wrong
   *  one. Safe as a plain index write: within analyzeGame/deepenMoves, index
   *  is always either the next sequential slot or an already-valid one, so
   *  this never leaves a hole in the array. */
  function applyMove(gameId: string, startFen: string, move: AnalyzedMove, index: number) {
    const current = get().result;
    const moves = current && current.gameId === gameId ? [...current.moves] : [];
    moves[index] = move;
    set({
      result: {
        gameId,
        startFen,
        moves,
        accuracy: accuracyOf(moves),
        // Never shows a shallower depth than the scan has already reached (a
        // neighbouring ply updated after a deepen pass can still hold a shallower "after").
        depth: Math.max(current && current.gameId === gameId ? current.depth : 0, move.evalAfter.depth),
      },
    });
  }

  return {
    engineKey: "wasm",
    phase: "idle",
    completed: 0,
    total: 0,
    scanDepth: 0,
    error: null,
    result: null,
    deepSearch: IDLE_DEEP_SEARCH,

    runAnalysis: async (gameId, startFen, moveList, opts) => {
      // The opening-name table doubles as the Book list; wait for it so every
      // move is judged against the same list. (Skipped when none is registered.)
      if (bookNeedsLoading()) await ensureBookLoaded();
      if (isScanning()) return;
      if (deepSearchRun) {
        await settleDeepSearch();
        if (isScanning()) return; // another scan started while this one waited
      }
      cancelRequested = false;
      const bump = opts?.thorough ? THOROUGH_DEPTH_BUMP : 0;
      const quickDepth = QUICK_DEPTH + bump;
      const deepDepth = DEEP_DEPTH + bump;

      set({
        phase: "quick",
        completed: 0,
        total: moveList.length + 1,
        scanDepth: quickDepth,
        error: null,
        result: { gameId, startFen, moves: [], accuracy: { white: 100, black: 100 }, depth: quickDepth },
        // A new review replaces every result, so a Deep Search summary of the old one no longer describes anything.
        deepSearch: IDLE_DEEP_SEARCH,
      });

      try {
        const result = await analyzeGame({
          gameId,
          startFen,
          moveList,
          client: getClient(),
          quickDepth,
          deepDepth,
          onMove: (move, index) => applyMove(gameId, startFen, move, index),
          onProgress: (completed, total, phase) =>
            set({ completed, total, phase, scanDepth: phase === "quick" ? quickDepth : deepDepth }),
          isCancelled: () => cancelRequested,
        });
        set({ phase: cancelRequested ? "cancelled" : "done", result, scanDepth: 0, engineKey: getClient().getEngineKey() });
      } catch (err) {
        set({ phase: "error", scanDepth: 0, error: err instanceof Error ? err.message : "Analysis failed." });
      }
    },

    deepenFurther: async (gameId, startFen, moveList) => {
      if (isScanning()) return;
      if (deepSearchRun) {
        await settleDeepSearch();
        if (isScanning()) return;
      }
      // Read only now: a Deep Search that was just stopped may have updated the result.
      const existing = get().result;
      if (!existing || existing.gameId !== gameId || existing.moves.length === 0) return;

      // Same targeting deepenMoves will use (and the panel's button uses to
      // decide whether to show at all) — with nothing to re-check there is
      // no point spinning the engine up.
      const pending = selectDeepenTargets(existing.moves, MAX_DEPTH).length;
      if (pending === 0) return;

      cancelRequested = false;
      set({ phase: "deepen", completed: 0, total: pending, scanDepth: MAX_DEPTH, error: null, deepSearch: IDLE_DEEP_SEARCH });

      try {
        const moves = await deepenMoves({
          startFen,
          moveList,
          moves: existing.moves,
          client: getClient(),
          depth: MAX_DEPTH,
          onlyCritical: true,
          onMove: (move, index) => applyMove(gameId, startFen, move, index),
          onProgress: (completed, total) => set({ completed, total, phase: "deepen" }),
          isCancelled: () => cancelRequested,
        });
        set({
          phase: cancelRequested ? "cancelled" : "done",
          result: { gameId, startFen, moves, accuracy: accuracyOf(moves), depth: MAX_DEPTH },
          scanDepth: 0,
        });
      } catch (err) {
        set({ phase: "error", scanDepth: 0, error: err instanceof Error ? err.message : "Analysis failed." });
      }
    },

    deepSearchMove: async (gameId, startFen, moveList, plyIndex, targetDepth) => {
      // One engine: never alongside a scan or another Deep Search.
      if (isScanning() || deepSearchRun) return;
      const existing = get().result;
      if (!existing || existing.gameId !== gameId) return;
      const first = existing.moves[plyIndex];
      if (!first) return;
      const startDepth = Math.min(first.evalBefore.depth, first.evalAfter.depth);
      const stageCount = planDeepSearchStages(startDepth, targetDepth).length;
      if (stageCount === 0) return; // already at least that deep

      const token = ++deepSearchToken;
      const isCurrent = () => token === deepSearchToken;
      deepSearchCancelRequested = false;
      set({
        deepSearch: {
          ...IDLE_DEEP_SEARCH,
          status: "running",
          gameId,
          plyIndex,
          targetDepth,
          stageCount,
          completedDepth: startDepth,
          startClassification: first.classification,
        },
      });

      const engine = getClient();
      // The live readout: only what the engine says about the position now being searched.
      let liveFen: string | null = null;
      let lastLiveAt = 0;
      const unsubscribe = engine.onEvaluation((evaluation) => {
        if (!isCurrent() || evaluation.fen !== liveFen) return;
        const now = Date.now();
        if (now - lastLiveAt < LIVE_READOUT_INTERVAL_MS) return;
        lastLiveAt = now;
        const { deepSearch } = get();
        if (deepSearch.status !== "running" || !deepSearch.live) return;
        const line = topLine(evaluation);
        set({ deepSearch: { ...deepSearch, live: { ...deepSearch.live, depth: line?.depth ?? evaluation.depth, line } } });
      });

      const finish = (status: DeepSearchStatus, error: string | null, completedDepth?: number) => {
        if (!isCurrent()) return;
        set((s) => ({
          deepSearch: {
            ...s.deepSearch,
            status,
            error,
            live: null,
            completedDepth: completedDepth ?? s.deepSearch.completedDepth,
          },
        }));
      };

      const run = (async () => {
        try {
          // Boot the engine BEFORE the first search: a Stop pressed while it loads
          // is then seen by the search's first check, instead of being lost
          // (client.stop() does nothing until a search is actually running).
          await engine.init();
          const outcome = await runDeepSearch({
            startFen,
            moveList,
            moves: existing.moves,
            plyIndex,
            client: engine,
            targetDepth,
            onSearch: (step) => {
              if (!isCurrent()) return;
              liveFen = step.fen;
              lastLiveAt = 0;
              set((s) => ({
                deepSearch: {
                  ...s.deepSearch,
                  stageIndex: step.stage,
                  stageCount: step.stageCount,
                  stageDepth: step.depth,
                  live: { role: step.role, fen: step.fen, depth: 0, line: null },
                },
              }));
            },
            onStage: (stage) => {
              const current = get().result;
              if (!isCurrent() || !current || current.gameId !== gameId) return;
              set((s) => ({
                result: {
                  gameId,
                  startFen,
                  moves: stage.moves,
                  accuracy: accuracyOf(stage.moves),
                  depth: Math.max(current.depth, stage.completedDepth),
                },
                deepSearch: { ...s.deepSearch, completedDepth: stage.completedDepth },
              }));
            },
            isCancelled: () => deepSearchCancelRequested || !isCurrent() || get().result?.gameId !== gameId,
          });
          if (outcome.failed) finish("error", "The engine did not return an evaluation.", outcome.completedDepth);
          else finish(outcome.cancelled ? "stopped" : "done", null, outcome.completedDepth);
        } catch (err) {
          finish("error", err instanceof Error ? err.message : "Deep search failed.");
        } finally {
          unsubscribe();
        }
      })();

      deepSearchRun = run;
      void run.finally(() => {
        if (deepSearchRun === run) deepSearchRun = null;
      });
      await run;
    },

    stopDeepSearch: () => {
      if (!deepSearchRun) return;
      deepSearchCancelRequested = true;
      client?.stop();
    },

    cancelAnalysis: () => {
      cancelRequested = true;
      // client.stop() ends WHATEVER search is running early; a Deep Search must see that as a stop, not as a result.
      deepSearchCancelRequested = true;
      client?.stop();
    },

    reset: () => {
      if (deepSearchRun) {
        deepSearchCancelRequested = true;
        client?.stop();
      }
      deepSearchToken++; // a search still unwinding writes nothing from here on
      set({
        phase: "idle",
        completed: 0,
        total: 0,
        scanDepth: 0,
        error: null,
        result: null,
        deepSearch: IDLE_DEEP_SEARCH,
      });
    },
  };
});
