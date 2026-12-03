"use client";

import { useEffect, useRef } from "react";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { useLiveEngineStore } from "@/lib/engine/live-engine-store";
import { useStockfish } from "@/lib/engine/use-stockfish";

/** A new position is searched this long after the last step, so holding an arrow key doesn't restart the engine every ply. */
const SEARCH_DELAY_MS = 120;
/** The shared evaluation is refreshed at most this often; the engine can report many lines per second. */
const PUBLISH_EVERY_MS = 150;

/**
 * Runs Stockfish on the position on the board and publishes what it finds to
 * the live-engine store as the search deepens — the "real-time" engine lines
 * and arrows. It waits (without losing its place) while a game review or a
 * Deep Search is running, so they have the CPU to themselves.
 */
function LiveEngineRunner() {
  const depth = useBoardUiStore((s) => s.engineDepth);
  const lines = useBoardUiStore((s) => s.engineLines);
  const currentFen = useGameStore((s) => s.currentFen);
  const phase = useAnalysisStore((s) => s.phase);
  const deepSearchStatus = useAnalysisStore((s) => s.deepSearch.status);
  const busy = phase === "quick" || phase === "deepen" || deepSearchStatus === "running";

  const { status, evaluation, analyze, stop, setMultiPv } = useStockfish();

  // Search the position on the board (after a beat, at the chosen depth and line count).
  useEffect(() => {
    if (busy) {
      stop();
      return;
    }
    setMultiPv(lines);
    const timer = window.setTimeout(() => analyze(currentFen, depth), SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [busy, currentFen, depth, lines, analyze, stop, setMultiPv]);

  // Publish, throttled: at most once per PUBLISH_EVERY_MS, with a trailing update so the last word always lands.
  const lastPublished = useRef(0);
  const trailing = useRef<number | null>(null);
  useEffect(() => {
    const publish = () => {
      lastPublished.current = Date.now();
      useLiveEngineStore.setState({ evaluation, status, paused: busy });
    };
    if (trailing.current !== null) window.clearTimeout(trailing.current);
    const wait = PUBLISH_EVERY_MS - (Date.now() - lastPublished.current);
    if (wait <= 0 || evaluation === null) {
      publish();
      trailing.current = null;
    } else {
      trailing.current = window.setTimeout(publish, wait);
    }
    return () => {
      if (trailing.current !== null) window.clearTimeout(trailing.current);
    };
  }, [evaluation, status, busy]);

  return null;
}

/**
 * Mount once. The engine (a Web Worker) exists only while "Engine langsung"
 * is on; turning it off ends the worker and clears what it published.
 */
export function LiveEngineHost() {
  const enabled = useBoardUiStore((s) => s.liveEngine);

  useEffect(() => {
    if (!enabled) useLiveEngineStore.setState({ evaluation: null, status: "idle", paused: false });
  }, [enabled]);

  return enabled ? <LiveEngineRunner /> : null;
}
