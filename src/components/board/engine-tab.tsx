"use client";

import { copyPgn, copyText, downloadPgn } from "@/components/pgn-actions";
import { bestLineOf, useCurrentPositionEvaluation, useViewedMove } from "@/lib/analysis/use-current-evaluation";
import { lineDisplayWinPercent, lineWhiteWinPercent } from "@/lib/analysis/win-percent";
import { ENGINE_DEPTHS, ENGINE_LINE_CHOICES, useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { parseTimeControl, timeSpentPerPly } from "@/lib/chess/pgn-clocks";
import { formatLineEval, formatLineEvalShort } from "@/lib/engine/format-eval";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import { useLiveEngineStore, useLiveEvaluation } from "@/lib/engine/live-engine-store";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { DeepSearchPanel } from "./deep-search-panel";

/**
 * The live engine's lines for the position on the board — the same search that
 * draws the blue arrows. The depth and the number of lines are the board's
 * preferences; each row shows its score and its continuation in SAN, and
 * clicking one plays its first move on the board (as a side line).
 */
function LiveLines() {
  const currentFen = useGameStore((s) => s.currentFen);
  const makeMove = useGameStore((s) => s.makeMove);
  const liveEngine = useBoardUiStore((s) => s.liveEngine);
  const depth = useBoardUiStore((s) => s.engineDepth);
  const lineCount = useBoardUiStore((s) => s.engineLines);
  const setLiveEngine = useBoardUiStore((s) => s.setLiveEngine);
  const setDepth = useBoardUiStore((s) => s.setEngineDepth);
  const setLineCount = useBoardUiStore((s) => s.setEngineLines);
  const status = useLiveEngineStore((s) => s.status);
  const paused = useLiveEngineStore((s) => s.paused);
  const evaluation = useLiveEvaluation();

  const lines = [...(evaluation?.lines ?? [])].sort((a, b) => a.multipv - b.multipv).slice(0, lineCount);

  function playFirstMove(uci: string | null) {
    const match = uci ? /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci) : null;
    if (!match) return;
    makeMove(match[1] as never, match[2] as never, (match[3] ?? "q") as never);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="panel-h4" style={{ margin: 0 }}>
          Mesin langsung
        </h4>
        <div className="flex items-center gap-2">
          {liveEngine && evaluation && (
            <span className="text-[12px] tabular-nums text-[var(--mu)]" title="Depth tercapai / depth diminta">
              d{evaluation.depth}/{depth}
            </span>
          )}
          {liveEngine && status === "analyzing" && !paused && <span className="status-dot live" aria-label="Sedang menganalisis" />}
          <button
            type="button"
            className={`chip-toggle${liveEngine ? " on" : ""}`}
            role="switch"
            aria-checked={liveEngine}
            onClick={() => setLiveEngine(!liveEngine)}
          >
            {liveEngine ? "Menyala" : "Mati"}
          </button>
        </div>
      </div>

      <div className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Depth pencarian">
        {ENGINE_DEPTHS.map((d) => (
          <button key={d} type="button" className={`chip-toggle${depth === d ? " on" : ""}`} aria-pressed={depth === d} onClick={() => setDepth(d)}>
            d{d}
          </button>
        ))}
        <span className="mx-1 self-center text-[12px] text-[var(--mu)]">Garis</span>
        {ENGINE_LINE_CHOICES.map((n) => (
          <button key={n} type="button" className={`chip-toggle${lineCount === n ? " on" : ""}`} aria-pressed={lineCount === n} onClick={() => setLineCount(n)}>
            {n}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        {!liveEngine ? (
          <p className="text-[12px] text-[var(--mu)]">Engine langsung mati — nyalakan untuk melihat garis dan panah rekomendasi.</p>
        ) : paused ? (
          <p className="text-[12px] text-[var(--mu)]">Dijeda selama review atau pencarian mendalam berjalan.</p>
        ) : lines.length === 0 ? (
          <p className="text-[12px] text-[var(--mu)]">
            {status === "error" ? "Mesin gagal dimuat." : status === "loading" ? "Memuat mesin…" : "Sedang berpikir…"}
          </p>
        ) : (
          lines.map((line) => (
            <button
              key={line.multipv}
              type="button"
              className="flex items-baseline gap-2.5 rounded-lg bg-[var(--p2)] px-2.5 py-1.5 text-left hover:brightness-95 disabled:cursor-default"
              onClick={() => playFirstMove(line.bestMoveUci)}
              disabled={!line.bestMoveUci}
              title={line.bestMoveUci ? "Mainkan langkah pertama garis ini di papan" : undefined}
            >
              <b className="shrink-0 text-[12px]">{formatLineEval(line)}</b>
              <span className="truncate font-mono text-[12px] text-[var(--mu)]">
                {line.terminal ? (line.terminal.kind === "checkmate" ? "Skakmat" : "Pat") : uciLineToSan(currentFen, line.pv)}
              </span>
            </button>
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
  const live = useLiveEvaluation();
  const { entry, analyzed } = useViewedMove();
  // The review's stored evaluation when this ply has one, otherwise what the live engine has found so far.
  const best = bestLineOf(evaluation) ?? bestLineOf(live);
  const shownDepth = evaluation ? evaluation.depth : live?.depth;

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
          {best ? `Evaluasi posisi ini · depth ${shownDepth ?? "?"}` : "Belum dievaluasi — jalankan review atau lihat mesin langsung di bawah."}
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
        <LiveLines />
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
