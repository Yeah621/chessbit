"use client";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";

/**
 * The thin status line at the top of the review panel: whether Stockfish is
 * scanning (and how far), has finished (and how deep), or has not run yet.
 */
export function EngineStrip() {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const phase = useAnalysisStore((s) => s.phase);
  const completed = useAnalysisStore((s) => s.completed);
  const total = useAnalysisStore((s) => s.total);
  const scanDepth = useAnalysisStore((s) => s.scanDepth);
  const result = useAnalysisStore((s) => s.result);

  const current = isAnalysisCurrent(result, gameId, moveList) && result && result.moves.length > 0 ? result : null;
  const scanning = phase === "quick" || phase === "deepen";

  let text = "Stockfish · siap";
  let pill: string | null = null;
  let dot = "";
  if (scanning) {
    text = `Stockfish · ${phase === "quick" ? "memindai langkah" : "memeriksa momen kritis"}${scanDepth > 0 ? ` · depth ${scanDepth}` : ""}`;
    pill = `${completed}/${Math.max(total, 1)}`;
    dot = " live";
  } else if (phase === "error") {
    text = "Stockfish · galat";
  } else if (current) {
    text = `Stockfish · depth ${current.depth}`;
    pill = `${current.moves.length} langkah`;
    dot = " ready";
  }

  return (
    <div className="engine-strip">
      <span className={`status-dot${dot}`} aria-hidden="true" />
      {text}
      {pill && <em>{pill}</em>}
    </div>
  );
}
