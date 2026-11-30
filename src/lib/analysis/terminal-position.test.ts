/**
 * Regression tests for game-over positions (checkmate / stalemate).
 *
 * The bug: Stockfish answers a position with no legal moves with a bare
 * `info depth 0 score mate 0` (no PV) + `bestmove (none)`. The client used to
 * throw that line away, the classifier then read "no evaluation" as a 50%
 * position, and a mating move (win% 100 -> "50") was labelled a Blunder,
 * dragging the mating side's accuracy down.
 *
 * Runs on Node's built-in test runner with a scripted fake Stockfish worker —
 * no browser, no real engine. From the project root:
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { StockfishClient, parseInfoLine, toEngineLine } from "@/lib/engine/stockfish-client";
import { formatLineEval } from "@/lib/engine/format-eval";
import { analyzeGame } from "@/lib/analysis/analyze-game";
import { classifyMove } from "@/lib/analysis/classify-move";
import { lineWhiteWinPercent } from "@/lib/analysis/win-percent";
import type { EngineEvaluation, EngineLine, MoveListEntry } from "@/types/chess";

// ---------------------------------------------------------------------------
// A scripted stand-in for the Stockfish Web Worker. It answers `go` with the
// canned UCI output registered for the current FEN — reported from the SIDE
// TO MOVE's point of view, exactly as a real engine does.
// ---------------------------------------------------------------------------

interface Reply {
  info: string[];
  bestmove: string;
}

let script: Record<string, Reply> = {};
/** Called for every `go`, before the reply is queued (1-based count). */
let onGo: ((fen: string, goCount: number) => void) | null = null;
let goCount = 0;

class FakeStockfishWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  private fen = "";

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
      const depth = command.slice("go depth ".length);
      const reply = script[this.fen];
      if (!reply) throw new Error(`fake engine has no script for FEN: ${this.fen}`);
      goCount += 1;
      onGo?.(this.fen, goCount);
      for (const line of reply.info) this.emit(line.replace("{d}", depth));
      this.emit(reply.bestmove);
    }
  }

  terminate() {}
}

const globals = globalThis as unknown as Record<string, unknown>;
globals.window = globalThis;
globals.Worker = FakeStockfishWorker;
globals.fetch = async () => ({ ok: true, json: async () => ({ worker: "stockfish.js", wasm: null }) });

function useScript(next: Record<string, Reply>, hook: typeof onGo = null) {
  script = next;
  onGo = hook;
  goCount = 0;
}

function entry(partial: Pick<MoveListEntry, "color" | "san" | "fen" | "from" | "to">): MoveListEntry {
  return { moveNumber: 63, ...partial };
}

function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error("expected at least one item");
  return item;
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

// White mates: 63. Rc7-a7#  (the position from the bug report)
const W_BEFORE = "8/2R5/8/k1K2p2/5P2/8/8/8 w - - 0 63";
const W_AFTER = "8/R7/8/k1K2p2/5P2/8/8/8 b - - 0 63";

// The mirror image with colors swapped: Black mates with ...Rc2-a2#
const B_BEFORE = "8/8/8/5p2/K1k2P2/8/2r5/8 b - - 0 63";
const B_AFTER = "8/8/8/5p2/K1k2P2/8/r7/8 w - - 0 63";

// White stalemates a won game: Qf1-f7 (Black: Kh8, no legal moves, not in check)
const S_BEFORE = "7k/8/6K1/8/8/8/8/5Q2 w - - 0 1";
const S_AFTER = "7k/5Q2/6K1/8/8/8/8/8 b - - 1 1";

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

test("parseInfoLine keeps the engine's 'no legal moves' report instead of dropping it", () => {
  const mated = parseInfoLine("info depth 0 score mate 0");
  assert.ok(mated, "a checkmate report must not be discarded");
  assert.equal(mated.mate, 0);
  assert.deepEqual(mated.pv, []);

  const stalemate = parseInfoLine("info depth 0 score cp 0");
  assert.ok(stalemate, "a stalemate report must not be discarded");
  assert.equal(stalemate.cp, 0);
});

