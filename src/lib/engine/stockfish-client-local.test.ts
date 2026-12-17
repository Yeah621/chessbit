import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";

import { Chess } from "chess.js";
import WS from "ws";

import { createBridge, loadConfig } from "../../../bridge/bridge-core.mjs";

const ROOT = path.resolve(__dirname, "../../..");
const SF_JS = path.join(ROOT, "public/engine/stockfish-19-lite-single.js");
const ORIGIN = "http://localhost:3000";

/** The browser's WebSocket, as a Node one that announces the page's origin. */
class OriginWS extends WS {
  constructor(url: string) {
    super(url, { origin: ORIGIN });
  }
}

/** The browser's Worker, as a Node child process running the staged WASM Stockfish (the fallback path). */
class FakeWorker {
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  private p;
  private buf = "";
  constructor(url: string) {
    this.p = spawn(process.execPath, [path.join(ROOT, "public", url)], { stdio: ["pipe", "pipe", "inherit"] });
    this.p.stdout.on("data", (d: Buffer) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf("\n")) >= 0) {
        const l = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.onmessage?.({ data: l });
      }
    });
  }
  postMessage(c: string) {
    this.p.stdin.write(c + "\n");
  }
  terminate() {
    this.p.kill();
  }
}

Object.assign(globalThis, {
  window: globalThis,
  Worker: FakeWorker,
  WebSocket: OriginWS,
  fetch: async () => ({ ok: true, json: async () => JSON.parse(readFileSync(path.join(ROOT, "public/engine/manifest.json"), "utf8")) }),
});

const FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const skip = !existsSync(SF_JS);

let bridge: ReturnType<typeof createBridge>;
let bridgeUrl = "";

before(async () => {
  if (skip) return;
  bridge = createBridge(
    loadConfig({
      port: 0,
      allowedOrigins: [ORIGIN],
      engines: { sf: { name: "Stockfish via bridge", path: process.execPath, args: [SF_JS], options: { Hash: 16 } } },
    })
  );
  bridgeUrl = `ws://127.0.0.1:${(await bridge.start()).port}`;
});
after(async () => {
  await bridge?.stop();
});

async function settings() {
  const { useEngineSettings } = await import("./engine-settings-store");
  return useEngineSettings;
}

test("analysis runs on a local engine through the bridge, MultiPV and all", { skip }, async () => {
  const store = await settings();
  store.setState({ bridgeUrl, analysisEngine: "sf", playEngine: null, localActive: { analysis: null, play: null } });
  const { StockfishClient } = await import("./stockfish-client");
  const client = new StockfishClient("analysis");
  const seen: { last: { depth: number; lines: Array<{ multipv: number; bestMoveUci: string | null }> } | null } = { last: null };
  client.onEvaluation((e) => (seen.last = e));
  await client.init();
  assert.equal(client.getEngineKey(), "local:sf");
  assert.equal(store.getState().localActive.analysis, "sf");
  await client.analyzeOnce(FEN, 8);
  const last = seen.last;
  assert.ok(last, "an evaluation arrived");
  assert.equal(last.lines.length, 2, "two lines (MultiPV 2)");
  const legal = new Chess(FEN).moves({ verbose: true }).map((m) => m.from + m.to);
  assert.ok(legal.includes(last.lines[0]!.bestMoveUci!.slice(0, 4)));
  client.terminate();
});

test("the opponent can run on a different engine than the analysis", { skip }, async () => {
  const store = await settings();
  store.setState({ bridgeUrl, analysisEngine: null, playEngine: "sf", localActive: { analysis: null, play: null } });
  const { StockfishClient } = await import("./stockfish-client");
  const play = new StockfishClient("play");
  const review = new StockfishClient("analysis");
  await Promise.all([play.init(), review.init()]);
  assert.equal(play.getEngineKey(), "local:sf");
  assert.equal(review.getEngineKey(), "wasm");
  play.setStrength({ elo: 1500 });
  const move = await play.chooseMove(FEN, 100);
  assert.ok(move && new Chess(FEN).moves({ verbose: true }).some((m) => m.from + m.to === move.slice(0, 4)), `a legal move, got ${move}`);
  play.terminate();
  review.terminate();
});

test("with the bridge not running, the browser's Stockfish takes over", { skip }, async () => {
  const store = await settings();
  store.setState({ bridgeUrl: "ws://127.0.0.1:1", analysisEngine: "sf", playEngine: null, localActive: { analysis: null, play: null } });
  const { StockfishClient } = await import("./stockfish-client");
  const client = new StockfishClient("analysis");
  await client.init();
  assert.equal(client.getEngineKey(), "wasm");
  assert.equal(store.getState().localActive.analysis, null);
  await client.analyzeOnce(FEN, 6);
  client.terminate();
});

test("an engine that is not in the bridge's list also falls back", { skip }, async () => {
  const store = await settings();
  store.setState({ bridgeUrl, analysisEngine: "does-not-exist", playEngine: null, localActive: { analysis: null, play: null } });
  const { StockfishClient } = await import("./stockfish-client");
  const client = new StockfishClient("analysis");
  await client.init();
  assert.equal(client.getEngineKey(), "wasm");
  client.terminate();
});

test("when the bridge drops mid-search the search fails loudly, and the next one falls back instead of hanging", { skip }, async () => {
  const store = await settings();
  store.setState({ bridgeUrl, analysisEngine: "sf", playEngine: null, localActive: { analysis: null, play: null } });
  const { StockfishClient } = await import("./stockfish-client");
  const client = new StockfishClient("analysis");
  await client.init();
  assert.equal(client.getEngineKey(), "local:sf");

  const deep = client.analyzeOnce(FEN, 40);
  const outcome = deep.then(
    () => "resolved",
    (err: Error) => err.message
  );
  await new Promise((r) => setTimeout(r, 300));
  await bridge.stop(); // the bridge (or the whole PC's engine) goes away
  assert.match(await outcome, /terputus/);
  assert.equal(store.getState().localActive.analysis, null);

  await client.analyzeOnce(FEN, 6); // boots again; the bridge is gone, so the browser's engine answers
  assert.equal(client.getEngineKey(), "wasm");
  client.terminate();
});
