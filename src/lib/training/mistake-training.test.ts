import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import type { AnalyzedMove, EngineLine, MoveClassification } from "@/types/chess";

import { acceptableUcis, bestUciBefore, countTrainingPlies, findTrainingPlies, hintFor, judgeAttempt, summarize, uciOf } from "./mistake-training";
import { currentTrainingPly, useTrainingStore } from "./training-store";

function line(multipv: number, cp: number, uci: string): EngineLine {
  return { multipv, cp, mate: null, depth: 14, pv: [uci], bestMoveUci: uci };
}

function move(opts: {
  color: "w" | "b";
  classification: MoveClassification;
  from: string;
  to: string;
  lines: EngineLine[];
  promotion?: string;
}): AnalyzedMove {
  const evaluation = { fen: "x", depth: 14, lines: opts.lines };
  return {
    moveNumber: 1,
    color: opts.color,
    san: "x",
    fen: "y",
    from: opts.from,
    to: opts.to,
    promotion: opts.promotion,
    classification: opts.classification,
    evalBefore: evaluation,
    evalAfter: evaluation,
    winPercentBefore: 50,
    winPercentAfter: 40,
    winPercentLost: 10,
    moveAccuracy: 60,
    isBestMove: false,
    bestMoveSan: "Nf3",
  } as unknown as AnalyzedMove;
}

// White blunders on ply 0; Black's best is e7e5 (a second line is close, a third is far) and Black "mistakes" on ply 1.
const BLUNDER_W = move({ color: "w", classification: "blunder", from: "a2", to: "a3", lines: [line(1, 100, "e2e4"), line(2, 90, "d2d4"), line(3, 0, "h2h3")] });
const MISTAKE_B = move({ color: "b", classification: "mistake", from: "a7", to: "a6", lines: [line(1, -60, "e7e5"), line(2, -50, "c7c5")] });
const GOOD_W = move({ color: "w", classification: "good", from: "g1", to: "f3", lines: [line(1, 30, "g1f3")] });
const MISS_W = move({ color: "w", classification: "miss", from: "h2", to: "h3", lines: [line(1, 300, "d1h5")] });
const INACC_B = move({ color: "b", classification: "inaccuracy", from: "h7", to: "h6", lines: [line(1, -20, "g8f6")] });
const SAME_AS_BEST = move({ color: "w", classification: "mistake", from: "e2", to: "e4", lines: [line(1, 80, "e2e4")] });
const MOVES = [BLUNDER_W, MISTAKE_B, GOOD_W, INACC_B, MISS_W, SAME_AS_BEST];

test("the questions are the player's blunders, mistakes and misses, in game order", () => {
  assert.deepEqual(findTrainingPlies(MOVES, "w"), [0, 4]);
  assert.deepEqual(findTrainingPlies(MOVES, "b"), [1]);
  assert.deepEqual(findTrainingPlies(MOVES, "b", true), [1, 3], "inaccuracies on request");
  assert.deepEqual(countTrainingPlies(MOVES), { w: 2, b: 1 });
});

test("a move whose label cannot be answered (the played move was already the engine's choice, or there is no line) is skipped", () => {
  assert.deepEqual(findTrainingPlies([SAME_AS_BEST], "w"), []);
  const noLines = move({ color: "w", classification: "blunder", from: "a2", to: "a3", lines: [] });
  assert.deepEqual(findTrainingPlies([noLines, undefined, null], "w"), []);
  assert.equal(bestUciBefore(noLines), null);
});

test("the engine's first choice and any nearly-as-good line are right answers; the played move never is", () => {
  assert.deepEqual(acceptableUcis(BLUNDER_W), ["e2e4", "d2d4"], "the 90cp line is within a few points; the 0cp line is not");
  assert.deepEqual(acceptableUcis(MISTAKE_B), ["e7e5", "c7c5"], "Black's view: the second line is close too");
  const playedWasSecond = move({ color: "w", classification: "mistake", from: "d2", to: "d4", lines: [line(1, 100, "e2e4"), line(2, 95, "d2d4")] });
  assert.deepEqual(acceptableUcis(playedWasSecond), ["e2e4"], "the move that was played is excluded");
});

test("the win-chance tolerance reads from the mover's side", () => {
  // From Black's side a lower White score is better: -200 is Black's best, -40 is far worse for Black.
  const m = move({ color: "b", classification: "blunder", from: "a7", to: "a6", lines: [line(1, -200, "d8h4"), line(2, -40, "g8f6")] });
  assert.deepEqual(acceptableUcis(m), ["d8h4"]);
});

test("an attempt is right, the original mistake, or just wrong", () => {
  assert.equal(judgeAttempt(BLUNDER_W, "e2e4"), "correct");
  assert.equal(judgeAttempt(BLUNDER_W, "d2d4"), "correct");
  assert.equal(judgeAttempt(BLUNDER_W, "a2a3"), "original");
  assert.equal(judgeAttempt(BLUNDER_W, "h2h3"), "wrong");
  const promo = move({ color: "w", classification: "blunder", from: "e7", to: "e8", promotion: "n", lines: [line(1, 500, "e7e8q")] });
  assert.equal(uciOf(promo), "e7e8n");
  assert.equal(judgeAttempt(promo, "e7e8q"), "correct");
  assert.equal(judgeAttempt(promo, "e7e8n"), "original");
});

test("hints show the piece first, then the whole move", () => {
  assert.equal(hintFor(BLUNDER_W, 0), null);
  assert.deepEqual(hintFor(BLUNDER_W, 1), { from: "e2", to: null });
  assert.deepEqual(hintFor(BLUNDER_W, 2), { from: "e2", to: "e4" });
});

