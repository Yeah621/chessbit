"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * The board's default size is already "as large as the layout allows" —
 * the board column is a fluid `1fr` grid track next to a fixed sidebar, so
 * at 100% it's already filling all the space it can without pushing the
 * sidebar around. Scaling *down* from there is the meaningful, always-safe
 * direction (a smaller board on a big monitor, or to see more of the
 * panel at once); 100% remains available as the natural ceiling. Persisted
 * so a chosen size sticks across reloads, the same way the theme does.
 */
export const MIN_BOARD_SCALE = 0.5;
export const MAX_BOARD_SCALE = 1;
const DEFAULT_BOARD_SCALE = 1;
const SCALE_STEP = 0.05;

interface BoardUiState {
  boardScale: number;
  setBoardScale: (scale: number) => void;
  nudgeBoardScale: (direction: 1 | -1) => void;
  resetBoardScale: () => void;
  /** Draw a green arrow for the move that should have been played, on moves the
   *  review flagged (inaccuracy / mistake / miss / blunder). */
  showBestAlternative: boolean;
  setShowBestAlternative: (show: boolean) => void;
}

function clampScale(scale: number): number {
  if (Number.isNaN(scale)) return DEFAULT_BOARD_SCALE;
  return Math.min(MAX_BOARD_SCALE, Math.max(MIN_BOARD_SCALE, scale));
}

export const useBoardUiStore = create<BoardUiState>()(
  persist(
    (set, get) => ({
      boardScale: DEFAULT_BOARD_SCALE,
      setBoardScale: (scale) => set({ boardScale: clampScale(scale) }),
      nudgeBoardScale: (direction) =>
        set({ boardScale: clampScale(get().boardScale + direction * SCALE_STEP) }),
      resetBoardScale: () => set({ boardScale: DEFAULT_BOARD_SCALE }),
      showBestAlternative: true,
      setShowBestAlternative: (show) => set({ showBestAlternative: show }),
    }),
    {
      name: "chess-analysis-board-scale",
      // Only the settings themselves are worth persisting — everything else
      // this store could ever grow (actions) is derived at load time, not data.
      partialize: (state) => ({ boardScale: state.boardScale, showBestAlternative: state.showBestAlternative }),
    }
  )
);
