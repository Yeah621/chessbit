"use client";

import { create } from "zustand";
import { Chess, type Square } from "chess.js";

import type { BoardOrientation, GameSource, MoveListEntry } from "@/types/chess";
import { parsePgnClocks, type PlyClocks } from "./pgn-clocks";
import { detectVariant, normalizePgn, readHeaders, replayLeniently, splitPgnGames } from "./pgn-normalize";
import { sampleGames } from "./sample-games";
import {
  routeMove,
  setVariationCursor,
  startEngineLine,
  takeBackInVariation,
  variationExitPly,
  variationFen,
  type EngineLineRequest,
  type Variation,
} from "./variation";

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

/**
 * A board with no game on it to protect — blank, or set up from a bare FEN —
 * may have moves played straight onto its main line. A loaded game (PGN or
 * sample) may not: anything else the person plays goes into a "what if" line.
 */
function isFreePlay(source: GameSource | null, moveCount: number): boolean {
  return source === "new-game" || source === "fen" || moveCount === 0;
}

interface GameState {
  /** Changes every time a new game is loaded (PGN/FEN/sample/new game) —
   *  see newGameId(). Does not change when branching off with makeMove,
   *  since that's still exploring the same loaded game. */
  gameId: string;
  startFen: string;
  moveList: MoveListEntry[];
  /** -1 = start position; otherwise the index into moveList of the ply being viewed.
   *  While a "what if" line is open (see `variation`) this stays on the ply the
   *  line branches from, so the move list and graph keep pointing at it. */
  currentMoveIndex: number;
  /** The position on the board — the game's, or the what-if line's when one is open. */
  currentFen: string;
  /** The open "what if" line (Chess.com's alternative move), if any. It sits
   *  beside the game and never changes it. */
  variation: Variation | null;
  orientation: BoardOrientation;
  source: GameSource | null;
  gameLabel: string | null;
  /** The tags of the PGN the game was loaded from (Event, White, Date, ...); empty for any other source. */
  headers: Record<string, string>;
  /** Seconds on the mover's clock after each ply of `moveList`, read from the PGN's
   *  [%clk] comments; empty when the PGN carries none (or any other source). */
  clocks: PlyClocks;
  loadError: string | null;
  /** A note about a game that DID load (several games pasted, a bad move dropped), shown while that game is on the board. */
  loadNotice: { gameId: string; text: string } | null;

  loadPgn: (pgn: string) => void;
  loadFen: (fen: string) => void;
  loadSample: (id: string) => void;
  newGame: () => void;

  /** Jumps to a ply of the game itself — which closes any open "what if" line. */
  goToPly: (index: number) => void;
  stepBackward: () => void;
  stepForward: () => void;
  /** Always the start of the game (closing any "what if" line). */
  goToStart: () => void;
  /** The end of the line being viewed: the what-if line's last move while one is open. */
  goToEnd: () => void;
  flipBoard: () => void;

  /** Plays a move from the position on the board. If it is the game's next
   *  move the board just steps onto it; otherwise it opens (or continues) a
   *  "what if" line beside the game — the game and its review are never
   *  cut. Only a board with no game on it (blank or bare FEN) is extended
   *  directly. Returns false for an illegal move. */
  makeMove: (from: Square, to: Square, promotion?: string) => boolean;
  /** Moves within the open "what if" line (-1 = its branch point). */
  goToVariationPly: (cursor: number) => void;
  /** Puts a line the engine suggested (see explain-move.ts) on the board, at its
   *  branch point, as a "what if" line beside the game. Replaces any line that
   *  is open; the game and its review are untouched. False for a line with no moves. */
  openEngineLine: (line: EngineLineRequest) => boolean;
  /** Closes the "what if" line and returns to the game position it branched from
   *  (for a line the engine suggested: the move that line explains). */
  exitVariation: () => void;
  /** Takes back the last move played (and any after the cursor in a "what if"
   *  line). Returns false when there is nothing that may be taken back — a
   *  loaded game's own moves never are. */
  takeBack: () => boolean;

  clearError: () => void;
  dismissNotice: () => void;
}