function startWhite() {
  const ok = useTrainingStore.getState().start({ gameId: "g1", moves: MOVES, side: "w", includeInaccuracies: false });
  assert.equal(ok, true);
}

beforeEach(() => useTrainingStore.getState().stop());

test("a session: a wrong try, a hint, the right answer, then the next question", () => {
  startWhite();
  const t = () => useTrainingStore.getState();
  assert.deepEqual(t().queue, [0, 4]);
  assert.equal(currentTrainingPly(t()), 0);

  t().submit(BLUNDER_W, "h2h3");
  assert.equal(t().feedback, "wrong");
  assert.equal(t().status, "asking");
  t().submit(BLUNDER_W, "a2a3");
  assert.equal(t().feedback, "original");

  t().giveHint();
  t().giveHint();
  t().giveHint();
  assert.equal(t().hint, 2, "two levels at most");

  t().submit(BLUNDER_W, "e2e4");
  assert.equal(t().status, "correct");
  assert.equal(t().attempts, 3);
  assert.deepEqual(t().results[0], { solved: true, attempts: 3, usedHint: true, gaveUp: false });

  t().next();
  assert.equal(currentTrainingPly(t()), 4);
  assert.equal(t().attempts, 0);
  assert.equal(t().hint, 0);
  assert.equal(t().feedback, null);
});

test("showing the answer or skipping counts as missed; the end summarises and can retry only the missed ones", () => {
  startWhite();
  const t = () => useTrainingStore.getState();
  t().submit(BLUNDER_W, "e2e4"); // clean
  t().next();
  t().reveal(); // second question shown, not solved
  assert.equal(t().status, "revealed");
  assert.equal(t().hint, 2);
  t().next();
  assert.equal(t().status, "finished");
  assert.equal(currentTrainingPly(t()), null);
  assert.deepEqual(summarize(t().queue, t().results), { total: 2, clean: 1, hinted: 0, missed: 1 });

  assert.equal(t().retryMissed(), true);
  assert.deepEqual(t().queue, [4]);
  assert.equal(t().status, "asking");
  t().skip();
  assert.equal(t().status, "finished", "skipping the last question ends the session");
  assert.deepEqual(summarize(t().queue, t().results), { total: 1, clean: 0, hinted: 0, missed: 1 });
});

test("nothing happens out of turn, and an empty game starts no session", () => {
  const t = () => useTrainingStore.getState();
  t().submit(BLUNDER_W, "e2e4");
  t().giveHint();
  t().next();
  assert.equal(t().active, false);
  assert.equal(t().start({ gameId: "g", moves: [GOOD_W], side: "w", includeInaccuracies: false }), false);
  assert.equal(t().active, false);

  startWhite();
  t().next(); // cannot skip ahead without answering
  assert.equal(t().position, 0);
  t().submit(BLUNDER_W, "e2e4");
  t().submit(BLUNDER_W, "h2h3"); // a correct question takes no more tries
  assert.equal(t().status, "correct");
  assert.equal(t().feedback, null);
  t().stop();
  assert.equal(t().active, false);
});

// ---- the board: what a played move looks like to the session (real game store)
import { useGameStore } from "@/lib/chess/game-store";
import { attemptFromBoardChange } from "./mistake-training";

test("moves played on a question's position are read off the board, whichever way the store records them", () => {
  // 1. e4 e5 2. Nf3 Nc6 3. Bb5 — question: ply 2 (White's Nf3), asked at the position after 1...e5.
  useGameStore.getState().loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *");
  const store = useGameStore;
  const snap = () => {
    const s = store.getState();
    return { moveList: s.moveList, currentMoveIndex: s.currentMoveIndex, variation: s.variation };
  };
  const QUESTION = 2;

  // Another move than the game's: a side line opens off the question's position.
  store.getState().goToPly(QUESTION - 1);
  let before = snap();
  assert.equal(store.getState().makeMove("d2" as never, "d4" as never), true);
  assert.equal(attemptFromBoardChange(snap(), before, QUESTION), "d2d4");

  // Back to the question; this time the game's own move (the mistake itself).
  store.getState().goToPly(QUESTION - 1);
  before = snap();
  assert.equal(store.getState().makeMove("g1" as never, "f3" as never), true);
  assert.equal(attemptFromBoardChange(snap(), before, QUESTION), "g1f3");

  // Stepping around the game is not an answer.
  store.getState().goToPly(QUESTION - 1);
  before = snap();
  store.getState().stepBackward();
  assert.equal(attemptFromBoardChange(snap(), before, QUESTION), null);

  // A move played somewhere else in the game is not an answer to this question.
  store.getState().goToPly(0);
  before = snap();
  assert.equal(store.getState().makeMove("a7" as never, "a5" as never), true);
  assert.equal(attemptFromBoardChange(snap(), before, QUESTION), null);

  // The question at the very start of the game (ply 0) is asked from the starting position.
  store.getState().goToPly(-1);
  before = snap();
  assert.equal(store.getState().makeMove("d2" as never, "d4" as never), true);
  assert.equal(attemptFromBoardChange(snap(), before, 0), "d2d4");
});

test("jumping the board onto the question's own ply (a click in the move list) is not an answer", () => {
  useGameStore.getState().loadPgn("1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *");
  const snap = () => {
    const s = useGameStore.getState();
    return { moveList: s.moveList, currentMoveIndex: s.currentMoveIndex, variation: s.variation };
  };
  useGameStore.getState().goToPly(5);
  const before = snap();
  useGameStore.getState().goToPly(2);
  assert.equal(attemptFromBoardChange(snap(), before, 2), null);
});
