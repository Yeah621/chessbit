import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { NextRequest } from "next/server";

import { GET } from "./route";

const realFetch = globalThis.fetch;
let urls: string[] = [];

function mockFetch(handler: (url: string) => Response | Promise<Response>) {
  urls = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return handler(String(input));
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

const req = (fen: string) => new NextRequest(`http://localhost/api/tablebase?fen=${encodeURIComponent(fen)}`);
const ANSWER = {
  category: "win", dtz: 1, dtm: 17, checkmate: false, stalemate: false, insufficient_material: false,
  moves: [{ uci: "h7h8q", san: "h8=Q+", dtz: -2, dtm: -16, zeroing: true, checkmate: false, stalemate: false, category: "loss" }],
};

test("a covered endgame is looked up, mirrored for the mover, and cached", async () => {
  const fen = "4k3/6KP/8/8/8/8/7p/8 w - - 0 1";
  mockFetch(() => new Response(JSON.stringify(ANSWER)));
  const res = await GET(req(fen));
  assert.equal(res.status, 200);
  const body = (await res.json()) as { position: { category: string; moves: Array<{ outcome: string }> } };
  assert.equal(body.position.category, "win");
  assert.equal(body.position.moves[0]!.outcome, "win");
  assert.match(urls[0]!, /^https:\/\/tablebase\.lichess\.org\/standard\?fen=4k3%2F6KP/);
  await GET(req("4k3/6KP/8/8/8/8/7p/8 w - - 4 9"));
  assert.equal(urls.length, 1, "served from the cache");
});

test("positions the tables do not cover, or that are not positions, are refused without a lookup", async () => {
  mockFetch(() => new Response("{}"));
  assert.equal((await GET(req("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"))).status, 400);
  assert.equal((await GET(req("nonsense"))).status, 400);
  assert.equal(urls.length, 0);
});

test("the second host is tried when the first cannot be reached or fails", async () => {
  const fen = "8/8/4k3/8/8/3K4/4P3/8 w - - 0 1";
  mockFetch((url) => {
    if (url.startsWith("https://tablebase.lichess.org")) throw new Error("down");
    return new Response(JSON.stringify(ANSWER));
  });
  const res = await GET(req(fen));
  assert.equal(res.status, 200);
  assert.deepEqual(urls.map((u) => new URL(u).host), ["tablebase.lichess.org", "tablebase.lichess.ovh"]);
});

test("when both hosts fail the answer says so", async () => {
  const fen = "8/8/4k3/8/8/3K4/5P2/8 w - - 0 1";
  mockFetch(() => {
    throw new Error("down");
  });
  assert.deepEqual(await (await GET(req(fen))).json(), { error: "unreachable" });
  const fen2 = "8/8/4k3/8/8/3K4/6P1/8 w - - 0 1";
  mockFetch(() => new Response("nope", { status: 500 }));
  assert.deepEqual(await (await GET(req(fen2))).json(), { error: "upstream" });
});
