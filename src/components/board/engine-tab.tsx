"use client";

import { useEffect, useState } from "react";

import { copyPgn, copyText, downloadPgn } from "@/components/pgn-actions";
import { bestLineOf, useCurrentPositionEvaluation, useViewedMove } from "@/lib/analysis/use-current-evaluation";
import { lineDisplayWinPercent, lineWhiteWinPercent } from "@/lib/analysis/win-percent";
import { useGameStore } from "@/lib/chess/game-store";
import { parseTimeControl, timeSpentPerPly } from "@/lib/chess/pgn-clocks";
import { formatLineEval, formatLineEvalShort } from "@/lib/engine/format-eval";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import { useStockfish } from "@/lib/engine/use-stockfish";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { DeepSearchPanel } from "./deep-search-panel";

const DEPTHS = [14, 18, 22] as const;

/**
 * A live Stockfish on whatever position is on the board — separate from the
 * game review: it re-searches on every position change and shows the engine's
 * top lines (the app's multi-line setting) at the chosen depth. It exists only
 * while the Engine tab is open, so nothing searches in the background.
 */
function ExplorerEngine() {
  const currentFen = useGameStore((s) => s.currentFen);
  const { status, evaluation, analyze, stop } = useStockfish();
  const [depth, setDepth] = useState<number>(18);

  useEffect(() => {
    analyze(currentFen, depth);
    return () => stop();
    // `analyze` / `stop` are stable; the search restarts only when the position or depth changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentFen, depth]);

  const lines = [...(evaluation?.lines ?? [])].sort((a, b) => a.multipv - b.multipv);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="panel-h4" style={{ margin: 0 }}>
          Mesin langsung
        </h4>
        <div className="flex items-center gap-2">
          {evaluation && (
            <span className="text-[12px] tabular-nums text-[var(--mu)]" title="Depth tercapai / depth diminta">
              d{evaluation.depth}/{depth}
            </span>
          )}
          {status === "analyzing" && <span className="status-dot live" aria-label="Sedang menganalisis" />}
        </div>
      </div>
      <div className="mb-2 flex gap-1.5" role="group" aria-label="Depth pencarian">
        {DEPTHS.map((d) => (
          <button key={d} type="button" className={`chip-toggle${depth === d ? " on" : ""}`} aria-pressed={depth === d} onClick={() => setDepth(d)}>
            d{d}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {lines.length === 0 ? (
          <p className="text-[12px] text-[var(--mu)]">
            {status === "error" ? "Mesin gagal dimuat." : status === "loading" ? "Memuat mesin…" : "Sedang berpikir…"}
          </p>
        ) : (
          lines.map((line) => (
            <div key={line.multipv} className="flex items-baseline gap-2.5 rounded-lg bg-[var(--p2)] px-2.5 py-1.5">
              <b className="shrink-0 text-[12px]">{formatLineEval(line)}</b>
              <span className="truncate font-mono text-[12px] text-[var(--mu)]">
                {line.terminal ? (line.terminal.kind === "checkmate" ? "Skakmat" : "Pat") : uciLineToSan(currentFen, line.pv)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/** White's chance to win as a two-part bar. (Stockfish gives no draw odds here, so there is no draw segment.) */
function WinChanceBar({ whitePercent }: { whitePercent: number }) {
  const white = Math.round(whitePercent);
  return (
    <div className="wl-bar" role="img" aria-label={`Peluang menang: Putih ${white}%, Hitam ${100 - white}%`}>
      <div style={{ width: `${white}%`, background: "#f4f4f4", color: "#222" }}>{white >= 14 ? `${white}%` : ""}</div>
      <div style={{ flex: 1, background: "#403d39", color: "#fff" }}>{100 - white >= 14 ? `${100 - white}%` : ""}</div>
    </div>
  );
}

/**
 * The Engine tab: the evaluation of the position on the board and how the
 * move into it changed White's chances, a live multi-line Stockfish, the
 * deepening panel for reviewed games, and the position's FEN with copy / PGN
 * actions.
 */
export function EngineTab() {
  const currentFen = useGameStore((s) => s.currentFen);
  const clocks = useGameStore((s) => s.clocks);
  const headers = useGameStore((s) => s.headers);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const evaluation = useCurrentPositionEvaluation();
  const { entry, analyzed } = useViewedMove();
  const best = bestLineOf(evaluation);

  const whitePercent = best ? lineDisplayWinPercent(best) : null;
  const blackAhead = best !== null && lineWhiteWinPercent(best) < 50;

  // The mover's win% before and after is from THEIR side; White's view is the mirror for Black.
  const shift =
    analyzed && entry
      ? entry.color === "w"
        ? [analyzed.winPercentBefore, analyzed.winPercentAfter]
        : [100 - analyzed.winPercentBefore, 100 - analyzed.winPercentAfter]
      : null;

  const spent = timeSpentPerPly(clocks, parseTimeControl(headers.TimeControl));
  const thinkTime = !entry ? null : (spent[currentMoveIndex] ?? null);

  return (
    <div className="tab-page">
      <div className="eval-line">
        {best ? (
          <span className={`eval-pill${blackAhead ? " is-black" : ""}`} style={{ marginLeft: 0 }}>
            {formatLineEvalShort(best)}
          </span>
        ) : (
          <span className="eval-pill" style={{ marginLeft: 0, opacity: 0.55 }}>
            –
          </span>
        )}
        <span className="text-[13px] text-[var(--mu)]">
          {best ? `Evaluasi posisi ini · depth ${evaluation?.depth ?? "?"}` : "Belum dievaluasi — jalankan review atau lihat mesin langsung di bawah."}
        </span>
      </div>
      {whitePercent !== null && <WinChanceBar whitePercent={whitePercent} />}

      {(analyzed || shift || thinkTime !== null) && (
        <div className="chips flush">
          {analyzed && (
            <span style={{ color: `color-mix(in srgb, ${CLASSIFICATION_STYLES[analyzed.classification].color} 55%, var(--tx))` }}>
              {CLASSIFICATION_STYLES[analyzed.classification].label}
            </span>
          )}
          {shift && (
            <span>
              Peluang putih {Math.round(shift[0]!)}% → {Math.round(shift[1]!)}%
            </span>
          )}
          {thinkTime !== null && <span>{thinkTime.toFixed(1)} dtk</span>}
        </div>
      )}

      <div className="sub-card" style={{ marginTop: 14 }}>
        <ExplorerEngine />
      </div>

      <DeepSearchPanel />

      <h4 className="panel-h4">FEN</h4>
      <code className="fen-box">{currentFen}</code>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <button type="button" className="pill-btn" onClick={() => void copyText(currentFen, "FEN disalin")}>
          Salin FEN
        </button>
        <button type="button" className="pill-btn" onClick={() => void copyPgn()}>
          Salin PGN
        </button>
        <button type="button" className="pill-btn" onClick={downloadPgn}>
          Unduh PGN
        </button>
      </div>
    </div>
  );
}
