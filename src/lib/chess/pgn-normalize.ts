import { Chess } from "chess.js";

/**
 * Makes a PGN copied from the web (an article, a broadcast page, a database
 * viewer) readable by chess.js, which is strict: figurine pieces (♘f3),
 * "½-½", long dashes (O–O, 1–0), "e.p.", evaluation symbols (⩲ ∞ +-),
 * a unicode ellipsis, stray BOMs and non-breaking spaces, nested braces in
 * comments, and broken header tags all make it refuse a game that is fine.
 * Pure text in, text out: nothing here knows about the game store.
 */

const FIGURINES: Record<string, string> = {
  "♔": "K", "♕": "Q", "♖": "R", "♗": "B", "♘": "N",
  "♚": "K", "♛": "Q", "♜": "R", "♝": "B", "♞": "N",
  "♙": "", "♟": "",
};

/** Hyphen variants, figure dash, en and em dashes, horizontal bar, minus sign, small and full-width hyphen-minus. */
const DASHES = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;
/** Evaluation / annotation glyphs that have no place in a move list. */
const EVAL_GLYPHS = /[⩲⩱±∓∞⨀□⌓○↑→⇆⟳⊥⊕⩩⩪]/g;
/** Evaluation marks that are only noise when they stand alone between moves. */
const STANDALONE_EVAL = /(^|\s)(?:\+-|-\+|\+\/-|-\/\+|\+\/=|=\/\+|\+=|=\+|=\/∞|=)(?=\s|$)/g;
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Line endings, BOM, non-breaking spaces and zero-width characters. */
function cleanWhitespace(text: string): string {
  return text
    .replace(INVISIBLE, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u00A0\u2007\u202F\u2009\u200A]/g, " ");
}

function normalizeSegment(segment: string): string {
  return segment
    .replace(/[♔♕♖♗♘♚♛♜♝♞♙♟]/g, (ch) => FIGURINES[ch] ?? "")
    .replace(DASHES, "-")
    .replace(/½\s*-\s*½/g, "1/2-1/2")
    .replace(/…/g, "...")
    .replace(/\s+e\.p\.?(?=\s|$)/gi, "")
    .replace(EVAL_GLYPHS, " ")
    .replace(STANDALONE_EVAL, " ");
}

/**
 * Walks the movetext, normalising what lies outside comments and leaving the
 * comments alone — except that nested braces inside one are turned into
 * parentheses (chess.js ends a comment at the first "}") and a ";" comment
 * becomes a braced one.
 */
function normalizeMovetext(text: string): string {
  let out = "";
  let plain = "";
  const flush = () => {
    out += normalizeSegment(plain);
    plain = "";
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "{") {
      flush();
      let depth = 1;
      let body = "";
      i++;
      while (i < text.length && depth > 0) {
        const c = text[i]!;
        if (c === "{") {
          depth++;
          body += "(";
        } else if (c === "}") {
          depth--;
          if (depth > 0) body += ")";
        } else body += c;
        i++;
      }
      out += `{${body}}`;
    } else if (ch === ";") {
      flush();
      const end = text.indexOf("\n", i);
      const stop = end === -1 ? text.length : end;
      out += `{${text.slice(i + 1, stop).replace(/[{}]/g, "")}}`;
      i = stop;
    } else {
      plain += ch;
      i++;
    }
  }
  flush();
  return out;
}

const HEADER_LINE = /^\s*\[/;
const GOOD_HEADER = /^\[\s*(\w+)\s+"(.*)"\s*\]\s*$/;
const UNQUOTED_HEADER = /^\[\s*(\w+)\s+([^"\]][^\]]*)\]\s*$/;

/** Repairs a header tag line, or returns null when it cannot be (a tag is not needed to analyse a game). */
function repairHeader(line: string): string | null {
  const trimmed = line.trim();
  const good = GOOD_HEADER.exec(trimmed);
  if (good) return `[${good[1]} "${good[2]!.replace(/"/g, "'").replace(/\\/g, "")}"]`;
  const bare = UNQUOTED_HEADER.exec(trimmed);
  if (bare) return `[${bare[1]} "${bare[2]!.trim().replace(/"/g, "'")}"]`;
  return null;
}

/** Splits one game's text into its leading tag lines and the rest. */
function splitHeaderBlock(text: string): { headers: string[]; movetext: string } {
  const lines = text.split("\n");
  const headers: string[] = [];
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.trim() === "") continue;
    if (HEADER_LINE.test(line)) headers.push(line);
    else break;
  }
  return { headers, movetext: lines.slice(i).join("\n") };
}

/** The tag lines' values by name (first occurrence wins). */
export function readHeaders(text: string): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const line of splitHeaderBlock(cleanWhitespace(text)).headers) {
    const fixed = repairHeader(line);
    const m = fixed ? GOOD_HEADER.exec(fixed) : null;
    if (m && !(m[1]! in tags)) tags[m[1]!] = m[2]!;
  }
  return tags;
}

