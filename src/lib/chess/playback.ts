"use client";

import { useEffect } from "react";

import { useBoardUiStore } from "./board-ui-store";
import { useGameStore } from "./game-store";

/** One step of auto-play, in milliseconds. */
const STEP_MS = 1000;

function atEndOfLine(): boolean {
  const { variation, currentMoveIndex, moveList } = useGameStore.getState();
  return variation ? variation.cursor >= variation.moves.length - 1 : currentMoveIndex >= moveList.length - 1;
}

/** Starts auto-play (from the beginning when the line is already at its end) or stops it. */
export function togglePlayback(): void {
  const ui = useBoardUiStore.getState();
  if (ui.playing) {
    ui.setPlaying(false);
    return;
  }
  if (atEndOfLine()) useGameStore.getState().goToStart();
  ui.setPlaying(true);
}

export function stopPlayback(): void {
  const ui = useBoardUiStore.getState();
  if (ui.playing) ui.setPlaying(false);
}

/** Starts auto-play from wherever the board is, leaving it running when it already is (unlike `togglePlayback`). */
export function startPlayback(): void {
  const ui = useBoardUiStore.getState();
  if (!ui.playing) ui.setPlaying(true);
}

/** Mounted once: steps the game forward while auto-play is on, and stops it at the end or on a new game. */
export function useAutoplay() {
  const playing = useBoardUiStore((s) => s.playing);
  const gameId = useGameStore((s) => s.gameId);

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      if (atEndOfLine()) {
        stopPlayback();
        return;
      }
      useGameStore.getState().stepForward();
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [playing]);

  useEffect(() => {
    stopPlayback();
  }, [gameId]);
}
