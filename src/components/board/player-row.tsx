"use client";

import { useMemo } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { isStandardStartFen } from "@/lib/analysis/win-percent";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { capturedPieces } from "@/lib/chess/captured";
import { playerName, playerRating } from "@/lib/chess/game-info";
import { useGameStore } from "@/lib/chess/game-store";
import { clockAfter, formatClock, parseTimeControl } from "@/lib/chess/pgn-clocks";
import { pieceSrc } from "@/lib/chess/pieces";
import { usePlayStore } from "@/lib/play/play-store";
import { PlayClock } from "@/components/play/play-clock";

/**
 * One player's strip above or below the board: a king for an avatar, name and
 * rating, the pieces they have taken (with the material lead), their accuracy
 * once the game is reviewed, and — when the PGN carries clock comments — their
 * clock, lit while it is their move. Every piece of it that has no data (no
 * ratings in the PGN, no clocks, no review yet) is simply left out.
 */
export function PlayerRow({ color }: { color: "w" | "b" }) {
  const headers = useGameStore((s) => s.headers);
  const gameId = useGameStore((s) => s.gameId);
  const startFen = useGameStore((s) => s.startFen);
  const moveList = useGameStore((s) => s.moveList);
  const clocks = useGameStore((s) => s.clocks);
  const currentFen = useGameStore((s) => s.currentFen);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const result = useAnalysisStore((s) => s.result);
  const pieceSet = useBoardUiStore((s) => s.pieceSet);
  // While a game against the engine is on (or just ended) the clocks are the game's own, live ones.
  const livePlay = usePlayStore((s) => s.mode === "play" && s.phase !== "setup");

  const name = playerName(headers, color);
  const rating = playerRating(headers, color);

  // The trays count what is missing from the 16 each side starts with, so
  // they only make sense for a game that began from the ordinary start.
  const trays = useMemo(
    () => (isStandardStartFen(startFen) ? capturedPieces(currentFen) : null),
    [startFen, currentFen]
  );
  const taken = trays ? (color === "w" ? trays.byWhite : trays.byBlack) : [];
  const lead = trays ? (color === "w" ? trays.balance : -trays.balance) : 0;

  const accuracy =
    result && isAnalysisCurrent(result, gameId, moveList) && result.moves.length > 0
      ? color === "w"
        ? result.accuracy.white
        : result.accuracy.black
      : null;

  const hasClocks = clocks.length > 0 && clocks.length === moveList.length;
  const seconds = hasClocks
    ? clockAfter(
        clocks,
        moveList.map((entry) => entry.color),
        color,
        currentMoveIndex,
        parseTimeControl(headers.TimeControl)
      )
    : null;
  const toMove = currentFen.split(" ")[1] === color;

  return (
    <div className="player">
      <span className={`avatar ${color === "w" ? "is-white" : "is-black"}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={pieceSrc(pieceSet, color === "w" ? "wK" : "bK")} alt="" />
      </span>
      <div className="player-name">
        <span className="who">
          <b>{name}</b>
          {rating !== null && <small>{rating}</small>}
        </span>
        <div className="captured" aria-label={taken.length > 0 ? "Bidak yang ditangkap" : undefined}>
          {taken.map(({ code, count }) => (
            <span className="group" key={code}>
              {Array.from({ length: count }, (_, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={pieceSrc(pieceSet, code)} alt="" />
              ))}
            </span>
          ))}
          {lead > 0 && <b>+{lead}</b>}
        </div>
      </div>
      <div className="player-stats">
        {accuracy !== null && (
          <span className="accuracy-chip" title="Akurasi">
            {accuracy.toFixed(1)}%
          </span>
        )}
        {livePlay ? (
          <PlayClock color={color} />
        ) : (
          seconds !== null && (
            <span className={`clock${toMove ? " on" : ""}`} title="Sisa waktu">
              {formatClock(seconds)}
            </span>
          )
        )}
      </div>
    </div>
  );
}
