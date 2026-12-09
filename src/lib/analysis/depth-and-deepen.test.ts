/**
 * Tests for the search-depth plumbing: which plies the deepen pass picks,
 * which depth actually reaches the engine (`go depth N`), the progress it
 * reports, and when the "Deepen analysis" button may show.
 *
 * Uses a scripted fake Stockfish worker (no browser, no real engine) that
 * also records every `go depth N` it receives.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { StockfishClient } from "@/lib/engine/stockfish-client";
import {
  DEEP_DEPTH,
  MAX_DEPTH,
  QUICK_DEPTH,
  THOROUGH_DEPTH_BUMP,
  analyzeGame,
  deepenMoves,
  selectDeepenTargets,
} from "@/lib/analysis/analyze-game";
import { SUMMARY_ORDER, countClassifications } from "@/lib/analysis/summary";
import { INITIAL_WHITE_WIN_PERCENT, gameAccuracy } from "@/lib/analysis/win-percent";
import type { AnalyzedMove, MoveClassification, MoveListEntry } from "@/types/chess";

// ---------------------------------------------------------------------------
// Fake Stockfish worker that logs the depth of every `go`
// ---------------------------------------------------------------------------

interface Reply {
  info: string[];
  bestmove: string;
}

let script: Record<string, Reply> = {};
const goLog: Array<{ fen: string; depth: number }> = [];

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
      goLog.push({ fen: this.fen, depth: Number(depth) });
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

function resetEngine(next: Record<string, Reply>) {
  script = next;
  goLog.length = 0;
}

function first<T>(items: readonly T[]): T {
  const item = items[0];
  if (item === undefined) throw new Error("expected at least one item");
  return item;
}

// ---------------------------------------------------------------------------
// selectDeepenTargets
// ---------------------------------------------------------------------------

const MIDDLEGAME_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1"; // lots of material
const ENDGAME_FEN = "8/8/4k3/8/4K3/8/4P3/8 w - - 0 1"; // K+P v K

/** A synthetic analyzed move; override only what a case cares about. */
function fakeMove(overrides: Partial<AnalyzedMove> = {}): AnalyzedMove {
  const fen = overrides.fen ?? MIDDLEGAME_FEN;
  return {
    moveNumber: 1,
    color: "w",
    san: "e4",
    fen,
    from: "e2",
    to: "e4",
    classification: "best",
    evalBefore: { fen, depth: 12, lines: [] },
    evalAfter: { fen, depth: 12, lines: [] },
    winPercentBefore: 55,
    winPercentAfter: 55,
    winPercentLost: 0,
    moveAccuracy: 100,
    isBestMove: true,
    bestMoveSan: null,
    ...overrides,
  };
}

test("a quiet best move in the middlegame is left alone", () => {
  assert.deepEqual(selectDeepenTargets([fakeMove()], 18), []);
});

test("Brilliant / Great / Miss / Mistake / Blunder are always re-checked", () => {
  const labels: MoveClassification[] = ["brilliant", "great", "miss", "mistake", "blunder"];
  for (const classification of labels) {
    assert.deepEqual(selectDeepenTargets([fakeMove({ classification })], 18), [0], classification);
  }
});

test("a big win% swing is re-checked even under a mild label", () => {
  const move = fakeMove({ classification: "inaccuracy", winPercentLost: 9 });
  assert.deepEqual(selectDeepenTargets([move], 18), [0]);
});

test("an undecided endgame ply is re-checked", () => {
  const move = fakeMove({ fen: ENDGAME_FEN, winPercentBefore: 60, winPercentAfter: 60 });
  assert.deepEqual(selectDeepenTargets([move], 18), [0]);
});

test("a DECIDED endgame ply is skipped — completely won or completely lost, and staying that way", () => {
  const won = fakeMove({ fen: ENDGAME_FEN, winPercentBefore: 99, winPercentAfter: 98 });
  const lost = fakeMove({ fen: ENDGAME_FEN, winPercentBefore: 1, winPercentAfter: 2 });
  assert.deepEqual(selectDeepenTargets([won, lost], 18), []);

  // ...but once the advantage is actually slipping, it is worth another look.
  const slipping = fakeMove({ fen: ENDGAME_FEN, winPercentBefore: 99, winPercentAfter: 90 });
  assert.deepEqual(selectDeepenTargets([slipping], 18), [0]);
});

test("a ply already searched at the target depth is never picked again", () => {
  const deep = fakeMove({
    classification: "blunder",
    evalBefore: { fen: MIDDLEGAME_FEN, depth: 24, lines: [] },
    evalAfter: { fen: MIDDLEGAME_FEN, depth: 24, lines: [] },
  });
  assert.deepEqual(selectDeepenTargets([deep], 24), []);
  assert.deepEqual(selectDeepenTargets([deep], 25), [0], "but it is below a deeper target");
});

