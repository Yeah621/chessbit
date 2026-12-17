"use client";

import type { EngineEvaluation, EngineLine, EngineStatus } from "@/types/chess";
import { loadFailedPlan, resolveBuild, type EngineEnv, type EngineManifest, type EnginePlan } from "./engine-build";
import { BridgeTransport, bridgeEngineUrl } from "./bridge-transport";
import { useEngineSettings, type EnginePurpose } from "./engine-settings-store";
import type { EngineTransport } from "./engine-transport";

export type EvaluationListener = (evaluation: EngineEvaluation) => void;
export type StatusListener = (status: EngineStatus) => void;

/** How long a local engine may take to answer the UCI handshake (a big network can take a few seconds to load). */
const LOCAL_HANDSHAKE_TIMEOUT_MS = 15000;

export const DEFAULT_DEPTH = 18;
export const DEFAULT_MULTIPV = 2;
/** The most lines the live engine can be asked for. */
export const MAX_MULTIPV = 5;

/** How hard the engine plays when it is an opponent: a rating to imitate (UCI_Elo, 1320–3190), or null for full strength. */
export type PlayStrength = { elo: number } | null;

/** What this page can run: the multi-threaded builds need cross-origin isolation (SharedArrayBuffer). */
function browserEnv(): EngineEnv {
  const isolated =
    typeof crossOriginIsolated !== "undefined" && crossOriginIsolated && typeof SharedArrayBuffer !== "undefined";
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 2 : 2;
  return { isolated, cores };
}

/** The saved Lite/Penuh + Single/Multi choice. Hydrates the store first: an engine can boot before the workspace does. */
async function readEnginePrefs() {
  try {
    await useEngineSettings.persist.rehydrate();
  } catch {
    // No storage (private window, tests): the defaults stand.
  }
  const { strength, threading, bridgeUrl, analysisEngine, playEngine } = useEngineSettings.getState();
  return { strength, threading, bridgeUrl, analysisEngine, playEngine };
}

function sideToMoveFromFen(fen: string): "w" | "b" {
  return fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
}

export interface ParsedInfoLine {
  depth: number;
  multipv: number;
  cp: number | null;
  mate: number | null;
  pv: string[];
}

/** Parses one `info ...` line from Stockfish's UCI output. Returns null for
 *  info lines that don't carry a usable score (e.g. `info string ...`,
 *  `info ... currmove ...`). */
export function parseInfoLine(line: string): ParsedInfoLine | null {
  if (!line.startsWith("info ")) return null;
  const tokens = line.trim().split(/\s+/);

  let depth: number | undefined;
  let multipv = 1;
  let cp: number | null = null;
  let mate: number | null = null;
  let pv: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok === "depth") {
      depth = Number(tokens[i + 1]);
      i++;
    } else if (tok === "multipv") {
      multipv = Number(tokens[i + 1]);
      i++;
    } else if (tok === "score") {
      const kind = tokens[i + 1];
      const value = Number(tokens[i + 2]);
      if (kind === "cp") {
        cp = value;
        mate = null;
      } else if (kind === "mate") {
        mate = value;
        cp = null;
      }
      i += 2;
    } else if (tok === "pv") {
      pv = tokens.slice(i + 1);
      break; // "pv" is always the last field on the line
    }
  }

  if (depth === undefined) return null;

  if (pv.length === 0) {
    // A position with no legal moves is answered by Stockfish with a bare
    // `info depth 0 score mate 0` (checkmate) or `info depth 0 score cp 0`
    // (stalemate) — no `multipv`, no `pv` — followed by `bestmove (none)`
    // (search.cpp, start_searching: the "root has no moves" branch). That is
    // a real, final answer, not noise, so it must NOT be discarded along
    // with the other PV-less lines (`info string ...`, `currmove ...`, which
    // never carry a score). Dropping it is what made a mating move look like
    // it left the engine with "no evaluation" at all.
    const noLegalMoves = depth === 0 && (mate === 0 || cp === 0);
    return noLegalMoves ? { depth, multipv, cp, mate, pv } : null;
  }

  return { depth, multipv, cp, mate, pv };
}

