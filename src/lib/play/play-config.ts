import { Chess } from "chess.js";

/**
 * The rules of a game against the engine, as plain data and pure functions:
 * the time controls and levels on offer, how long the engine thinks, how a
 * game ends, and the PGN a finished game turns into (so it can be reviewed
 * like any imported one). Nothing here touches React, a store or the DOM.
 */

export type Side = "w" | "b";
export type ColorChoice = "white" | "black" | "random";

export const ENGINE_NAME = "Stockfish 19";
export const HUMAN_NAME = "Kamu";

/** Starting times, in minutes. */
export const TIME_OPTIONS = [
  { minutes: 1, kind: "Bullet" },
  { minutes: 3, kind: "Blitz" },
  { minutes: 5, kind: "Blitz" },
  { minutes: 10, kind: "Rapid" },
] as const;

/** Seconds added to the mover's clock after each move. */
export const INCREMENT_OPTIONS = [0, 1, 2] as const;

export interface PlayLevel {
  id: string;
  label: string;
  /** The rating Stockfish imitates (UCI_Elo, 1320–3190); null = full strength. */
  elo: number | null;
  /** The longest the engine thinks about one move, in ms, however much time it has. */
  maxMoveMs: number;
}

export const LEVELS: readonly PlayLevel[] = [
  { id: "pemula", label: "Pemula", elo: 1320, maxMoveMs: 400 },
  { id: "mudah", label: "Mudah", elo: 1500, maxMoveMs: 600 },
  { id: "menengah", label: "Menengah", elo: 1800, maxMoveMs: 900 },
  { id: "sulit", label: "Sulit", elo: 2200, maxMoveMs: 1400 },
  { id: "ahli", label: "Ahli", elo: 2600, maxMoveMs: 2000 },
  { id: "maks", label: "Maksimum", elo: null, maxMoveMs: 2500 },
];

/** What a chosen opponent engine can do for the levels: UCI_Elo support and its range (null = the browser's Stockfish: all of it). */
export interface OpponentCaps {
  hasElo: boolean;
  eloMin: number | null;
  eloMax: number | null;
}

/** The levels this opponent can play: an engine without UCI_Elo can only play at full strength. */
export function availableLevels(caps: OpponentCaps | null): readonly PlayLevel[] {
  if (!caps || caps.hasElo) return LEVELS;
  return LEVELS.filter((level) => level.elo === null);
}

/** The UCI_Elo to ask for: the level's rating pulled into the engine's own range; null = full strength. */
export function effectiveElo(level: PlayLevel, caps: OpponentCaps | null): number | null {
  if (level.elo === null || !caps || !caps.hasElo) return caps && !caps.hasElo ? null : level.elo;
  const low = caps.eloMin ?? level.elo;
  const high = caps.eloMax ?? level.elo;
  return Math.min(Math.max(level.elo, low), high);
}

export const DEFAULT_LEVEL_ID = "menengah";

export function levelById(id: string): PlayLevel {
  return LEVELS.find((level) => level.id === id) ?? LEVELS.find((level) => level.id === DEFAULT_LEVEL_ID)!;
}

export function opposite(side: Side): Side {
  return side === "w" ? "b" : "w";
}

export function timeControlTag(minutes: number, incrementSeconds: number): string {
  return `${minutes * 60}+${incrementSeconds}`;
}

/** "3 mnt +2", "1 mnt" — what the setup buttons and the game header call a time control. */
export function timeControlLabel(minutes: number, incrementSeconds: number): string {
  return incrementSeconds > 0 ? `${minutes} mnt +${incrementSeconds}` : `${minutes} mnt`;
}

/**
 * How long the engine thinks about its next move: about a fortieth of the time
 * it has left plus most of the increment, never more than the level allows
 * and never more than a third of what is left. Bullet therefore stays fast
 * and a 10 minute game lets the stronger levels use their full allowance.
 */
export function engineMoveTimeMs(remainingMs: number, incrementMs: number, level: PlayLevel): number {
  const wanted = remainingMs / 40 + incrementMs * 0.6;
  const capped = Math.min(level.maxMoveMs, wanted, remainingMs / 3);
  return Math.round(Math.max(60, capped));
}

