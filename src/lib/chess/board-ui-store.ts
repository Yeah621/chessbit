"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

/**
 * Everything about how the board LOOKS and sounds, kept apart from the game
 * itself (game-store.ts): the piece set, the square colors, how the move
 * arrows are drawn, whether arrows / classification badges / sound are on.
 * Persisted so a chosen look sticks across reloads, the same way the theme
 * does.
 *
 * Hydration is deliberately manual (`skipHydration`; the workspace calls
 * `useBoardUiStore.persist.rehydrate()` after mount). Reading localStorage
 * while the store is being created would make the first client render
 * differ from the server's and trip React's hydration check.
 */

/** Folder names under public/pieces/, in the order the settings popover shows them. */
export const PIECE_SETS = ["cburnett", "merida", "alpha", "staunty", "cardinal", "pirouetti", "kosal"] as const;
export type PieceSetId = (typeof PIECE_SETS)[number];

export const PIECE_SET_LABEL: Record<PieceSetId, string> = {
  cburnett: "Cburnett",
  merida: "Merida",
  alpha: "Alpha",
  staunty: "Staunty",
  cardinal: "Cardinal",
  pirouetti: "Pirouetti",
  kosal: "Kosal",
};

export interface BoardPalette {
  id: "green" | "brown" | "blue" | "slate";
  label: string;
  light: string;
  dark: string;
}

export const BOARD_PALETTES: readonly BoardPalette[] = [
  { id: "green", label: "Hijau", light: "#eeeed2", dark: "#769656" },
  { id: "brown", label: "Cokelat", light: "#f0d9b5", dark: "#b58863" },
  { id: "blue", label: "Biru", light: "#dee3e6", dark: "#8ca2ad" },
  { id: "slate", label: "Abu-abu", light: "#cfd4e2", dark: "#6b7a99" },
];
export type BoardColorId = BoardPalette["id"];

/**
 * How move arrows are drawn. `width` is the shaft thickness as a share of a
 * square; react-chessboard wants its inverse (`arrowWidthDenominator`).
 */
export const ARROW_STYLES = {
  Modern: { width: 0.16, opacity: 0.75 },
  Tipis: { width: 0.08, opacity: 0.9 },
  Tebal: { width: 0.24, opacity: 0.6 },
} as const;
export type ArrowStyleId = keyof typeof ARROW_STYLES;
export const ARROW_STYLE_IDS = Object.keys(ARROW_STYLES) as ArrowStyleId[];

interface BoardUiState {
  pieceSet: PieceSetId;
  boardColor: BoardColorId;
  arrowStyle: ArrowStyleId;
  /** Draw the arrow of the move just played (and the better move, when one exists). */
  showArrows: boolean;
  /** Pin the classification badge to the square a move landed on. */
  showBadges: boolean;
  soundOn: boolean;
  /** Draw a green arrow for the move that should have been played, on moves the
   *  review flagged (inaccuracy / mistake / miss / blunder). */
  showBestAlternative: boolean;
  /** Auto-play is stepping through the game. Never persisted. */
  playing: boolean;

  setPieceSet: (set: PieceSetId) => void;
  setBoardColor: (color: BoardColorId) => void;
  setArrowStyle: (style: ArrowStyleId) => void;
  setShowArrows: (show: boolean) => void;
  setShowBadges: (show: boolean) => void;
  setSoundOn: (on: boolean) => void;
  setShowBestAlternative: (show: boolean) => void;
  setPlaying: (playing: boolean) => void;
}

const PERSISTED_KEYS = [
  "pieceSet",
  "boardColor",
  "arrowStyle",
  "showArrows",
  "showBadges",
  "soundOn",
  "showBestAlternative",
] as const;

/** Keeps only well-formed saved values, so a stale or hand-edited entry can't break the board. */
function sanitize(saved: unknown): Partial<BoardUiState> {
  if (typeof saved !== "object" || saved === null) return {};
  const s = saved as Record<string, unknown>;
  const clean: Partial<BoardUiState> = {};
  if (typeof s.pieceSet === "string" && (PIECE_SETS as readonly string[]).includes(s.pieceSet)) {
    clean.pieceSet = s.pieceSet as PieceSetId;
  }
  if (typeof s.boardColor === "string" && BOARD_PALETTES.some((p) => p.id === s.boardColor)) {
    clean.boardColor = s.boardColor as BoardColorId;
  }
  if (typeof s.arrowStyle === "string" && s.arrowStyle in ARROW_STYLES) {
    clean.arrowStyle = s.arrowStyle as ArrowStyleId;
  }
  for (const key of ["showArrows", "showBadges", "soundOn", "showBestAlternative"] as const) {
    if (typeof s[key] === "boolean") clean[key] = s[key] as boolean;
  }
  return clean;
}

export const useBoardUiStore = create<BoardUiState>()(
  persist(
    (set) => ({
      pieceSet: "cburnett",
      boardColor: "green",
      arrowStyle: "Modern",
      showArrows: true,
      showBadges: true,
      soundOn: true,
      showBestAlternative: true,
      playing: false,

      setPieceSet: (pieceSet) => set({ pieceSet }),
      setBoardColor: (boardColor) => set({ boardColor }),
      setArrowStyle: (arrowStyle) => set({ arrowStyle }),
      setShowArrows: (showArrows) => set({ showArrows }),
      setShowBadges: (showBadges) => set({ showBadges }),
      setSoundOn: (soundOn) => set({ soundOn }),
      setShowBestAlternative: (showBestAlternative) => set({ showBestAlternative }),
      setPlaying: (playing) => set({ playing }),
    }),
    {
      name: "chesslens-view-prefs",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      partialize: (state) =>
        Object.fromEntries(PERSISTED_KEYS.map((key) => [key, state[key]])) as Pick<BoardUiState, (typeof PERSISTED_KEYS)[number]>,
      merge: (saved, current) => ({ ...current, ...sanitize(saved) }),
    }
  )
);

export function paletteOf(id: BoardColorId): BoardPalette {
  return BOARD_PALETTES.find((p) => p.id === id) ?? BOARD_PALETTES[0]!;
}
