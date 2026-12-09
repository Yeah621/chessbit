/**
 * Re-checks one game's move labels against a much stronger reference — a
 * "does the app's verdict hold up?" tool for when a mark looks wrong.
 *
 *   npx tsx --tsconfig tsconfig.json scripts/audit-game.ts game.pgn
 *   npx tsx --tsconfig tsconfig.json scripts/audit-game.ts game.pgn --ref-depth 16
 *   npx tsx --tsconfig tsconfig.json scripts/audit-game.ts game.pgn --app-only
 *
 * It runs the app's own review pipeline (analyzeGame: quick depth 12, then
 * depth 18 for what came out critical) on the SAME Stockfish 19 "lite" build
 * the browser uses, then runs the same pipeline flat at --ref-depth (default
 * 20) on the full-size Stockfish 19 network that ships in the `stockfish`
 * package (about 100 MB, a few seconds per position — so a 40-move game
 * takes several minutes). Where the two disagree the line is flagged.
 *
 * Read the output as: the reference is a better opinion, not the truth. A move
 * both versions mark the same way is a solid verdict; one the reference does
 * NOT mark was probably a shallow-search artefact; one only the reference
 * marks was a subtle error the small network and the lower depth did not
 * see. Needs Node and the project's dependencies, no browser. Nothing here is
 * imported by the app.
 */
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { Chess } from "chess.js";

import { analyzeGame } from "@/lib/analysis/analyze-game";
import { parseInfoLine, toEngineLine, type StockfishClient } from "@/lib/engine/stockfish-client";
import type { EngineEvaluation, EngineLine, MoveListEntry } from "@/types/chess";

const BIN = path.join(process.cwd(), "node_modules", "stockfish", "bin");
const BUILDS = { lite: "stockfish-19-lite-single.js", full: "stockfish-19-single.js" } as const;

/** Drives a Stockfish build over UCI, with StockfishClient.analyzeOnce's bookkeeping. */
class UciEngine {
  private proc: ChildProcessWithoutNullStreams;
  private buffer = "";
  private lines: string[] = [];
  private waiting: Array<(line: string) => void> = [];
  private ready: Promise<void>;

  constructor(build: keyof typeof BUILDS) {
    this.proc = spawn(process.execPath, [path.join(BIN, BUILDS[build])], { stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stderr.on("data", () => {});
    this.proc.stdout.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString();
      for (let i = this.buffer.indexOf("\n"); i >= 0; i = this.buffer.indexOf("\n")) {
        const line = this.buffer.slice(0, i).trim();
        this.buffer = this.buffer.slice(i + 1);
        if (line) this.lines.push(line);
      }
      while (this.waiting.length > 0 && this.lines.length > 0) this.waiting.shift()?.(this.lines.shift() as string);
    });
    this.ready = (async () => {
      this.send("uci");
      await this.until((l) => l === "uciok");
      this.send("setoption name MultiPV value 2"); // the app's default
      this.send("isready");
      await this.until((l) => l === "readyok");
    })();
  }

  private send(command: string) {
    this.proc.stdin.write(`${command}\n`);
  }

  private next(): Promise<string> {
    return new Promise((resolve) => {
      const line = this.lines.shift();
      if (line !== undefined) resolve(line);
      else this.waiting.push(resolve);
    });
  }

  private async until(stop: (line: string) => boolean, onLine?: (line: string) => void): Promise<void> {
    for (;;) {
      const line = await this.next();
      onLine?.(line);
      if (stop(line)) return;
    }
  }

  async analyzeOnce(fen: string, depth: number): Promise<EngineEvaluation> {
    await this.ready;
    const turn = fen.split(/\s+/)[1] === "b" ? "b" : "w";
    const byPv = new Map<number, EngineLine>();
    let latest: EngineEvaluation = { fen, depth: 0, lines: [] };
    this.send(`position fen ${fen}`);
    this.send(`go depth ${depth}`);
    await this.until(
      (l) => l.startsWith("bestmove"),
      (l) => {
        const parsed = l.startsWith("info ") ? parseInfoLine(l) : null;
        if (!parsed) return;
        const line = toEngineLine(parsed, turn, depth);
        byPv.set(line.multipv, line);
        latest = { fen, depth: line.depth, lines: [...byPv.values()].sort((a, b) => a.multipv - b.multipv) };
      }
    );
    return latest;
  }