/** A clock for the player strip: "3:00", "0:42", and tenths ("0:07.4") once under ten seconds. */
export function formatPlayClock(ms: number): string {
  const clamped = Math.max(0, ms);
  if (clamped < 10_000) {
    const tenths = Math.floor(clamped / 100);
    return `0:0${Math.floor(tenths / 10)}.${tenths % 10}`;
  }
  const total = Math.floor(clamped / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** "0:02:59.3" — the form of a PGN `[%clk]` comment (tenths kept; the review's time chart reads them). */
function formatPgnClock(seconds: number): string {
  const tenths = Math.max(0, Math.round(seconds * 10));
  const whole = Math.floor(tenths / 10);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${tenths % 10}`;
}

export type PlayReason =
  | "checkmate"
  | "timeout"
  | "timeout-draw"
  | "resign"
  | "stalemate"
  | "material"
  | "repetition"
  | "fifty";

export interface PlayResult {
  /** The side that won; null for a draw. */
  winner: Side | null;
  reason: PlayReason;
}

export const REASON_TEXT: Record<PlayReason, string> = {
  checkmate: "Skakmat",
  timeout: "Waktu habis",
  "timeout-draw": "Waktu habis, tetapi lawannya tidak punya material untuk skakmat",
  resign: "Menyerah",
  stalemate: "Pat (stalemate)",
  material: "Material tidak cukup untuk skakmat",
  repetition: "Posisi yang sama muncul tiga kali",
  fifty: "Aturan 50 langkah",
};

export function resultToken(result: PlayResult): "1-0" | "0-1" | "1/2-1/2" {
  if (result.winner === null) return "1/2-1/2";
  return result.winner === "w" ? "1-0" : "0-1";
}

/**
 * Whether `color` still has anything that could deliver checkmate: a pawn,
 * rook or queen, or two minor pieces. Used when a clock runs out — the side
 * whose flag did NOT fall only wins if it could, in principle, have mated.
 */
export function hasMatingMaterial(fen: string, color: Side): boolean {
  const board = fen.split(" ")[0] ?? "";
  let minors = 0;
  for (const ch of board) {
    const isUpper = ch >= "A" && ch <= "Z";
    const isLower = ch >= "a" && ch <= "z";
    if ((color === "w" && !isUpper) || (color === "b" && !isLower)) continue;
    const piece = ch.toLowerCase();
    if (piece === "p" || piece === "r" || piece === "q") return true;
    if (piece === "n" || piece === "b") minors += 1;
  }
  return minors >= 2;
}

export interface PlayedMove {
  from: string;
  to: string;
  promotion?: string;
}

/** The result the moves played so far have already produced on the board, or null while the game goes on. */
export function boardResult(startFen: string, moves: readonly PlayedMove[]): PlayResult | null {
  const chess = new Chess(startFen);
  for (const move of moves) {
    try {
      chess.move({ from: move.from, to: move.to, promotion: move.promotion });
    } catch {
      return null;
    }
  }
  if (chess.isCheckmate()) return { winner: chess.turn() === "w" ? "b" : "w", reason: "checkmate" };
  if (chess.isStalemate()) return { winner: null, reason: "stalemate" };
  if (chess.isInsufficientMaterial()) return { winner: null, reason: "material" };
  if (chess.isThreefoldRepetition()) return { winner: null, reason: "repetition" };
  if (chess.isDrawByFiftyMoves()) return { winner: null, reason: "fifty" };
  return null;
}

/** The result when `loser`'s clock reaches zero in the position `fen`. */
export function timeoutResult(fen: string, loser: Side): PlayResult {
  const winner = opposite(loser);
  return hasMatingMaterial(fen, winner) ? { winner, reason: "timeout" } : { winner: null, reason: "timeout-draw" };
}

/** What the first move of the engine's White can be: a little variety instead of the same game every time. */
export const OPENING_FIRST_MOVES = ["e2e4", "d2d4", "g1f3", "c2c4"] as const;

export interface PgnInput {
  sans: readonly string[];
  /** Seconds on the mover's clock after each ply (same length as `sans`). */
  clocksSec: readonly number[];
  humanColor: Side;
  level: PlayLevel;
  minutes: number;
  incrementSeconds: number;
  result: PlayResult;
  date: Date;
  /** Who the opponent was, when not the browser's Stockfish. */
  engineName?: string;
}

function pgnDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

/** The names both strips and the PGN tags use for a game against the engine. */
export function playerTags(humanColor: Side, level: PlayLevel, engineName: string = ENGINE_NAME): Record<string, string> {
  const tags: Record<string, string> = {};
  const engineColor = opposite(humanColor);
  tags[humanColor === "w" ? "White" : "Black"] = HUMAN_NAME;
  tags[engineColor === "w" ? "White" : "Black"] = engineName;
  if (level.elo !== null) tags[engineColor === "w" ? "WhiteElo" : "BlackElo"] = String(level.elo);
  return tags;
}

/** A finished game as a PGN with `[%clk]` comments, so the review shows clocks and time per move. */
export function buildPlayPgn(input: PgnInput): string {
  const { sans, clocksSec, humanColor, level, minutes, incrementSeconds, result, date, engineName } = input;
  const token = resultToken(result);
  const tags: Record<string, string> = {
    Event: "Main lawan engine",
    Site: "ChessLens",
    Date: pgnDate(date),
    Round: "-",
    ...playerTags(humanColor, level, engineName),
    Result: token,
    TimeControl: timeControlTag(minutes, incrementSeconds),
    Termination: REASON_TEXT[result.reason],
  };
  const header = Object.entries(tags)
    .map(([name, value]) => `[${name} "${value.replace(/"/g, "'")}"]`)
    .join("\n");

  const parts: string[] = [];
  sans.forEach((san, index) => {
    if (index % 2 === 0) parts.push(`${index / 2 + 1}.`);
    parts.push(san);
    const clock = clocksSec[index];
    if (clock !== undefined) parts.push(`{[%clk ${formatPgnClock(clock)}]}`);
  });
  parts.push(token);
  return `${header}\n\n${parts.join(" ")}\n`;
}
