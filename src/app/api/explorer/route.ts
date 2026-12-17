import { Chess } from "chess.js";
import { NextRequest, NextResponse } from "next/server";

import { explorerKey, explorerUpstreamUrl, parseExplorer, type ExplorerPosition, type ExplorerSource } from "@/lib/explorer/explorer";
import { createTtlCache } from "@/lib/server/ttl-cache";

export const dynamic = "force-dynamic";

/**
 * Proxies the Lichess opening explorer. Lichess no longer answers anonymous
 * explorer requests, so the call carries a personal access token (no scopes
 * needed) read from LICHESS_API_TOKEN — kept on the server, never sent to the
 * browser. Without one this route answers 501 `no-token` and the panel says
 * how to set it up.
 */

const cache = createTtlCache<ExplorerPosition>(60 * 60 * 1000, 500);
const TIMEOUT_MS = 8000;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status });
}

export async function GET(request: NextRequest) {
  const fen = request.nextUrl.searchParams.get("fen")?.trim();
  const source: ExplorerSource = request.nextUrl.searchParams.get("source") === "lichess" ? "lichess" : "masters";
  if (!fen) return fail("bad-fen", 400);
  try {
    new Chess(fen);
  } catch {
    return fail("bad-fen", 400);
  }

  const token = process.env.LICHESS_API_TOKEN?.trim();
  if (!token) return fail("no-token", 501);

  const key = explorerKey(source, fen);
  const cached = cache.get(key);
  if (cached) return NextResponse.json({ position: cached }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });

  let res: Response;
  try {
    res = await fetch(explorerUpstreamUrl(source, fen), {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return fail("unreachable", 502);
  }
  if (res.status === 401 || res.status === 403) return fail("unauthorized", 401);
  if (res.status === 429) return fail("rate-limited", 429);
  if (!res.ok) return fail("upstream", 502);

  let position: ExplorerPosition | null = null;
  try {
    position = parseExplorer(await res.json());
  } catch {
    position = null;
  }
  if (!position) return fail("bad-response", 502);

  cache.set(key, position);
  return NextResponse.json({ position }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
}
