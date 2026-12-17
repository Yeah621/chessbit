"use client";

import { useEffect, useRef } from "react";

import { WHATIF_DEPTH } from "@/lib/analysis/variation-analysis";
import { searchPositions, seedFromReview } from "@/lib/analysis/variation-runner";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { variationFen, variationPositions } from "@/lib/chess/variation";
import { useVariationEvalStore } from "@/lib/chess/variation-eval-store";
import { StockfishClient } from "@/lib/engine/stockfish-client";
import { engineKeyFor, useEngineSettings } from "@/lib/engine/engine-settings-store";

/**
 * Keeps the open "what if" line searched: every position of it, to
 * WHATIF_DEPTH, the one on the board first. Renders nothing.
 *
 * Owns its own Stockfish worker, which exists only while a line is open (the
 * host below mounts this only then) — so a person who never tries an
 * alternative move never pays for a third engine. Positions that are already
 * searched deep enough (by an earlier line, or by the game review) are not
 * searched again.
 */
function VariationEngine() {
  const variation = useGameStore((s) => s.variation);
  const clientRef = useRef<StockfishClient | null>(null);
  const engineKey = useEngineSettings((s) => engineKeyFor(s, "analysis"));
  // Runs are chained: a new run starts only after the previous one has fully
  // ended, because the client answers one search at a time and a cancelled
  // search still has to report its (discarded) result before the next begins.
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    const client = new StockfishClient("analysis");
    clientRef.current = client;
    const unsubscribe = client.onStatus((status) => useVariationEvalStore.getState().setEngine(status));
    client.init().catch(() => {
      // The status already moved to "error"; the panel reads it from the store.
    });
    return () => {
      unsubscribe();
      client.terminate();
      clientRef.current = null;
      useVariationEvalStore.getState().setEngine("idle");
    };
  }, [engineKey]);

  // A new run for every change to the line's moves. Moving the cursor within
  // an unchanged line does not restart anything.
  const positions = variation ? variationPositions(variation) : [];
  const signature = positions.join("|");
  const onBoard = variation ? variationFen(variation) : null;

  useEffect(() => {
    const client = clientRef.current;
    if (!client || positions.length === 0) return;

    let cancelled = false;
    // The position on the board first, then the rest of the line in order.
    const order = onBoard ? [onBoard, ...positions.filter((fen) => fen !== onBoard)] : positions;

    chainRef.current = chainRef.current
      .then(async () => {
        if (cancelled) return;
        const evals = useVariationEvalStore.getState();
        evals.seed(seedFromReview(order, useAnalysisStore.getState().result));

        const todo = order.filter((fen) => !useVariationEvalStore.getState().final[fen]);
        if (todo.length === 0) return;

        try {
          await client.init();
        } catch {
          return; // Status is "error"; nothing to search with.
        }
        if (cancelled) return;

        await searchPositions({
          client,
          fens: todo,
          depth: WHATIF_DEPTH,
          isCancelled: () => cancelled,
          sink: {
            partial: (fen, evaluation) => useVariationEvalStore.getState().putPartial(fen, evaluation),
            final: (fen, evaluation) => useVariationEvalStore.getState().putFinal(fen, evaluation),
          },
        });
      })
      .catch(() => {
        // A failed search leaves its positions unjudged; nothing else depends on it.
      });

    return () => {
      cancelled = true;
      client.stop();
    };
    // `signature` stands for `positions`/`onBoard` (derived from it and the
    // cursor at the time the line changed); the cursor alone must not restart a search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return null;
}

/** Mounts the what-if engine only while a line is open. */
export function VariationEngineHost() {
  const open = useGameStore((s) => s.variation !== null);
  return open ? <VariationEngine /> : null;
}
