"use client";

import { ChevronDown, Play } from "lucide-react";
import { useMemo } from "react";

import { fenBeforePly, isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { explainMove, moveLabel, type ExplainedLine } from "@/lib/analysis/explain-move";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { startPlayback } from "@/lib/chess/playback";
import { cn } from "@/lib/utils";
import { ClassificationIcon } from "./classification-icon";

const TITLE = {
  brilliant: "Kenapa langkah ini brilian?",
  great: "Kenapa langkah ini hebat?",
} as const;

/** One line of the explanation, as a button that plays it out on the board. */
function LineButton({ line, active, onPlay }: { line: ExplainedLine; active: boolean; onPlay: (line: ExplainedLine) => void }) {
  return (
    <button
      type="button"
      onClick={() => onPlay(line)}
      aria-pressed={active}
      aria-label={`Putar di papan: ${line.title}. ${line.text}`}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
        active ? "bg-[var(--accent-soft)]" : "bg-[var(--bg-elevated-2)] hover:bg-[var(--accent-soft)]"
      )}
      style={active ? { boxShadow: "inset 0 0 0 1px var(--accent)" } : undefined}
    >
      <Play className="mt-0.5 size-3.5 shrink-0 text-[var(--accent)]" fill="currentColor" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-medium">{line.title}</span>
          <span className="shrink-0 font-mono text-xs font-semibold tabular-nums">{line.score}</span>
        </span>
        <span className="mt-0.5 block break-words font-mono text-xs text-[var(--ink-muted)]">{line.text}</span>
      </span>
    </button>
  );
}

/**
 * "Why is this move brilliant?" — under the coach card when the move on the
 * board is Brilliant or Great (either side's): what it gave up, what the
 * engine expects to follow, what the alternative was worth, in sentences read
 * off the engine's own lines (see explain-move.ts), and each of those lines as a
 * button that plays it on the board (as a "Garis mesin", see what-if-panel.tsx)
 * so a claim can be checked by watching it happen.
 *
 * It stays while one of its own lines is open — the move it explains is then
 * the one "back to the game" returns to — and goes when the person starts a
 * line of their own.
 */
export function WhyPanel() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const variation = useGameStore((s) => s.variation);
  const openEngineLine = useGameStore((s) => s.openEngineLine);
  const result = useAnalysisStore((s) => s.result);
  const show = useBoardUiStore((s) => s.showMoveExplanation);
  const setShow = useBoardUiStore((s) => s.setShowMoveExplanation);

  const explainedIndex = variation ? (variation.engine?.returnTo ?? null) : currentMoveIndex;
  const analyzed =
    explainedIndex !== null && explainedIndex >= 0 && isAnalysisCurrent(result, gameId, moveList)
      ? (result?.moves[explainedIndex] ?? null)
      : null;

  const explanation = useMemo(() => {
    if (!analyzed || explainedIndex === null) return null;
    try {
      return explainMove(analyzed, fenBeforePly(startFen, moveList, explainedIndex), explainedIndex);
    } catch {
      // Nothing about a display aid is worth taking the review panel down for.
      return null;
    }
  }, [analyzed, explainedIndex, startFen, moveList]);

  if (!analyzed || !explanation) return null;
  // With neither a reason nor a line to show, a headline alone would explain nothing.
  if (explanation.points.length === 0 && explanation.lines.length === 0) return null;

  const style = CLASSIFICATION_STYLES[explanation.classification];
  const activeId = variation?.engine?.id ?? null;
  const title = TITLE[explanation.classification];

  function play(line: ExplainedLine) {
    if (openEngineLine(line)) startPlayback();
  }

  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 border-b border-[var(--bd)] bg-[var(--p2)] p-4"
      style={{ boxShadow: `inset 4px 0 0 ${style.color}` }}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <ClassificationIcon classification={explanation.classification} size={22} flat decorative className="mt-0.5" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold leading-tight">{title}</h3>
            <p className="truncate font-mono text-xs text-[var(--ink-muted)]">{moveLabel(analyzed)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShow(!show)}
          aria-expanded={show}
          aria-label={show ? "Sembunyikan penjelasan" : "Tampilkan penjelasan"}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-elevated-2)] hover:text-[var(--ink)]"
        >
          <ChevronDown className={cn("size-4 transition-transform", !show && "-rotate-90")} aria-hidden="true" />
        </button>
      </header>

      {show && (
        <>
          <p className="text-[13px] font-medium leading-snug">{explanation.headline}</p>

          {explanation.points.length > 0 && (
            <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-snug text-[var(--ink-muted)] marker:text-[var(--ink-faint)]">
              {explanation.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          )}

          {explanation.lines.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <p className="text-[11px] uppercase tracking-wide text-[var(--ink-faint)]">Putar di papan</p>
              {explanation.lines.map((line) => (
                <LineButton key={line.id} line={line} active={activeId === line.id} onPlay={play} />
              ))}
            </div>
          )}

          <p className="text-[11px] leading-snug text-[var(--ink-faint)]">
            Dibaca dari garis-garis mesin yang tersimpan untuk langkah ini. Mesin menunjukkan bahwa langkahnya berhasil dan
            bagaimana caranya, bukan ide di baliknya.
          </p>
        </>
      )}
    </section>
  );
}