/** Cleans up a single game's PGN text; see the file comment for what it repairs. */
export function normalizePgn(text: string): string {
  const { headers, movetext } = splitHeaderBlock(cleanWhitespace(text));
  const fixedHeaders = headers.map(repairHeader).filter((h): h is string => h !== null);
  const body = normalizeMovetext(movetext).replace(/[ \t]+/g, " ").trim();
  return fixedHeaders.length > 0 ? `${fixedHeaders.join("\n")}\n\n${body}` : body;
}

/**
 * Several games pasted as one text (a database export, a whole match): a new
 * game starts at a tag line that follows movetext. Without any tags it stays
 * one game.
 */
export function splitPgnGames(text: string): string[] {
  const lines = cleanWhitespace(text).split("\n");
  const games: string[][] = [[]];
  let sawMoves = false;
  for (const line of lines) {
    if (HEADER_LINE.test(line)) {
      if (sawMoves) {
        games.push([]);
        sawMoves = false;
      }
    } else if (line.trim() !== "") {
      sawMoves = true;
    }
    games[games.length - 1]!.push(line);
  }
  return games.map((g) => g.join("\n").trim()).filter((g) => g !== "");
}

/** "Ana vs Budi · 1-0 · Event" — what to call a game in a list. */
export function describeGame(text: string): string {
  const tags = readHeaders(text);
  const players = tags.White && tags.Black ? `${tags.White} vs ${tags.Black}` : "Partai tanpa nama pemain";
  const parts = [players];
  if (tags.Result && tags.Result !== "*") parts.push(tags.Result);
  if (tags.Event && tags.Event !== "?") parts.push(tags.Event);
  return parts.join(" · ");
}

const STANDARD_VARIANTS = new Set(["", "standard", "from position", "fromposition", "chess", "normal", "regular"]);

/**
 * The name of the variant a game is in (Chess960, Crazyhouse, …) when it is
 * not standard chess — chess.js plays standard chess only — or null.
 */
export function detectVariant(text: string): string | null {
  const tag = readHeaders(text).Variant;
  if (tag !== undefined && !STANDARD_VARIANTS.has(tag.trim().toLowerCase())) return tag.trim();
  if (/(^|\s)[PNBRQ]@[a-h][1-8]/.test(splitHeaderBlock(cleanWhitespace(text)).movetext)) return "Crazyhouse";
  return null;
}

const NULL_MOVE = /^(?:--|Z0|@@@@|0000)$/;
const RESULT_TOKEN = /^(?:1-0|0-1|1\/2-1\/2|\*)$/;

/** Removes comments, variations, move numbers and glyphs, leaving only moves and results. */
function movesOnly(movetext: string): string[] {
  let out = "";
  let braces = 0;
  let parens = 0;
  for (const ch of movetext) {
    if (ch === "{") braces++;
    else if (ch === "}") braces = Math.max(0, braces - 1);
    else if (braces > 0) continue;
    else if (ch === "(") parens++;
    else if (ch === ")") parens = Math.max(0, parens - 1);
    else if (parens === 0) out += ch;
  }
  return out
    .replace(/\$\d+/g, " ")
    .replace(/\d+\s*\.(?:\.\.)?/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/[!?]+$/, ""))
    .filter((t) => t !== "" && !RESULT_TOKEN.test(t));
}

export interface LenientReplay {
  chess: Chess;
  /** Moves that were played before anything went wrong. */
  plies: number;
  /** The first token that was not a legal move there, or null when the whole text was read. */
  stoppedAt: string | null;
}

/**
 * Plays the moves one by one and stops at the first one that is not legal,
 * keeping everything before it — for a game that has a typo or a bad move
 * somewhere in the middle. Expects text that went through normalizePgn.
 */
export function replayLeniently(text: string): LenientReplay {
  const clean = cleanWhitespace(text);
  const tags = readHeaders(clean);
  let chess = new Chess();
  if (tags.FEN) {
    try {
      chess = new Chess(tags.FEN);
    } catch {
      chess = new Chess();
    }
  }
  let plies = 0;
  let stoppedAt: string | null = null;
  for (const token of movesOnly(splitHeaderBlock(clean).movetext)) {
    // chess.js accepts a null move, but the analysis (and the move list) cannot represent one.
    if (NULL_MOVE.test(token)) {
      stoppedAt = token;
      break;
    }
    try {
      chess.move(token);
      plies++;
    } catch {
      stoppedAt = token;
      break;
    }
  }
  return { chess, plies, stoppedAt };
}
