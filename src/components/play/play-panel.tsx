"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { Icon } from "@/components/icons";
import { useGameStore } from "@/lib/chess/game-store";
import {
  INCREMENT_OPTIONS,
  REASON_TEXT,
  TIME_OPTIONS,
  availableLevels,
  levelById,
  timeControlLabel,
  type ColorChoice,
} from "@/lib/play/play-config";
import { refreshBridge } from "@/lib/engine/bridge-status";
import { useEngineSettings } from "@/lib/engine/engine-settings-store";
import { reviewFinishedGame } from "@/lib/play/play-actions";
import { opponentCapsOf, useOpponentName } from "@/lib/play/opponent";
import { usePlayStore } from "@/lib/play/play-store";

const COLOR_CHOICES: ReadonlyArray<{ id: ColorChoice; label: string }> = [
  { id: "white", label: "Putih" },
  { id: "random", label: "Acak" },
  { id: "black", label: "Hitam" },
];

function levelNote(elo: number | null): string {
  return elo === null
    ? "Kekuatan penuh Stockfish. Hampir mustahil dikalahkan."
    : `Meniru permainan sekitar ${elo} (skala Elo engine, bukan rating Chess.com).`;
}

/** Pick a colour, a time control, an increment and a level, then start. */
function SetupCard() {
  const config = usePlayStore((s) => s.config);
  const setConfig = usePlayStore((s) => s.setConfig);
  const startGame = usePlayStore((s) => s.startGame);
  const hasMoves = useGameStore((s) => s.moveList.length > 0);
  const level = levelById(config.levelId);
  const opponent = useOpponentName();
  const playEngine = useEngineSettings((s) => s.playEngine);
  const caps = useEngineSettings(useShallow((s) => opponentCapsOf(s)));
  const levels = useMemo(() => availableLevels(caps), [caps]);

  // A local opponent's abilities come from the bridge, so ask it once when the setup opens.
  useEffect(() => {
    if (playEngine) void refreshBridge();
  }, [playEngine]);
  // An opponent without UCI_Elo plays at full strength only: move off a level it cannot play.
  useEffect(() => {
    if (!levels.some((item) => item.id === config.levelId)) setConfig({ levelId: levels[levels.length - 1]!.id });
  }, [levels, config.levelId, setConfig]);

  return (
    <div className="play-body">
      <h2 className="play-title">Main lawan {playEngine ? opponent : "Stockfish"}</h2>

      <section className="play-group" aria-label="Warna">
        <h3>Warna</h3>
        <div className="segmented" role="radiogroup" aria-label="Warna bidak">
          {COLOR_CHOICES.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={config.color === id}
              className={config.color === id ? "on" : undefined}
              onClick={() => setConfig({ color: id })}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="play-group" aria-label="Waktu">
        <h3>Waktu</h3>
        <div className="play-opts four" role="radiogroup" aria-label="Waktu per pemain">
          {TIME_OPTIONS.map(({ minutes, kind }) => (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={config.minutes === minutes}
              className={`pill-btn play-opt${config.minutes === minutes ? " on" : ""}`}
              onClick={() => setConfig({ minutes })}
            >
              <b>{minutes} mnt</b>
              <small>{kind}</small>
            </button>
          ))}
        </div>
        <div className="segmented play-inc" role="radiogroup" aria-label="Tambahan waktu per langkah">
          {INCREMENT_OPTIONS.map((seconds) => (
            <button
              key={seconds}
              type="button"
              role="radio"
              aria-checked={config.increment === seconds}
              className={config.increment === seconds ? "on" : undefined}
              onClick={() => setConfig({ increment: seconds })}
            >
              {seconds === 0 ? "Tanpa tambahan" : `+${seconds} detik`}
            </button>
          ))}
        </div>
      </section>

      <section className="play-group" aria-label="Level">
        <h3>Level engine</h3>
        <div className="play-opts three" role="radiogroup" aria-label="Level engine">
          {levels.map((item) => (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={config.levelId === item.id}
              className={`pill-btn play-opt${config.levelId === item.id ? " on" : ""}`}
              onClick={() => setConfig({ levelId: item.id })}
            >
              <b>{item.label}</b>
              <small>{item.elo === null ? "Penuh" : item.elo}</small>
            </button>
          ))}
        </div>
        <p className="play-note">{levelNote(level.elo)}</p>
      </section>

      <button type="button" className="primary-btn w-full" onClick={startGame}>
        <Icon name="play" />
        Mulai main · {timeControlLabel(config.minutes, config.increment)}
      </button>
      {hasMoves && <p className="play-note">Partai yang sedang terbuka di papan akan diganti.</p>}
    </div>
  );
}

/** The moves so far, read-only (the board is locked to the game while it is on). */
function MovesSoFar() {
  const moveList = useGameStore((s) => s.moveList);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = box.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [moveList.length]);

  const rows: Array<{ number: number; white?: string; black?: string }> = [];
  moveList.forEach((entry, index) => {
    if (entry.color === "w" || rows.length === 0) rows.push({ number: Math.floor(index / 2) + 1 });
    const row = rows[rows.length - 1]!;
    if (entry.color === "w") row.white = entry.san;
    else row.black = entry.san;
  });

  return (
    <div className="play-moves thin-scrollbar" ref={box} aria-label="Langkah">
      {rows.length === 0 ? (
        <span className="play-note">Belum ada langkah.</span>
      ) : (
        rows.map((row) => (
          <div key={row.number} className="play-move-row">
            <span>{row.number}.</span>
            <b>{row.white ?? "…"}</b>
            <b>{row.black ?? ""}</b>
          </div>
        ))
      )}
    </div>
  );
}

