import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";

import { createTtlCache } from "@/lib/server/ttl-cache";
import { isTablebaseCandidate, parseTablebase, type TbPosition } from "@/lib/tablebase/tablebase";

export const dynamic = "force-dynamic";

/**
 * Proxies the Lichess endgame tablebase (Syzygy, up to 7 pieces, no token
 * needed). Going through the server keeps the browser's requests same-origin
 * (the page is cross-origin isolated for the multi-threaded engine) and lets
 * repeated lookups share one cached answer.
 */

/** Lichess has served the tablebase from both hosts; the second is the fallback. */
const TABLEBASE_HOSTS = ["https://tablebase.lichess.org", "https://tablebase.lichess.ovh"] as const;

const cache = createTtlCache<TbPosition>(24 * 60 * 60 * 1000, 1000);
const TIMEOUT_MS = 6000;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function GET(request: NextRequest) {
  const fen = request.nextUrl.searchParams.get("fen")?.trim();
  if (!fen) return fail("bad-fen", 400);
  try {
    new Chess(fen);
  } catch {
    return fail("bad-fen", 400);
  }
  if (!isTablebaseCandidate(fen)) return fail("not-covered", 400);

  const key = fen.split(/\s+/).slice(0, 4).join(" ");
  const cached = cache.get(key);
  if (cached) return NextResponse.json({ position: cached }, { headers: { "Cache-Control": "public, s-maxage=86400" } });

  let lastStatus = 0;
  for (const host of TABLEBASE_HOSTS) {
    let res: Response;
    try {
      res = await fetch(`${host}/standard?fen=${encodeURIComponent(fen)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      continue; // unreachable: try the other host
    }
    if (res.status === 429) return fail("rate-limited", 429);
    if (!res.ok) {
      lastStatus = res.status;
      continue;
    }
    let position: TbPosition | null = null;
    try {
      position = parseTablebase(await res.json());
    } catch {
      position = null;
    }
    if (!position) return fail("bad-response", 502);
    cache.set(key, position);
    return NextResponse.json({ position }, { headers: { "Cache-Control": "public, s-maxage=86400" } });
  }
  return fail(lastStatus ? "upstream" : "unreachable", 502);
}
