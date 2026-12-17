"use client";

import { useMemo, useRef, useState, type DragEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Chess } from "chess.js";

import { Icon } from "@/components/icons";
import { useAnalysisStore } from "@/lib/chess/analysis-store";
import { describeGame, splitPgnGames } from "@/lib/chess/pgn-normalize";
import { useGameStore } from "@/lib/chess/game-store";
import { sampleGames } from "@/lib/chess/sample-games";
import type { ImportedGame } from "@/lib/import/types";

type Mode = "pgn" | "fen" | "chesscom" | "lichess";

const MODES: ReadonlyArray<{ id: Mode; label: string }> = [
  { id: "pgn", label: "PGN" },
  { id: "fen", label: "FEN" },
  { id: "chesscom", label: "Chess.com" },
  { id: "lichess", label: "Lichess" },
];

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

/** Filter chips for the account tabs. A group with nothing selected doesn't filter at all. */
const SPEED_FILTERS: ReadonlyArray<{ id: string; label: string; classes: readonly string[] }> = [
  { id: "rapid", label: "Rapid", classes: ["rapid"] },
  { id: "blitz", label: "Blitz", classes: ["blitz"] },
  { id: "bullet", label: "Bullet", classes: ["bullet", "ultraBullet"] },
  { id: "long", label: "Daily / Klasik", classes: ["daily", "classical", "correspondence"] },
];
const RATED_FILTERS = [
  { id: "rated", label: "Rated" },
  { id: "casual", label: "Casual" },
] as const;

function fenProblem(fen: string): string | null {
  try {
    new Chess(fen.trim());
    return null;
  } catch (err) {
    return err instanceof Error ? err.message.replace(/^Invalid FEN:\s*/i, "") : "FEN tidak valid";
  }
}

function formatDate(endTime: number | null): string {
  if (endTime === null) return "";
  return new Date(endTime * 1000).toLocaleDateString("id-ID", { year: "numeric", month: "short", day: "numeric" });
}

/** How the game went for the person who was searched for: "M" won, "K" lost, "S" drew. */
function outcomeFor(game: ImportedGame, username: string): { badge: string; color: string; text: string } {
  const me = username.trim().toLowerCase();
  const asWhite = game.white.toLowerCase() === me;
  const asBlack = game.black.toLowerCase() === me;
  if (game.result === "1/2-1/2") return { badge: "S", color: "#8d96ab", text: "Seri" };
  const whiteWon = game.result === "1-0";
  const blackWon = game.result === "0-1";
  if (!whiteWon && !blackWon) return { badge: "?", color: "#8d96ab", text: "Belum selesai" };
  const winner = whiteWon ? game.white : game.black;
  if (asWhite || asBlack) {
    const won = (asWhite && whiteWon) || (asBlack && blackWon);
    return won ? { badge: "M", color: "#3a8523", text: "Menang" } : { badge: "K", color: "#ca3431", text: "Kalah" };
  }
  return { badge: whiteWon ? "1-0" : "0-1", color: "#8d96ab", text: `${winner} menang` };
}

function makeFinishLoad(close: () => void) {
  // Importing a game starts its review straight away, as the button says.
  return () => {
    const game = useGameStore.getState();
    if (game.loadError || game.moveList.length === 0) return false;
    void useAnalysisStore.getState().runAnalysis(game.gameId, game.startFen, game.moveList, { thorough: false });
    close();
    return true;
  };
}