test("parseInfoLine still ignores the noise it always ignored, and still parses real lines", () => {
  assert.equal(parseInfoLine("info string NNUE evaluation using nn-abc.nnue enabled"), null);
  assert.equal(parseInfoLine("info depth 8 currmove e2e4 currmovenumber 1"), null);
  // Only depth 0 counts as a game-over report; a PV-less scored line deeper in isn't one.
  assert.equal(parseInfoLine("info depth 5 score cp 0"), null);
  assert.equal(parseInfoLine("bestmove (none)"), null);

  const line = parseInfoLine(
    "info depth 18 seldepth 27 multipv 2 score cp -34 nodes 123456 nps 1000000 hashfull 12 tbhits 0 time 123 pv e2e4 e7e5 g1f3"
  );
  assert.ok(line);
  assert.equal(line.depth, 18);
  assert.equal(line.multipv, 2);
  assert.equal(line.cp, -34);
  assert.deepEqual(line.pv, ["e2e4", "e7e5", "g1f3"]);
});

// ---------------------------------------------------------------------------
// Perspective / winner (the sign trap: `mate 0` is 0 whichever way it's flipped)
// ---------------------------------------------------------------------------

test("a checkmate report names the winner from the side to move, for both colors", () => {
  const report = parseInfoLine("info depth 0 score mate 0");
  assert.ok(report);

  // White to move and mated -> Black won.
  const whiteMated = toEngineLine(report, "w", 12);
  assert.deepEqual(whiteMated.terminal, { kind: "checkmate", winner: "b" });
  assert.equal(lineWhiteWinPercent(whiteMated), 0);
  assert.equal(formatLineEval(whiteMated), "0-1");

  // Black to move and mated -> White won.
  const blackMated = toEngineLine(report, "b", 12);
  assert.deepEqual(blackMated.terminal, { kind: "checkmate", winner: "w" });
  assert.equal(lineWhiteWinPercent(blackMated), 100);
  assert.equal(formatLineEval(blackMated), "1-0");
});

test("a stalemate report is a draw; the reported depth is the requested one, not 0", () => {
  const report = parseInfoLine("info depth 0 score cp 0");
  assert.ok(report);
  const line = toEngineLine(report, "b", 18);
  assert.deepEqual(line.terminal, { kind: "stalemate" });
  assert.equal(lineWhiteWinPercent(line), 50);
  assert.equal(formatLineEval(line), "½-½");
  assert.equal(line.depth, 18);
});

test("ordinary scores are still flipped to White's perspective (and never become -0)", () => {
  const cp = parseInfoLine("info depth 12 multipv 1 score cp 120 pv e7e5");
  const mate = parseInfoLine("info depth 12 multipv 1 score mate 3 pv e7e5");
  const zero = parseInfoLine("info depth 12 multipv 1 score cp 0 pv e7e5");
  assert.ok(cp && mate && zero);

  assert.equal(toEngineLine(cp, "w", 12).cp, 120);
  assert.equal(toEngineLine(cp, "b", 12).cp, -120);
  assert.equal(toEngineLine(mate, "w", 12).mate, 3);
  assert.equal(toEngineLine(mate, "b", 12).mate, -3);
  assert.ok(Object.is(toEngineLine(zero, "b", 12).cp, 0), "0 cp must stay +0 after the flip");
});

// ---------------------------------------------------------------------------
// End to end: fake engine -> StockfishClient -> analyzeGame -> classification
// ---------------------------------------------------------------------------

test("the mating move is not a Blunder — White mates (the reported bug)", async () => {
  useScript({
    [W_BEFORE]: {
      info: [
        "info depth {d} seldepth 2 multipv 1 score mate 1 nodes 120 time 1 pv c7a7",
        "info depth {d} seldepth 9 multipv 2 score cp 640 nodes 120 time 1 pv c7c6 a5a4",
      ],
      bestmove: "bestmove c7a7",
    },
    // Checkmated: nothing to search.
    [W_AFTER]: { info: ["info depth 0 score mate 0"], bestmove: "bestmove (none)" },
  });

  const result = await analyzeGame({
    gameId: "white-mates",
    startFen: W_BEFORE,
    moveList: [entry({ color: "w", san: "Ra7#", fen: W_AFTER, from: "c7", to: "a7" })],
    client: new StockfishClient(),
  });

  const move = first(result.moves);
  assert.notEqual(move.classification, "blunder");
  assert.equal(move.classification, "best");
  assert.equal(move.winPercentLost, 0);
  assert.ok(move.winPercentAfter > 99.9, `winPercentAfter was ${move.winPercentAfter}`);
  assert.equal(move.moveAccuracy, 100);
  assert.deepEqual(first(move.evalAfter.lines).terminal, { kind: "checkmate", winner: "w" });
  assert.ok(result.accuracy.white > 99.9, `white accuracy was ${result.accuracy.white}`);
});

