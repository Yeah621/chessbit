"use client";

import { create } from "zustand";

import type { AnalyzedMove } from "@/types/chess";

import { findTrainingPlies, judgeAttempt, type QuestionResult, type QuestionStatus } from "./mistake-training";

type Color = "w" | "b";
export type HintLevel = 0 | 1 | 2;
export type Feedback = "wrong" | "original" | null;

interface TrainingState {
  active: boolean;
  /** The game this session belongs to. */
  gameId: string | null;
  side: Color;
  includeInaccuracies: boolean;
  /** The plies (0-based) of the questions, in order. */
  queue: number[];
  /** Which question is on. */
  position: number;
  status: QuestionStatus;
  feedback: Feedback;
  /** Tries on the question on show. */
  attempts: number;
  hint: HintLevel;
  results: Record<number, QuestionResult>;

  /** Starts a session; false when there is nothing to ask. */
  start: (opts: { gameId: string; moves: ReadonlyArray<AnalyzedMove | null | undefined>; side: Color; includeInaccuracies: boolean }) => boolean;
  /** Judges the move the person played on the question's position. */
  submit: (move: AnalyzedMove, uci: string) => void;
  giveHint: () => void;
  /** Shows the answer; the question counts as missed. */
  reveal: () => void;
  skip: () => void;
  next: () => void;
  /** A new session with only the questions not yet solved. */
  retryMissed: () => boolean;
  stop: () => void;
}

const FRESH = {
  active: false,
  gameId: null,
  position: 0,
  status: "asking" as QuestionStatus,
  feedback: null as Feedback,
  attempts: 0,
  hint: 0 as HintLevel,
  queue: [] as number[],
  results: {} as Record<number, QuestionResult>,
};

const QUESTION_RESET = { status: "asking" as QuestionStatus, feedback: null as Feedback, attempts: 0, hint: 0 as HintLevel };

export const useTrainingStore = create<TrainingState>()((set, get) => ({
  ...FRESH,
  side: "w",
  includeInaccuracies: false,

  start: ({ gameId, moves, side, includeInaccuracies }) => {
    const queue = findTrainingPlies(moves, side, includeInaccuracies);
    if (queue.length === 0) return false;
    set({ ...FRESH, ...QUESTION_RESET, active: true, gameId, side, includeInaccuracies, queue });
    return true;
  },

  submit: (move, uci) => {
    const s = get();
    if (!s.active || s.status !== "asking") return;
    const ply = s.queue[s.position];
    if (ply === undefined) return;
    const attempts = s.attempts + 1;
    const verdict = judgeAttempt(move, uci);
    if (verdict === "correct") {
      set({
        status: "correct",
        feedback: null,
        attempts,
        results: { ...s.results, [ply]: { solved: true, attempts, usedHint: s.hint > 0, gaveUp: false } },
      });
    } else {
      set({ attempts, feedback: verdict });
    }
  },

  giveHint: () => {
    const s = get();
    if (!s.active || s.status !== "asking") return;
    set({ hint: Math.min(2, s.hint + 1) as HintLevel });
  },

  reveal: () => {
    const s = get();
    if (!s.active || s.status !== "asking") return;
    const ply = s.queue[s.position];
    if (ply === undefined) return;
    set({
      status: "revealed",
      feedback: null,
      hint: 2,
      results: { ...s.results, [ply]: { solved: false, attempts: s.attempts, usedHint: true, gaveUp: true } },
    });
  },

  skip: () => {
    const s = get();
    if (!s.active || s.status !== "asking") return;
    const ply = s.queue[s.position];
    if (ply === undefined) return;
    const results = { ...s.results, [ply]: { solved: false, attempts: s.attempts, usedHint: s.hint > 0, gaveUp: true } };
    const last = s.position >= s.queue.length - 1;
    set(last ? { results, status: "finished", feedback: null } : { results, position: s.position + 1, ...QUESTION_RESET });
  },

  next: () => {
    const s = get();
    if (!s.active || (s.status !== "correct" && s.status !== "revealed")) return;
    if (s.position >= s.queue.length - 1) set({ status: "finished", feedback: null });
    else set({ position: s.position + 1, ...QUESTION_RESET });
  },

  retryMissed: () => {
    const s = get();
    if (!s.active) return false;
    const queue = s.queue.filter((ply) => !s.results[ply]?.solved);
    if (queue.length === 0) return false;
    set({ position: 0, queue, results: {}, ...QUESTION_RESET });
    return true;
  },

  stop: () => set({ ...FRESH, ...QUESTION_RESET }),
}));

/** The ply the session is asking about right now, or null. */
export function currentTrainingPly(state: Pick<TrainingState, "active" | "queue" | "position" | "status">): number | null {
  if (!state.active || state.status === "finished") return null;
  return state.queue[state.position] ?? null;
}
