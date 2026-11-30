/**
 * TEST SUPPORT — nothing in the app imports this file.
 *
 * A scripted stand-in for the Stockfish Web Worker, so everything that drives
 * StockfishClient (the full-game scan, Deep Search, the analysis store) can be
 * run in Node without a browser or an engine:
 *
 *   installFakeStockfish();                       // once, before the first StockfishClient
 *   fakeEngine.reset({ [fen]: reply, ... });      // what the "engine" answers, per position
 *
 * An answer can depend on the depth it is asked for (a function of the depth),
 * so a move can look fine shallow and turn out to be a blunder deep. A search
 * can also be "held": left unanswered until a `stop` arrives, which is how a
 * long deep search is simulated (and then stopped).
 *
 * Scores in `info` lines are from the side to move's point of view, exactly as
 * real UCI output is; `{d}` is replaced by the depth that was asked for.
 */

export interface FakeReply {
  info: string[];
  bestmove: string;
}
export type FakeScripted = FakeReply | ((depth: number) => FakeReply);
export type FakeScript = Record<string, FakeScripted>;
export interface FakeGo {
  fen: string;
  depth: number;
}

export const fakeEngine = {
  script: {} as FakeScript,
  /** Return true to leave a `go` unanswered until `stop` arrives (a "long" search). */
  hold: ((_fen: string, _depth: number): boolean => false) as (fen: string, depth: number) => boolean,
  /** Every `go` the engine received, in order. Cleared in place, so a test may keep a reference to it. */
  goLog: [] as FakeGo[],

  reset(script: FakeScript, hold: (fen: string, depth: number) => boolean = () => false) {
    this.script = script;
    this.hold = hold;
    this.goLog.length = 0;
  },
};

class FakeStockfishWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  private fen = "";
  private held = false;

  constructor(_url: string) {
    void _url;
  }

  private emit(line: string) {
    setTimeout(() => this.onmessage?.({ data: line }), 0);
  }

  postMessage(command: string) {
    if (command === "uci") this.emit("uciok");
    else if (command === "isready") this.emit("readyok");
    else if (command.startsWith("position fen ")) this.fen = command.slice("position fen ".length);
    else if (command.startsWith("go depth ")) {
      const depth = Number(command.slice("go depth ".length));
      fakeEngine.goLog.push({ fen: this.fen, depth });
      if (fakeEngine.hold(this.fen, depth)) {
        this.held = true;
        return;
      }
      const entry = fakeEngine.script[this.fen];
      if (!entry) throw new Error(`fake engine has no script for FEN: ${this.fen}`);
      const reply = typeof entry === "function" ? entry(depth) : entry;
      for (const line of reply.info) this.emit(line.replace("{d}", String(depth)));
      this.emit(reply.bestmove);
    } else if (command === "stop" && this.held) {
      this.held = false;
      // A cut-short search still reports what it had reached.
      this.emit("info depth 3 multipv 1 score cp 0 pv e2e4");
      this.emit("bestmove e2e4");
    }
  }

  terminate() {}
}

/** Points the globals StockfishClient uses (Worker, fetch, window) at the fake. */
export function installFakeStockfish(): void {
  const globals = globalThis as unknown as Record<string, unknown>;
  globals.window = globalThis;
  globals.Worker = FakeStockfishWorker;
  globals.fetch = async () => ({ ok: true, json: async () => ({ worker: "stockfish.js", wasm: null }) });
}
