/**
 * Annotated PGN export: the game with the review written into it, in the form
 * Lichess and Chess.com read back — an evaluation comment after every analysed
 * move (`{ [%eval 0.34] ... }`, `[%eval #3]` for a forced mate; always from
 * White's point of view), the usual numeric annotation glyphs for the moves
 * worth flagging ($1 !, $3 !!, $6 ?!, $2 ?, $4 ??), and, for those, a plain
 * sentence in the style of Lichess's computer analysis ("Mistake. Nf3 was best.").
 *
 * Pure text building with no chess library: it only needs the move list the app
 * already holds (SAN, move numbers, colours) and the stored analysis.
 */

import type { AnalyzedMove, EngineLine, MoveClassification, MoveListEntry } from "@/types/chess";
import { topLine } from "./engine-lines";
import { isStandardStartFen } from "./win-percent";

export interface PgnExportInput {
  /** The game's starting position (a FEN tag is written when it is not the ordinary one). */
  startFen: string;
  moveList: readonly MoveListEntry[];
  /** The analysis of the moves, by ply; plies not analysed yet simply get no comment. */
  moves: ReadonlyArray<AnalyzedMove | undefined>;
  /** The tags of the PGN the game was loaded from, if any. */
  headers?: Readonly<Record<string, string>>;
  /** Written into the Annotator tag (e.g. "Ply + Stockfish"). */
  annotator?: string;
  /** Wrap the movetext at this many columns (default 80; comments are never split). */
  lineWidth?: number;
}

const SEVEN_TAG_ROSTER = ["Event", "Site", "Date", "Round", "White", "Black", "Result"] as const;
const ROSTER_DEFAULTS: Record<string, string> = {
  Event: "?",
  Site: "?",
  Date: "????.??.??",
  Round: "?",
  White: "?",
  Black: "?",
};

/** The numeric annotation glyph (NAG) PGN has for a label, if there is one. Miss has none. */
const NAGS: Partial<Record<MoveClassification, number>> = {
  great: 1, // !
  mistake: 2, // ?
  brilliant: 3, // !!
  blunder: 4, // ??
  inaccuracy: 6, // ?!
};

export function nagOf(classification: MoveClassification): number | null {
  return NAGS[classification] ?? null;
}

/** The labels that get a sentence of their own in the comment. */
const NOTES: Partial<Record<MoveClassification, string>> = {
  brilliant: "Brilliant move.",
  great: "Great move.",
  inaccuracy: "Inaccuracy.",
  mistake: "Mistake.",
  miss: "Miss.",
  blunder: "Blunder.",
};
/** Of those, the ones that say what should have been played instead. */
const SHOWS_BEST_MOVE = new Set<MoveClassification>(["inaccuracy", "mistake", "miss", "blunder"]);

/**
 * The `[%eval ...]` tag for a position, White's point of view: pawns with two
 * decimals ("0.34", "-1.20") or "#3" / "#-2" for a forced mate. Null when the
 * position is already over (the move's own SAN ends in "#" for a mate) or when
 * there is no usable score.
 */
export function evalTag(line: EngineLine | null | undefined): string | null {
  if (!line || line.terminal) return null;
  if (line.mate !== null) return line.mate === 0 ? null : `[%eval #${line.mate}]`;
  if (line.cp === null) return null;
  const pawns = Math.abs(line.cp) < 0.5 ? "0.00" : (line.cp / 100).toFixed(2);
  return `[%eval ${pawns}]`;
}

/** The sentence a flagged move gets: "Mistake. Nf3 was best." */
export function moveNote(move: AnalyzedMove): string | null {
  const note = NOTES[move.classification];
  if (!note) return null;
  if (SHOWS_BEST_MOVE.has(move.classification) && move.bestMoveSan) return `${note} ${move.bestMoveSan} was best.`;
  return note;
}

/** The whole `{ ... }` comment for a move, or null when there is nothing to say. */
export function moveComment(move: AnalyzedMove | undefined): string | null {
  if (!move) return null;
  const parts = [evalTag(topLine(move.evalAfter)), moveNote(move)].filter((part): part is string => part !== null);
  return parts.length > 0 ? `{ ${parts.join(" ")} }` : null;
}

const DECIDED_RESULTS = new Set(["1-0", "0-1", "1/2-1/2"]);

