"use client";

import { useGameStore } from "@/lib/chess/game-store";
import { stopPlayback, togglePlayback } from "@/lib/chess/playback";
import { isPlayLocked } from "@/lib/play/play-store";

export type ControlKey = "first" | "prev" | "play" | "next" | "last" | "flip";

/** Every board control, run the same way from the control bar and the floating quick controls. */
export function runControl(key: ControlKey): void {
  // A game against the engine cannot be stepped through; only the board can be flipped.
  if (isPlayLocked() && key !== "flip") return;
  const game = useGameStore.getState();
  // Auto-play stops on any manual step; only Play itself and Flip leave it running.
  if (key !== "play" && key !== "flip") stopPlayback();
  switch (key) {
    case "first":
      game.goToStart();
      break;
    case "prev":
      game.stepBackward();
      break;
    case "next":
      game.stepForward();
      break;
    case "last":
      game.goToEnd();
      break;
    case "flip":
      game.flipBoard();
      break;
    case "play":
      togglePlayback();
      break;
  }
}

/** Where the person is in the line on screen: the open "what if" line, or the game. */
export function useLineEnds() {
  const moveCount = useGameStore((s) => s.moveList.length);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const variation = useGameStore((s) => s.variation);
  const atStart = variation ? false : currentMoveIndex === -1;
  const atEnd = variation
    ? variation.cursor === variation.moves.length - 1
    : currentMoveIndex === moveCount - 1 || moveCount === 0;
  return { atStart, atEnd, moveCount, position: currentMoveIndex + 1 };
}