test("a ply is only 'already deep' when BOTH of its evaluations are", () => {
  // A neighbour of a re-searched ply holds the deeper reading on one side only.
  const uneven = fakeMove({
    classification: "mistake",
    evalBefore: { fen: MIDDLEGAME_FEN, depth: 12, lines: [] },
    evalAfter: { fen: MIDDLEGAME_FEN, depth: 24, lines: [] },
  });
  assert.deepEqual(selectDeepenTargets([uneven], 24), [0]);
});

test("onlyCritical=false picks every ply still below the depth, and holes are skipped", () => {
  const deepEval = { fen: MIDDLEGAME_FEN, depth: 30, lines: [] };
  const moves = [fakeMove(), undefined, fakeMove({ evalBefore: deepEval, evalAfter: deepEval })];
  assert.deepEqual(selectDeepenTargets(moves, 18, false), [0]);
});

// ---------------------------------------------------------------------------
// The depth that actually reaches the engine
// ---------------------------------------------------------------------------

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const AFTER_E4 = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const AFTER_E5 = "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2";
const AFTER_QH5 = "rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2";

/** 1. e4 e5 2. Qh5?  — the queen sortie is the only real mistake. */
const GAME: MoveListEntry[] = [
  { moveNumber: 1, color: "w", san: "e4", fen: AFTER_E4, from: "e2", to: "e4" },
  { moveNumber: 1, color: "b", san: "e5", fen: AFTER_E5, from: "e7", to: "e5" },
  { moveNumber: 2, color: "w", san: "Qh5", fen: AFTER_QH5, from: "d1", to: "h5" },
];

// Scores are from the SIDE TO MOVE's point of view, like real UCI output.
const GAME_SCRIPT: Record<string, Reply> = {
  [START]: {
    info: ["info depth {d} multipv 1 score cp 30 pv e2e4", "info depth {d} multipv 2 score cp 25 pv d2d4"],
    bestmove: "bestmove e2e4",
  },
  [AFTER_E4]: {
    info: ["info depth {d} multipv 1 score cp 25 pv e7e5", "info depth {d} multipv 2 score cp 20 pv c7c5"],
    bestmove: "bestmove e7e5",
  },
  [AFTER_E5]: {
    info: ["info depth {d} multipv 1 score cp 30 pv g1f3", "info depth {d} multipv 2 score cp 25 pv b1c3"],
    bestmove: "bestmove g1f3",
  },
  // Black to move and clearly better after the queen comes out too early.
  [AFTER_QH5]: {
    info: ["info depth {d} multipv 1 score cp 300 pv g8f6", "info depth {d} multipv 2 score cp 250 pv d7d6"],
    bestmove: "bestmove g8f6",
  },
};

test("the depth constants are ordered the way the UI text assumes", () => {
  assert.ok(QUICK_DEPTH < DEEP_DEPTH, "the automatic re-check must be deeper than the quick scan");
  assert.ok(DEEP_DEPTH < MAX_DEPTH, "'Deepen analysis' must go deeper than the automatic re-check");
  assert.ok(THOROUGH_DEPTH_BUMP > 0);
});

test("quick pass searches every position at quickDepth; only the critical ply is re-searched deeper", async () => {
  resetEngine(GAME_SCRIPT);
  const progress: Array<[number, number, string]> = [];

  const result = await analyzeGame({
    gameId: "depth-plumbing",
    startFen: START,
    moveList: GAME,
    client: new StockfishClient(),
    quickDepth: 9,
    deepDepth: 11,
    onProgress: (completed, total, phase) => progress.push([completed, total, phase]),
  });

  // Engine side: four positions at depth 9, then exactly the two positions
  // around the blunder (before and after Qh5) at depth 11 — nothing else.
  assert.deepEqual(
    goLog.map((go) => go.depth),
    [9, 9, 9, 9, 11, 11],
    "every `go` must carry the requested depth"
  );
  assert.deepEqual(
    goLog.slice(4).map((go) => go.fen),
    [AFTER_E5, AFTER_QH5]
  );

  // Result side: the depth is what the engine reported, per ply.
  assert.equal(result.moves.length, 3);
  assert.equal(first(result.moves).evalAfter.depth, 9, "a quiet best move stays at the quick depth");
  // 1...e5 ends in the very position the re-searched Qh5 starts from: one
  // position, one evaluation — it carries the deeper one too (and is judged
  // against it), while its own "before" position stays at the quick depth.
  assert.equal(result.moves[1]?.evalAfter.depth, 11, "the ply before a re-searched one shares its position");
  assert.equal(result.moves[1]?.evalBefore.depth, 9);
  assert.equal(result.moves[2]?.evalBefore.depth, 11);
  assert.equal(result.moves[2]?.evalAfter.depth, 11, "the blunder was re-checked deeper");
  assert.equal(result.moves[2]?.classification, "blunder");
  assert.equal(result.depth, 11);

  // Whole-game accuracy is Lichess's, and the start position is worth what the engine said about it —
  // the 30cp this scripted engine reports — not Lichess's legacy fixed +15cp.
  const inputs = result.moves.map((m) => ({
    color: m.color,
    winPercentBefore: m.winPercentBefore,
    winPercentAfter: m.winPercentAfter,
  }));
  assert.deepEqual(result.accuracy, gameAccuracy(inputs));
  assert.notEqual(
    result.accuracy.white,
    gameAccuracy(inputs, { startWhiteWinPercent: INITIAL_WHITE_WIN_PERCENT }).white,
    "the engine's own start reading must actually matter here"
  );

  // Progress: the deepen pass is announced up front (0 of 1), then completes.
  const deepen = progress.filter(([, , phase]) => phase === "deepen");
  assert.deepEqual(deepen, [
    [0, 1, "deepen"],
    [1, 1, "deepen"],
  ]);
  assert.deepEqual(progress.filter(([, , phase]) => phase === "quick").length, 4);
});

