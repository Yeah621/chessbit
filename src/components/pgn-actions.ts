"use client";

import { exportAnnotatedPgn, pgnFileName } from "@/lib/analysis/pgn-export";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { toast } from "@/lib/toast";

/**
 * The game as PGN: annotated with every move's label, evaluation and better
 * move when a review exists for it (Lichess and Chess.com read that back with
 * the review), plain moves otherwise.
 */
export function buildPgn(): string {
  const { gameId, startFen, moveList, headers } = useGameStore.getState();
  const { result } = useAnalysisStore.getState();
  const moves = isAnalysisCurrent(result, gameId, moveList) && result ? result.moves : [];
  return exportAnnotatedPgn({ startFen, moveList, moves, headers, annotator: "ChessLens + Stockfish" });
}

export function hasGameToExport(): boolean {
  return useGameStore.getState().moveList.length > 0;
}

export function downloadPgn(): void {
  if (!hasGameToExport()) {
    toast("Belum ada partai untuk diunduh.");
    return;
  }
  const blob = new Blob([buildPgn()], { type: "application/x-chess-pgn;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = pgnFileName(useGameStore.getState().headers);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast("PGN diunduh");
}

export async function copyText(text: string, done: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    toast("Gagal menyalin — izinkan akses clipboard");
  }
}

export function copyPgn(): Promise<void> {
  if (!hasGameToExport()) {
    toast("Belum ada partai untuk disalin.");
    return Promise.resolve();
  }
  return copyText(buildPgn(), "PGN disalin");
}
