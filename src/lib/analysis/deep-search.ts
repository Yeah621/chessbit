import type { StockfishClient } from "@/lib/engine/stockfish-client";
import type { AnalyzedMove, MoveListEntry } from "@/types/chess";
import { buildMove, fenBeforePly, harmonizeSharedEvaluations, lastLoss } from "./analyze-game";

/**
 * Deep Search: look at ONE move much harder than the review did, in stages,
 * and re-judge it after every stage.
 *
 * A review searches every position shallowly (depth 12, the critical ones 18)
 * because a whole game has to be done in a browser. Most moves are decided
 * well enough that way — but the move a person is staring at, wondering
 * "was that really a blunder?", deserves more. Deep Search climbs through
 * depths 20, 24, 28, ... up to the chosen target, and each stage:
 *
 *  - searches BOTH positions of the move (the one before it and the one after
 *    it) to at least the stage's depth, so the two evaluations the verdict
 *    compares are like for like — never a deep "before" against a shallow
 *    "after" (an evaluation the move already has that is at least that deep is
 *    simply re-used);
 *  - re-judges the move (label, win%, accuracy) through the same classifier as
 *    the review, and hands the deeper reading of each position to the
 *    neighbouring moves that share it (one evaluation per position);
 *  - is only committed once both searches have finished. Stop (or an engine
 *    failure) therefore keeps the last COMPLETE stage and throws the
 *    half-finished one away — a verdict is never built from one deep and one
 *    cut-short search.
 */

/** The depths a Deep Search stops at on its way up (only those above where the
 *  move already is, and below the target, are used; the target is always last). */
export const DEEP_SEARCH_MILESTONES: readonly number[] = [20, 24, 28, 32, 36, 40];

/** The deepest a Deep Search will go. Browser Stockfish gets very slow beyond this. */
export const MAX_DEEP_SEARCH_DEPTH = 40;

/** The target depths offered in the UI. The last is MAX_DEEP_SEARCH_DEPTH. */
export const DEEP_SEARCH_TARGETS: readonly number[] = [24, 28, 32, MAX_DEEP_SEARCH_DEPTH];

/**
 * The stage depths of a search from `currentDepth` (how deep the move already
 * is) to `targetDepth`: every milestone strictly between them, then the target.
 * Empty when the move is already at least that deep.
 */
export function planDeepSearchStages(currentDepth: number, targetDepth: number): number[] {
  if (!(targetDepth > currentDepth)) return [];
  return [...DEEP_SEARCH_MILESTONES.filter((depth) => depth > currentDepth && depth < targetDepth), targetDepth];
}

/** Which of the move's two positions a search is about. */
export type DeepSearchRole = "before" | "after";

export interface DeepSearchStep {
  /** 1-based stage number and how many stages there are. */
  stage: number;
  stageCount: number;
  depth: number;
  role: DeepSearchRole;
  fen: string;
}

export interface DeepSearchStage {
  stage: number;
  stageCount: number;
  depth: number;
  /** The whole per-move result after this stage (the move re-judged, neighbours re-judged). */
  moves: AnalyzedMove[];
  /** Indexes of the plies whose result changed: the searched move and any neighbour that shares a position with it. */
  changed: number[];
  /** How deep both of the move's positions now are. */
  completedDepth: number;
}

export interface DeepSearchOptions {
  startFen: string;
  moveList: MoveListEntry[];
  /** The current per-move result; the move to search must already be in it. */
  moves: readonly AnalyzedMove[];
  /** 0-based ply of the move to search. */
  plyIndex: number;
  client: StockfishClient;
  targetDepth: number;
  /** Called just before each engine search starts. */
  onSearch?: (step: DeepSearchStep) => void;
  /** Called after each COMPLETE stage. */
  onStage?: (stage: DeepSearchStage) => void;
  /** Polled between and after searches. Call client.stop() alongside it for a prompt stop. */
  isCancelled?: () => boolean;
}

export interface DeepSearchResult {
  moves: AnalyzedMove[];
  /** The depth both of the move's positions have reached (as the engine reported it). */
  completedDepth: number;
  /** Stages finished in this call. */
  stagesCompleted: number;
  /** The search was stopped; the unfinished stage was discarded. */
  cancelled: boolean;
  /** The engine returned nothing usable; every stage finished before that is kept. */
  failed: boolean;
}

function moveDepth(move: AnalyzedMove): number {
  return Math.min(move.evalBefore.depth, move.evalAfter.depth);
}

export async function deepSearchMove(options: DeepSearchOptions): Promise<DeepSearchResult> {
  const { startFen, moveList, moves, plyIndex, client, targetDepth, onSearch, onStage, isCancelled } = options;

  let next = [...moves];
  const entry = moveList[plyIndex];
  const first = next[plyIndex];
  if (!entry || !first) {
    return { moves: next, completedDepth: 0, stagesCompleted: 0, cancelled: false, failed: false };
  }

  const fenBefore = fenBeforePly(startFen, moveList, plyIndex);
  const stages = planDeepSearchStages(moveDepth(first), targetDepth);
  let completedDepth = moveDepth(first);
  let stagesCompleted = 0;

  const stopped = (): DeepSearchResult => ({ moves: next, completedDepth, stagesCompleted, cancelled: true, failed: false });
  const failed = (): DeepSearchResult => ({ moves: next, completedDepth, stagesCompleted, cancelled: false, failed: true });

  for (let s = 0; s < stages.length; s++) {
    const depth = stages[s];
    if (depth === undefined) continue;
    if (isCancelled?.()) return stopped();

    const current = next[plyIndex];
    if (!current) return failed();
    let before = current.evalBefore;
    let after = current.evalAfter;

    // Both positions to the same depth; an evaluation that is already deep enough is simply reused.
    for (const role of ["before", "after"] as const) {
      const have = role === "before" ? before : after;
      if (have.depth >= depth) continue;
      const fen = role === "before" ? fenBefore : entry.fen;
      onSearch?.({ stage: s + 1, stageCount: stages.length, depth, role, fen });
      const found = await client.analyzeOnce(fen, depth);
      // stop() resolves a search early with whatever it had: not a result.
      if (isCancelled?.()) return stopped();
      if (found.lines.length === 0) return failed();
      // Only ever a deeper reading than the one the move already has.
      const kept = found.depth > have.depth ? found : have;
      if (role === "before") before = kept;
      else after = kept;
    }

    // The engine could not get any deeper than the move already was (it should
    // not happen with a depth-limited search): going on would repeat the same
    // searches for nothing.
    const reached = Math.min(before.depth, after.depth);
    if (reached <= completedDepth) break;

    // A fresh array every stage: the one handed to onStage is a snapshot the
    // caller may keep (a store holding it as state), so it is never written to again.
    const rebuilt = [...next];
    rebuilt[plyIndex] = buildMove(entry, fenBefore, before, after, plyIndex, lastLoss(rebuilt, plyIndex));
    const harmonized = harmonizeSharedEvaluations(startFen, moveList, rebuilt);
    next = harmonized.moves;
    completedDepth = reached;
    stagesCompleted++;

    const changed = [plyIndex, ...harmonized.changed.filter((idx) => idx !== plyIndex)];
    onStage?.({ stage: s + 1, stageCount: stages.length, depth, moves: next, changed, completedDepth });
  }

  return { moves: next, completedDepth, stagesCompleted, cancelled: false, failed: false };
}
