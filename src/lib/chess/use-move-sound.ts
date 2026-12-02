"use client";

import { useEffect } from "react";

import { playSound, prepareSound } from "@/lib/sound";
import type { MoveListEntry } from "@/types/chess";
import { useBoardUiStore } from "./board-ui-store";
import { useGameStore } from "./game-store";

type GameSnapshot = ReturnType<typeof useGameStore.getState>;

/** Where the board is, in the terms the sound needs: which ply, and the move that led there. */
function describe(state: GameSnapshot) {
  const variation = state.variation;
  const cursor = variation ? variation.cursor : -1;
  const entry: MoveListEntry | undefined = variation
    ? variation.cursor >= 0
      ? variation.moves[variation.cursor]
      : undefined
    : state.currentMoveIndex >= 0
      ? state.moveList[state.currentMoveIndex]
      : undefined;
  return { inVariation: variation !== null, cursor, index: state.currentMoveIndex, entry };
}

/**
 * Plays the move or capture sound whenever the position on the board changes
 * by navigation or by playing a move — not when a whole new game is loaded.
 * Stepping BACK over a capture sounds like that capture too, as on Chess.com.
 *
 * It listens to the store directly rather than rendering from it, so a held
 * arrow key doesn't cost a React render per step.
 */
export function useMoveSound() {
  useEffect(() => {
    const prime = () => void prepareSound();
    window.addEventListener("pointerdown", prime, { once: true });
    window.addEventListener("keydown", prime, { once: true });
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, []);

  useEffect(() => {
    return useGameStore.subscribe((state, previous) => {
      if (state.gameId !== previous.gameId) return;
      if (state.currentFen === previous.currentFen) return;
      if (!useBoardUiStore.getState().soundOn) return;

      const now = describe(state);
      const before = describe(previous);
      const steppedBack =
        (now.inVariation && before.inVariation && now.cursor < before.cursor) ||
        (!now.inVariation && !before.inVariation && now.index < before.index) ||
        (before.inVariation && !now.inVariation);
      const entry = steppedBack ? before.entry : now.entry;
      playSound(entry?.captured ? "capture" : "move");
    });
  }, []);
}
