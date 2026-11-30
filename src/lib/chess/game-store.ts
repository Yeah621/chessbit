"use client";

import { create } from "zustand";
import { Chess, type Square } from "chess.js";

import type { BoardOrientation, GameSource, MoveListEntry } from "@/types/chess";
import { sampleGames } from "./sample-games";

export const START_FEN =
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** A fresh identifier for each "load a game" action — lets stored analysis
 *  (see analysis-store.ts / isAnalysisCurrent) recognize a newly loaded game
 *  even when it happens to start from the same FEN as the previous one
 *  (e.g. two standard-start games), which comparing FENs alone can't do. */
function newGameId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `game-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Given a chess.js instance that already has a game loaded into it (via
 * loadPgn), returns the game's true starting FEN (which may be a custom
 * [FEN] setup, not just the standard start) plus a move list where every
 * entry already carries the resulting FEN. Deliberately unwinds `loaded`
 * via undo() to find the start — callers must treat `loaded` as consumed
 * afterwards, never reused.
 */
function extractGame(loaded: Chess): { startFen: string; moveList: MoveListEntry[] } {
  const verbose = loaded.history({ verbose: true });

  for (let i = 0; i < verbose.length; i++) {
    loaded.undo();
  }
  const startFen = loaded.fen();

  // Derived from the position at each step (via .turn() and the FEN's own
  // fullmove counter) rather than assumed from array-index parity — parity
  // alone silently mislabels every ply's color and move number whenever a
  // game is loaded from a FEN/PGN where Black moves first.
  const replay = new Chess(startFen);
  const moveList: MoveListEntry[] = verbose.map((move) => {
    const color = replay.turn();
    const moveNumber = Number.parseInt(replay.fen().split(" ")[5] ?? "1", 10) || 1;
    replay.move({ from: move.from, to: move.to, promotion: move.promotion });
    return {
      moveNumber,
      color,
      san: move.san,
      fen: replay.fen(),
      from: move.from,
      to: move.to,
      captured: move.captured,
      promotion: move.promotion,
    };
  });

  return { startFen, moveList };
}

interface GameState {
  /** Changes every time a new game is loaded (PGN/FEN/sample/new game) —
   *  see newGameId(). Does not change when branching off with makeMove,
   *  since that's still exploring the same loaded game. */
  gameId: string;
  startFen: string;
  moveList: MoveListEntry[];
  /** -1 = start position; otherwise the index into moveList of the ply being viewed. */
  currentMoveIndex: number;
  currentFen: string;
  orientation: BoardOrientation;
  source: GameSource | null;
  gameLabel: string | null;
  /** The tags of the PGN the game was loaded from (Event, White, Date, ...); empty for any other source. */
  headers: Record<string, string>;
  loadError: string | null;

  loadPgn: (pgn: string) => void;
  loadFen: (fen: string) => void;
  loadSample: (id: string) => void;
  newGame: () => void;

  goToPly: (index: number) => void;
  stepBackward: () => void;
  stepForward: () => void;
  goToStart: () => void;
  goToEnd: () => void;
  flipBoard: () => void;

  /** Plays a move from the position currently being viewed, branching off
   *  (truncating) any moves after it — lets you explore "what if" lines
   *  while reviewing a loaded game. Returns false for an illegal move. */
  makeMove: (from: Square, to: Square, promotion?: string) => boolean;

  clearError: () => void;
}

export const useGameStore = create<GameState>()((set, get) => ({
  gameId: newGameId(),
  startFen: START_FEN,
  moveList: [],
  currentMoveIndex: -1,
  currentFen: START_FEN,
  orientation: "white",
  source: null,
  gameLabel: null,
  headers: {},
  loadError: null,

  loadPgn: (pgnText: string) => {
    if (!pgnText.trim()) {
      set({ loadError: "Paste a PGN first." });
      return;
    }
    try {
      const chess = new Chess();
      chess.loadPgn(pgnText.trim());
      const headers = chess.header();
      const { startFen, moveList } = extractGame(chess);
      const label =
        headers.White && headers.Black
          ? `${headers.White} vs ${headers.Black}`
          : null;
      // Kept for the annotated PGN export (only real text values: chess.js may hand back null for an unset tag).
      const tags: Record<string, string> = {};
      for (const [name, value] of Object.entries(headers)) {
        if (typeof value === "string") tags[name] = value;
      }

      set({
        gameId: newGameId(),
        startFen,
        moveList,
        currentMoveIndex: moveList.length - 1,
        currentFen: moveList.length > 0 ? moveList[moveList.length - 1]!.fen : startFen,
        source: "pgn",
        gameLabel: label,
        headers: tags,
        loadError: null,
      });
    } catch (err) {
      set({
        loadError:
          err instanceof Error
            ? `Couldn't read that PGN: ${err.message}`
            : "Couldn't read that PGN.",
      });
    }
  },

  loadFen: (fenText: string) => {
    if (!fenText.trim()) {
      set({ loadError: "Paste a FEN first." });
      return;
    }
    try {
      const chess = new Chess(fenText.trim());
      const fen = chess.fen();
      set({
        gameId: newGameId(),
        startFen: fen,
        moveList: [],
        currentMoveIndex: -1,
        currentFen: fen,
        source: "fen",
        gameLabel: null,
        headers: {},
        loadError: null,
      });
    } catch (err) {
      set({
        loadError:
          err instanceof Error
            ? `That doesn't look like a valid FEN: ${err.message}`
            : "That doesn't look like a valid FEN.",
      });
    }
  },

  loadSample: (id: string) => {
    const sample = sampleGames.find((g) => g.id === id);
    if (!sample) {
      set({ loadError: "Couldn't find that sample game." });
      return;
    }
    get().loadPgn(sample.pgn);
    set({ source: "sample" });
  },

  newGame: () => {
    set({
      gameId: newGameId(),
      startFen: START_FEN,
      moveList: [],
      currentMoveIndex: -1,
      currentFen: START_FEN,
      source: "new-game",
      gameLabel: null,
      headers: {},
      loadError: null,
    });
  },

  goToPly: (index: number) => {
    const { moveList, startFen } = get();
    const clamped = Math.max(-1, Math.min(index, moveList.length - 1));
    set({
      currentMoveIndex: clamped,
      currentFen: clamped === -1 ? startFen : moveList[clamped]!.fen,
    });
  },
  stepBackward: () => get().goToPly(get().currentMoveIndex - 1),
  stepForward: () => get().goToPly(get().currentMoveIndex + 1),
  goToStart: () => get().goToPly(-1),
  goToEnd: () => get().goToPly(get().moveList.length - 1),

  flipBoard: () =>
    set((s) => ({ orientation: s.orientation === "white" ? "black" : "white" })),

  makeMove: (from, to, promotion) => {
    const { currentFen, currentMoveIndex, moveList } = get();
    const chess = new Chess(currentFen);
    // Read the mover's color and the move number from the actual position
    // before playing the move, rather than from the new index's array
    // parity (`newIndex % 2 === 0 ? "w" : "b"`). Parity alone assumes ply 0
    // is always White to move, which silently mislabels color and move
    // number for every move played from a custom position where Black
    // moves first (a FEN/PGN with a [SetUp]/[FEN] tag) — the same bug
    // extractGame() below was already fixed for; makeMove (branching off
    // to explore a line) needs the identical fix, not just the initial load.
    const moverColor = chess.turn();
    const moveNumber = Number.parseInt(currentFen.split(" ")[5] ?? "1", 10) || 1;
    let result;
    try {
      result = chess.move({ from, to, promotion: promotion ?? "q" });
    } catch {
      return false;
    }
    if (!result) return false;

    const newIndex = currentMoveIndex + 1;
    const entry: MoveListEntry = {
      moveNumber,
      color: moverColor,
      san: result.san,
      fen: chess.fen(),
      from: result.from,
      to: result.to,
      captured: result.captured,
      promotion: result.promotion,
    };

    const nextList = [...moveList.slice(0, newIndex), entry];
    // The loaded game's recorded result no longer describes the line being
    // explored (the annotated PGN export would otherwise carry it over).
    const { headers } = get();
    set({
      moveList: nextList,
      currentMoveIndex: nextList.length - 1,
      currentFen: entry.fen,
      headers: headers.Result ? { ...headers, Result: "*" } : headers,
      loadError: null,
    });
    return true;
  },

  clearError: () => set({ loadError: null }),
}));
