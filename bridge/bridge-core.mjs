// ChessLens engine bridge — the part that can be tested: config, command filter,
// engine probe and the WebSocket server. bridge.mjs is the command line around it.
//
// What it does: runs UCI engines (.exe) that YOU list in engines.json and relays
// their text to the page over a WebSocket on this computer. One engine process
// per connection; it is stopped when the connection closes.

import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { WebSocketServer } from "ws";

export const DEFAULT_PORT = 8765;
const DEFAULT_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
const MAX_MESSAGE_CHARS = 4096;
const PROBE_TIMEOUT_MS = 8000;

/** The only commands a page may send; everything else (bench, export_net, flip, …) is dropped. */
const ALLOWED_COMMANDS = new Set(["uci", "isready", "ucinewgame", "setoption", "position", "go", "stop", "ponderhit", "debug"]);
/** Option names that point at files or folders: set them in engines.json, never from a page. */
const BLOCKED_OPTION = /(file|path|dir|log|book|network|nnue|syzygy|eval)/i;

/** Checks one line from the page. Returns { ok: true, line } or { ok: false, reason }. */
export function sanitizeCommand(raw) {
  const line = String(raw).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (line === "") return { ok: false, reason: "empty" };
  if (line.length > MAX_MESSAGE_CHARS) return { ok: false, reason: "too long" };
  const word = line.split(/\s+/, 1)[0];
  if (!ALLOWED_COMMANDS.has(word)) return { ok: false, reason: `command not allowed: ${word}` };
  if (word === "setoption") {
    const name = /^setoption\s+name\s+(.+?)(?:\s+value\s+.*)?$/i.exec(line)?.[1] ?? "";
    if (name === "" || BLOCKED_OPTION.test(name)) return { ok: false, reason: `option not allowed from a page: ${name || "(none)"}` };
  }
  return { ok: true, line };
}

function normalizeOrigin(value) {
  return String(value).trim().replace(/\/+$/, "").toLowerCase();
}

/** Validates the parsed engines.json and fills in the defaults. Throws an Error with a plain message. */
export function loadConfig(raw) {
  if (!raw || typeof raw !== "object") throw new Error("engines.json harus berupa objek JSON.");
  const port = raw.port === undefined ? DEFAULT_PORT : raw.port;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('"port" harus angka 0–65535.');
  const origins = raw.allowedOrigins === undefined ? DEFAULT_ORIGINS : raw.allowedOrigins;
  if (!Array.isArray(origins) || origins.some((o) => typeof o !== "string" || !/^https?:\/\//i.test(o))) {
    throw new Error('"allowedOrigins" harus daftar alamat seperti "https://nama-app.vercel.app".');
  }
  if (!raw.engines || typeof raw.engines !== "object" || Array.isArray(raw.engines) || Object.keys(raw.engines).length === 0) {
    throw new Error('"engines" harus berisi minimal satu engine.');
  }
  const engines = new Map();
  for (const [id, def] of Object.entries(raw.engines)) {
    if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) throw new Error(`Id engine "${id}" hanya boleh huruf, angka, _ dan - (maks 32).`);
    if (!def || typeof def.path !== "string" || def.path.trim() === "") throw new Error(`Engine "${id}" belum punya "path".`);
    if (def.args !== undefined && (!Array.isArray(def.args) || def.args.some((a) => typeof a !== "string"))) {
      throw new Error(`"args" engine "${id}" harus daftar teks.`);
    }
    const options = def.options ?? {};
    if (typeof options !== "object" || Array.isArray(options)) throw new Error(`"options" engine "${id}" harus objek.`);
    engines.set(id, {
      id,
      name: typeof def.name === "string" && def.name.trim() ? def.name.trim() : id,
      path: def.path,
      args: def.args ?? [],
      cwd: typeof def.cwd === "string" ? def.cwd : path.dirname(def.path),
      options: Object.entries(options).map(([name, value]) => [String(name), String(value)]),
    });
  }
  return {
    port,
    host: "127.0.0.1",
    allowedOrigins: new Set(origins.map(normalizeOrigin)),
    maxConnections: Number.isInteger(raw.maxConnections) && raw.maxConnections > 0 ? raw.maxConnections : 8,
    engines,
  };
}

function lineReader(onLine) {
  let buffer = "";
  return (chunk) => {
    buffer += chunk.toString("utf8");
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i).replace(/\r$/, "");
      buffer = buffer.slice(i + 1);
      if (line !== "") onLine(line);
    }
  };
}

