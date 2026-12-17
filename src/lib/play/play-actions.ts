"use client";

import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { buildPlayPgn, levelById } from "./play-config";
import { opponentName } from "./opponent";
import { usePlayStore, type PlayMode } from "./play-store";

/**
 * Turns the game that just ended into an ordinary loaded game (a PGN with its
 * clocks), so everything the app does with an imported game — the review, the
 * time chart, the PGN download — works on it, and the board is no longer in
 * "free play" where anything played would extend it. Safe to call again: a game
 * already turned stays as it is. Returns false when there was nothing to turn
 * (no moves) or the PGN could not be read back.
 */
export function convertFinishedGame(): boolean {
  const play = usePlayStore.getState();
  const game = useGameStore.getState();
  if (play.phase !== "over" || !play.result) return false;
  // Already turned into a loaded game (this runs as soon as the game ends, and again from the buttons).
  if (game.source !== "new-game") return true;
  if (game.moveList.length === 0) return false;

  const pgn = buildPlayPgn({
    sans: game.moveList.map((entry) => entry.san),
    clocksSec: play.clockLog,
    humanColor: play.humanColor,
    level: levelById(play.config.levelId),
    minutes: play.config.minutes,
    incrementSeconds: play.config.increment,
    result: play.result,
    date: new Date(),
    engineName: opponentName(),
  });
  game.loadPgn(pgn);
  return useGameStore.getState().loadError === null;
}

/** "Review partai": converts the finished game, goes back to the analysis view and starts the review. */
export function reviewFinishedGame(): void {
  if (!convertFinishedGame()) return;
  usePlayStore.setState({ mode: "analyze", phase: "setup", result: null });
  const game = useGameStore.getState();
  void useAnalysisStore.getState().runAnalysis(game.gameId, game.startFen, game.moveList);
}

/** Switches between the review panel and the play panel (not while a game is running). */
export function switchMode(mode: PlayMode): void {
  const play = usePlayStore.getState();
  if (play.mode === mode || play.phase === "playing") return;
  if (mode === "analyze" && play.phase === "over") {
    convertFinishedGame();
    usePlayStore.setState({ mode, phase: "setup", result: null });
    return;
  }
  usePlayStore.setState({ mode });
}