export const useGameStore = create<GameState>()((set, get) => ({
  gameId: newGameId(),
  startFen: START_FEN,
  moveList: [],
  currentMoveIndex: -1,
  currentFen: START_FEN,
  variation: null,
  orientation: "white",
  source: null,
  gameLabel: null,
  headers: {},
  clocks: [],
  loadError: null,
  loadNotice: null,

  loadPgn: (pgnText: string) => {
    if (!pgnText.trim()) {
      set({ loadError: "Tempel PGN terlebih dahulu." });
      return;
    }

    // Text pasted from the web is often not strict PGN: several games at once, figurines,
    // "½-½", long dashes… Take the first game and repair what can be repaired (pgn-normalize.ts).
    const games = splitPgnGames(pgnText);
    const notes: string[] = [];
    if (games.length > 1) notes.push(`PGN berisi ${games.length} partai; yang dimuat adalah partai pertama.`);
    const text = normalizePgn(games[0] ?? pgnText);

    const variant = detectVariant(text);
    if (variant) {
      set({ loadError: `Varian "${variant}" belum didukung — yang bisa dianalisis hanya catur standar.`, loadNotice: null });
      return;
    }

    const apply = (chess: Chess, tags: Record<string, string>, clocksText: string, extraNotes: string[]) => {
      const { startFen, moveList } = extractGame(chess);
      const label = tags.White && tags.Black ? `${tags.White} vs ${tags.Black}` : null;
      // Clocks only count when there is exactly one per ply; anything else means
      // the comments and the moves disagree, and a wrong clock is worse than none.
      const parsedClocks = parsePgnClocks(clocksText);
      const clocks = parsedClocks.length === moveList.length ? parsedClocks : [];
      const gameId = newGameId();
      const allNotes = [...notes, ...extraNotes];
      set({
        gameId,
        startFen,
        moveList,
        currentMoveIndex: moveList.length - 1,
        currentFen: moveList.length > 0 ? moveList[moveList.length - 1]!.fen : startFen,
        source: "pgn",
        gameLabel: label,
        headers: tags,
        clocks,
        variation: null,
        loadError: null,
        loadNotice: allNotes.length > 0 ? { gameId, text: allNotes.join(" ") } : null,
      });
    };

    try {
      const chess = new Chess();
      chess.loadPgn(text);
      // Kept for the annotated PGN export (only real text values: chess.js may hand back null for an unset tag).
      const tags: Record<string, string> = {};
      for (const [name, value] of Object.entries(chess.header())) {
        if (typeof value === "string") tags[name] = value;
      }
      apply(chess, tags, text, []);
    } catch (err) {
      // Strict parsing refused it: play the moves one by one and keep everything up to the first bad one.
      const lenient = replayLeniently(text);
      if (lenient.plies >= 1) {
        const moveNo = Math.floor(lenient.plies / 2) + 1;
        const extra =
          lenient.stoppedAt === null
            ? []
            : [
                `Langkah "${lenient.stoppedAt}" (sekitar langkah ke-${moveNo}) tidak bisa dibaca atau tidak sah, jadi partai dimuat sampai ${lenient.plies} ply; sisanya diabaikan.`,
              ];
        apply(lenient.chess, readHeaders(text), text, extra);
        return;
      }
      set({
        loadError:
          err instanceof Error
            ? `Tidak bisa membaca PGN itu: ${err.message}`
            : "Tidak bisa membaca PGN itu.",
        loadNotice: null,
      });
    }
  },

  loadFen: (fenText: string) => {
    if (!fenText.trim()) {
      set({ loadError: "Tempel FEN terlebih dahulu." });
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
        clocks: [],
        variation: null,
        loadError: null,
      });
    } catch (err) {
      set({
        loadError:
          err instanceof Error
            ? `FEN itu tidak valid: ${err.message}`
            : "FEN itu tidak valid.",
      });
    }
  },

  loadSample: (id: string) => {
    const sample = sampleGames.find((g) => g.id === id);
    if (!sample) {
      set({ loadError: "Contoh partai itu tidak ditemukan." });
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
      clocks: [],
      variation: null,
      loadError: null,
    });
  },

  goToPly: (index: number) => {
    const { moveList, startFen } = get();
    const clamped = Math.max(-1, Math.min(index, moveList.length - 1));
    set({
      currentMoveIndex: clamped,
      currentFen: clamped === -1 ? startFen : moveList[clamped]!.fen,
      variation: null,
    });
  },
  stepBackward: () => {
    const { variation, currentMoveIndex } = get();
    if (variation && variation.cursor >= 0) {
      get().goToVariationPly(variation.cursor - 1);
      return;
    }
    // At the branch point (or in the game): one step back along the game.
    get().goToPly(currentMoveIndex - 1);
  },
  stepForward: () => {
    const { variation, currentMoveIndex } = get();
    if (variation) {
      get().goToVariationPly(variation.cursor + 1);
      return;
    }
    get().goToPly(currentMoveIndex + 1);
  },
  goToStart: () => get().goToPly(-1),
  goToEnd: () => {
    const { variation } = get();
    if (variation) {
      get().goToVariationPly(variation.moves.length - 1);
      return;
    }
    get().goToPly(get().moveList.length - 1);
  },

  flipBoard: () =>
    set((s) => ({ orientation: s.orientation === "white" ? "black" : "white" })),

  goToVariationPly: (cursor) => {
    const { variation } = get();
    if (!variation) return;
    const next = setVariationCursor(variation, cursor);
    if (next === variation) return;
    set({ variation: next, currentFen: variationFen(next) });
  },

  openEngineLine: (line) => {
    const variation = startEngineLine(line);
    if (!variation) return false;
    const { moveList } = get();
    set({
      currentMoveIndex: Math.max(-1, Math.min(variation.branchIndex, moveList.length - 1)),
      currentFen: variationFen(variation),
      variation,
      loadError: null,
    });
    return true;
  },

  exitVariation: () => {
    const { variation } = get();
    if (!variation) return;
    get().goToPly(variationExitPly(variation));
  },

  takeBack: () => {
    const { variation, moveList, currentMoveIndex, source, startFen } = get();

    if (variation) {
      // At the branch point there is no move of the line under the cursor.
      if (variation.cursor < 0) return false;
      const next = takeBackInVariation(variation);
      if (next === null) {
        // Nothing of the line is left: back on the game position it branched from.
        get().goToPly(variationExitPly(variation));
      } else {
        set({ variation: next, currentFen: variationFen(next) });
      }
      return true;
    }

    // Moves played on a blank board belong to the person, so they can be taken
    // back; the moves of a loaded game never can.
    if (isFreePlay(source, moveList.length) && moveList.length > 0 && currentMoveIndex === moveList.length - 1) {
      const nextList = moveList.slice(0, -1);
      const index = nextList.length - 1;
      set({
        moveList: nextList,
        currentMoveIndex: index,
        currentFen: index === -1 ? startFen : nextList[index]!.fen,
      });
      return true;
    }
    return false;
  },

  makeMove: (from, to, promotion) => {
    const { currentFen, currentMoveIndex, moveList, variation, source } = get();
    const chess = new Chess(currentFen);
    // Read the mover's color and the move number from the actual position
    // before playing the move, rather than from the new index's array
    // parity (`newIndex % 2 === 0 ? "w" : "b"`). Parity alone assumes ply 0
    // is always White to move, which silently mislabels color and move
    // number for every move played from a custom position where Black
    // moves first (a FEN/PGN with a [SetUp]/[FEN] tag) — the same bug
    // extractGame() above was already fixed for.
    const moverColor = chess.turn();
    const moveNumber = Number.parseInt(currentFen.split(" ")[5] ?? "1", 10) || 1;
    let result;
    try {
      result = chess.move({ from, to, promotion: promotion ?? "q" });
    } catch {
      return false;
    }
    if (!result) return false;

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

    const route = routeMove(
      {
        moveList,
        currentMoveIndex,
        currentFen,
        variation,
        freePlay: isFreePlay(source, moveList.length),
      },
      entry
    );

    switch (route.kind) {
      case "step-main":
        get().goToPly(route.index);
        break;
      case "variation":
        set({ variation: route.variation, currentFen: variationFen(route.variation), loadError: null });
        break;
      case "extend-main": {
        // The loaded game's recorded result no longer describes the line being
        // explored (the annotated PGN export would otherwise carry it over).
        const { headers } = get();
        const nextList = [...moveList, entry];
        set({
          moveList: nextList,
          currentMoveIndex: nextList.length - 1,
          currentFen: entry.fen,
          variation: null,
          headers: headers.Result ? { ...headers, Result: "*" } : headers,
          loadError: null,
        });
        break;
      }
    }
    return true;
  },

  clearError: () => set({ loadError: null }),
  dismissNotice: () => set({ loadNotice: null }),
}));