function AccountTab({ platform, onLoaded }: { platform: "chesscom" | "lichess"; onLoaded: () => void }) {
  const loadPgn = useGameStore((s) => s.loadPgn);
  const [username, setUsername] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [games, setGames] = useState<ImportedGame[]>([]);
  const [searched, setSearched] = useState("");
  const [speeds, setSpeeds] = useState<readonly string[]>([]);
  const [rated, setRated] = useState<readonly string[]>([]);

  const toggle = (list: readonly string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const platformName = platform === "chesscom" ? "Chess.com" : "Lichess";

  async function search() {
    const name = username.trim();
    if (!name) {
      setStatus("error");
      setError("Masukkan username terlebih dahulu.");
      return;
    }
    setStatus("loading");
    setError(null);
    setGames([]);
    try {
      const res = await fetch(`/api/import/${platform}?username=${encodeURIComponent(name)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data?.error === "string" ? data.error : `Permintaan gagal (${res.status}).`);
      const fetched = Array.isArray(data.games) ? (data.games as ImportedGame[]) : [];
      setGames(fetched);
      setSearched(name);
      setStatus("done");
      if (fetched.length === 0) setError("Tidak ada partai terbaru untuk pemain itu.");
    } catch (err) {
      setStatus("error");
      setError(
        err instanceof Error
          ? `${err.message} (bisa juga berarti aplikasi tidak dapat menjangkau ${platformName} dari jaringan ini)`
          : "Terjadi kesalahan."
      );
    }
  }

  const visible = games.filter((game) => {
    if (speeds.length > 0) {
      const classes = SPEED_FILTERS.filter((f) => speeds.includes(f.id)).flatMap((f) => f.classes);
      if (!game.timeClass || !classes.includes(game.timeClass)) return false;
    }
    if (rated.length > 0 && game.rated !== undefined && game.rated !== null) {
      if (!rated.includes(game.rated ? "rated" : "casual")) return false;
    }
    return true;
  });

  return (
    <div role="tabpanel">
      <input
        className="field"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void search()}
        placeholder={`Username ${platformName}`}
        autoCapitalize="off"
        autoComplete="off"
        spellCheck={false}
        aria-label={`Username ${platformName}`}
      />
      <div className="chips">
        {SPEED_FILTERS.map((f) => (
          <button key={f.id} type="button" className={`chip-toggle${speeds.includes(f.id) ? " on" : ""}`} aria-pressed={speeds.includes(f.id)} onClick={() => setSpeeds(toggle(speeds, f.id))}>
            {f.label}
          </button>
        ))}
        {RATED_FILTERS.map((f) => (
          <button key={f.id} type="button" className={`chip-toggle${rated.includes(f.id) ? " on" : ""}`} aria-pressed={rated.includes(f.id)} onClick={() => setRated(toggle(rated, f.id))}>
            {f.label}
          </button>
        ))}
      </div>
      <div className="sheet-actions" style={{ marginTop: 0 }}>
        <button type="button" className="primary-btn" onClick={() => void search()} disabled={status === "loading"}>
          {status === "loading" ? "Mencari…" : "Cari partai"}
        </button>
      </div>

      {status === "error" && error && <p className="form-error">{error}</p>}
      {status === "done" && error && <p className="validity">{error}</p>}

      <div style={{ marginTop: 10 }} aria-busy={status === "loading"}>
        {status === "loading" && [0, 1, 2].map((i) => <div key={i} className="skeleton" />)}
        {status === "done" && games.length > 0 && visible.length === 0 && (
          <p className="validity">Tidak ada partai yang cocok dengan filter.</p>
        )}
        <div className="thin-scrollbar" style={{ maxHeight: 280, overflowY: "auto" }}>
          {visible.map((game) => {
            const outcome = outcomeFor(game, searched);
            const meta = [outcome.text, game.timeClass, formatDate(game.endTime)].filter(Boolean).join(" · ");
            return (
              <button
                key={game.id}
                type="button"
                className="game-row"
                onClick={() => {
                  loadPgn(game.pgn);
                  onLoaded();
                }}
              >
                <span className="result" style={{ background: outcome.color, fontSize: outcome.badge.length > 1 ? 11 : 15 }}>
                  {outcome.badge}
                </span>
                <span className="min-w-0">
                  <b className="block truncate">
                    {game.white}
                    {game.whiteRating ? ` (${game.whiteRating})` : ""} vs {game.black}
                    {game.blackRating ? ` (${game.blackRating})` : ""}
                  </b>
                  <small>{meta}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * The "Impor partai" sheet — a bottom sheet on phones, a centered card on
 * wide screens. Four sources: pasted or dropped PGN (with the sample games),
 * a FEN position, and recent games from Chess.com or Lichess. Importing a
 * game closes the sheet and starts its review.
 */
export function ImportModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const loadPgn = useGameStore((s) => s.loadPgn);
  const loadFen = useGameStore((s) => s.loadFen);
  const loadSample = useGameStore((s) => s.loadSample);
  const loadError = useGameStore((s) => s.loadError);
  const clearError = useGameStore((s) => s.clearError);

  const [mode, setMode] = useState<Mode>("pgn");
  const [pgnText, setPgnText] = useState("");
  const [fenText, setFenText] = useState("");
  const [dragging, setDragging] = useState(false);
  const [showSamples, setShowSamples] = useState(false);
  const pgnRef = useRef<HTMLTextAreaElement | null>(null);
  // Several games pasted at once: offer them as a list to pick from.
  const pastedGames = useMemo(() => (pgnText.trim() ? splitPgnGames(pgnText) : []), [pgnText]);

  const close = () => onOpenChange(false);
  const finishLoad = makeFinishLoad(close);

  async function readFile(file: File | undefined) {
    if (!file) return;
    setPgnText(await file.text());
    clearError();
  }
  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    void readFile(event.dataTransfer.files[0]);
  }

  function submitPgn() {
    loadPgn(pgnText);
    if (finishLoad()) setPgnText("");
  }
  function submitPickedGame(gameText: string) {
    loadPgn(gameText);
    if (finishLoad()) setPgnText("");
  }
  function submitFen() {
    loadFen(fenText);
    if (!useGameStore.getState().loadError) {
      setFenText("");
      close();
    }
  }

  const fenIssue = fenText.trim() === "" ? null : fenProblem(fenText);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        clearError();
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay" />
        <Dialog.Content
          className="sheet"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            pgnRef.current?.focus();
          }}
        >
          <div className="sheet-head">
            <Dialog.Title asChild>
              <b>Impor partai</b>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon-btn" aria-label="Tutup">
                <Icon name="x" />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Tempel PGN, masukkan FEN, atau ambil partai terbaru dari Chess.com atau Lichess.
          </Dialog.Description>

          <div className="segmented" role="tablist" aria-label="Sumber partai">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                className={mode === m.id ? "on" : undefined}
                onClick={() => {
                  clearError();
                  setMode(m.id);
                }}
              >
                {m.label}
              </button>
            ))}
          </div>

          {mode === "pgn" && (
            <div role="tabpanel">
              <textarea
                ref={pgnRef}
                className="textarea"
                value={pgnText}
                onChange={(e) => setPgnText(e.target.value)}
                placeholder="Tempel PGN di sini, contoh: 1. e4 e5 2. Nf3 Nc6 ..."
                spellCheck={false}
                aria-label="PGN"
              />
              <label
                className={`drop-zone${dragging ? " drag" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                Tarik file .pgn ke sini atau <u>pilih file</u>
                <input type="file" accept=".pgn,.txt" hidden onChange={(e) => void readFile(e.target.files?.[0])} />
              </label>
              {pastedGames.length > 1 && (
                <div style={{ marginTop: 8 }}>
                  <p className="mb-1 text-[13px] text-[var(--mu)]">PGN berisi {pastedGames.length} partai — pilih yang mau dianalisis:</p>
                  <div style={{ maxHeight: 220, overflowY: "auto" }}>
                    {pastedGames.map((game, i) => (
                      <button key={i} type="button" className="game-row" onClick={() => submitPickedGame(game)}>
                        <span className="min-w-0">
                          <b className="block truncate">
                            {i + 1}. {describeGame(game)}
                          </b>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="sheet-actions">
                <button type="button" className="primary-btn ghost-btn" onClick={() => setShowSamples((v) => !v)} aria-expanded={showSamples}>
                  Pakai contoh
                </button>
                <button type="button" className="primary-btn" onClick={submitPgn}>
                  {pastedGames.length > 1 ? "Analisis partai pertama" : "Analisis partai"}
                </button>
              </div>
              {showSamples && (
                <div style={{ marginTop: 8 }}>
                  {sampleGames.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      className="game-row"
                      onClick={() => {
                        loadSample(sample.id);
                        finishLoad();
                      }}
                    >
                      <span className="min-w-0">
                        <b className="block truncate">{sample.label}</b>
                        <small>{sample.subtitle}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === "fen" && (
            <div role="tabpanel">
              <input
                className="field"
                value={fenText}
                onChange={(e) => setFenText(e.target.value)}
                placeholder={START_FEN}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-label="FEN"
                aria-invalid={fenIssue !== null}
              />
              <div className={`validity${fenText.trim() === "" ? "" : fenIssue === null ? " ok" : " err"}`} aria-live="polite">
                {fenText.trim() === "" ? "" : fenIssue === null ? "FEN valid" : `FEN tidak valid: ${fenIssue}`}
              </div>
              <div className="chips" style={{ marginTop: 0 }}>
                <button type="button" onClick={() => setFenText(START_FEN)}>
                  Posisi awal
                </button>
                <button type="button" onClick={() => setFenText(useGameStore.getState().currentFen)}>
                  Posisi di papan
                </button>
              </div>
              <div className="sheet-actions">
                <button type="button" className="primary-btn" onClick={submitFen}>
                  Muat posisi
                </button>
              </div>
            </div>
          )}

          {(mode === "chesscom" || mode === "lichess") && (
            <AccountTab key={mode} platform={mode} onLoaded={() => void finishLoad()} />
          )}

          {loadError && <p className="form-error">{loadError}</p>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