/** While a game is on: whose turn it is, the moves, and the way out. */
function GameCard() {
  const humanColor = usePlayStore((s) => s.humanColor);
  const config = usePlayStore((s) => s.config);
  const thinking = usePlayStore((s) => s.thinking);
  const engineError = usePlayStore((s) => s.engineError);
  const resign = usePlayStore((s) => s.resign);
  const abort = usePlayStore((s) => s.abort);
  const retryEngine = usePlayStore((s) => s.retryEngine);
  const plyCount = useGameStore((s) => s.moveList.length);
  const turn = useGameStore((s) => s.currentFen.split(" ")[1]);
  const [confirming, setConfirming] = useState(false);

  // Asking twice is the safeguard against a stray tap; it lapses by itself.
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const level = levelById(config.levelId);
  const opponent = useOpponentName();
  const yourTurn = turn === humanColor;
  const status = engineError ?? (yourTurn ? "Giliranmu" : thinking ? `${opponent} berpikir…` : `Giliran ${opponent}`);

  return (
    <div className="play-body">
      <div className="review-card play-status" aria-live="polite">
        <b className={engineError ? "play-error" : undefined}>{status}</b>
        <span>
          Kamu ({humanColor === "w" ? "Putih" : "Hitam"}) vs {opponent}
          {level.elo !== null ? ` · ${level.elo}` : " · Penuh"} · {timeControlLabel(config.minutes, config.increment)}
        </span>
        {plyCount < 2 && !engineError && (
          <span className="play-note">Jam mulai berjalan setelah masing-masing pihak melangkah sekali.</span>
        )}
      </div>

      <MovesSoFar />

      <div className="play-actions">
        {engineError && (
          <button type="button" className="primary-btn" onClick={retryEngine}>
            Coba lagi
          </button>
        )}
        {plyCount < 2 || engineError ? (
          <button type="button" className="primary-btn ghost-btn" onClick={abort}>
            Batalkan
          </button>
        ) : (
          <button
            type="button"
            className="primary-btn ghost-btn"
            onClick={() => (confirming ? resign() : setConfirming(true))}
          >
            {confirming ? "Yakin menyerah?" : "Menyerah"}
          </button>
        )}
      </div>
    </div>
  );
}

/** After the game: who won and why, then review it or go again. */
function ResultCard() {
  const result = usePlayStore((s) => s.result);
  const humanColor = usePlayStore((s) => s.humanColor);
  const startGame = usePlayStore((s) => s.startGame);
  const toSetup = usePlayStore((s) => s.toSetup);
  const hasMoves = useGameStore((s) => s.moveList.length > 0);
  if (!result) return null;

  const outcome = result.winner === null ? "draw" : result.winner === humanColor ? "win" : "loss";
  const headline = outcome === "win" ? "Kamu menang!" : outcome === "loss" ? "Kamu kalah" : "Remis";

  return (
    <div className="play-body">
      <div className="review-card play-result" data-outcome={outcome} aria-live="polite">
        <h2>{headline}</h2>
        <p>{REASON_TEXT[result.reason]}</p>
      </div>
      <div className="play-actions column">
        {hasMoves && (
          <button type="button" className="primary-btn" onClick={reviewFinishedGame}>
            <Icon name="play" />
            Review partai
          </button>
        )}
        <button type="button" className="primary-btn ghost-btn" onClick={startGame}>
          Main lagi
        </button>
        <button type="button" className="primary-btn ghost-btn" onClick={toSetup}>
          Ubah pengaturan
        </button>
      </div>
    </div>
  );
}

/** The panel beside (or below) the board while "Main" is the chosen mode. */
export function PlayPanel() {
  const phase = usePlayStore((s) => s.phase);
  return (
    <aside className="review play-panel" aria-label="Main lawan engine">
      {phase === "setup" && <SetupCard />}
      {phase === "playing" && <GameCard />}
      {phase === "over" && <ResultCard />}
    </aside>
  );
}
