import { NextRequest, NextResponse } from "next/server";

import { LICHESS_STANDARD_PERF_TYPES, isStandardLichessGame } from "@/lib/import/standard";
import type { ImportedGame } from "@/lib/import/types";

export const dynamic = "force-dynamic";

/**
 * APPROXIMATION NOTE: reads Lichess's `GET /api/games/user/{username}`
 * (NDJSON, one game per line, `pgnInJson=true` so each line carries its
 * own PGN) — a public, documented, unauthenticated-friendly endpoint. As
 * with the Chess.com route, there was no network access while building
 * this to confirm the exact current field names live, so every field is
 * read defensively rather than assumed.
 */

const MAX_GAMES = 20;

export async function GET(request: NextRequest) {
  const username = request.nextUrl.searchParams.get("username")?.trim();
  if (!username) {
    return NextResponse.json({ error: "Missing username." }, { status: 400 });
  }

  try {
    const res = await fetch(
      `https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=${MAX_GAMES}&pgnInJson=true&clocks=true&opening=true&perfType=${LICHESS_STANDARD_PERF_TYPES}`,
      { headers: { Accept: "application/x-ndjson" } }
    );
    if (res.status === 404) {
      return NextResponse.json(
        { error: `No Lichess player found named "${username}".` },
        { status: 404 }
      );
    }
    if (!res.ok) {
      return NextResponse.json(
        { error: `Lichess returned an error (${res.status}).` },
        { status: 502 }
      );
    }

    const text = await res.text();
    const games: ImportedGame[] = [];

    for (const line of text.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      let g: Record<string, unknown>;
      try {
        g = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        continue;
      }

      if (!isStandardLichessGame(g)) continue;
      const pgn = typeof g.pgn === "string" ? g.pgn : null;
      if (!pgn) continue;

      const players = g.players as Record<string, Record<string, unknown>> | undefined;
      const white = players?.white;
      const black = players?.black;
      const whiteUser = white?.user as Record<string, unknown> | undefined;
      const blackUser = black?.user as Record<string, unknown> | undefined;

      const winner = typeof g.winner === "string" ? g.winner : null;
      const status = typeof g.status === "string" ? g.status : null;
      const result =
        winner === "white"
          ? "1-0"
          : winner === "black"
            ? "0-1"
            : status === "draw" || status === "stalemate"
              ? "1/2-1/2"
              : "*";

      const createdAt = typeof g.createdAt === "number" ? g.createdAt : null;
      const gameId = typeof g.id === "string" ? g.id : null;

      games.push({
        id: gameId ?? `lichess-${games.length}`,
        pgn,
        white: typeof whiteUser?.name === "string" ? whiteUser.name : "White",
        black: typeof blackUser?.name === "string" ? blackUser.name : "Black",
        whiteRating: typeof white?.rating === "number" ? white.rating : null,
        blackRating: typeof black?.rating === "number" ? black.rating : null,
        result,
        endTime: createdAt !== null ? Math.floor(createdAt / 1000) : null,
        timeClass: typeof g.speed === "string" ? g.speed : null,
        rated: typeof g.rated === "boolean" ? g.rated : null,
        url: gameId ? `https://lichess.org/${gameId}` : null,
      });
    }

    return NextResponse.json({ games });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Couldn't reach Lichess." },
      { status: 502 }
    );
  }
}
