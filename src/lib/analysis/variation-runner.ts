import type { EngineEvaluation, GameAnalysis } from "@/types/chess";
import { WHATIF_DEPTH } from "./variation-analysis";

/** The slice of StockfishClient the what-if search uses — so it can be driven by a stand-in. */
export interface SearchClient {
  analyzeOnce(fen: string, depth: number): Promise<EngineEvaluation>;
  onEvaluation(listener: (evaluation: EngineEvaluation) => void): () => void;
}

export interface SearchSink {
  /** A snapshot of a search still in progress. */
  partial(fen: string, evaluation: EngineEvaluation): void;
  /** The finished search of a position. */
  final(fen: string, evaluation: EngineEvaluation): void;
}

/**
 * Searches the given positions one after another, in the order given, to
 * `depth`. One at a time on purpose: the engine client answers one position
 * per call (see StockfishClient.analyzeOnce), and what-if positions arrive a
 * move at a time anyway.
 *
 * Stopping: once `isCancelled()` turns true nothing more is reported — not
 * even the result of the search that was in flight (the caller stops the
 * engine, which makes that search finish early at whatever depth it had; that
 * is not a real result and must not be stored as one).
 */
export async function searchPositions(options: {
  client: SearchClient;
  fens: readonly string[];
  depth?: number;
  isCancelled: () => boolean;
  sink: SearchSink;
}): Promise<void> {
  const { client, fens, depth = WHATIF_DEPTH, isCancelled, sink } = options;

  for (const fen of fens) {
    if (isCancelled()) return;

    const unsubscribe = client.onEvaluation((snapshot) => {
      if (isCancelled() || snapshot.fen !== fen) return;
      sink.partial(fen, snapshot);
    });
    try {
      const final = await client.analyzeOnce(fen, depth);
      if (isCancelled()) return;
      // A search that produced no line at all (the engine went away) is no result.
      if (final.lines.length > 0) sink.final(fen, final);
    } finally {
      unsubscribe();
    }
  }
}

/**
 * Evaluations the game review already holds that are as deep as a what-if
 * search would be — the line usually starts from a position the review has
 * looked at, and searching it again would be wasted time. Only positions
 * searched to at least `depth` qualify: a shallower reading beside a deeper
 * one would make the before/after comparison behind a label uneven.
 */
export function seedFromReview(
  fens: readonly string[],
  result: GameAnalysis | null,
  depth: number = WHATIF_DEPTH
): Record<string, EngineEvaluation> {
  const found: Record<string, EngineEvaluation> = {};
  if (!result) return found;

  const wanted = new Set(fens);
  const consider = (fen: string, evaluation: EngineEvaluation) => {
    if (!wanted.has(fen) || found[fen] || evaluation.depth < depth || evaluation.lines.length === 0) return;
    found[fen] = evaluation;
  };

  const first = result.moves[0];
  if (first) consider(result.startFen, first.evalBefore);
  for (const move of result.moves) consider(move.fen, move.evalAfter);
  return found;
}
