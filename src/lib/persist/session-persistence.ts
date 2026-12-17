import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { engineKeyFor, useEngineSettings } from "@/lib/engine/engine-settings-store";
import { usePlayStore } from "@/lib/play/play-store";

import {
  gameFingerprint,
  loadAnalysis,
  loadLastGame,
  saveAnalysis,
  saveLastGame,
  type KeyValueStorage,
} from "./analysis-cache";

function newId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `game-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function isPlaying(): boolean {
  return usePlayStore.getState().phase === "playing";
}

/** Puts the game that was on the board last time back, but only on a board nobody has loaded anything onto yet. */
export async function restoreLastGame(storage: KeyValueStorage): Promise<boolean> {
  const snapshot = await loadLastGame(storage);
  if (!snapshot) return false;
  const game = useGameStore.getState();
  if (game.source !== null || game.moveList.length > 0 || isPlaying()) return false;
  const last = snapshot.moveList[snapshot.moveList.length - 1]!;
  const at = snapshot.currentMoveIndex;
  useGameStore.setState({
    gameId: newId(),
    startFen: snapshot.startFen,
    moveList: snapshot.moveList,
    currentMoveIndex: at,
    currentFen: at === -1 ? snapshot.startFen : (snapshot.moveList[at]?.fen ?? last.fen),
    variation: null,
    orientation: snapshot.orientation,
    source: snapshot.source,
    gameLabel: snapshot.gameLabel,
    headers: snapshot.headers,
    clocks: snapshot.clocks,
    loadError: null,
  });
  return true;
}

/** Remembers the game on the board (only a loaded game — never one being played against the engine). */
export async function persistLastGame(storage: KeyValueStorage): Promise<void> {
  const g = useGameStore.getState();
  if ((g.source !== "pgn" && g.source !== "sample") || g.moveList.length === 0 || isPlaying()) return;
  await saveLastGame(storage, {
    source: g.source,
    startFen: g.startFen,
    moveList: g.moveList,
    currentMoveIndex: g.currentMoveIndex,
    orientation: g.orientation,
    gameLabel: g.gameLabel,
    headers: g.headers,
    clocks: g.clocks,
  });
}

/**
 * Brings back the finished review of the game now on the board, if one was
 * kept — unless a review is already there or running (that one wins).
 */
export async function restoreAnalysis(storage: KeyValueStorage): Promise<boolean> {
  const g = useGameStore.getState();
  if (g.moveList.length === 0 || isPlaying()) return false;
  const gameId = g.gameId;
  const engineKey = engineKeyFor(useEngineSettings.getState(), "analysis");
  const found = await loadAnalysis(storage, gameFingerprint(g.startFen, g.moveList, engineKey), g.moveList);
  if (!found) return false;

  const now = useGameStore.getState();
  if (now.gameId !== gameId) return false; // another game was loaded while this was being read
  const analysis = useAnalysisStore.getState();
  if (analysis.phase === "quick" || analysis.phase === "deepen") return false;
  if (isAnalysisCurrent(analysis.result, now.gameId, now.moveList)) return false;

  useAnalysisStore.setState({
    engineKey,
    phase: "done",
    completed: found.moves.length + 1,
    total: found.moves.length + 1,
    scanDepth: 0,
    error: null,
    result: { gameId: now.gameId, startFen: now.startFen, moves: found.moves, accuracy: found.accuracy, depth: found.depth },
  });
  return true;
}

/** Keeps the review on the board once it is finished (and again whenever a deeper look changes it). */
export async function persistAnalysis(storage: KeyValueStorage): Promise<boolean> {
  const g = useGameStore.getState();
  const a = useAnalysisStore.getState();
  if (a.phase !== "done" || !a.result || isPlaying()) return false;
  if (!isAnalysisCurrent(a.result, g.gameId, g.moveList)) return false;
  return saveAnalysis(storage, gameFingerprint(g.startFen, g.moveList, a.engineKey), a.result, g.moveList);
}

/**
 * Wires the above to the stores: restores the last game on start, and keeps
 * the game and its review saved as they change. Returns the cleanup.
 */
export function startSessionPersistence(storage: KeyValueStorage, debounceMs = 900): () => void {
  let disposed = false;
  let analysisTimer: ReturnType<typeof setTimeout> | undefined;
  let gameTimer: ReturnType<typeof setTimeout> | undefined;

  const unsubscribeGame = useGameStore.subscribe((state, previous) => {
    if (state.gameId !== previous.gameId) {
      // A different game is on the board: restore its review if one was kept, and remember it.
      void restoreAnalysis(storage);
    }
    if (state.gameId !== previous.gameId || state.currentMoveIndex !== previous.currentMoveIndex || state.orientation !== previous.orientation) {
      clearTimeout(gameTimer);
      gameTimer = setTimeout(() => void persistLastGame(storage), debounceMs);
    }
  });

  const unsubscribeAnalysis = useAnalysisStore.subscribe((state, previous) => {
    if (state.result === previous.result && state.phase === previous.phase) return;
    if (state.phase !== "done") return;
    clearTimeout(analysisTimer);
    analysisTimer = setTimeout(() => void persistAnalysis(storage), debounceMs);
  });

  void restoreLastGame(storage)
    .then(() => (disposed ? undefined : restoreAnalysis(storage)))
    .catch(() => undefined);

  return () => {
    disposed = true;
    clearTimeout(analysisTimer);
    clearTimeout(gameTimer);
    unsubscribeGame();
    unsubscribeAnalysis();
  };
}
