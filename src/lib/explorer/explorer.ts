/**
 * The Lichess opening explorer: what it says about a position, read into
 * plain numbers, plus the URLs and wording around it. Network lives in
 * app/api/explorer/route.ts (the explorer wants a token, which must stay on
 * the server); nothing here touches it.
 */

export type ExplorerSource = "masters" | "lichess";

export interface ExplorerMove {
  uci: string;
  san: string;
  white: number;
  draws: number;
  black: number;
  total: number;
  /** Average rating of the players (masters) or of the opponents (Lichess games); null when unknown. */
  rating: number | null;
}

export interface ExplorerGame {
  id: string;
  /** The move played in the game from this position, when the server says. */
  uci: string | null;
  white: string;
  whiteRating: number | null;
  black: string;
  blackRating: number | null;
  winner: "white" | "black" | null;
  year: number | null;
}

export interface ExplorerPosition {
  white: number;
  draws: number;
  black: number;
  total: number;
  /** Most played first. */
  moves: ExplorerMove[];
  opening: { eco: string; name: string } | null;
  topGames: ExplorerGame[];
}

export const EXPLORER_MOVES = 12;

/** The server-side request for a position; `fen` is the position exactly as the board has it. */
export function explorerUpstreamUrl(source: ExplorerSource, fen: string): string {
  const base = "https://explorer.lichess.org";
  const f = encodeURIComponent(fen);
  if (source === "masters") return `${base}/masters?fen=${f}&moves=${EXPLORER_MOVES}&topGames=3`;
  return `${base}/lichess?variant=standard&fen=${f}&speeds=blitz,rapid,classical&ratings=1800,2000,2200,2500&moves=${EXPLORER_MOVES}&topGames=0&recentGames=0`;
}

/** The position part of a FEN: two positions that differ only in move counters are the same to the explorer. */
export function explorerKey(source: ExplorerSource, fen: string): string {
  return `${source}|${fen.trim().split(/\s+/).slice(0, 4).join(" ")}`;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function maybe(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function playerOf(value: unknown): { name: string; rating: number | null } {
  const p = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return { name: typeof p.name === "string" && p.name ? p.name : "Anonim", rating: maybe(p.rating) };
}

function gameOf(value: unknown): ExplorerGame | null {
  if (!value || typeof value !== "object") return null;
  const g = value as Record<string, unknown>;
  if (typeof g.id !== "string") return null;
  const white = playerOf(g.white);
  const black = playerOf(g.black);
  return {
    id: g.id,
    uci: typeof g.uci === "string" ? g.uci : null,
    white: white.name,
    whiteRating: white.rating,
    black: black.name,
    blackRating: black.rating,
    winner: g.winner === "white" || g.winner === "black" ? g.winner : null,
    year: maybe(g.year),
  };
}

/** Reads the explorer's JSON (masters or Lichess database); null when it is not an explorer answer. */
export function parseExplorer(json: unknown): ExplorerPosition | null {
  if (!json || typeof json !== "object") return null;
  const raw = json as Record<string, unknown>;
  if (!Array.isArray(raw.moves)) return null;

  const moves: ExplorerMove[] = [];
  for (const entry of raw.moves) {
    if (!entry || typeof entry !== "object") continue;
    const m = entry as Record<string, unknown>;
    if (typeof m.uci !== "string" || typeof m.san !== "string") continue;
    const white = count(m.white);
    const draws = count(m.draws);
    const black = count(m.black);
    moves.push({
      uci: m.uci,
      san: m.san,
      white,
      draws,
      black,
      total: white + draws + black,
      rating: maybe(m.averageRating) ?? maybe(m.averageOpponentRating),
    });
  }
  moves.sort((a, b) => b.total - a.total);

  const white = count(raw.white);
  const draws = count(raw.draws);
  const black = count(raw.black);
  const opening =
    raw.opening && typeof raw.opening === "object" && typeof (raw.opening as Record<string, unknown>).name === "string"
      ? {
          eco: typeof (raw.opening as Record<string, unknown>).eco === "string" ? ((raw.opening as Record<string, unknown>).eco as string) : "",
          name: (raw.opening as Record<string, unknown>).name as string,
        }
      : null;
  const topGames = (Array.isArray(raw.topGames) ? raw.topGames : []).map(gameOf).filter((g): g is ExplorerGame => g !== null);

  return { white, draws, black, total: white + draws + black, moves, opening, topGames };
}

/** White / draw / Black shares of a result, as whole percents that add up to 100. */
export function resultShares(r: { white: number; draws: number; black: number }): { white: number; draws: number; black: number } {
  const total = r.white + r.draws + r.black;
  if (total === 0) return { white: 0, draws: 0, black: 0 };
  const white = Math.round((r.white / total) * 100);
  const black = Math.round((r.black / total) * 100);
  return { white, black, draws: Math.max(0, 100 - white - black) };
}

/** 1.234 → "1,2 rb", 2.500.000 → "2,5 jt" — game counts get big. */
export function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(".", ",")} jt`;
  if (n >= 10_000) return `${Math.round(n / 1000)} rb`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(".", ",")} rb`;
  return String(n);
}