test("the mating move is not a Blunder — Black mates (mirror case; catches sign bugs)", async () => {
  useScript({
    // Black to move: UCI reports mate 1 from Black's side; the client flips it to White's view (-1).
    [B_BEFORE]: {
      info: [
        "info depth {d} seldepth 2 multipv 1 score mate 1 nodes 120 time 1 pv c2a2",
        "info depth {d} seldepth 9 multipv 2 score cp 640 nodes 120 time 1 pv c2c3 a4a5",
      ],
      bestmove: "bestmove c2a2",
    },
    [B_AFTER]: { info: ["info depth 0 score mate 0"], bestmove: "bestmove (none)" },
  });

  const result = await analyzeGame({
    gameId: "black-mates",
    startFen: B_BEFORE,
    moveList: [entry({ color: "b", san: "Ra2#", fen: B_AFTER, from: "c2", to: "a2" })],
    client: new StockfishClient(),
  });

  const move = first(result.moves);
  assert.equal(move.classification, "best");
  assert.equal(move.winPercentLost, 0);
  assert.ok(move.winPercentAfter > 99.9, `winPercentAfter (Black's view) was ${move.winPercentAfter}`);
  assert.deepEqual(first(move.evalAfter.lines).terminal, { kind: "checkmate", winner: "b" });
});

test("stalemating a won game IS a Blunder — a draw is a real result, not 'no data'", async () => {
  useScript({
    [S_BEFORE]: {
      info: [
        "info depth {d} seldepth 9 multipv 1 score cp 1500 nodes 900 time 2 pv f1a6",
        "info depth {d} seldepth 9 multipv 2 score cp 1400 nodes 900 time 2 pv f1b5",
      ],
      bestmove: "bestmove f1a6",
    },
    [S_AFTER]: { info: ["info depth 0 score cp 0"], bestmove: "bestmove (none)" },
  });

  const result = await analyzeGame({
    gameId: "stalemate",
    startFen: S_BEFORE,
    moveList: [entry({ color: "w", san: "Qf7", fen: S_AFTER, from: "f1", to: "f7" })],
    client: new StockfishClient(),
  });

  const move = first(result.moves);
  assert.equal(move.classification, "blunder");
  assert.equal(move.winPercentAfter, 50);
  assert.deepEqual(first(move.evalAfter.lines).terminal, { kind: "stalemate" });
});

test("pressing Stop never scores a move against a half-finished search", async () => {
  const E4_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
  const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  let cancelled = false;

  useScript(
    {
      [START]: {
        info: ["info depth {d} multipv 1 score cp 30 pv e2e4", "info depth {d} multipv 2 score cp 25 pv d2d4"],
        bestmove: "bestmove e2e4",
      },
      // The search for the SECOND position gets cut short: no lines at all.
      [E4_FEN]: { info: [], bestmove: "bestmove e7e5" },
    },
    (_fen, count) => {
      // Stop is pressed while the second position is being searched.
      if (count === 2) cancelled = true;
    }
  );

  const result = await analyzeGame({
    gameId: "stop",
    startFen: START,
    moveList: [entry({ color: "w", san: "e4", fen: E4_FEN, from: "e2", to: "e4" })],
    client: new StockfishClient(),
    isCancelled: () => cancelled,
  });

  assert.equal(result.moves.length, 0, "the interrupted position must not produce a scored move");
});

// ---------------------------------------------------------------------------
// The classifier itself: unknown must never punish a move
// ---------------------------------------------------------------------------

test("with no 'after' evaluation at all, a move is not punished (no more 'unknown = 50%')", () => {
  const before: EngineLine = { multipv: 1, depth: 12, cp: null, mate: 1, pv: ["c7a7"], bestMoveUci: "c7a7" };
  const evalBefore: EngineEvaluation = { fen: W_BEFORE, depth: 12, lines: [before] };
  const evalAfter: EngineEvaluation = { fen: W_AFTER, depth: 0, lines: [] };

  const result = classifyMove({
    moverColor: "w",
    fenBefore: W_BEFORE,
    fenAfter: W_AFTER,
    playedUci: "c7a7",
    evalBefore,
    evalAfter,
    plyIndex: 0,
    previousMoveWinPercentLost: null,
  });

  assert.equal(result.winPercentLost, 0);
  assert.notEqual(result.classification, "blunder");
});