/** Flips a side-to-move-relative score to White's perspective without
 *  producing `-0` (0 * -1 === -0 in JS). */
function toWhitePerspective(value: number | null, sign: 1 | -1): number | null {
  if (value === null) return null;
  return value === 0 ? 0 : value * sign;
}

/**
 * Turns one parsed UCI `info` line into an EngineLine, normalized to
 * White's perspective.
 *
 * The one case that CANNOT be normalized by multiplying by the sign is a
 * game-over report: `mate 0` is 0 whichever way it is flipped, so "who won"
 * would be lost. UCI scores are relative to the side to move, and the side
 * to move in a checkmated position is by definition the one that has been
 * mated — so the winner is simply the other color. (An unsigned `mate 0` is
 * a known trap in other projects too: lila issue #21104 describes the
 * server's `forceAsCp` scoring a mated side as winning.)
 */
export function toEngineLine(
  parsed: ParsedInfoLine,
  sideToMove: "w" | "b",
  requestedDepth: number
): EngineLine {
  if (parsed.pv.length === 0) {
    // Only game-over reports reach here (see parseInfoLine). Its `depth` is
    // 0 because nothing was searched; report the depth that was *asked for*
    // instead, since the result is exact at any depth — otherwise every
    // "is this position already at the target depth?" check (deepenMoves,
    // the "Deepen analysis" button) would consider it forever shallow.
    if (parsed.mate === 0) {
      return {
        multipv: 1,
        depth: requestedDepth,
        cp: null,
        mate: 0,
        pv: [],
        bestMoveUci: null,
        terminal: { kind: "checkmate", winner: sideToMove === "w" ? "b" : "w" },
      };
    }
    return {
      multipv: 1,
      depth: requestedDepth,
      cp: 0,
      mate: null,
      pv: [],
      bestMoveUci: null,
      terminal: { kind: "stalemate" },
    };
  }

  const sign = sideToMove === "b" ? -1 : 1;
  return {
    multipv: parsed.multipv,
    depth: parsed.depth,
    cp: toWhitePerspective(parsed.cp, sign),
    mate: toWhitePerspective(parsed.mate, sign),
    pv: parsed.pv,
    bestMoveUci: parsed.pv[0] ?? null,
  };
}

/**
 * Thin wrapper around the Stockfish Web Worker (public/engine/stockfish.js,
 * staged there by scripts/copy-stockfish.mjs). Handles the UCI handshake,
 * sends position/go commands, and parses `info`/`bestmove` output into
 * EngineEvaluation updates — normalized to White's-perspective centipawns
 * regardless of whose move it is in the analyzed position, since that's
 * the convention every consumer (eval bar, eval number) wants.
 *
 * Two ways to drive it: `analyze()` is fire-and-forget for a live "what do
 * you think of this position" panel (subscribe via onEvaluation). `analyzeOnce()`
 * returns a Promise that resolves on that position's `bestmove`, meant to be
 * awaited one call at a time — e.g. `for (const fen of positions) { const
 * evaluation = await client.analyzeOnce(fen); ... }` for a progressive
 * full-game scan (see analyze-game.ts) — which avoids the older
 * single-request assumption by construction rather than by a
 * message-ordering argument.
 */
export class StockfishClient {
  private worker: EngineTransport | null = null;
  /** "wasm" (the browser's Stockfish) or "local:<id>" (an engine on the bridge): which engine is really answering. */
  private engineKey = "wasm";
  private status: EngineStatus = "idle";
  private readonly statusListeners = new Set<StatusListener>();
  private readonly evaluationListeners = new Set<EvaluationListener>();
  private currentFen = "";
  private currentTurn: "w" | "b" = "w";
  private currentDepth = DEFAULT_DEPTH;
  private readonly linesByMultipv = new Map<number, EngineLine>();
  private lastEvaluation: EngineEvaluation | null = null;
  private readonly onceResolvers: Array<{ resolve: (evaluation: EngineEvaluation) => void; reject: (reason: Error) => void }> = [];
  /** One entry per `chooseMove` search still running, oldest first; each gets that search's bestmove (null = none). */
  private readonly moveResolvers: Array<(uci: string | null) => void> = [];
  private strength: PlayStrength = null;
  /** The strength the engine process currently has set ("" = not yet sent). */
  private appliedStrength = "";
  private multiPv = DEFAULT_MULTIPV;
  /** The MultiPV value the engine process currently has set (0 = not yet sent). */
  private appliedMultiPv = 0;
  private initialized = false;
  /** Search threads for the running build (sent as the UCI `Threads` option); 1 for single-threaded builds. */
  private threads = 1;
  private readyPromise: Promise<void> | null = null;

