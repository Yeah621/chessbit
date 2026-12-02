"use client";

import type { CSSProperties, KeyboardEvent, ReactNode } from "react";

import { ClassificationIcon } from "./classification-icon";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import type { GameInsights } from "@/lib/analysis/game-stats";
import { gradeOfAccuracy } from "@/lib/analysis/phase-grade";
import { GAME_PHASES } from "@/lib/analysis/game-phases";
import { SUMMARY_ORDER, countClassifications } from "@/lib/analysis/summary";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { parseTimeControl, timeSpentPerPly } from "@/lib/chess/pgn-clocks";
import { pieceSrc } from "@/lib/chess/pieces";
import { stopPlayback } from "@/lib/chess/playback";
import { useReveal } from "@/lib/use-reveal";
import type { AnalyzedMove, MoveClassification } from "@/types/chess";

export const PHASE_NAME = {
  opening: "Pembukaan",
  middlegame: "Tengah permainan",
  endgame: "Akhir permainan",
} as const;

/** A king of each color heads the two number columns, in the chosen piece set. */
function ColumnHeader() {
  const pieceSet = useBoardUiStore((s) => s.pieceSet);
  return (
    <tr className="hh" style={{ "--r": 0 } as CSSProperties}>
      <td>
        <span className="mini" title="Putih">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pieceSrc(pieceSet, "wK")} alt="Putih" />
        </span>
      </td>
      <td />
      <td>
        <span className="mini" title="Hitam">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pieceSrc(pieceSet, "bK")} alt="Hitam" />
        </span>
      </td>
    </tr>
  );
}

function Row({ index, left, label, right }: { index: number; left: ReactNode; label: ReactNode; right: ReactNode }) {
  return (
    <tr style={{ "--r": index } as CSSProperties}>
      {left}
      <td>{label}</td>
      {right}
    </tr>
  );
}

/** Scrolls the board into view on a narrow screen, where the panel is below it. */
function showBoard() {
  if (!window.matchMedia("(max-width: 1000px)").matches) return;
  const board = document.querySelector(".board-wrap");
  if (!board) return;
  const rect = board.getBoundingClientRect();
  if (rect.top < 0 || rect.bottom > window.innerHeight) {
    board.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "center",
    });
  }
}

/**
 * How many moves of each label each side played. A non-zero count is a
 * button: it jumps the board to that side's NEXT move of that label (wrapping
 * round to the first), so the errors can be walked through one by one.
 */
export function ClassificationTable({ moves }: { moves: readonly (AnalyzedMove | undefined)[] }) {
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const ref = useReveal<HTMLTableElement>();
  const counts = countClassifications(moves);

  function jump(side: "w" | "b", classification: MoveClassification) {
    const plies = moves.flatMap((move, ply) => (move && move.color === side && move.classification === classification ? [ply] : []));
    if (plies.length === 0) return;
    const next = plies.find((ply) => ply > currentMoveIndex) ?? plies[0]!;
    stopPlayback();
    goToPly(next);
    showBoard();
  }

  function cell(side: "w" | "b", classification: MoveClassification) {
    const count = counts[side][classification];
    if (count === 0) return <td className="zero">0</td>;
    const style = CLASSIFICATION_STYLES[classification];
    const label = `${count} ${style.label}, lihat langkahnya`;
    return (
      <td
        data-s={side === "w" ? 0 : 1}
        tabIndex={0}
        role="button"
        aria-label={label}
        title={`Lihat langkah ${style.label}`}
        style={{ color: `color-mix(in srgb, ${style.color} 52%, var(--tx))` }}
        onClick={() => jump(side, classification)}
        onKeyDown={(event: KeyboardEvent<HTMLTableCellElement>) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          jump(side, classification);
        }}
      >
        {count}
      </td>
    );
  }

  return (
    <table className="stat-table" ref={ref}>
      <tbody>
        <ColumnHeader />
        {SUMMARY_ORDER.map((classification, index) => (
          <Row
            key={classification}
            index={index + 1}
            left={cell("w", classification)}
            label={
              <div>
                <ClassificationIcon classification={classification} size={20} flat decorative />
                {CLASSIFICATION_STYLES[classification].label}
              </div>
            }
            right={cell("b", classification)}
          />
        ))}
      </tbody>
    </table>
  );
}

/** One icon per phase per side: the label that phase's accuracy earns (or a dash when it wasn't played). */
export function PhaseGradesTable({ insights }: { insights: GameInsights }) {
  const ref = useReveal<HTMLTableElement>();
  const gradeCell = (accuracy: number | null) => (
    <td>
      {accuracy === null ? (
        "—"
      ) : (
        <ClassificationIcon classification={gradeOfAccuracy(accuracy)} size={20} flat decorative />
      )}
    </td>
  );
  return (
    <table className="stat-table" ref={ref}>
      <tbody>
        <ColumnHeader />
        {GAME_PHASES.map((phase, index) => (
          <Row
            key={phase}
            index={index + 1}
            left={gradeCell(insights.white.phases[phase].accuracy)}
            label={PHASE_NAME[phase]}
            right={gradeCell(insights.black.phases[phase].accuracy)}
          />
        ))}
      </tbody>
    </table>
  );
}

/** Whole-game numbers per side. "Perkiraan rating" is the design's rough read of accuracy, not an engine rating. */
export function StatsTable({
  insights,
  moves,
}: {
  insights: GameInsights;
  moves: readonly (AnalyzedMove | undefined)[];
}) {
  const ref = useReveal<HTMLTableElement>();
  const clocks = useGameStore((s) => s.clocks);
  const headers = useGameStore((s) => s.headers);

  const bestShare = (side: "w" | "b") => {
    const own = moves.filter((move): move is AnalyzedMove => move !== undefined && move.color === side);
    if (own.length === 0) return "—";
    const top = own.filter((move) => ["brilliant", "great", "best"].includes(move.classification)).length;
    return `${Math.round((100 * top) / own.length)}%`;
  };

  const spent = timeSpentPerPly(clocks, parseTimeControl(headers.TimeControl));
  const averageTime = (side: "w" | "b") => {
    const own = spent.filter((value, ply): value is number => value !== null && moves[ply]?.color === side);
    if (own.length === 0) return "—";
    return `${(own.reduce((sum, value) => sum + value, 0) / own.length).toFixed(1)} dtk`;
  };
  const hasTimes = spent.some((value) => value !== null);

  const rows: Array<[string, string, string]> = [
    ["Akurasi", `${insights.white.accuracy.toFixed(1)}%`, `${insights.black.accuracy.toFixed(1)}%`],
    ["Perkiraan rating", String(estimatedRating(insights.white.accuracy)), String(estimatedRating(insights.black.accuracy))],
    ["ACPL", insights.white.acpl === null ? "—" : String(Math.round(insights.white.acpl)), insights.black.acpl === null ? "—" : String(Math.round(insights.black.acpl))],
    ["Langkah terbaik", bestShare("w"), bestShare("b")],
  ];
  if (hasTimes) rows.push(["Waktu rata-rata", averageTime("w"), averageTime("b")]);

  return (
    <table className="stat-table" ref={ref}>
      <tbody>
        <ColumnHeader />
        {rows.map(([label, white, black], index) => (
          <Row key={label} index={index + 1} left={<td>{white}</td>} label={label} right={<td>{black}</td>} />
        ))}
      </tbody>
    </table>
  );
}

/** The design's rough accuracy-to-rating read; an estimate, labelled as one wherever it is shown. */
export function estimatedRating(accuracy: number): number {
  return Math.round(400 + accuracy * 15);
}
