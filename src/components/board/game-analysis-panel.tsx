"use client";

import { useState } from "react";

import { Icon } from "@/components/icons";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import {
  DEEP_DEPTH,
  MAX_DEPTH,
  QUICK_DEPTH,
  THOROUGH_DEPTH_BUMP,
  isAnalysisCurrent,
  selectDeepenTargets,
} from "@/lib/analysis/analyze-game";

/**
 * Starts, watches and stops the Stockfish review, at the top of the Summary
 * tab: a button to run it, the "thorough pass" option, a progress card while
 * it scans, and — once it has finished — the option to re-check the critical
 * moments even deeper. Everything the review PRODUCES (accuracy, tables,
 * graph) is shown by the rest of the Summary tab.
 */
export function ReviewControls({ onImport }: { onImport: () => void }) {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const phase = useAnalysisStore((s) => s.phase);
  const completed = useAnalysisStore((s) => s.completed);
  const total = useAnalysisStore((s) => s.total);
  const scanDepth = useAnalysisStore((s) => s.scanDepth);
  const error = useAnalysisStore((s) => s.error);
  const result = useAnalysisStore((s) => s.result);
  const runAnalysis = useAnalysisStore((s) => s.runAnalysis);
  const deepenFurther = useAnalysisStore((s) => s.deepenFurther);
  const cancelAnalysis = useAnalysisStore((s) => s.cancelAnalysis);
  // "Thorough pass" raises every depth a few plies. Off by default: the quick
  // scan is plenty for most games, and it finishes much sooner.
  const [thorough, setThorough] = useState(false);

  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;
  const scanning = phase === "quick" || phase === "deepen";

  // How many moves "Deepen analysis" would re-check at the engine's maximum
  // depth. Zero (and the control hidden) once everything critical is there.
  const deepenCount =
    phase === "done" && current !== null && current.moves.length > 0
      ? selectDeepenTargets(current.moves, MAX_DEPTH).length
      : 0;
  const depthBump = thorough ? THOROUGH_DEPTH_BUMP : 0;

  if (moveList.length === 0) {
    return (
      <div className="review-card" style={{ textAlign: "center" }}>
        <p className="mb-3 text-[13px] text-[var(--mu)]">Impor sebuah partai untuk memulai review.</p>
        <button type="button" className="primary-btn" style={{ margin: "0 auto" }} onClick={onImport}>
          <Icon name="imp" />
          Impor partai
        </button>
      </div>
    );
  }

  if (scanning) {
    return (
      <div className="review-card">
        <div className="mb-2 flex items-center justify-between text-[12px]">
          <span className="font-bold">
            {phase === "quick" ? "Memindai langkah" : "Memeriksa ulang momen kritis"}
            {scanDepth > 0 && <span className="font-medium text-[var(--mu)]"> · depth {scanDepth}</span>}
          </span>
          <span className="tabular-nums text-[var(--mu)]">
            {completed}/{Math.max(total, 1)}
          </span>
        </div>
        <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={Math.max(total, 1)} aria-valuenow={completed}>
          <div style={{ width: `${total > 0 ? (completed / total) * 100 : 0}%`, transition: "width .25s ease-out" }} />
        </div>
        <div className="mt-3 flex justify-end">
          <button type="button" className="primary-btn ghost-btn" style={{ height: 32 }} onClick={cancelAnalysis}>
            Berhenti
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="review-card">
      <button
        type="button"
        className="primary-btn w-full"
        onClick={() => runAnalysis(gameId, startFen, moveList, { thorough })}
      >
        <Icon name="play" />
        {phase === "done" && current ? "Review ulang" : "Review partai"}
      </button>
      <div className="mt-3 flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-[12px] font-semibold text-[var(--mu)]">
          <input
            type="checkbox"
            checked={thorough}
            onChange={(e) => setThorough(e.target.checked)}
            className="size-3.5 rounded"
            style={{ accentColor: "var(--fl)" }}
          />
          Pemeriksaan teliti
        </label>
        {deepenCount > 0 && (
          <button
            type="button"
            onClick={() => deepenFurther(gameId, startFen, moveList)}
            title={`Periksa ulang ${deepenCount} langkah kritis pada depth ${MAX_DEPTH}`}
            className="text-[12px] font-bold text-[var(--at)] hover:underline"
          >
            Perdalam analisis · {deepenCount}
          </button>
        )}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-[var(--mu)]">
        Setiap langkah pada depth {QUICK_DEPTH + depthBump}; momen kritis diperiksa ulang pada depth{" "}
        {DEEP_DEPTH + depthBump}.
      </p>
      {phase === "error" && error && <p className="form-error">{error}</p>}
    </div>
  );
}
