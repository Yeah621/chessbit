import { NextRequest, NextResponse } from "next/server";

import { isStandardChessComGame } from "@/lib/import/standard";
import type { ImportedGame } from "@/lib/import/types";

export const dynamic = "force-dynamic";

/**
 * APPROXIMATION NOTE: this reads the Chess.com Published-Data API
 * (https://api.chess.com/pub/player/{username}/games/{YYYY}/{MM}), which
 * is well-documented and stable, but there was no network access while
 * building this to make a live request and confirm the exact current
 * response shape byte-for-byte — every field is read defensively (typeof
 * checks, optional chaining, fallbacks) so an unexpected shape degrades to
 * a missing display field rather than a crash. Chess.com's own docs ask
 * for a descriptive User-Agent with contact info; adjust CONTACT below to
 * your own if you'd rather it not say "none".
 */

const CONTACT = "none";
const MONTHS_TO_FETCH = 2;
const MAX_GAMES = 20;

const HEADERS = {
  "User-Agent": `chess-analysis-app/1.0 (personal use; contact: ${CONTACT})`,
  Accept: "application/json",
};

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get("username")?.trim();
  if (!username) {
    return NextResponse.json({ error: "Missing username." }, { status: 400 });
  }

  try {
    const archivesRes = await fetch(
      `https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/archives`,
      { headers: HEADERS }
    );
    if (archivesRes.status === 404) {
      return NextResponse.json(
        { error: `No Chess.com player found named "${username}".` },
        { status: 404 }
      );
    }
    if (!archivesRes.ok) {
      return NextResponse.json(
        { error: `Chess.com returned an error (${archivesRes.status}).` },
        { status: 502 }
      );
    }

    const archivesData = (await archivesRes.json()) as { archives?: unknown };
    const archives = Array.isArray(archivesData.archives)
      ? archivesData.archives.filter((a): a is string => typeof a === "string")
      : [];
    const recentArchives = archives.slice(-MONTHS_TO_FETCH).reverse();

    const games: ImportedGame[] = [];

    for (const archiveUrl of recentArchives) {
      if (games.length >= MAX_GAMES) break;
      const res = await fetch(archiveUrl, { headers: HEADERS });
      if (!res.ok) continue;

      const data = (await res.json()) as { games?: unknown };
      const monthGames = Array.isArray(data.games) ? [...data.games].reverse() : [];

      for (const raw of monthGames) {
        if (games.length >= MAX_GAMES) break;
        const g = raw as Record<string, unknown>;
        // Chess960, bughouse, crazyhouse… cannot be analysed, so they are left out of the list.
        if (!isStandardChessComGame(g)) continue;
        const pgn = typeof g.pgn === "string" ? g.pgn : null;
        if (!pgn) continue;

        const white = g.white as Record<string, unknown> | undefined;
        const black = g.black as Record<string, unknown> | undefined;
        // The PGN's own [Result] tag is the authoritative "1-0"/"0-1"/"1/2-1/2",
        // simpler and more reliable than mapping Chess.com's many per-side
        // outcome words ("checkmated", "resigned", "timeout", "win", ...).
        const resultMatch = pgn.match(/\[Result\s+"([^"]+)"\]/);
        const urlValue = typeof g.url === "string" ? g.url : null;

        games.push({
          id: urlValue ?? `${username}-${games.length}`,
          pgn,
          white: typeof white?.username === "string" ? white.username : "White",
          black: typeof black?.username === "string" ? black.username : "Black",
          whiteRating: typeof white?.rating === "number" ? white.rating : null,
          blackRating: typeof black?.rating === "number" ? black.rating : null,
          result: resultMatch?.[1] ?? "*",
          endTime: typeof g.end_time === "number" ? g.end_time : null,
          timeClass: typeof g.time_class === "string" ? g.time_class : null,
          rated: typeof g.rated === "boolean" ? g.rated : null,
          url: urlValue,
        });
      }
    }

    return NextResponse.json({ games });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Couldn't reach Chess.com." },
      { status: 502 }
    );
  }
}
