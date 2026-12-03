"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { EngineEvaluation, EngineStatus } from "@/types/chess";
import { DEFAULT_DEPTH, StockfishClient } from "./stockfish-client";

export interface UseStockfishResult {
  status: EngineStatus;
  evaluation: EngineEvaluation | null;
  analyze: (fen: string, depth?: number) => void;
  stop: () => void;
  /** Lines per search (1..5); applies from the next analyze(). */
  setMultiPv: (lines: number) => void;
}

/**
 * Boots one Stockfish Web Worker for the lifetime of the component that
 * calls this hook, and tears it down on unmount. `analyze` can be called as
 * often as you like (e.g. every time the reviewed ply changes) — each call
 * cancels whatever the engine was doing and starts fresh.
 */
export function useStockfish(): UseStockfishResult {
  const clientRef = useRef<StockfishClient | null>(null);
  const [status, setStatus] = useState<EngineStatus>("idle");
  const [evaluation, setEvaluation] = useState<EngineEvaluation | null>(null);

  useEffect(() => {
    const client = new StockfishClient();
    clientRef.current = client;

    const unsubscribeStatus = client.onStatus(setStatus);
    const unsubscribeEvaluation = client.onEvaluation(setEvaluation);

    client.init().catch(() => {
      // Status already moved to "error" inside the client; the UI reads
      // `status`, so there's nothing further to do with the rejection here.
    });

    return () => {
      unsubscribeStatus();
      unsubscribeEvaluation();
      client.terminate();
      clientRef.current = null;
    };
  }, []);

  const analyze = useCallback((fen: string, depth: number = DEFAULT_DEPTH) => {
    setEvaluation(null);
    void clientRef.current?.analyze(fen, depth);
  }, []);

  const stop = useCallback(() => {
    clientRef.current?.stop();
  }, []);

  const setMultiPv = useCallback((lines: number) => {
    clientRef.current?.setMultiPv(lines);
  }, []);

  return { status, evaluation, analyze, stop, setMultiPv };
}