/** The game's result: the loaded PGN's own if it names one, else read from how the game ended, else "*". */
export function gameResult(input: Pick<PgnExportInput, "moveList" | "moves" | "headers">): string {
  const fromTags = input.headers?.Result;
  if (fromTags && DECIDED_RESULTS.has(fromTags)) return fromTags;
  const last = input.moveList[input.moveList.length - 1];
  if (last?.san.endsWith("#")) return last.color === "w" ? "1-0" : "0-1";
  const lastLine = topLine(input.moves[input.moveList.length - 1]?.evalAfter);
  if (lastLine?.terminal?.kind === "stalemate") return "1/2-1/2";
  return "*";
}

function tag(name: string, value: string): string {
  const escaped = value.replace(/[\r\n]+/g, " ").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `[${name} "${escaped}"]`;
}

function headerLines(input: PgnExportInput, result: string): string[] {
  const given = input.headers ?? {};
  const lines: string[] = [];
  for (const name of SEVEN_TAG_ROSTER) {
    const value = name === "Result" ? result : given[name] || ROSTER_DEFAULTS[name] || "?";
    lines.push(tag(name, value));
  }
  const reserved = new Set<string>([...SEVEN_TAG_ROSTER, "SetUp", "FEN", ...(input.annotator ? ["Annotator"] : [])]);
  for (const [name, value] of Object.entries(given)) {
    if (reserved.has(name) || typeof value !== "string") continue;
    lines.push(tag(name, value));
  }
  if (input.annotator) lines.push(tag("Annotator", input.annotator));
  if (!isStandardStartFen(input.startFen)) {
    lines.push(tag("SetUp", "1"));
    lines.push(tag("FEN", input.startFen));
  }
  return lines;
}

/** The movetext as tokens that must not be split: "1. e4", "$1", "{ [%eval 0.3] Mistake. }", "1... e5". */
function movetextTokens(input: PgnExportInput): string[] {
  const tokens: string[] = [];
  // A Black move needs its number written ("12...") at the start and after a comment.
  let needsBlackNumber = true;
  input.moveList.forEach((entry, i) => {
    const move = input.moves[i];
    if (entry.color === "w") tokens.push(`${entry.moveNumber}. ${entry.san}`);
    else tokens.push(needsBlackNumber ? `${entry.moveNumber}... ${entry.san}` : entry.san);
    needsBlackNumber = false;

    const nag = move ? nagOf(move.classification) : null;
    if (nag !== null) tokens.push(`$${nag}`);
    const comment = moveComment(move);
    if (comment) {
      tokens.push(comment);
      needsBlackNumber = true;
    }
  });
  return tokens;
}

/** Greedy line wrapping; a token longer than the width simply gets a line to itself. */
function wrap(tokens: readonly string[], width: number): string {
  const lines: string[] = [];
  let current = "";
  for (const token of tokens) {
    if (current === "") current = token;
    else if (current.length + 1 + token.length <= width) current += ` ${token}`;
    else {
      lines.push(current);
      current = token;
    }
  }
  if (current !== "") lines.push(current);
  return lines.join("\n");
}

/** The annotated PGN: tags, a blank line, the movetext, the result, and a final newline. */
export function exportAnnotatedPgn(input: PgnExportInput): string {
  const result = gameResult(input);
  const movetext = wrap([...movetextTokens(input), result], input.lineWidth ?? 80);
  return `${headerLines(input, result).join("\n")}\n\n${movetext}\n`;
}

/** A safe file name for the export: "White_vs_Black_2026.11.25.pgn". */
export function pgnFileName(headers: Readonly<Record<string, string>> | undefined): string {
  // Letters, digits, dots and hyphens only; separators and the like become "_", and nothing may
  // start or end with a dot, "_" or "-" (no "..", no hidden files, no names made of "?" placeholders).
  const clean = (value: string | undefined) =>
    (value ?? "").replace(/[^A-Za-z0-9.-]+/g, "_").replace(/^[._-]+|[._-]+$/g, "");
  const white = clean(headers?.White);
  const black = clean(headers?.Black);
  const date = clean(headers?.Date);
  const players = white !== "" && black !== "" ? `${white}_vs_${black}` : "game-analysis";
  return `${players}${date !== "" ? `_${date}` : ""}.pgn`;
}
