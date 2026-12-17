/**
 * Endgame tablebase answers (Lichess's Syzygy server, up to 7 pieces) —
 * parsing, wording and the little rules around them. Network lives in
 * app/api/tablebase/route.ts; nothing here touches it.
 */

export type TbCategory =
  | "win"
  | "unknown"
  | "syzygy-win"
  | "maybe-win"
  | "cursed-win"
  | "draw"
  | "blessed-loss"
  | "maybe-loss"
  | "syzygy-loss"
  | "loss";

const CATEGORIES: readonly TbCategory[] = [
  "win", "unknown", "syzygy-win", "maybe-win", "cursed-win", "draw", "blessed-loss", "maybe-loss", "syzygy-loss", "loss",
];

export interface TbMove {
  uci: string;
  san: string;
  /** The result for the side that MOVES (the server reports it for the side that answers; see invertCategory). */
  outcome: TbCategory;
  dtz: number | null;
  dtm: number | null;
  zeroing: boolean;
  checkmate: boolean;
  stalemate: boolean;
}

export interface TbPosition {
  /** The result for the side to move. */
  category: TbCategory;
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  insufficientMaterial: boolean;
  /** Legal moves, best first (the server's own order). */
  moves: TbMove[];
}

/** The most pieces (kings included) the server has tables for. */
export const TABLEBASE_MAX_PIECES = 7;

export function countPieces(fen: string): number {
  const board = fen.split(" ")[0] ?? "";
  let n = 0;
  for (const ch of board) if (/[pnbrqkPNBRQK]/.test(ch)) n++;
  return n;
}

/** Tables exist only for positions with no castling rights and at most seven pieces. */
export function isTablebaseCandidate(fen: string): boolean {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 4) return false;
  if (parts[2] !== "-") return false;
  const pieces = countPieces(fen);
  return pieces >= 3 && pieces <= TABLEBASE_MAX_PIECES;
}

const INVERSE: Record<TbCategory, TbCategory> = {
  win: "loss",
  loss: "win",
  "cursed-win": "blessed-loss",
  "blessed-loss": "cursed-win",
  "maybe-win": "maybe-loss",
  "maybe-loss": "maybe-win",
  "syzygy-win": "syzygy-loss",
  "syzygy-loss": "syzygy-win",
  draw: "draw",
  unknown: "unknown",
};

/** A move's category is given for the side that answers it, so for the player who makes it the result is the mirror. */
export function invertCategory(category: TbCategory): TbCategory {
  return INVERSE[category];
}

export function categoryLabel(category: TbCategory): string {
  switch (category) {
    case "win":
    case "syzygy-win":
      return "Menang";
    case "loss":
    case "syzygy-loss":
      return "Kalah";
    case "draw":
      return "Remis";
    case "cursed-win":
      return "Menang secara teori, tapi remis lewat aturan 50 langkah";
    case "blessed-loss":
      return "Kalah secara teori, tapi diselamatkan aturan 50 langkah";
    case "maybe-win":
      return "Kemungkinan menang";
    case "maybe-loss":
      return "Kemungkinan kalah";
    default:
      return "Tidak diketahui";
  }
}

/** Short form for the chip beside each move. */
export function categoryShort(category: TbCategory): string {
  switch (category) {
    case "win":
    case "syzygy-win":
      return "Menang";
    case "loss":
    case "syzygy-loss":
      return "Kalah";
    case "draw":
      return "Remis";
    case "cursed-win":
      return "Menang*";
    case "blessed-loss":
      return "Kalah*";
    case "maybe-win":
      return "Menang?";
    case "maybe-loss":
      return "Kalah?";
    default:
      return "?";
  }
}

export type TbTone = "win" | "draw" | "loss" | "unknown";

export function categoryTone(category: TbCategory): TbTone {
  switch (category) {
    case "win":
    case "syzygy-win":
    case "maybe-win":
      return "win";
    case "loss":
    case "syzygy-loss":
    case "maybe-loss":
      return "loss";
    case "draw":
    case "cursed-win":
    case "blessed-loss":
      return "draw";
    default:
      return "unknown";
  }
}

/** The server counts distance to mate in plies; people count moves. */
export function mateInMoves(dtm: number | null): number | null {
  return dtm === null || dtm === 0 ? null : Math.ceil(Math.abs(dtm) / 2);
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function category(value: unknown): TbCategory | null {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value) ? (value as TbCategory) : null;
}

/** Reads the server's JSON; null when it is not a tablebase answer. */
export function parseTablebase(json: unknown): TbPosition | null {
  if (!json || typeof json !== "object") return null;
  const raw = json as Record<string, unknown>;
  const positionCategory = category(raw.category);
  if (!positionCategory || !Array.isArray(raw.moves)) return null;
  const moves: TbMove[] = [];
  for (const entry of raw.moves) {
    if (!entry || typeof entry !== "object") continue;
    const m = entry as Record<string, unknown>;
    const reported = category(m.category);
    if (typeof m.uci !== "string" || typeof m.san !== "string" || !reported) continue;
    moves.push({
      uci: m.uci,
      san: m.san,
      outcome: invertCategory(reported),
      dtz: num(m.dtz),
      dtm: num(m.dtm),
      zeroing: m.zeroing === true,
      checkmate: m.checkmate === true,
      stalemate: m.stalemate === true,
    });
  }
  return {
    category: positionCategory,
    dtz: num(raw.dtz),
    dtm: num(raw.dtm),
    checkmate: raw.checkmate === true,
    stalemate: raw.stalemate === true,
    insufficientMaterial: raw.insufficient_material === true,
    moves,
  };
}