  quit() {
    this.send("quit");
    this.proc.kill();
  }
}

function moveListOf(pgn: string): MoveListEntry[] {
  const game = new Chess();
  game.loadPgn(pgn);
  return game.history({ verbose: true }).map((m, i) => ({
    moveNumber: Math.floor(i / 2) + 1,
    color: m.color,
    san: m.san,
    fen: m.after,
    from: m.from,
    to: m.to,
    ...(m.captured ? { captured: m.captured } : {}),
    ...(m.promotion ? { promotion: m.promotion } : {}),
  }));
}

/** How serious a label is, for comparing two verdicts. */
const SEVERITY: Record<string, number> = { inaccuracy: 1, mistake: 2, miss: 2, blunder: 3 };
const severity = (label: string) => SEVERITY[label] ?? 0;

async function main() {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("Usage: tsx scripts/audit-game.ts game.pgn [--ref-depth 20] [--app-only]");
    process.exit(1);
  }
  const refDepthAt = args.indexOf("--ref-depth");
  const refDepth = refDepthAt >= 0 ? Number(args[refDepthAt + 1]) : 20;
  const appOnly = args.includes("--app-only");

  const moveList = moveListOf(fs.readFileSync(file, "utf8"));
  const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  console.log(`${moveList.length} plies. App pipeline (lite engine, depth 12 -> 18 where critical)...`);

  const lite = new UciEngine("lite");
  const app = await analyzeGame({ gameId: "audit", startFen, moveList, client: lite as unknown as StockfishClient });
  lite.quit();

  let reference: typeof app | null = null;
  if (!appOnly) {
    console.log(`Reference (full network, flat depth ${refDepth}) - this is the slow part...`);
    const full = new UciEngine("full");
    reference = await analyzeGame({
      gameId: "audit-ref",
      startFen,
      moveList,
      client: full as unknown as StockfishClient,
      quickDepth: refDepth,
      deepDepth: refDepth,
    });
    full.quit();
  }

  const head = "ply  move      app verdict (win% lost)";
  console.log(`\n${head}${reference ? "      reference verdict (win% lost)" : ""}`);
  let same = 0;
  let overFlagged = 0;
  let underFlagged = 0;
  app.moves.forEach((m, i) => {
    const r = reference?.moves[i];
    const gap = r ? severity(m.classification) - severity(r.classification) : 0;
    const differs = r ? m.classification !== r.classification : false;
    if (r && !differs) same++;
    if (gap > 0) overFlagged++;
    if (gap < 0) underFlagged++;
    const interesting = severity(m.classification) > 0 || (r ? severity(r.classification) > 0 || differs : false);
    if (!interesting) return;
    const mark = gap > 0 ? "  <- app is harsher" : gap < 0 ? "  <- reference is harsher" : differs ? "  <- label differs" : "";
    const own = `${m.classification} (${m.winPercentLost.toFixed(1)})`;
    const theirs = r ? `${r.classification} (${r.winPercentLost.toFixed(1)})` : "";
    const label = `${m.moveNumber}${m.color === "w" ? "." : "..."} ${m.san}`;
    console.log(`${String(i + 1).padStart(3)}  ${label.padEnd(13)}${own.padEnd(28)}${theirs}${mark}`);
  });

  if (reference) {
    console.log(
      `\nSame label on ${same} of ${app.moves.length} moves. App harsher than the reference on ${overFlagged}, ` +
        `milder on ${underFlagged}. Accuracy app ${app.accuracy.white.toFixed(1)} / ${app.accuracy.black.toFixed(1)}, ` +
        `reference ${reference.accuracy.white.toFixed(1)} / ${reference.accuracy.black.toFixed(1)} (White / Black).`
    );
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
