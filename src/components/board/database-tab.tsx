"use client";

import { useEffect, useState } from "react";

import { useGameStore } from "@/lib/chess/game-store";
import {
  formatCount,
  resultShares,
  type ExplorerPosition,
  type ExplorerSource,
} from "@/lib/explorer/explorer";
import {
  categoryLabel,
  categoryShort,
  categoryTone,
  isTablebaseCandidate,
  mateInMoves,
  type TbPosition,
  type TbTone,
} from "@/lib/tablebase/tablebase";

const cache = new Map<string, unknown>();

interface Remote<T> {
  data: T | null;
  /** The server's error code (e.g. "no-token", "rate-limited"), or "network". */
  error: string | null;
  loading: boolean;
}

/**
 * One JSON lookup per position, started a moment after the board settles (so
 * stepping through a game quickly does not fire a request per ply), cancelled
 * when the position changes again, and remembered for the rest of the visit.
 */
function useRemote<T>(url: string | null, pick: (body: unknown) => T | null, delayMs = 300): Remote<T> {
  const [state, setState] = useState<Remote<T>>({ data: null, error: null, loading: false });

  useEffect(() => {
    if (!url) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    const hit = cache.get(url) as T | undefined;
    if (hit !== undefined) {
      setState({ data: hit, error: null, loading: false });
      return;
    }
    setState({ data: null, error: null, loading: true });
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(url, { signal: controller.signal });
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const code = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : "upstream";
          setState({ data: null, error: code, loading: false });
          return;
        }
        const data = pick(body);
        if (data === null) {
          setState({ data: null, error: "bad-response", loading: false });
          return;
        }
        cache.set(url, data);
        setState({ data, error: null, loading: false });
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        setState({ data: null, error: "network", loading: false });
      }
    }, delayMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `pick` is a stable module-level function at each call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, delayMs]);

  return state;
}

function pickExplorer(body: unknown): ExplorerPosition | null {
  const p = body && typeof body === "object" ? (body as { position?: ExplorerPosition }).position : undefined;
  return p && Array.isArray(p.moves) ? p : null;
}

function pickTablebase(body: unknown): TbPosition | null {
  const p = body && typeof body === "object" ? (body as { position?: TbPosition }).position : undefined;
  return p && Array.isArray(p.moves) ? p : null;
}

function useMoveOnBoard() {
  const makeMove = useGameStore((s) => s.makeMove);
  return (uci: string) => {
    const match = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/.exec(uci);
    if (match) makeMove(match[1] as never, match[2] as never, (match[3] ?? "q") as never);
  };
}

/** White / draw / Black as one three-part bar. */
function ResultBar({ white, draws, black }: { white: number; draws: number; black: number }) {
  const s = resultShares({ white, draws, black });
  const part = (percent: number, background: string, color: string) =>
    percent > 0 ? (
      <div style={{ width: `${percent}%`, background, color, textAlign: "center", fontSize: 11, lineHeight: "16px", overflow: "hidden" }}>
        {percent >= 12 ? `${percent}%` : ""}
      </div>
    ) : null;
  return (
    <div
      role="img"
      aria-label={`Putih ${s.white}%, remis ${s.draws}%, Hitam ${s.black}%`}
      style={{ display: "flex", height: 16, borderRadius: 4, overflow: "hidden", background: "var(--p2)", minWidth: 80 }}
    >
      {part(s.white, "#f4f4f4", "#222")}
      {part(s.draws, "#8a8a8a", "#fff")}
      {part(s.black, "#403d39", "#fff")}
    </div>
  );
}

function ExplorerNotice({ code }: { code: string }) {
  if (code === "no-token") {
    return (
      <div className="text-[12px] leading-relaxed text-[var(--mu)]">
        <p>
          Explorer Lichess sekarang hanya melayani permintaan yang membawa token. Buat token pribadi (tanpa scope) di{" "}
          <b>lichess.org/account/oauth/token</b>, lalu isi variabel lingkungan <code>LICHESS_API_TOKEN</code> (di Vercel: Settings → Environment Variables) dan deploy ulang. Token hanya dipakai di server.
        </p>
      </div>
    );
  }
  const text =
    code === "rate-limited"
      ? "Lichess meminta kita memperlambat. Coba lagi sebentar."
      : code === "unauthorized"
        ? "Token Lichess ditolak. Periksa LICHESS_API_TOKEN."
        : code === "unreachable" || code === "network"
          ? "Tidak bisa menjangkau Lichess saat ini."
          : "Explorer tidak bisa dimuat saat ini.";
  return <p className="text-[12px] text-[var(--mu)]">{text}</p>;
}

