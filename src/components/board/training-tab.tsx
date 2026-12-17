"use client";

import { useEffect, useMemo, useState } from "react";

import { isAnalysisCurrent } from "@/lib/analysis/analyze-game";
import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { useGameStore } from "@/lib/chess/game-store";
import { uciLineToSan } from "@/lib/engine/uci-to-san";
import { attemptFromBoardChange, bestUciBefore, countTrainingPlies, summarize } from "@/lib/training/mistake-training";
import { currentTrainingPly, useTrainingStore } from "@/lib/training/training-store";

const SIDE_NAME = { w: "Putih", b: "Hitam" } as const;

/** Rows of progress: one dot per question. */
function Dots({ queue, position, results, status }: { queue: number[]; position: number; results: Record<number, { solved: boolean }>; status: string }) {
  return (
    <div className="flex flex-wrap gap-1.5" aria-hidden="true">
      {queue.map((ply, i) => {
        const r = results[ply];
        const color = r ? (r.solved ? "#81b64c" : "#ca3431") : i === position && status !== "finished" ? "var(--ac)" : "var(--p2)";
        return <span key={ply} style={{ width: 10, height: 10, borderRadius: 5, background: color, display: "inline-block" }} />;
      })}
    </div>
  );
}

/**
 * The Latihan tab ("learn from your mistakes"): walks through the player's
 * own blunders, mistakes and misses one at a time. The board is set to the
 * position before each one and the person has to find a better move; a wrong
 * try puts the board back, a hint shows the piece and then the move.
 */
