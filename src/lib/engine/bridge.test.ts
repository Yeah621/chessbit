import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";

import WebSocket from "ws";

import { createBridge, loadConfig, probeEngine, sanitizeCommand, type BridgeConfig } from "../../../bridge/bridge-core.mjs";

const ROOT = path.resolve(__dirname, "../../..");
const FAKE = path.join(ROOT, "bridge/test-support/fake-uci-engine.mjs");
const STOCKFISH = path.join(ROOT, "public/engine/stockfish-19-lite-single.js");
const ORIGIN = "http://localhost:3000";

function configFor(extra: Record<string, unknown> = {}): BridgeConfig {
  return loadConfig({
    port: 0,
    allowedOrigins: [ORIGIN, "https://my-app.vercel.app/"],
    engines: {
      fake: { name: "Fake", path: process.execPath, args: [FAKE], options: { Threads: 4, Hash: 64 } },
      broken: { path: "C:/definitely/not/here.exe" },
      ...(existsSync(STOCKFISH) ? { sf: { name: "Stockfish (wasm via node)", path: process.execPath, args: [STOCKFISH], options: { MultiPV: 2 } } } : {}),
    },
    ...extra,
  });
}

let bridge: ReturnType<typeof createBridge>;
let port = 0;
const logs: string[] = [];

before(async () => {
  bridge = createBridge(configFor(), { log: (l) => logs.push(l) });
  port = (await bridge.start()).port;
});
after(async () => {
  await bridge.stop();
});

/** Opens a connection like a browser would; resolves once open, with a helper to read lines. */
function connect(query: string, opts: { origin?: string | null; host?: string } = {}) {
  const headers: Record<string, string> = {};
  if (opts.host) headers.Host = opts.host;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?${query}`, {
    origin: opts.origin === null ? undefined : (opts.origin ?? ORIGIN),
    headers,
  });
  const lines: string[] = [];
  const waiters: Array<() => void> = [];
  ws.on("message", (d) => {
    lines.push(String(d));
    waiters.slice().forEach((w) => w());
  });
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.on("close", (code, reason) => resolve({ code, reason: String(reason) })));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once("open", () => resolve());
    ws.once("error", reject);
    ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
  });
  const until = (pred: (l: string) => boolean, ms = 8000) =>
    new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout; saw: ${lines.slice(-5).join(" | ")}`)), ms);
      const check = () => {
        const hit = lines.find(pred);
        if (hit !== undefined) {
          clearTimeout(timer);
          waiters.splice(waiters.indexOf(check), 1);
          resolve(hit);
        }
      };
      waiters.push(check);
      check();
    });
  return { ws, lines, until, opened, closed, send: (s: string) => ws.send(s) };
}

test("the config is checked and filled in", () => {
  assert.throws(() => loadConfig(null), /objek JSON/);
  assert.throws(() => loadConfig({ engines: {} }), /minimal satu engine/);
  assert.throws(() => loadConfig({ engines: { "bad id": { path: "x" } } }), /huruf, angka/);
  assert.throws(() => loadConfig({ engines: { a: {} } }), /"path"/);
  assert.throws(() => loadConfig({ port: 99999, engines: { a: { path: "x" } } }), /port/);
  assert.throws(() => loadConfig({ allowedOrigins: ["vercel.app"], engines: { a: { path: "x" } } }), /allowedOrigins/);
  const c = loadConfig({ engines: { a: { path: "C:/e/a.exe", options: { Threads: 8 } } } });
  assert.equal(c.port, 8765);
  assert.equal(c.host, "127.0.0.1");
  assert.ok(c.allowedOrigins.has("http://localhost:3000"));
  assert.deepEqual(c.engines.get("a")!.options, [["Threads", "8"]]);
  assert.equal(c.engines.get("a")!.name, "a");
  assert.ok(loadConfig({ allowedOrigins: ["https://X.vercel.app/"], engines: { a: { path: "x" } } }).allowedOrigins.has("https://x.vercel.app"));
});

test("only engine commands pass; files and folders cannot be touched from a page", () => {
  for (const ok of ["uci", "isready", "ucinewgame", "position fen 8/8/8/8/8/8/8/K6k w - - 0 1", "go depth 18", "go movetime 400", "stop", "setoption name MultiPV value 2", "setoption name UCI_Elo value 1500", "setoption name Skill Level value 20"]) {
    assert.deepEqual(sanitizeCommand(ok), { ok: true, line: ok }, ok);
  }
  for (const bad of ["bench", "export_net out.nnue", "flip", "quit now", "d", "", "  ", "x".repeat(5000)]) {
    assert.equal(sanitizeCommand(bad).ok, false, bad.slice(0, 20));
  }
  for (const bad of ["setoption name EvalFile value C:/x.nnue", "setoption name SyzygyPath value C:/", "setoption name Debug Log File value C:/log.txt", "setoption name NNUE_Path value x", "setoption value 3", "setoption"]) {
    assert.equal(sanitizeCommand(bad).ok, false, bad);
  }
  assert.equal((sanitizeCommand("position startpos\u0000\u001b[31m") as { ok: true; line: string }).line.includes("\u0000"), false, "control characters are stripped");
});

