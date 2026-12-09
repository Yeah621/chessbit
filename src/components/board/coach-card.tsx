"use client";

import { Fragment, type CSSProperties } from "react";

import { Icon } from "@/components/icons";
import { CLASSIFICATION_STYLES, ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import { mateNote } from "@/lib/analysis/mate-note";
import { bestLineOf, useCurrentPositionEvaluation, useViewedMove } from "@/lib/analysis/use-current-evaluation";
import { lineWhiteWinPercent } from "@/lib/analysis/win-percent";
import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { formatLineEvalShort } from "@/lib/engine/format-eval";
import { useLiveEvaluation } from "@/lib/engine/live-engine-store";
import { ClassificationIcon } from "./classification-icon";

/**
 * The card above the tabs that says what the move on the board was: its
 * classification, what that means, the better move when there was one (with
 * the switch for its arrow), and the evaluation of the position. The colored
 * edge and the icon follow the classification.
 */
export function CoachCard() {
  const viewed = useViewedMove();
  const evaluation = useCurrentPositionEvaluation();
  const live = useLiveEvaluation();
  const best = bestLineOf(evaluation) ?? bestLineOf(live);
  const moveCount = useGameStore((s) => s.moveList.length);
  const source = useGameStore((s) => s.source);
  const showBestAlternative = useBoardUiStore((s) => s.showBestAlternative);
  const setShowBestAlternative = useBoardUiStore((s) => s.setShowBestAlternative);

  const { entry, analyzed } = viewed;
  const style = analyzed ? CLASSIFICATION_STYLES[analyzed.classification] : null;
  const betterMove =
    analyzed && analyzed.bestMoveSan && ERROR_CLASSIFICATIONS.includes(analyzed.classification)
      ? analyzed.bestMoveSan
      : null;
  const note = analyzed ? mateNote(analyzed) : null;
  const label = entry ? `${entry.moveNumber}${entry.color === "w" ? "." : "..."} ${entry.san}` : null;
  const blackAhead = best !== null && lineWhiteWinPercent(best) < 50;

  const edge = { "--c": style ? style.color : "var(--ac)" } as CSSProperties;

  return (
    <div className="coach" style={edge} role="status" aria-atomic="true">
      {/* Keyed per move, so each step replays the card's little entrance. */}
      <Fragment key={viewed.key}>
        {entry && analyzed && style ? (
          <>
            <ClassificationIcon
              classification={analyzed.classification}
              size={38}
              flat
              decorative
              className="coach-icon"
            />
            <div className="coach-body">
              {viewed.inVariation && <small className="text-[11px] font-bold text-[var(--mu)]">Jalur alternatif</small>}
              <b>
                {entry.san} — {style.label}
              </b>
              <p>{style.description}</p>
              {note && <p className="mt-1 text-[12px] leading-snug text-[var(--mu)]">{note}</p>}
              {betterMove && (
                <span className={`best-move${showBestAlternative ? "" : " off"}`}>
                  Langkah terbaik: {betterMove}
                  <button
                    type="button"
                    onClick={() => setShowBestAlternative(!showBestAlternative)}
                    aria-pressed={showBestAlternative}
                    aria-label={showBestAlternative ? "Sembunyikan panah langkah terbaik" : "Tampilkan panah langkah terbaik"}
                    title={showBestAlternative ? "Sembunyikan panah langkah terbaik" : "Tampilkan panah langkah terbaik"}
                  >
                    <Icon name={showBestAlternative ? "on" : "off"} width={14} height={14} />
                  </button>
                </span>
              )}
            </div>
          </>
        ) : entry && label && viewed.engineLine ? (
          // A move of a line the engine suggested: shown, never graded.
          <div className="coach-body">
            <small className="text-[11px] font-bold text-[var(--mu)]">Garis mesin</small>
            <b>{label}</b>
            <p>{viewed.engineLine.title}</p>
          </div>
        ) : entry && label ? (
          <div className="coach-body">
            {viewed.inVariation && <small className="text-[11px] font-bold text-[var(--mu)]">Jalur alternatif</small>}
            <b>{label}</b>
            <p>Langkah ini belum dianalisis.</p>
          </div>
        ) : (
          <div className="coach-body">
            <b>{moveCount === 0 && source === null ? "Belum ada partai" : "Posisi awal"}</b>
            <p>
              {moveCount === 0 && source === null
                ? "Impor PGN, FEN, atau partai dari Chess.com dan Lichess."
                : "Gunakan tombol kontrol atau panah keyboard untuk menelusuri partai."}
            </p>
          </div>
        )}
        {best && <span className={`eval-pill${blackAhead ? " is-black" : ""}`}>{formatLineEvalShort(best)}</span>}
      </Fragment>
    </div>
  );
}