export function TrainingTab() {
  const gameId = useGameStore((s) => s.gameId);
  const moveList = useGameStore((s) => s.moveList);
  const startFen = useGameStore((s) => s.startFen);
  const result = useAnalysisStore((s) => s.result);
  const phase = useAnalysisStore((s) => s.phase);
  const current = isAnalysisCurrent(result, gameId, moveList) ? result : null;

  const active = useTrainingStore((s) => s.active);
  const trainedGameId = useTrainingStore((s) => s.gameId);
  const side = useTrainingStore((s) => s.side);
  const queue = useTrainingStore((s) => s.queue);
  const position = useTrainingStore((s) => s.position);
  const status = useTrainingStore((s) => s.status);
  const feedback = useTrainingStore((s) => s.feedback);
  const attempts = useTrainingStore((s) => s.attempts);
  const hint = useTrainingStore((s) => s.hint);
  const results = useTrainingStore((s) => s.results);
  const ply = useTrainingStore((s) => currentTrainingPly(s));
  const { start, giveHint, reveal, skip, next, retryMissed, stop } = useTrainingStore.getState();

  const [includeInaccuracies, setIncludeInaccuracies] = useState(false);
  const [pickedSide, setPickedSide] = useState<"w" | "b" | null>(null);

  const counts = useMemo(() => (current ? countTrainingPlies(current.moves, includeInaccuracies) : { w: 0, b: 0 }), [current, includeInaccuracies]);
  const chosen: "w" | "b" = pickedSide ?? (counts.b > counts.w ? "b" : "w");

  // Another game on the board ends the session; so does leaving the tab (unmount).
  useEffect(() => {
    if (active && trainedGameId !== gameId) stop();
  }, [active, trainedGameId, gameId, stop]);
  useEffect(() => () => useTrainingStore.getState().stop(), []);

  // Put the board on the question: the position before the move, from the player's side.
  const questionKey = `${position}:${queue.join(",")}`;
  useEffect(() => {
    if (!active || ply === null || status !== "asking") return;
    const game = useGameStore.getState();
    game.goToPly(ply - 1);
    useGameStore.setState({ orientation: side === "w" ? "white" : "black" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, questionKey, side]);

  // Judge whatever the person plays on the question's position.
  useEffect(() => {
    if (!active || !current) return;
    return useGameStore.subscribe((state, previous) => {
      const t = useTrainingStore.getState();
      const q = currentTrainingPly(t);
      if (q === null || t.status !== "asking") return;
      const move = current.moves[q];
      if (!move) return;

      const uci = attemptFromBoardChange(state, previous, q);
      if (!uci) return;

      t.submit(move, uci);
      if (useTrainingStore.getState().status === "asking") {
        // Not it: let the move show for a moment, then put the board back.
        setTimeout(() => {
          const s = useTrainingStore.getState();
          if (currentTrainingPly(s) === q && s.status === "asking") useGameStore.getState().goToPly(q - 1);
        }, 700);
      }
    });
  }, [active, current]);

  if (!current) {
    return (
      <div className="tab-page">
        <h4 className="panel-h4" style={{ marginTop: 0 }}>
          Latihan dari kesalahan
        </h4>
        <p className="text-[13px] text-[var(--mu)]">
          {phase === "quick" || phase === "deepen"
            ? "Review sedang berjalan — latihan bisa dimulai begitu selesai."
            : "Jalankan review dulu (tab Ringkasan); soalnya diambil dari kesalahanmu di partai ini."}
        </p>
      </div>
    );
  }

  // ---- idle: pick a side and start
  if (!active) {
    const total = counts[chosen];
    return (
      <div className="tab-page">
        <h4 className="panel-h4" style={{ marginTop: 0 }}>
          Latihan dari kesalahan
        </h4>
        <p className="mb-3 text-[13px] text-[var(--mu)]">
          Papan dibuka di posisi sebelum tiap kesalahanmu. Cari langkah yang lebih baik; salah? Papan kembali dan kamu bisa coba lagi.
        </p>
        <div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label="Pilih sisi">
          {(["w", "b"] as const).map((c) => (
            <button key={c} type="button" className={`chip-toggle${chosen === c ? " on" : ""}`} aria-pressed={chosen === c} onClick={() => setPickedSide(c)}>
              {SIDE_NAME[c]} ({counts[c]})
            </button>
          ))}
          <button type="button" className={`chip-toggle${includeInaccuracies ? " on" : ""}`} aria-pressed={includeInaccuracies} onClick={() => setIncludeInaccuracies((v) => !v)}>
            + Inaccuracy
          </button>
        </div>
        {total === 0 ? (
          <p className="text-[13px] text-[var(--mu)]">
            Tidak ada kesalahan yang bisa dilatih untuk {SIDE_NAME[chosen]}
            {!includeInaccuracies ? " — coba sertakan inaccuracy." : "."}
          </p>
        ) : (
          <button type="button" className="primary-btn" onClick={() => start({ gameId, moves: current.moves, side: chosen, includeInaccuracies })}>
            Mulai latihan ({total} soal)
          </button>
        )}
      </div>
    );
  }

  // ---- finished
  if (status === "finished") {
    const s = summarize(queue, results);
    return (
      <div className="tab-page">
        <h4 className="panel-h4" style={{ marginTop: 0 }}>
          Latihan selesai
        </h4>
        <Dots queue={queue} position={position} results={results} status={status} />
        <p className="my-3 text-[14px]">
          <b>
            {s.clean + s.hinted} dari {s.total}
          </b>{" "}
          soal terjawab
          {s.hinted > 0 ? ` (${s.hinted} dengan petunjuk)` : ""}
          {s.missed > 0 ? `, ${s.missed} dilewati atau dilihat jawabannya` : ""}.
        </p>
        <div className="flex flex-wrap gap-1.5">
          {s.missed > 0 && (
            <button type="button" className="primary-btn" onClick={() => retryMissed()}>
              Ulangi yang belum benar
            </button>
          )}
          <button type="button" className="pill-btn" onClick={() => stop()}>
            Selesai
          </button>
        </div>
      </div>
    );
  }

  // ---- a question
  const move = ply !== null ? current.moves[ply] : null;
  if (!move || ply === null) return null;
  const before = ply === 0 ? startFen : moveList[ply - 1]!.fen;
  const bestUci = bestUciBefore(move);
  const bestSan = bestUci ? uciLineToSan(before, [bestUci]) : "";
  const label = CLASSIFICATION_STYLES[move.classification];
  const last = position >= queue.length - 1;

  return (
    <div className="tab-page">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="panel-h4" style={{ margin: 0 }}>
          Soal {position + 1} dari {queue.length}
        </h4>
        <button type="button" className="pill-btn" onClick={() => stop()}>
          Keluar
        </button>
      </div>
      <Dots queue={queue} position={position} results={results} status={status} />

      <p className="mt-3 text-[14px]">
        Giliran <b>{SIDE_NAME[side]}</b> (langkah ke-{move.moveNumber}). Cari langkah yang lebih baik dari yang dimainkan di partai.
      </p>

      <div role="status" aria-live="polite" className="mt-2 min-h-[22px] text-[13px]">
        {status === "asking" && feedback === "wrong" && <span style={{ color: "#ca3431" }}>Bukan itu — coba lagi.</span>}
        {status === "asking" && feedback === "original" && (
          <span style={{ color: "#ca3431" }}>Itu langkah yang dimainkan di partai. Cari yang lain.</span>
        )}
        {status === "asking" && !feedback && hint === 1 && <span className="text-[var(--mu)]">Petunjuk: bidak yang digerakkan ditandai hijau.</span>}
        {status === "correct" && (
          <span style={{ color: "#5f9b2c" }}>
            <b>Benar!</b> Langkah yang kamu mainkan di partai, {move.san}, kehilangan {Math.round(move.winPercentLost)}% peluang menang
            {label ? ` (${label.label})` : ""}.
          </span>
        )}
        {status === "revealed" && (
          <span>
            Jawabannya <b>{bestSan || "—"}</b> (panah hijau). Di partai kamu bermain {move.san}
            {label ? ` (${label.label})` : ""}.
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {status === "asking" && (
          <>
            <button type="button" className="pill-btn" onClick={() => giveHint()} disabled={hint >= 2}>
              {hint === 0 ? "Petunjuk" : "Petunjuk lagi"}
            </button>
            <button type="button" className="pill-btn" onClick={() => reveal()}>
              Lihat jawaban
            </button>
            <button type="button" className="pill-btn" onClick={() => skip()}>
              Lewati
            </button>
          </>
        )}
        {(status === "correct" || status === "revealed") && (
          <button type="button" className="primary-btn" onClick={() => next()}>
            {last ? "Selesai" : "Soal berikutnya"}
          </button>
        )}
      </div>
    </div>
  );
}
