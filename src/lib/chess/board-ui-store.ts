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
  id: "theme" | "green" | "brown" | "blue" | "slate" | "pink" | "mint";
  label: string;
  light: string;
  dark: string;
}

export const BOARD_PALETTES: readonly BoardPalette[] = [
  // Follows the theme: the colors come from --board-lt / --board-dk in globals.css
  // (classic green in Terang and Gelap, candy pink in Neo).
  { id: "theme", label: "Ikuti tema", light: "var(--board-lt)", dark: "var(--board-dk)" },
  { id: "green", label: "Hijau", light: "#eeeed2", dark: "#769656" },
  { id: "brown", label: "Cokelat", light: "#f0d9b5", dark: "#b58863" },
  { id: "blue", label: "Biru", light: "#dee3e6", dark: "#8ca2ad" },
  { id: "slate", label: "Abu-abu", light: "#cfd4e2", dark: "#6b7a99" },
  { id: "pink", label: "Pink", light: "#fff4f9", dark: "#f48cbb" },
  { id: "mint", label: "Mint", light: "#f6fff9", dark: "#46b97a" },
];
export type BoardColorId = BoardPalette["id"];

/**
 * How move arrows are drawn: Redup (thin and faded, for a quiet board), Biasa
 * (the everyday weight) and Tebal (thick and solid, for being seen at a
 * glance). `width` is the shaft thickness as a share of a square;
 * react-chessboard wants its inverse (`arrowWidthDenominator`).
 */
export const ARROW_STYLES = {
  Redup: { width: 0.12, opacity: 0.45 },
  Biasa: { width: 0.17, opacity: 0.85 },
  Tebal: { width: 0.27, opacity: 0.97 },
} as const;
export type ArrowStyleId = keyof typeof ARROW_STYLES;
export const ARROW_STYLE_IDS = Object.keys(ARROW_STYLES) as ArrowStyleId[];

/** Search depths the live engine offers (the Engine tab's chips). */
export const ENGINE_DEPTHS = [14, 18, 22] as const;
/** How many engine lines (and arrows) can be shown at once. */
export const ENGINE_LINE_CHOICES = [1, 2, 3, 4, 5] as const;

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
  /** Show the "Kenapa brilian?" explanation under a Brilliant or Great move (collapsed when off). */
  showMoveExplanation: boolean;
  /** A live Stockfish searches the position on the board (separate from the game review). */
  liveEngine: boolean;
  /** Draw the live engine's recommended moves as arrows on the board. */
  showEngineArrows: boolean;
  /** How many of the engine's best lines the live engine reports, and so how many arrows. */
  engineLines: number;
  /** The depth the live engine searches to. */
  engineDepth: number;
  /** Auto-play is stepping through the game. Never persisted. */
  playing: boolean;

  setPieceSet: (set: PieceSetId) => void;
  setBoardColor: (color: BoardColorId) => void;
  setArrowStyle: (style: ArrowStyleId) => void;
  setShowArrows: (show: boolean) => void;
  setShowBadges: (show: boolean) => void;
  setSoundOn: (on: boolean) => void;
  setShowBestAlternative: (show: boolean) => void;
  setShowMoveExplanation: (show: boolean) => void;
  setLiveEngine: (on: boolean) => void;
  setShowEngineArrows: (show: boolean) => void;
  setEngineLines: (lines: number) => void;
  setEngineDepth: (depth: number) => void;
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
  "showMoveExplanation",
  "liveEngine",
  "showEngineArrows",
  "engineLines",
  "engineDepth",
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
  if (typeof s.arrowStyle === "string") {
    // Names from an earlier version keep their meaning: Modern was the everyday weight, Tipis the thin one.
    const renamed: Record<string, ArrowStyleId> = { Modern: "Biasa", Tipis: "Redup" };
    if (s.arrowStyle in ARROW_STYLES) clean.arrowStyle = s.arrowStyle as ArrowStyleId;
    else if (s.arrowStyle in renamed) clean.arrowStyle = renamed[s.arrowStyle];
  }
  for (const key of [
    "showArrows",
    "showBadges",
    "soundOn",
    "showBestAlternative",
    "showMoveExplanation",
    "liveEngine",
    "showEngineArrows",
  ] as const) {
    if (typeof s[key] === "boolean") clean[key] = s[key] as boolean;
  }
  if (typeof s.engineLines === "number" && (ENGINE_LINE_CHOICES as readonly number[]).includes(s.engineLines)) {
    clean.engineLines = s.engineLines;
  }
  if (typeof s.engineDepth === "number" && (ENGINE_DEPTHS as readonly number[]).includes(s.engineDepth)) {
    clean.engineDepth = s.engineDepth;
  }
  return clean;
}

export const useBoardUiStore = create<BoardUiState>()(
  persist(
    (set) => ({
      pieceSet: "cburnett",
      boardColor: "theme",
      arrowStyle: "Biasa",
      showArrows: true,
      showBadges: true,
      soundOn: true,
      showBestAlternative: true,
      showMoveExplanation: true,
      liveEngine: true,
      showEngineArrows: true,
      engineLines: 3,
      engineDepth: 18,
      playing: false,

      setPieceSet: (pieceSet) => set({ pieceSet }),
      setBoardColor: (boardColor) => set({ boardColor }),
      setArrowStyle: (arrowStyle) => set({ arrowStyle }),
      setShowArrows: (showArrows) => set({ showArrows }),
      setShowBadges: (showBadges) => set({ showBadges }),
      setSoundOn: (soundOn) => set({ soundOn }),
      setShowBestAlternative: (showBestAlternative) => set({ showBestAlternative }),
      setShowMoveExplanation: (showMoveExplanation) => set({ showMoveExplanation }),
      setLiveEngine: (liveEngine) => set({ liveEngine }),
      setShowEngineArrows: (showEngineArrows) => set({ showEngineArrows }),
      setEngineLines: (engineLines) => set({ engineLines }),
      setEngineDepth: (engineDepth) => set({ engineDepth }),
      setPlaying: (playing) => set({ playing }),
    }),
    {
      name: "chesslens-view-prefs",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true,
      // v1: the board color now follows the theme by default; a saved "green"
      // (the old default) becomes "theme" so the Neo board shows up too.
      version: 1,
      migrate: (persisted, version) => {
        if (version < 1 && typeof persisted === "object" && persisted !== null) {
          const saved = persisted as Record<string, unknown>;
          if (saved.boardColor === "green") return { ...saved, boardColor: "theme" } as never;
        }
        return persisted as never;
      },
      partialize: (state) =>
        Object.fromEntries(PERSISTED_KEYS.map((key) => [key, state[key]])) as Pick<BoardUiState, (typeof PERSISTED_KEYS)[number]>,
      merge: (saved, current) => ({ ...current, ...sanitize(saved) }),
    }
  )
);

export function paletteOf(id: BoardColorId): BoardPalette {
  return BOARD_PALETTES.find((p) => p.id === id) ?? BOARD_PALETTES[0]!;
}
