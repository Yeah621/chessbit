import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { NextRequest } from "next/server";

import { GET as chesscom } from "./chesscom/route";
import { GET as lichess } from "./lichess/route";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const PGN = (extra = "") => `[Event "x"]\n[Result "1-0"]${extra}\n\n1. e4 e5 1-0`;

test("Chess.com: variant games are left out of the list", async () => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/archives")) return new Response(JSON.stringify({ archives: ["https://api.chess.com/pub/player/ana/games/2026/12"] }));
    return new Response(
      JSON.stringify({
        games: [
          { url: "g1", rules: "chess", pgn: PGN(), white: { username: "ana", rating: 1500 }, black: { username: "budi", rating: 1490 }, time_class: "blitz" },
          { url: "g2", rules: "chess960", pgn: PGN('\n[Variant "Chess960"]'), white: { username: "ana" }, black: { username: "ci" } },
          { url: "g3", rules: "bughouse", pgn: PGN(), white: { username: "ana" }, black: { username: "di" } },
          { url: "g4", rules: "chess", pgn: PGN(), white: { username: "ana" }, black: { username: "ed" } },
        ],
      })
    );
  }) as typeof fetch;
  const res = await chesscom(new NextRequest("http://localhost/api/import/chesscom?username=ana"));
  const body = (await res.json()) as { games: Array<{ id: string }> };
  assert.deepEqual(body.games.map((g) => g.id).sort(), ["g1", "g4"]);
});

test("Lichess: the request asks for standard speeds only, and a variant that slips through is dropped", async () => {
  let requested = "";
  const line = (o: Record<string, unknown>) => JSON.stringify({ pgn: PGN(), players: { white: { user: { name: "ana" } }, black: { user: { name: "budi" } } }, ...o });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requested = String(input);
    return new Response([line({ id: "aaaa1111", variant: "standard", winner: "white" }), line({ id: "bbbb2222", variant: "chess960" }), line({ id: "cccc3333", variant: "fromPosition" })].join("\n"));
  }) as typeof fetch;
  const res = await lichess(new NextRequest("http://localhost/api/import/lichess?username=ana"));
  const body = (await res.json()) as { games: Array<{ id: string }> };
  assert.match(requested, /perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence/);
  assert.deepEqual(body.games.map((g) => g.id), ["aaaa1111", "cccc3333"]);
});
