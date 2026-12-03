"use client";

import { useMemo } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { computeGameInsights } from "@/lib/analysis/game-stats";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { formatPgnDate, playerName, timeControlLabel } from "@/lib/chess/game-info";
import { useGameStore } from "@/lib/chess/game-store";
import { useOpening } from "@/lib/chess/use-opening";
import { AccuracyCards } from "./accuracy-cards";
import { EvalGraph } from "./eval-graph";
import { ReviewControls } from "./game-analysis-panel";
import { KeyMoments } from "./key-moments";
import { ClassificationTable, PhaseGradesTable, StatsTable } from "./result-tables";
import { TimeChart } from "./time-chart";

/** "ACPL 24" under an accuracy card: the average centipawn loss the review measured. */
function acplCaption(acpl: number | null): string | undefined {
  return acpl === null ? undefined : `ACPL ${Math.round(acpl)}`;
}

/**
 * The Summary tab, top to bottom: what the game was (chips from its tags),
 * the controls that run the review, then — once a review exists for this
 * game — accuracy, the evaluation graph, time per move (when the PGN has
 * clocks), the classification table, phase grades, whole-game stats and the
 * key moments.
 */
export function SummaryTab({ onImport }: { onImport: () => void }) {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const headers = useGameStore((s) => s.headers);
  const clocks = useGameStore((s) => s.clocks);
  const result = useAnalysisStore((s) => s.result);

  const current = isAnalysisCurrent(result, gameId, moveList) && result && result.moves.length > 0 ? result : null;
  const insights = useMemo(
    () => (current ? computeGameInsights(startFen, moveList, current.moves) : null),
    [current, startFen, moveList]
  );

  const timeControl = timeControlLabel(headers.TimeControl, headers.Site);
  const date = formatPgnDate(headers.Date);
  const opening = useOpening();
  const openingText = [opening.eco, opening.name].filter(Boolean).join(" · ");
  const outcome = headers.Result && headers.Result !== "*" ? headers.Result : null;
  const hasGame = moveList.length > 0;
  const hasClocks = clocks.length > 0 && clocks.length === moveList.length;

  const whiteName = playerName(headers, "w");
  const blackName = playerName(headers, "b");

  return (
    <div className="tab-page">
      {hasGame && (
        <div className="chips flush" style={{ marginBottom: 14 }}>
          {timeControl && <span>{timeControl}</span>}
          {date && <span>{date}</span>}
          {outcome && <span>Hasil {outcome}</span>}
          {openingText && <span title="Pembukaan">{openingText}</span>}
          <span>{moveList.length} ply</span>
        </div>
      )}

      <ReviewControls onImport={onImport} />

      {current && insights && (
        <>
          <AccuracyCards
            white={{ name: whiteName, accuracy: current.accuracy.white, caption: acplCaption(insights.white.acpl) }}
            black={{ name: blackName, accuracy: current.accuracy.black, caption: acplCaption(insights.black.acpl) }}
          />
        </>
      )}

      {hasGame && (
        <>
          <h4 className="panel-h4" style={{ marginTop: current ? 4 : 0 }}>
            Grafik evaluasi
          </h4>
          <EvalGraph />
        </>
      )}

      {hasClocks && (
        <>
          <h4 className="panel-h4">Waktu per langkah</h4>
          <TimeChart />
        </>
      )}

      {current && insights && (
        <>
          <h4 className="panel-h4">Klasifikasi langkah</h4>
          <ClassificationTable moves={current.moves} />

          <h4 className="panel-h4">Fase permainan</h4>
          <PhaseGradesTable insights={insights} />

          <h4 className="panel-h4">Statistik</h4>
          <StatsTable insights={insights} moves={current.moves} />

          <h4 className="panel-h4">Momen penting</h4>
          <KeyMoments emptyText="Tidak ada momen yang menonjol." />
        </>
      )}
    </div>
  );
}