test("no automatic deepen pass when deepDepth is not deeper than quickDepth", async () => {
  resetEngine(GAME_SCRIPT);
  const result = await analyzeGame({
    gameId: "same-depth",
    startFen: START,
    moveList: GAME,
    client: new StockfishClient(),
    quickDepth: 10,
    deepDepth: 10,
  });
  assert.equal(goLog.length, 4, "only the four quick searches");
  assert.equal(result.depth, 10);
});

test("the 'Deepen analysis' button only shows while it has something to do", async () => {
  resetEngine(GAME_SCRIPT);
  const client = new StockfishClient();

  const scanned = await analyzeGame({
    gameId: "button",
    startFen: START,
    moveList: GAME,
    client,
    quickDepth: 9,
    deepDepth: 11,
  });

  // After the automatic pass the blunder is still below MAX_DEPTH -> button shows, and says 1.
  assert.deepEqual(selectDeepenTargets(scanned.moves, MAX_DEPTH), [2]);

  // Clicking it re-searches exactly that ply at MAX_DEPTH...
  goLog.length = 0;
  const progress: Array<[number, number]> = [];
  const deepened = await deepenMoves({
    startFen: START,
    moveList: GAME,
    moves: scanned.moves,
    client,
    depth: MAX_DEPTH,
    onProgress: (completed, total) => progress.push([completed, total]),
  });
  assert.deepEqual(
    goLog.map((go) => go.depth),
    [MAX_DEPTH, MAX_DEPTH]
  );
  assert.equal(deepened[2]?.evalAfter.depth, MAX_DEPTH);
  assert.deepEqual(progress[0], [0, 1], "announced before the first search finishes");

  // ...and afterwards there is nothing left, so the button goes away
  // (it used to stay forever because quiet plies never reach MAX_DEPTH).
  assert.deepEqual(selectDeepenTargets(deepened, MAX_DEPTH), []);
});

test("deepenMoves also reports the neighbouring plies it hands the deeper evaluation to", async () => {
  resetEngine(GAME_SCRIPT);
  const client = new StockfishClient();
  const scanned = await analyzeGame({
    gameId: "neighbours",
    startFen: START,
    moveList: GAME,
    client,
    quickDepth: 9,
    deepDepth: 9, // no automatic deepen pass: every ply is still at depth 9
  });
  assert.equal(scanned.moves[1]?.evalAfter.depth, 9);

  const reported: number[] = [];
  const deepened = await deepenMoves({
    startFen: START,
    moveList: GAME,
    moves: scanned.moves,
    client,
    depth: 11,
    onMove: (_move, index) => reported.push(index),
  });

  // Ply 2 (the blunder) is searched; ply 1 ends in the very position ply 2 starts from, so it gets the
  // deeper reading of it too — and is reported, so a live view never keeps showing the shallow one.
  assert.deepEqual(reported, [2, 1]);
  assert.equal(deepened[1]?.evalAfter, deepened[2]?.evalBefore, "one position, one evaluation");
});

// ---------------------------------------------------------------------------
// Summary table
// ---------------------------------------------------------------------------

test("countClassifications tallies each side separately and skips holes", () => {
  const moves = [
    fakeMove({ color: "w", classification: "best" }),
    fakeMove({ color: "b", classification: "blunder" }),
    undefined,
    fakeMove({ color: "w", classification: "best" }),
    fakeMove({ color: "w", classification: "brilliant" }),
    fakeMove({ color: "b", classification: "book" }),
  ];
  const { w, b } = countClassifications(moves);
  assert.equal(w.best, 2);
  assert.equal(w.brilliant, 1);
  assert.equal(w.blunder, 0);
  assert.equal(b.blunder, 1);
  assert.equal(b.book, 1);
  assert.equal(b.best, 0);
});

test("the summary table lists every classification exactly once", () => {
  assert.equal(new Set(SUMMARY_ORDER).size, SUMMARY_ORDER.length);
  const counted = Object.keys(countClassifications([]).w).sort();
  assert.deepEqual([...SUMMARY_ORDER].sort(), counted, "a classification missing from the table would never be shown");
});