function startProcess(def) {
  return spawn(def.path, def.args, { cwd: def.cwd, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
}

function stopProcess(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  try {
    child.stdin.write("quit\n");
  } catch {
    /* already gone */
  }
  const timer = setTimeout(() => {
    try {
      child.kill();
    } catch {
      /* already gone */
    }
  }, 800);
  timer.unref?.();
  child.once("exit", () => clearTimeout(timer));
}

/** Starts the engine just long enough to read its name and options. Never throws. */
export function probeEngine(def, { timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  return new Promise((resolve) => {
    const info = {
      id: def.id, name: def.name, ok: false, error: null, engineName: null,
      hasElo: false, eloMin: null, eloMax: null, hasMultiPv: false, options: [],
    };
    let child;
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) info.error = error;
      else info.ok = true;
      stopProcess(child);
      resolve(info);
    };
    const timer = setTimeout(() => finish("tidak menjawab perintah uci"), timeoutMs);
    try {
      child = startProcess(def);
    } catch (err) {
      finish(err instanceof Error ? err.message : String(err));
      return;
    }
    child.on("error", (err) => finish(err.code === "ENOENT" ? "file tidak ditemukan" : err.message));
    child.on("exit", () => finish("proses berhenti sebelum menjawab uci"));
    child.stdin.on("error", () => {});
    child.stderr.on("data", () => {});
    child.stdout.on(
      "data",
      lineReader((line) => {
        const id = /^id name (.+)$/.exec(line);
        if (id) info.engineName = id[1].trim();
        const opt = /^option name (.+?) type (\w+)(.*)$/.exec(line);
        if (opt) {
          const name = opt[1];
          info.options.push(name);
          if (name === "UCI_Elo") {
            info.hasElo = true;
            info.eloMin = Number(/\bmin (-?\d+)/.exec(opt[3])?.[1] ?? NaN) || null;
            info.eloMax = Number(/\bmax (-?\d+)/.exec(opt[3])?.[1] ?? NaN) || null;
          }
          if (name === "MultiPV") info.hasMultiPv = true;
        }
        if (line === "uciok") finish(null);
      })
    );
    try {
      child.stdin.write("uci\n");
    } catch {
      /* the exit/error handlers report it */
    }
  });
}

/** What the page needs to know about the engines (no paths). */
export function publicInfo(infos) {
  return infos.map(({ id, name, ok, error, engineName, hasElo, eloMin, eloMax, hasMultiPv }) => ({
    id, name, ok, error, engineName, hasElo, eloMin, eloMax, hasMultiPv: !!hasMultiPv,
  }));
}

function hostAllowed(hostHeader) {
  const host = String(hostHeader ?? "").replace(/:\d+$/, "").toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

export function createBridge(config, { log = () => {} } = {}) {
  let server = null;
  let infos = [];
  const sockets = new Set();
  const children = new Set();

  function verifyClient(req) {
    if (!hostAllowed(req.headers.host)) return "host not allowed";
    const origin = req.headers.origin;
    if (!origin || !config.allowedOrigins.has(normalizeOrigin(origin))) return `origin not allowed: ${origin ?? "(none)"}`;
    return null;
  }

  function handleConnection(ws, req) {
    sockets.add(ws);
    ws.on("close", () => sockets.delete(ws));
    const url = new URL(req.url ?? "/", "http://localhost");

    if (url.searchParams.get("list") === "1") {
      ws.send(JSON.stringify({ type: "engines", engines: publicInfo(infos) }));
      ws.close(1000, "listed");
      return;
    }

    const def = config.engines.get(url.searchParams.get("engine") ?? "");
    if (!def) {
      ws.close(4404, "unknown engine");
      return;
    }
    if (children.size >= config.maxConnections) {
      ws.close(4429, "too many engines running");
      return;
    }

    let child;
    try {
      child = startProcess(def);
    } catch (err) {
      ws.close(4500, `could not start: ${err instanceof Error ? err.message : err}`.slice(0, 120));
      return;
    }
    children.add(child);
    log(`+ ${def.id} (${children.size} running)`);

    let optionsSent = false;
    child.on("error", (err) => {
      children.delete(child);
      if (ws.readyState === ws.OPEN) ws.close(4500, `engine error: ${err.code === "ENOENT" ? "file not found" : err.message}`.slice(0, 120));
    });
    child.on("exit", () => {
      children.delete(child);
      log(`- ${def.id} (${children.size} running)`);
      if (ws.readyState === ws.OPEN) ws.close(1011, "engine exited");
    });
    child.stdin.on("error", () => {});
    child.stderr.on("data", () => {});
    child.stdout.on(
      "data",
      lineReader((line) => {
        if (ws.readyState !== ws.OPEN) return;
        if (line === "uciok" && !optionsSent) {
          // The options from engines.json go in before the page's own commands (which follow uciok).
          optionsSent = true;
          for (const [name, value] of def.options) child.stdin.write(`setoption name ${name} value ${value}\n`);
        }
        ws.send(line);
      })
    );

    ws.on("message", (data, isBinary) => {
      if (isBinary) return;
      for (const piece of String(data).split(/\r?\n/)) {
        const checked = sanitizeCommand(piece);
        if (!checked.ok) {
          if (checked.reason !== "empty") log(`  blocked (${def.id}): ${checked.reason}`);
          continue;
        }
        try {
          child.stdin.write(`${checked.line}\n`);
        } catch {
          /* the exit handler closes the socket */
        }
      }
    });
    ws.on("close", () => stopProcess(child));
  }

  return {
    get infos() {
      return infos;
    },
    /** Probes every engine, then listens. Resolves with the port actually bound. */
    async start() {
      infos = await Promise.all([...config.engines.values()].map((def) => probeEngine(def)));
      const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_CHARS * 4 });
      server = http.createServer((_req, res) => {
        res.writeHead(426, { "Content-Type": "text/plain" });
        res.end("ChessLens engine bridge: WebSocket only.\n");
      });
      server.on("upgrade", (req, socket, head) => {
        const problem = verifyClient(req);
        if (problem) {
          log(`refused: ${problem}`);
          socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
          socket.destroy();
          return;
        }
        wss.handleUpgrade(req, socket, head, (ws) => handleConnection(ws, req));
      });
      await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(config.port, config.host, resolve);
      });
      return { port: server.address().port };
    },
    async stop() {
      for (const ws of sockets) ws.terminate();
      for (const child of children) {
        try {
          child.kill();
        } catch {
          /* gone */
        }
      }
      if (server) await new Promise((resolve) => server.close(() => resolve()));
      server = null;
    },
  };
}
