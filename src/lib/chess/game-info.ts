/**
 * Small readers for a game's PGN tags — the player names, ratings, date,
 * time control and opening shown around the board and in the summary chips.
 * All pure, all tolerant: a tag that is missing or says "?" is simply absent.
 */

export type PgnHeaders = Readonly<Record<string, string>>;

function usable(value: string | undefined): string | null {
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" || trimmed === "?" || trimmed === "-" ? null : trimmed;
}

export function playerName(headers: PgnHeaders, color: "w" | "b"): string {
  return usable(headers[color === "w" ? "White" : "Black"]) ?? (color === "w" ? "Putih" : "Hitam");
}

export function playerRating(headers: PgnHeaders, color: "w" | "b"): number | null {
  const raw = usable(headers[color === "w" ? "WhiteElo" : "BlackElo"]);
  if (raw === null) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;

/** "2026.12.01" -> "1 Des 2026"; a partial or unknown date ("2026.??.??") gives what is known, or null. */
export function formatPgnDate(date: string | undefined): string | null {
  const raw = usable(date);
  if (raw === null) return null;
  const [year, month, day] = raw.split(/[.\-/]/);
  const y = year && /^\d{4}$/.test(year) ? year : null;
  const m = month && /^\d{1,2}$/.test(month) ? Number(month) : null;
  const d = day && /^\d{1,2}$/.test(day) ? Number(day) : null;
  if (y === null) return null;
  if (m === null || m < 1 || m > 12) return y;
  const monthName = MONTHS[m - 1]!;
  return d === null || d < 1 || d > 31 ? `${monthName} ${y}` : `${d} ${monthName} ${y}`;
}

function minutesText(seconds: number): string {
  const minutes = seconds / 60;
  return Number.isInteger(minutes) ? String(minutes) : String(Math.round(minutes * 10) / 10);
}

/**
 * "600+0" -> "Rapid 10+0". Both sites classify by the estimated length of a
 * game, base + 40 × increment seconds, but draw the lines differently:
 *
 *   Chess.com   Bullet < 3 min, Blitz < 10 min, otherwise Rapid
 *               (so 5+5 is Blitz, and 2+12, worth 10 minutes, is Rapid)
 *   Lichess     UltraBullet < 30 s, Bullet < 3 min, Blitz < 8 min,
 *               Rapid < 25 min, otherwise Classical
 *
 * The PGN's [Site] tag picks the rule; with no tag, or another site,
 * Lichess's is used.
 */
export function timeControlLabel(tag: string | undefined, site?: string): string | null {
  const raw = usable(tag);
  if (raw === null) return null;
  if (/^\d+\/\d+$/.test(raw)) return "Daily";
  const match = /^(\d+)(?:\+(\d+))?$/.exec(raw);
  if (!match) return null;
  const base = Number(match[1]);
  const increment = Number(match[2] ?? 0);
  const estimated = base + 40 * increment;
  const chessCom = /chess\.com/i.test(site ?? "");
  const kind = chessCom
    ? estimated < 180
      ? "Bullet"
      : estimated < 600
        ? "Blitz"
        : "Rapid"
    : estimated < 30
      ? "UltraBullet"
      : estimated < 180
        ? "Bullet"
        : estimated < 480
          ? "Blitz"
          : estimated < 1500
            ? "Rapid"
            : "Classical";
  return `${kind} ${minutesText(base)}+${increment}`;
}

export interface OpeningInfo {
  eco: string | null;
  name: string | null;
}

/**
 * The opening from the tags: Lichess writes [Opening], Chess.com writes only
 * [ECO] and [ECOUrl] (whose last path segment is the name followed by the
 * moves, e.g. "Italian-Game-Giuoco-Piano-4.c3-Nf6").
 */
export function openingFromHeaders(headers: PgnHeaders): OpeningInfo {
  const eco = usable(headers.ECO);
  const named = usable(headers.Opening);
  if (named !== null) return { eco, name: named };

  const url = usable(headers.ECOUrl);
  if (url !== null) {
    const slug = url.split("?")[0]!.split("/").filter(Boolean).pop() ?? "";
    const words = slug.split("-").filter(Boolean);
    const stop = words.findIndex((word) => /\d+\./.test(word) || /^\d+$/.test(word));
    const kept = stop === -1 ? words : words.slice(0, stop);
    const name = kept.join(" ").trim();
    if (name !== "") return { eco, name };
  }
  return { eco, name: null };
}

/**
 * The opening to show for a game. An explicit [Opening] tag (Lichess writes
 * one, from the same dataset) is taken as is; otherwise the name looked up
 * from the game's positions (see opening-names.ts); otherwise whatever the
 * tags give (Chess.com's [ECO] and [ECOUrl]). A looked-up name comes with its
 * own ECO code, so the two always belong together.
 */
export function chooseOpening(headers: PgnHeaders, looked: OpeningInfo | null): OpeningInfo {
  const fromTags = openingFromHeaders(headers);
  if (usable(headers.Opening) !== null) return fromTags;
  if (looked !== null && looked.name !== null) return looked;
  return fromTags;
}