function ExplorerSection() {
  const currentFen = useGameStore((s) => s.currentFen);
  const [source, setSource] = useState<ExplorerSource>("masters");
  const play = useMoveOnBoard();
  const url = `/api/explorer?source=${source}&fen=${encodeURIComponent(currentFen)}`;
  const { data, error, loading } = useRemote(url, pickExplorer);

  return (
    <div className="sub-card" style={{ marginTop: 14 }}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className="panel-h4" style={{ margin: 0 }}>
          Pembukaan
        </h4>
        <div className="flex gap-1.5" role="group" aria-label="Sumber data">
          {(["masters", "lichess"] as const).map((s) => (
            <button key={s} type="button" className={`chip-toggle${source === s ? " on" : ""}`} aria-pressed={source === s} onClick={() => setSource(s)}>
              {s === "masters" ? "Master" : "Lichess"}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ExplorerNotice code={error} />
      ) : loading || !data ? (
        <p className="text-[12px] text-[var(--mu)]">Memuat…</p>
      ) : data.total === 0 ? (
        <p className="text-[12px] text-[var(--mu)]">Tidak ada partai {source === "masters" ? "master" : "Lichess"} untuk posisi ini.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {data.opening && (
            <p className="text-[13px] font-semibold">
              {data.opening.eco && <span className="mr-1.5 text-[var(--mu)]">{data.opening.eco}</span>}
              {data.opening.name}
            </p>
          )}
          <div className="flex items-center gap-2 text-[12px] text-[var(--mu)]">
            <span className="shrink-0 tabular-nums">{formatCount(data.total)} partai</span>
            <div className="flex-1">
              <ResultBar white={data.white} draws={data.draws} black={data.black} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            {data.moves.map((m) => (
              <button
                key={m.uci}
                type="button"
                className="grid items-center gap-2 rounded-lg bg-[var(--p2)] px-2.5 py-1.5 text-left hover:brightness-95"
                style={{ gridTemplateColumns: "3.2rem 3.6rem 1fr" }}
                onClick={() => play(m.uci)}
                title="Mainkan langkah ini di papan"
              >
                <b className="font-mono text-[13px]">{m.san}</b>
                <span className="text-[12px] tabular-nums text-[var(--mu)]">{formatCount(m.total)}</span>
                <ResultBar white={m.white} draws={m.draws} black={m.black} />
              </button>
            ))}
          </div>
          {data.topGames.length > 0 && (
            <ul className="mt-1 text-[12px] text-[var(--mu)]">
              {data.topGames.map((g) => (
                <li key={g.id} className="truncate">
                  {g.white}
                  {g.whiteRating ? ` (${g.whiteRating})` : ""} – {g.black}
                  {g.blackRating ? ` (${g.blackRating})` : ""} · {g.winner === "white" ? "1-0" : g.winner === "black" ? "0-1" : "½-½"}
                  {g.year ? ` · ${g.year}` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

const TONE_STYLE: Record<TbTone, { background: string; color: string }> = {
  win: { background: "rgba(129,182,76,0.22)", color: "var(--tx)" },
  draw: { background: "rgba(150,150,150,0.25)", color: "var(--tx)" },
  loss: { background: "rgba(202,52,49,0.22)", color: "var(--tx)" },
  unknown: { background: "var(--p2)", color: "var(--mu)" },
};

function TablebaseSection() {
  const currentFen = useGameStore((s) => s.currentFen);
  const play = useMoveOnBoard();
  const url = `/api/tablebase?fen=${encodeURIComponent(currentFen)}`;
  const { data, error, loading } = useRemote(url, pickTablebase);
  const turn = currentFen.split(" ")[1] === "b" ? "Hitam" : "Putih";

  return (
    <div className="sub-card" style={{ marginTop: 14 }}>
      <h4 className="panel-h4" style={{ margin: "0 0 8px" }}>
        Tablebase endgame
      </h4>
      {error ? (
        <p className="text-[12px] text-[var(--mu)]">
          {error === "rate-limited" ? "Lichess meminta kita memperlambat. Coba lagi sebentar." : "Tablebase tidak bisa dimuat saat ini."}
        </p>
      ) : loading || !data ? (
        <p className="text-[12px] text-[var(--mu)]">Memuat…</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="rounded-lg px-2.5 py-2 text-[13px]" style={TONE_STYLE[categoryTone(data.category)]}>
            {data.checkmate ? (
              <b>Skakmat</b>
            ) : data.stalemate ? (
              <b>Pat — remis</b>
            ) : (
              <>
                <b>
                  {turn} jalan: {categoryLabel(data.category)}
                </b>
                {mateInMoves(data.dtm) !== null && data.category !== "draw" && (
                  <span className="text-[12px]"> · mat dalam {mateInMoves(data.dtm)} langkah</span>
                )}
                {data.dtz !== null && data.category !== "draw" && <span className="text-[12px]"> · DTZ {Math.abs(data.dtz)}</span>}
              </>
            )}
          </div>
          {data.moves.length > 0 && (
            <div className="flex flex-col gap-1">
              {data.moves.slice(0, 12).map((m) => (
                <button
                  key={m.uci}
                  type="button"
                  className="flex items-center gap-2.5 rounded-lg bg-[var(--p2)] px-2.5 py-1.5 text-left hover:brightness-95"
                  onClick={() => play(m.uci)}
                  title="Mainkan langkah ini di papan"
                >
                  <b className="w-14 shrink-0 font-mono text-[13px]">{m.san}</b>
                  <span className="rounded px-1.5 py-0.5 text-[11px] font-semibold" style={TONE_STYLE[categoryTone(m.outcome)]}>
                    {categoryShort(m.outcome)}
                  </span>
                  {m.dtz !== null && <span className="text-[11px] text-[var(--mu)]">DTZ {Math.abs(m.dtz)}</span>}
                </button>
              ))}
            </div>
          )}
          <p className="text-[11px] text-[var(--mu)]">
            * = hasil teori yang diubah aturan 50 langkah. DTZ = langkah (ply) sampai langkah bidak/tangkapan berikutnya.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The Database tab: what the opening explorer says about the position on the
 * board (masters or Lichess games) and, once few enough pieces are left, the
 * exact endgame result from the tablebase. Clicking a move plays it on the
 * board as a side line.
 */
export function DatabaseTab() {
  const currentFen = useGameStore((s) => s.currentFen);
  const tablebase = isTablebaseCandidate(currentFen);
  return (
    <div className="tab-page">
      {tablebase && <TablebaseSection />}
      <ExplorerSection />
      {tablebase && (
        <p className="mt-2 text-[11px] text-[var(--mu)]">Dengan 7 bidak atau kurang, tablebase memberi hasil pasti; explorer di bawahnya hanya statistik partai.</p>
      )}
    </div>
  );
}
