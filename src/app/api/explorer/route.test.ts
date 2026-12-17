import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { NextRequest } from "next/server";

import { GET } from "./route";

const realFetch = globalThis.fetch;
const realToken = process.env.LICHESS_API_TOKEN;
let calls: Array<{ url: string; auth: string | null }> = [];

function mockFetch(handler: () => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization") });
    return handler();
  }) as typeof fetch;
}

const req = (fen: string, source?: string) =>
  new NextRequest(`http://localhost/api/explorer?fen=${encodeURIComponent(fen)}${source ? `&source=${source}` : ""}`);

const ANSWER = { white: 10, draws: 5, black: 5, moves: [{ uci: "e2e4", san: "e4", white: 6, draws: 3, black: 1, averageRating: 2500 }], opening: { eco: "B00", name: "King's Pawn" } };

beforeEach(() => {
  process.env.LICHESS_API_TOKEN = "lip_test";
});
afterEach(() => {
  globalThis.fetch = realFetch;
  if (realToken === undefined) delete process.env.LICHESS_API_TOKEN;
  else process.env.LICHESS_API_TOKEN = realToken;
});

test("without a token the route says so, and never calls Lichess", async () => {
  delete process.env.LICHESS_API_TOKEN;
  mockFetch(() => new Response("{}"));
  const res = await GET(req("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"));
  assert.equal(res.status, 501);
  assert.deepEqual(await res.json(), { error: "no-token" });
  assert.equal(calls.length, 0);
});

test("a bad or missing fen is refused before anything is fetched", async () => {
  mockFetch(() => new Response("{}"));
  assert.equal((await GET(req("not a fen"))).status, 400);
  assert.equal((await GET(new NextRequest("http://localhost/api/explorer"))).status, 400);
  assert.equal(calls.length, 0);
});

test("a lookup carries the token, returns the parsed position, and is cached", async () => {
  const fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  mockFetch(() => new Response(JSON.stringify(ANSWER), { status: 200 }));
  const res = await GET(req(fen, "masters"));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { position: { total: number; moves: Array<{ san: string }>; opening: { name: string } } };
  assert.equal(body.position.total, 20);
  assert.equal(body.position.moves[0]!.san, "e4");
  assert.equal(body.position.opening.name, "King's Pawn");
  assert.equal(calls[0]!.auth, "Bearer lip_test");
  assert.match(calls[0]!.url, /explorer\.lichess\.org\/masters\?/);

  const again = await GET(req(fen.replace("0 1", "3 9"), "masters"));
  assert.equal(again.status, 200);
  assert.equal(calls.length, 1, "the second lookup came from the cache");
});

test("the Lichess database is a separate lookup", async () => {
  const fen = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1";
  mockFetch(() => new Response(JSON.stringify(ANSWER)));
  await GET(req(fen, "lichess"));
  assert.match(calls[0]!.url, /explorer\.lichess\.org\/lichess\?variant=standard/);
});

test("Lichess errors become clear answers", async () => {
  const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
  mockFetch(() => new Response("no", { status: 401 }));
  assert.deepEqual(await (await GET(req(fen))).json(), { error: "unauthorized" });
  mockFetch(() => new Response("slow down", { status: 429 }));
  assert.equal((await GET(req(fen))).status, 429);
  mockFetch(() => new Response("oops", { status: 500 }));
  assert.equal((await GET(req(fen))).status, 502);
  mockFetch(() => new Response("<html>", { status: 200 }));
  assert.deepEqual(await (await GET(req(fen))).json(), { error: "bad-response" });
  mockFetch(() => {
    throw new Error("offline");
  });
  assert.deepEqual(await (await GET(req(fen))).json(), { error: "unreachable" });
});
