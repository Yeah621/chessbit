"use client";

import { useCallback, useMemo } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { GAME_PHASES, divideGame, phaseOfMove, type GamePhase } from "@/lib/analysis/game-phases";
import { computeGameInsights, phaseMoveRanges, type GameInsights, type PhaseMoveRange } from "@/lib/analysis/game-stats";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { playerName, type OpeningInfo } from "@/lib/chess/game-info";
import { useGameStore } from "@/lib/chess/game-store";
import { useOpening } from "@/lib/chess/use-opening";
import { AccuracyCards } from "./accuracy-cards";
import { KeyMoments } from "./key-moments";
import { PHASE_NAME } from "./result-tables";

function PhaseSection({
  phase,
  first,
  range,
  insights,
  division,
  opening,
}: {
  phase: GamePhase;
  first: boolean;
  range: PhaseMoveRange | null;
  insights: GameInsights | null;
  division: ReturnType<typeof divideGame>;
  opening: OpeningInfo;
}) {
  const headers = useGameStore((s) => s.headers);
  const inPhase = useCallback((ply: number) => phaseOfMove(division, ply) === phase, [division, phase]);

  const acpl = (value: number | null | undefined) => (value === null || value === undefined ? undefined : `ACPL ${Math.round(value)}`);

  // Lichess gives no accuracy for a phase when the game has no middlegame or when only one player moved in it.
  // Say why, rather than leaving two bare dashes (a review that has not reached the phase yet looks the same).
  const moveCount = useGameStore((s) => s.moveList.length);
  const analysedCount = insights ? insights.white.moves + insights.black.moves : 0;
  const noAccuracy =
    insights !== null && insights.white.phases[phase].accuracy === null && insights.black.phases[phase].accuracy === null;
  const noAccuracyNote = !noAccuracy
    ? null
    : division.middle === null
      ? "Partai ini tidak punya middlegame, jadi Lichess juga tidak menghitung akurasi per fase."
      : analysedCount < moveCount
        ? "Analisis belum mencakup seluruh partai, jadi akurasi fase ini belum bisa dihitung."
        : "Akurasi fase ini hanya dihitung bila kedua pemain melangkah di dalamnya (aturan Lichess).";

  return (
    <section>
      <div className={`phase-section${first ? " first" : ""}`}>
        <b>{PHASE_NAME[phase]}</b>
        <small>{range ? `Langkah ${range.firstMove}–${range.lastMove}` : "Tidak dimainkan"}</small>
      </div>

      {phase === "opening" && (opening.name || opening.eco) && (
        <div className="chips flush" style={{ marginBottom: 12 }}>
          {opening.name && <span>Teori: {opening.name}</span>}
          {opening.eco && <span>ECO {opening.eco}</span>}
        </div>
      )}

      {range === null ? (
        <p className="empty-note">Partai berakhir sebelum fase ini.</p>
      ) : insights ? (
        <>
          <AccuracyCards
            white={{ name: playerName(headers, "w"), accuracy: insights.white.phases[phase].accuracy, caption: acpl(insights.white.phases[phase].acpl) }}
            black={{ name: playerName(headers, "b"), accuracy: insights.black.phases[phase].accuracy, caption: acpl(insights.black.phases[phase].acpl) }}
          />
          {noAccuracyNote && <p className="empty-note">{noAccuracyNote}</p>}
          <KeyMoments plyFilter={inPhase} emptyText="Tidak ada momen yang menonjol di fase ini." />
        </>
      ) : (
        <p className="empty-note">Jalankan review untuk melihat akurasi fase ini.</p>
      )}
    </section>
  );
}

/**
 * The Phases tab: the game split into opening, middlegame and endgame (see
 * game-phases.ts), and for each the accuracy of both sides over just those
 * moves (Lichess's own per-phase accuracy, see `phaseAccuracies`), their
 * average centipawn loss, and the key moments that happened in it. The opening
 * also names the theory when the PGN says which one it was.
 */
export function PhasesTab() {
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const result = useAnalysisStore((s) => s.result);
  const opening = useOpening();

  const current = isAnalysisCurrent(result, gameId, moveList) && result && result.moves.length > 0 ? result : null;
  const division = useMemo(() => divideGame([startFen, ...moveList.map((entry) => entry.fen)]), [startFen, moveList]);
  const ranges = useMemo(() => phaseMoveRanges(division, moveList), [division, moveList]);
  const insights = useMemo(
    () => (current ? computeGameInsights(startFen, moveList, current.moves) : null),
    [current, startFen, moveList]
  );

  if (moveList.length === 0) {
    return (
      <div className="tab-page">
        <p className="empty-note" style={{ paddingTop: 0 }}>
          Impor sebuah partai untuk melihat fasenya.
        </p>
      </div>
    );
  }

  return (
    <div className="tab-page">
      {GAME_PHASES.map((phase, index) => (
        <PhaseSection key={phase} phase={phase} first={index === 0} range={ranges[phase]} insights={insights} division={division} opening={opening} />
      ))}
    </div>
  );
}