test("an engine is probed for its name and what it supports; a missing file is reported, not thrown", async () => {
  const cfg = configFor();
  const ok = await probeEngine(cfg.engines.get("fake")!);
  assert.equal(ok.ok, true);
  assert.equal(ok.engineName, "FakeFish 1.0");
  assert.equal(ok.hasElo, true);
  assert.equal(ok.eloMin, 1000);
  assert.equal(ok.eloMax, 2800);
  assert.equal(ok.hasMultiPv, true);
  const bad = await probeEngine(cfg.engines.get("broken")!);
  assert.equal(bad.ok, false);
  assert.match(bad.error ?? "", /tidak ditemukan/);
});

test("the list answers with engine names and abilities — and no paths", async () => {
  const c = connect("list=1");
  await c.opened;
  const msg = JSON.parse(await c.until((l) => l.startsWith("{")));
  assert.equal(msg.type, "engines");
  const byId = Object.fromEntries(msg.engines.map((e: { id: string }) => [e.id, e]));
  assert.equal(byId.fake.ok, true);
  assert.equal(byId.fake.hasElo, true);
  assert.equal(byId.broken.ok, false);
  assert.ok(!JSON.stringify(msg).includes(FAKE), "no file paths leak");
  assert.ok(!JSON.stringify(msg).includes("here.exe"));
  assert.equal((await c.closed).code, 1000);
});

test("only the listed pages, on this computer, may connect", async () => {
  await assert.rejects(connect("list=1", { origin: "https://evil.example" }).opened, /HTTP 403/);
  await assert.rejects(connect("list=1", { origin: null }).opened, /HTTP 403/);
  await assert.rejects(connect("list=1", { host: "evil.example" }).opened, /HTTP 403/);
  const ok = connect("list=1", { origin: "https://my-app.vercel.app" });
  await ok.opened;
  await ok.closed;
});

test("an engine runs through the bridge; the configured options go in before the page's own commands", async () => {
  const c = connect("engine=fake");
  await c.opened;
  c.send("uci");
  await c.until((l) => l === "uciok");
  c.send("setoption name MultiPV value 2");
  c.send("isready");
  await c.until((l) => l === "readyok");
  const echoed = c.lines.filter((l) => l.startsWith("info string setoption"));
  assert.deepEqual(echoed, ["info string setoption name Threads value 4", "info string setoption name Hash value 64", "info string setoption name MultiPV value 2"]);
  c.send("position startpos");
  c.send("go depth 5");
  assert.equal(await c.until((l) => l.startsWith("bestmove")), "bestmove e2e4");
  c.ws.close();
  await c.closed;
});

test("commands that could touch files or run engine tools never reach the engine", async () => {
  const c = connect("engine=fake");
  await c.opened;
  c.send("uci");
  await c.until((l) => l === "uciok");
  for (const cmd of ["bench", "export_net x.nnue", "setoption name EvalFile value C:/x", "setoption name SyzygyPath value C:/t", "position startpos\nexport_net y.nnue"]) c.send(cmd);
  c.send("isready");
  await c.until((l) => l === "readyok");
  assert.equal(c.lines.some((l) => l.startsWith("info string") && /unknown command|EvalFile|SyzygyPath/.test(l)), false, c.lines.join(" | "));
  c.ws.close();
  await c.closed;
});

test("closing the connection stops the engine process", async () => {
  const c = connect("engine=fake");
  await c.opened;
  const pid = Number((await c.until((l) => l.startsWith("info string pid "))).split(" ").pop());
  assert.doesNotThrow(() => process.kill(pid, 0), "running");
  c.ws.close();
  await c.closed;
  const gone = async () => {
    for (let i = 0; i < 40; i++) {
      try {
        process.kill(pid, 0);
      } catch {
        return true;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return false;
  };
  assert.equal(await gone(), true);
});

test("an unknown engine, a file that is not there, and too many engines each end with their own code", async () => {
  const unknown = connect("engine=nope");
  await unknown.opened;
  assert.equal((await unknown.closed).code, 4404);

  const broken = connect("engine=broken");
  await broken.opened.catch(() => undefined);
  assert.equal((await broken.closed).code, 4500);

  const small = createBridge(configFor({ maxConnections: 1 }));
  const smallPort = (await small.start()).port;
  try {
    const open = (q: string) => {
      const ws = new WebSocket(`ws://127.0.0.1:${smallPort}/?${q}`, { origin: ORIGIN });
      return { ws, opened: new Promise<void>((r) => ws.once("open", () => r())), closed: new Promise<number>((r) => ws.on("close", (code) => r(code))) };
    };
    const first = open("engine=fake");
    await first.opened;
    const second = open("engine=fake");
    await second.opened;
    assert.equal(await second.closed, 4429);
    first.ws.close();
    await first.closed;
  } finally {
    await small.stop();
  }
});

test("a plain HTTP request gets a polite refusal", async () => {
  const res = await fetch(`http://127.0.0.1:${port}/`);
  assert.equal(res.status, 426);
});

test("a real Stockfish answers through the bridge, MultiPV included", { skip: !existsSync(STOCKFISH) }, async () => {
  const c = connect("engine=sf");
  await c.opened;
  c.send("uci");
  await c.until((l) => l === "uciok");
  c.send("isready");
  await c.until((l) => l === "readyok");
  c.send("position fen rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  c.send("go depth 8");
  const best = await c.until((l) => l.startsWith("bestmove"), 30000);
  assert.match(best, /^bestmove [a-h][1-8][a-h][1-8]/);
  assert.ok(c.lines.some((l) => l.includes(" multipv 2 ")), "the configured MultiPV 2 reached the engine");
  c.ws.close();
  await c.closed;
});
