"use client";

import { useEffect, useRef } from "react";
import type { Square } from "chess.js";

import { useGameStore } from "@/lib/chess/game-store";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import { engineKeyFor, useEngineSettings } from "@/lib/engine/engine-settings-store";
import {
  OPENING_FIRST_MOVES,
  boardResult,
  effectiveElo,
  engineMoveTimeMs,
  levelById,
  timeoutResult,
  type Side,
} from "@/lib/play/play-config";
import { convertFinishedGame } from "@/lib/play/play-actions";
import { opponentCaps } from "@/lib/play/opponent";
import { usePlayStore } from "@/lib/play/play-store";

/** What the engine plays as White on move one, after this short pause. */
const OPENING_PAUSE_MS = 350;

function turnOf(fen: string): Side {
  return fen.split(" ")[1] === "b" ? "b" : "w";
}

/**
 * Runs a game against the engine; renders nothing. Mounted only while the play
 * panel is open. It owns three things:
 *  - the engine (its own Stockfish worker, loaded as soon as the panel opens
 *    so the first move is not waiting for it),
 *  - the clocks' bookkeeping (every ply played moves them on) and the flag,
 *  - the end of the game (checkmate, draws) — whoever played the last move.
 */
export function PlayHost() {
  const clientRef = useRef<StockfishClient | null>(null);

  const phase = usePlayStore((s) => s.phase);
  const humanColor = usePlayStore((s) => s.humanColor);
  const since = usePlayStore((s) => s.since);
  const retryTick = usePlayStore((s) => s.retryTick);
  const engineKey = useEngineSettings((s) => engineKeyFor(s, "play"));
  const currentFen = useGameStore((s) => s.currentFen);
  const plyCount = useGameStore((s) => s.moveList.length);

  // The engine, for as long as the play panel is open.
  useEffect(() => {
    const client = new StockfishClient("play");
    client.setMultiPv(1);
    clientRef.current = client;
    client.init().catch(() => {
      // Reported when the first move is asked for (see below); nothing to do while only waiting.
    });
    return () => {
      client.terminate();
      clientRef.current = null;
    };
    // A retry after an engine error starts a fresh worker; so does another opponent engine chosen in the settings.
  }, [retryTick, engineKey]);

  // Clocks and the end of the game, on every ply played while a game runs.
  useEffect(() => {
    return useGameStore.subscribe((state, previous) => {
      const play = usePlayStore.getState();
      if (play.phase !== "playing") return;
      if (state.gameId !== previous.gameId) {
        // Another game was put on the board (an import): this one is over, with no result.
        play.interrupt();
        return;
      }
      if (state.moveList.length !== previous.moveList.length + 1) return;

      const entry = state.moveList[state.moveList.length - 1];
      if (!entry) return;
      play.noteMove(state.moveList.length, entry.color);

      if (usePlayStore.getState().remaining[entry.color] <= 0) {
        // The mover's time ran out before the move landed.
        const previousFen = previous.currentFen;
        play.finish(timeoutResult(previousFen, entry.color), entry.color);
        return;
      }
      const ended = boardResult(state.startFen, state.moveList);
      if (ended) usePlayStore.getState().finish(ended);
    });
  }, []);

  // The flag: ends the game the moment the side to move runs out of time.
  useEffect(() => {
    if (phase !== "playing" || since === null) return;
    let timer = 0;
    const arm = () => {
      const play = usePlayStore.getState();
      if (play.phase !== "playing" || play.since === null) return;
      const fen = useGameStore.getState().currentFen;
      const side = turnOf(fen);
      const left = play.remaining[side] - (performance.now() - play.since);
      if (left <= 0) {
        play.finish(timeoutResult(fen, side), side);
        return;
      }
      // Re-checked at least once a second: a hidden tab may run its timers late.
      timer = window.setTimeout(arm, Math.min(left + 10, 1000));
    };
    arm();
    return () => window.clearTimeout(timer);
  }, [phase, since, currentFen]);

  // The moment a game ends it becomes an ordinary loaded game (see convertFinishedGame): the board
  // can then be stepped through, and nothing played on it afterwards can extend the finished game.
  useEffect(() => {
    if (phase === "over") convertFinishedGame();
  }, [phase]);

  // A new game gets a clean engine. Declared before the engine's turn below on purpose:
  // both wait for the engine to load, and `ucinewgame` must reach it before the first search.
  useEffect(() => {
    if (phase === "playing") void clientRef.current?.newGame().catch(() => undefined);
  }, [phase, retryTick]);

  // The engine's turn: think, then play.
  useEffect(() => {
    if (phase !== "playing") return;
    if (turnOf(currentFen) === humanColor) return;
    const client = clientRef.current;
    if (!client) return;

    let cancelled = false;
    const play = usePlayStore.getState();
    play.setThinking(true);

    const level = levelById(play.config.levelId);
    const mover = turnOf(currentFen);
    const left =
      play.since === null ? play.remaining[mover] : Math.max(0, play.remaining[mover] - (performance.now() - play.since));
    const movetime = engineMoveTimeMs(left, play.config.increment * 1000, level);

    const apply = (uci: string | null) => {
      if (cancelled) return;
      const state = useGameStore.getState();
      const now = usePlayStore.getState();
      if (now.phase !== "playing" || state.currentFen !== currentFen) return;
      if (!uci || uci.length < 4) {
        now.setEngineError("Engine tidak memberi langkah.");
        return;
      }
      const from = uci.slice(0, 2) as Square;
      const to = uci.slice(2, 4) as Square;
      const promotion = uci.length > 4 ? uci.slice(4, 5) : undefined;
      if (!state.makeMove(from, to, promotion)) now.setEngineError("Engine memberi langkah yang tidak sah.");
    };

    let openingTimer = 0;
    if (plyCount === 0) {
      // Engine opens as White: pick one of a few sound first moves.
      const pick = OPENING_FIRST_MOVES[Math.floor(Math.random() * OPENING_FIRST_MOVES.length)] ?? "e2e4";
      openingTimer = window.setTimeout(() => apply(pick), OPENING_PAUSE_MS);
    } else {
      const elo = effectiveElo(level, opponentCaps());
      client.setStrength(elo === null ? null : { elo });
      client
        .chooseMove(currentFen, movetime)
        .then(apply)
        .catch((error: unknown) => {
          if (cancelled) return;
          const detail = error instanceof Error ? error.message : "";
          usePlayStore.getState().setEngineError(detail ? `Engine gagal dimuat: ${detail}` : "Engine gagal dimuat.");
        });
    }

    return () => {
      cancelled = true;
      window.clearTimeout(openingTimer);
      client.stop();
      usePlayStore.getState().setThinking(false);
    };
  }, [phase, currentFen, humanColor, plyCount, retryTick]);


  return null;
}