  constructor(private readonly purpose: EnginePurpose = "analysis") {}

  /** The engine this client is really running on — "wasm" or "local:<id>" — once init() has finished. */
  getEngineKey(): string {
    return this.engineKey;
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  onEvaluation(listener: EvaluationListener): () => void {
    this.evaluationListeners.add(listener);
    return () => this.evaluationListeners.delete(listener);
  }

  getStatus(): EngineStatus {
    return this.status;
  }

  private setStatus(status: EngineStatus) {
    if (this.status === status) return;
    this.status = status;
    for (const listener of this.statusListeners) listener(status);
  }

  private send(command: string) {
    this.worker?.postMessage(command);
  }

  /** Boots the engine and completes the UCI handshake. Safe to call repeatedly. */
  init(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    if (typeof window === "undefined") return Promise.resolve();

    this.readyPromise = new Promise<void>((resolve, reject) => {
      this.setStatus("loading");
      void this.start(resolve, reject);
    });

    return this.readyPromise;
  }

  private async start(resolve: () => void, reject: (reason: Error) => void) {
    try {
      const prefs = await readEnginePrefs();

      // A local engine (an .exe on the bridge) when one is chosen for this purpose and reachable;
      // otherwise — or if it fails — the browser's Stockfish, so a missing bridge never leaves no engine.
      const localId = this.purpose === "play" ? prefs.playEngine : prefs.analysisEngine;
      if (localId && (await this.bootLocal(prefs.bridgeUrl, localId, resolve))) return;
      this.engineKey = "wasm";
      useEngineSettings.getState().setLocalActive(this.purpose, null);

      const res = await fetch("/engine/manifest.json");
      if (!res.ok) throw new Error("public/engine/manifest.json not found");
      const manifest = (await res.json()) as EngineManifest;
      const plan = resolveBuild(manifest, prefs, browserEnv());
      if (!plan) {
        throw new Error(
          "No Stockfish build staged in public/engine. Run `npm install` " +
            "with network access so scripts/copy-stockfish.mjs can copy it " +
            "from node_modules/stockfish."
        );
      }
      this.boot(manifest, plan, resolve, reject);
    } catch (err: unknown) {
      this.setStatus("error");
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  }

  /**
   * Connects to engine `id` on the local bridge and finishes the UCI handshake.
   * Resolves true when it is ready (and the client's init is resolved), false
   * when it could not be reached or did not answer — the caller then falls back.
   */
  private async bootLocal(bridgeUrl: string, id: string, resolveInit: () => void): Promise<boolean> {
    let transport: BridgeTransport;
    try {
      transport = await BridgeTransport.connect(bridgeEngineUrl(bridgeUrl, id));
    } catch {
      return false;
    }
    this.worker = transport;
    this.threads = 1; // threads and hash come from the bridge's engines.json
    this.engineKey = `local:${id}`;

    const ready = await new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), LOCAL_HANDSHAKE_TIMEOUT_MS);
      transport.onmessage = (event) => {
        if (typeof event.data !== "string") return;
        this.handleEngineLine(event.data, () => {
          clearTimeout(timer);
          // Recorded before init resolves, so whoever awaits init() already sees which engine runs.
          useEngineSettings.getState().setLocalActive(this.purpose, id);
          resolveInit();
          done(true);
        });
      };
      transport.onclose = () => {
        clearTimeout(timer);
        if (this.initialized) this.onLocalLost(transport);
        else done(false);
      };
      transport.onerror = () => undefined;
      transport.postMessage("uci");
    });

    if (!ready) {
      transport.terminate();
      this.worker = null;
      this.appliedMultiPv = 0;
      this.appliedStrength = "";
      return false;
    }
    return true;
  }

  /** The bridge or the engine went away mid-session: fail what is waiting, and boot afresh (falling back if need be) on next use. */
  private onLocalLost(lost: BridgeTransport) {
    if (this.worker !== lost) return;
    this.worker = null;
    this.readyPromise = null;
    this.initialized = false;
    this.appliedMultiPv = 0;
    this.appliedStrength = "";
    useEngineSettings.getState().setLocalActive(this.purpose, null);
    this.failPending(new Error("Koneksi ke engine lokal terputus."));
    this.setStatus("error");
  }

  private failPending(error: Error) {
    for (const resolve of this.moveResolvers.splice(0)) resolve(null);
    for (const waiting of this.onceResolvers.splice(0)) waiting.reject(error);
  }

  /**
   * Starts the worker for `plan`. A multi-threaded or full build that fails to
   * load (before the handshake finishes) is replaced once by the Lite single
   * build, so a choice the browser cannot honor never leaves the app without
   * an engine.
   */
  private boot(
    manifest: EngineManifest,
    plan: EnginePlan,
    resolve: () => void,
    reject: (reason: Error) => void
  ) {
    this.threads = plan.threads;
    useEngineSettings.getState().setActive({
      key: plan.key,
      requested: plan.requested,
      threads: plan.threads,
      fallback: plan.fallback,
    });

    const worker = new Worker(`/engine/${plan.worker}`);
    this.worker = worker as unknown as EngineTransport;
    this.engineKey = "wasm";

    worker.onerror = (event: ErrorEvent) => {
      const next = this.initialized ? null : loadFailedPlan(manifest, plan);
      if (next) {
        worker.terminate();
        this.boot(manifest, next, resolve, reject);
        return;
      }
      this.setStatus("error");
      reject(new Error(event.message || "The Stockfish worker failed to load."));
    };

    worker.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "string") return;
      this.handleEngineLine(event.data, resolve);
    };

    worker.postMessage("uci");
  }

  private handleEngineLine(line: string, resolveInit: () => void) {
    if (line === "uciok") {
      if (this.threads > 1) this.send(`setoption name Threads value ${this.threads}`);
      this.send(`setoption name MultiPV value ${this.multiPv}`);
      this.appliedMultiPv = this.multiPv;
      this.send("isready");
      return;
    }

    if (line === "readyok") {
      if (!this.initialized) {
        this.initialized = true;
        this.setStatus("ready");
        resolveInit();
      } else if (this.status !== "analyzing") {
        this.setStatus("ready");
      }
      return;
    }

    if (line.startsWith("info ")) {
      const parsed = parseInfoLine(line);
      if (!parsed) return;
      // Self-heals a status flip caused by the previous search's trailing
      // "bestmove" arriving just after a new one was already started.
      this.setStatus("analyzing");

      const engineLine = toEngineLine(parsed, this.currentTurn, this.currentDepth);
      this.linesByMultipv.set(engineLine.multipv, engineLine);
      this.emitEvaluation(engineLine.depth);
      return;
    }

    if (line.startsWith("bestmove")) {
      if (this.status === "analyzing") this.setStatus("ready");
      const moveResolve = this.moveResolvers.shift();
      if (moveResolve) {
        const token = line.split(/\s+/)[1];
        moveResolve(token && token !== "(none)" && token !== "0000" ? token : null);
        return;
      }
      const waiting = this.onceResolvers.shift();
      if (waiting) {
        waiting.resolve(this.lastEvaluation ?? { fen: this.currentFen, depth: 0, lines: [] });
      }
    }
  }

  private emitEvaluation(depth: number) {
    const lines = Array.from(this.linesByMultipv.values()).sort(
      (a, b) => a.multipv - b.multipv
    );
    const evaluation: EngineEvaluation = { fen: this.currentFen, depth, lines };
    this.lastEvaluation = evaluation;
    for (const listener of this.evaluationListeners) listener(evaluation);
  }

  /** Starts analyzing a position to a fixed depth, cancelling any search in progress. */
  async analyze(fen: string, depth: number = DEFAULT_DEPTH): Promise<void> {
    await this.init();
    if (this.status === "analyzing") this.send("stop");
    this.applyMultiPv();

    this.currentFen = fen;
    this.currentTurn = sideToMoveFromFen(fen);
    this.currentDepth = depth;
    this.linesByMultipv.clear();
    this.lastEvaluation = null;
    this.setStatus("analyzing");
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
  }

  /**
   * Analyzes one position to a fixed depth and resolves once the engine
   * reports `bestmove` for it, with the final accumulated multi-PV
   * evaluation. Meant to be awaited one call at a time — e.g. a progressive
   * full-game scan looping `await analyzeOnce(fen)` for each ply in order —
   * per the class-level scope note above. Calling `stop()` while a call is
   * pending resolves it early with whatever depth was reached, which is how
   * a full-game scan can be cancelled promptly rather than waiting out a
   * slow position.
   */
  async analyzeOnce(fen: string, depth: number = DEFAULT_DEPTH): Promise<EngineEvaluation> {
    await this.init();
    if (this.status === "analyzing") this.send("stop");
    this.applyMultiPv();

    this.currentFen = fen;
    this.currentTurn = sideToMoveFromFen(fen);
    this.currentDepth = depth;
    this.linesByMultipv.clear();
    this.lastEvaluation = null;
    this.setStatus("analyzing");

    return new Promise<EngineEvaluation>((resolve, reject) => {
      this.onceResolvers.push({ resolve, reject });
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth}`);
    });
  }

  /**
   * How strongly the engine plays its NEXT move: a rating to imitate, or null
   * for full strength. Sent to the engine just before that search starts.
   */
  setStrength(strength: PlayStrength) {
    this.strength = strength;
  }

  private applyStrength() {
    const key = this.strength ? `elo:${Math.round(this.strength.elo)}` : "full";
    if (key === this.appliedStrength) return;
    if (this.strength) {
      this.send("setoption name UCI_LimitStrength value true");
      this.send(`setoption name UCI_Elo value ${Math.round(this.strength.elo)}`);
    } else {
      this.send("setoption name UCI_LimitStrength value false");
      this.send("setoption name Skill Level value 20");
    }
    this.appliedStrength = key;
  }

  /** Tells the engine a new game starts (clears what it remembers of the last one). */
  async newGame(): Promise<void> {
    await this.init();
    this.send("ucinewgame");
  }

  /**
   * Plays one move as an opponent: searches `fen` for about `movetimeMs` at the
   * strength set with `setStrength` and resolves with the move in UCI form
   * ("e2e4", "e7e8q"), or null when there is no legal move. `stop()` ends the
   * search early and resolves with whatever move it had reached.
   */
  async chooseMove(fen: string, movetimeMs: number): Promise<string | null> {
    await this.init();
    if (this.status === "analyzing") this.send("stop");
    this.applyMultiPv();
    this.applyStrength();

    this.currentFen = fen;
    this.currentTurn = sideToMoveFromFen(fen);
    this.currentDepth = DEFAULT_DEPTH;
    this.linesByMultipv.clear();
    this.lastEvaluation = null;
    this.setStatus("analyzing");

    return new Promise<string | null>((resolve) => {
      this.moveResolvers.push(resolve);
      this.send(`position fen ${fen}`);
      this.send(`go movetime ${Math.max(10, Math.round(movetimeMs))}`);
    });
  }

  /**
   * How many lines (MultiPV) the NEXT search reports, 1..MAX_MULTIPV. It is
   * sent to the engine just before that search starts, never during one.
   */
  setMultiPv(lines: number) {
    this.multiPv = Math.max(1, Math.min(MAX_MULTIPV, Math.round(lines)));
  }

  private applyMultiPv() {
    if (this.appliedMultiPv === this.multiPv) return;
    this.send(`setoption name MultiPV value ${this.multiPv}`);
    this.appliedMultiPv = this.multiPv;
  }

  stop() {
    if (this.status === "analyzing") this.send("stop");
  }

  terminate() {
    for (const resolve of this.moveResolvers.splice(0)) resolve(null);
    this.appliedStrength = "";
    this.worker?.terminate();
    this.worker = null;
    this.readyPromise = null;
    this.initialized = false;
    this.setStatus("idle");
  }
}
