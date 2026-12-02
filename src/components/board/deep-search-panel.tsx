"use client";

import { useMemo } from "react";
import { Loader2, Search, Square as StopIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { DEEP_SEARCH_TARGETS, planDeepSearchStages } from "@/lib/analysis/deep-search";
import { deepSearchStageFills } from "@/lib/analysis/deep-search-progress";
import { IDLE_DEEP_SEARCH, useAnalysisStore, type DeepSearchStatus } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { formatLineEval } from "@/lib/engine/format-eval";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import type { MoveClassification } from "@/types/chess";
import { ClassificationBadge } from "./classification-icon";

/** What the engine is saying about the position being searched right now. */
export interface DeepSearchLiveView {
  /** Which of the move's two positions: the one it was played from, or the one it led to. */
  role: "before" | "after";
  depth: number;
  /** "+0.34", "-M3"… or null until the engine has reported a line. */
  evalText: string | null;
  /** The engine's best line in SAN ("" until it has one). */
  line: string;
}

export interface DeepSearchMoveView {
  /** "12... Nf6" */
  text: string;
  /** The move's label right now (it is re-judged after every finished stage). */
  classification: MoveClassification;
  /** How deep the move's verdict rests: the shallower of its two positions. */
  depth: number;
}

export interface DeepSearchViewProps {
  /** The move on show; null when there is nothing to search (`emptyText` says why). */
  move: DeepSearchMoveView | null;
  emptyText?: string;

  status: DeepSearchStatus;
  /** The label the move had when the search began (to show what the deeper look changed). */
  startClassification: MoveClassification | null;
  stageIndex: number;
  stageCount: number;
  stageDepth: number;
  completedDepth: number;
  live: DeepSearchLiveView | null;
  error: string | null;

  /** A review is running and owns the one engine. */
  blocked: boolean;
  /** The search in flight is for a move other than the one on the board. */
  elsewhere: boolean;
  /** The depths a search can still go to (deeper than the move already is). */
  targets: readonly number[];

  onSearch?: (targetDepth: number) => void;
  onStop?: () => void;
  onShowMove?: () => void;
}

function StageBars({
  status,
  stageIndex,
  stageCount,
  stageDepth,
  completedDepth,
  live,
}: Pick<DeepSearchViewProps, "status" | "stageIndex" | "stageCount" | "stageDepth" | "completedDepth" | "live">) {
  const fills = deepSearchStageFills({
    status,
    stageIndex,
    stageCount,
    stageDepth,
    completedDepth,
    live: live ? { role: live.role, depth: live.depth } : null,
  });
  const overall = fills.length > 0 ? fills.reduce((sum, fill) => sum + fill, 0) / fills.length : 0;

  return (
    <div
      className="flex gap-1"
      role="progressbar"
      aria-label="Progres pencarian mendalam"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(overall * 100)}
    >
      {fills.map((fill, i) => (
        <div key={i} className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--border)]">
          <div
            className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
            style={{ width: `${Math.round(fill * 100)}%` }}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Deep Search: look at ONE move far harder than the game review did. The two
 * positions around the move are searched again in stages of rising depth
 * (20 → 24 → 28 → …), the move is re-judged after every finished stage — so its
 * label, the graph, the game accuracy and the Lichess-style verdict all follow
 * the deeper reading — and Stop keeps whatever stages have finished.
 *
 * Presentational: everything arrives as props so it can be previewed and
 * tested without the stores (DeepSearchPanel below connects it).
 */
export function DeepSearchView({
  move,
  emptyText,
  status,
  startClassification,
  stageIndex,
  stageCount,
  stageDepth,
  completedDepth,
  live,
  error,
  blocked,
  elsewhere,
  targets,
  onSearch,
  onStop,
  onShowMove,
}: DeepSearchViewProps) {
  const running = status === "running";
  const finished = status === "done" || status === "stopped";
  const changed = move !== null && startClassification !== null && startClassification !== move.classification;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-[18px] items-baseline justify-between gap-3 px-0.5">
        <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--ink-faint)]">Pencarian mendalam</h3>
        {move && (
          <span className="text-xs tabular-nums text-[var(--ink-muted)]">
            vonis pada depth <span className="font-mono font-semibold text-[var(--ink)]">{move.depth}</span>
          </span>
        )}
      </div>

      {!move ? (
        <p className="px-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">{emptyText}</p>
      ) : (
        <>
          <div className="flex items-center gap-2.5 px-0.5">
            <ClassificationBadge classification={move.classification} size={20} />
            <span className="font-mono text-sm font-medium">{move.text}</span>
          </div>

          {running ? (
            <div className="flex flex-col gap-2.5 rounded-2xl bg-[var(--bg-elevated-2)] px-3.5 py-3">
              <StageBars
                status={status}
                stageIndex={stageIndex}
                stageCount={stageCount}
                stageDepth={stageDepth}
                completedDepth={completedDepth}
                live={live}
              />

              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs">
                <span className="flex items-center gap-1.5 whitespace-nowrap font-medium text-[var(--ink)]">
                  <Loader2 className="size-3.5 animate-spin text-[var(--accent)]" />
                  {stageIndex > 0 ? `Tahap ${stageIndex} dari ${stageCount} · depth ${stageDepth}` : "Memulai mesin…"}
                </span>
                {live && (
                  <span className="whitespace-nowrap text-[var(--ink-muted)]">
                    {live.role === "before" ? "sebelum langkah" : "setelah langkah"}
                  </span>
                )}
              </div>

              {live && (
                <p className="flex min-w-0 items-baseline gap-2 text-xs text-[var(--ink-muted)]">
                  <span className="shrink-0 font-mono tabular-nums">d{live.depth}</span>
                  <span className="shrink-0 font-mono font-semibold tabular-nums text-[var(--ink)]">{live.evalText ?? "…"}</span>
                  <span className="min-w-0 truncate font-mono">{live.line}</span>
                </p>
              )}

              <div className="flex items-center justify-between gap-2">
                {elsewhere ? (
                  <button onClick={onShowMove} className="text-xs font-medium text-[var(--accent)] hover:underline">
                    Tampilkan langkah ini di papan
                  </button>
                ) : (
                  <span />
                )}
                <Button variant="ghost" size="sm" onClick={onStop}>
                  <StopIcon className="size-3" />
                  Berhenti
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {finished && (
                <div className="flex flex-col gap-2 rounded-2xl bg-[var(--bg-elevated-2)] px-3.5 py-3 text-xs">
                  <p className="text-[var(--ink-muted)]">
                    {status === "done"
                      ? `Dicari sampai depth ${completedDepth}.`
                      : `Berhenti di depth ${completedDepth} — tahap yang selesai tetap disimpan.`}
                  </p>
                  {changed && startClassification ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <ClassificationBadge classification={startClassification} size={18} className="text-xs" />
                      <span aria-label="menjadi" className="text-[var(--ink-faint)]">
                        →
                      </span>
                      <ClassificationBadge classification={move.classification} size={18} className="text-xs" />
                    </div>
                  ) : (
                    <p className="text-[var(--ink)]">
                      Vonis tidak berubah:{" "}
                      <span className="font-medium" style={{ color: CLASSIFICATION_STYLES[move.classification].color }}>
                        {CLASSIFICATION_STYLES[move.classification].label}
                      </span>
                    </p>
                  )}
                </div>
              )}

              {status === "error" && error && (
                <p className="rounded-xl px-3 py-2 text-xs" style={{ color: "var(--danger)", backgroundColor: "var(--danger-soft)" }}>
                  {error}
                </p>
              )}

              {targets.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 flex items-center gap-1 text-xs text-[var(--ink-muted)]">
                      <Search className="size-3" />
                      Cari sampai depth
                    </span>
                    {targets.map((target) => (
                      <Button
                        key={target}
                        variant="outline"
                        size="sm"
                        disabled={blocked}
                        onClick={() => onSearch?.(target)}
                        aria-label={`Cari langkah ini sampai depth ${target}`}
                        className="min-w-11 px-3 tabular-nums"
                      >
                        {target}
                      </Button>
                    ))}
                  </div>
                  <p className="px-0.5 text-[11px] leading-snug text-[var(--ink-faint)]">
                    {blocked
                      ? "Review partai sedang berjalan — Pencarian Mendalam bisa dimulai setelah selesai."
                      : "Mencari posisi sebelum dan sesudah langkah ini lebih dalam, tahap demi tahap, dan menilai ulang langkahnya setiap tahap. Depth 32 ke atas bisa memakan waktu beberapa menit di browser; Berhenti menyimpan hasil yang sudah selesai."}
                  </p>
                </div>
              ) : (
                <p className="px-0.5 text-xs text-[var(--ink-muted)]">
                  Langkah ini sudah dicari sedalam batas Pencarian Mendalam.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function DeepSearchPanel() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);

  const phase = useAnalysisStore((s) => s.phase);
  const result = useAnalysisStore((s) => s.result);
  const deepSearch = useAnalysisStore((s) => s.deepSearch);
  const deepSearchMove = useAnalysisStore((s) => s.deepSearchMove);
  const stopDeepSearch = useAnalysisStore((s) => s.stopDeepSearch);

  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;

  // While a search runs the panel follows IT, even if the board has since moved elsewhere.
  const searchedPly = deepSearch.gameId === gameId ? deepSearch.plyIndex : null;
  const searching = deepSearch.status === "running" && searchedPly !== null;
  const shownPly = searching ? searchedPly : currentMoveIndex;
  const analysed = shownPly >= 0 ? current?.moves[shownPly] : undefined;
  // The stored search state describes this move only if it is the one it was started on.
  const state = deepSearch.gameId === gameId && deepSearch.plyIndex === shownPly ? deepSearch : IDLE_DEEP_SEARCH;

  const liveView = useMemo<DeepSearchLiveView | null>(() => {
    const live = state.live;
    if (!live) return null;
    const line = live.line;
    return {
      role: live.role,
      depth: live.depth,
      evalText: line ? formatLineEval(line) : null,
      line: line ? uciLineToSan(live.fen, line.pv, 5) : "",
    };
  }, [state.live]);

  // (Without a review there is no card at all, see below, so these are the only two reasons left.)
  let emptyText: string | undefined;
  if (shownPly < 0) emptyText = "Pilih sebuah langkah di papan atau di daftar langkah, lalu cari lebih dalam.";
  else if (!analysed) emptyText = "Langkah ini belum dianalisis.";

  const move: DeepSearchMoveView | null = analysed
    ? {
        text: `${analysed.moveNumber}${analysed.color === "w" ? "." : "..."} ${analysed.san}`,
        classification: analysed.classification,
        depth: Math.min(analysed.evalBefore.depth, analysed.evalAfter.depth),
      }
    : null;

  const targets = move ? DEEP_SEARCH_TARGETS.filter((target) => planDeepSearchStages(move.depth, target).length > 0) : [];

  // Nothing to look deeper at before a review has produced anything: no card until then.
  if (!current || current.moves.length === 0) return null;

  return (
    <div className="sub-card">
      <DeepSearchView
        move={move}
        emptyText={emptyText}
        status={state.status}
        startClassification={state.startClassification}
        stageIndex={state.stageIndex}
        stageCount={state.stageCount}
        stageDepth={state.stageDepth}
        completedDepth={state.completedDepth}
        live={liveView}
        error={state.error}
        blocked={phase === "quick" || phase === "deepen"}
        elsewhere={searching && shownPly !== currentMoveIndex}
        targets={targets}
        onSearch={(target) => {
          if (shownPly >= 0) void deepSearchMove(gameId, startFen, moveList, shownPly, target);
        }}
        onStop={stopDeepSearch}
        onShowMove={() => goToPly(shownPly)}
      />
    </div>
  );
}
