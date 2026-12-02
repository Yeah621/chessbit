/**
 * Clock data from a PGN's `[%clk h:mm:ss]` comments (Chess.com and Lichess
 * both write them) — what the player rows' clocks and the "time per move"
 * chart are built from. Everything here is a pure function of text.
 */

/** Seconds on the mover's clock AFTER each ply, in game order; null when a ply carries no clock. */
export type PlyClocks = Array<number | null>;

const CLOCK_COMMENT = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/;
const MOVE_NUMBER_PREFIX = /^\d+\.+/;
const RESULT_TOKEN = /^(1-0|0-1|1\/2-1\/2|\*)$/;

/** The PGN's movetext: everything after the leading tag-pair block. */
function movetextOf(pgn: string): string {
  const lines = pgn.split(/\r?\n/);
  let first = 0;
  while (first < lines.length) {
    const line = (lines[first] ?? "").trim();
    if (line === "" || (line.startsWith("[") && line.endsWith("]"))) first += 1;
    else break;
  }
  return lines.slice(first).join("\n");
}

/**
 * One entry per ply, in order. A clock comment belongs to the move written
 * just before it. Variations (parentheses), `;` line comments, NAGs (`$1`),
 * move numbers and the result are skipped, so only real plies get a slot.
 */
export function parsePgnClocks(pgn: string): PlyClocks {
  const text = movetextOf(pgn);
  const clocks: PlyClocks = [];
  let i = 0;

  while (i < text.length) {
    const char = text[i]!;

    if (/\s/.test(char)) {
      i += 1;
    } else if (char === "{") {
      const end = text.indexOf("}", i + 1);
      const body = text.slice(i + 1, end === -1 ? text.length : end);
      const match = CLOCK_COMMENT.exec(body);
      if (match && clocks.length > 0) {
        clocks[clocks.length - 1] = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
      }
      i = end === -1 ? text.length : end + 1;
    } else if (char === ";") {
      const end = text.indexOf("\n", i);
      i = end === -1 ? text.length : end + 1;
    } else if (char === "(") {
      let depth = 0;
      while (i < text.length) {
        const c = text[i]!;
        if (c === "{") {
          const end = text.indexOf("}", i + 1);
          i = end === -1 ? text.length : end + 1;
          continue;
        }
        if (c === "(") depth += 1;
        if (c === ")") depth -= 1;
        i += 1;
        if (depth === 0) break;
      }
    } else {
      let end = i;
      while (end < text.length && !/[\s{(;]/.test(text[end]!)) end += 1;
      const token = text.slice(i, end).replace(MOVE_NUMBER_PREFIX, "");
      i = end;
      if (token === "" || token.startsWith("$") || RESULT_TOKEN.test(token)) continue;
      clocks.push(null);
    }
  }

  return clocks;
}

export interface TimeControl {
  /** Starting time in seconds. */
  base: number;
  /** Increment per move in seconds. */
  increment: number;
}

/** Parses a PGN TimeControl tag ("600", "180+2"); null for daily, "-" or anything unreadable. */
export function parseTimeControl(tag: string | undefined): TimeControl | null {
  if (!tag) return null;
  const match = /^(\d+)(?:\+(\d+))?$/.exec(tag.trim());
  if (!match) return null;
  return { base: Number(match[1]), increment: Number(match[2] ?? 0) };
}

/**
 * Seconds each ply took its mover: the mover's previous clock, minus the
 * clock after the move, plus the increment they were just given. A side's
 * first move measures against the starting time, so it is unknown (null)
 * without a readable TimeControl.
 */
export function timeSpentPerPly(clocks: PlyClocks, timeControl: TimeControl | null): Array<number | null> {
  // The two sides alternate, so a side's previous move is always 2 plies back.
  return clocks.map((after, index) => {
    if (after === null) return null;
    const previous = index >= 2 ? clocks[index - 2] : timeControl ? timeControl.base : null;
    if (previous === null || previous === undefined) return null;
    const spent = previous - after + (timeControl?.increment ?? 0);
    return Math.max(0, Math.round(spent * 10) / 10);
  });
}

/**
 * The clock showing for `color` once ply `upToIndex` has been played
 * (-1 = before any move): the latest ply of that colour at or before it, or
 * the starting time while that side hasn't moved yet. null when unknown.
 */
export function clockAfter(
  clocks: PlyClocks,
  plyColors: ReadonlyArray<"w" | "b">,
  color: "w" | "b",
  upToIndex: number,
  timeControl: TimeControl | null
): number | null {
  for (let index = Math.min(upToIndex, clocks.length - 1); index >= 0; index -= 1) {
    if (plyColors[index] === color) return clocks[index] ?? null;
  }
  return timeControl ? timeControl.base : null;
}

/** "9:58", "1:02:03"; tenths are dropped because they only matter in the last seconds. */
export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}
