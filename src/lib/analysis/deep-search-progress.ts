/**
 * How far along a Deep Search is, as one number per stage for a row of progress
 * bars. Each stage searches the move's TWO positions (before, then after) to the
 * stage's depth, so a stage in flight is half done once the first is over, plus
 * the share of the stage depth the running search has reached.
 *
 * Pure: it only reads the fields the store keeps (analysis-store.ts).
 */

export interface DeepSearchProgressInput {
  status: "idle" | "running" | "done" | "stopped" | "error";
  /** The stage in flight, or the last one started (1-based; 0 before the first search). */
  stageIndex: number;
  stageCount: number;
  stageDepth: number;
  /** How deep both of the move's positions have got. */
  completedDepth: number;
  /** The search in flight, if any. */
  live: { role: "before" | "after"; depth: number } | null;
}

function clamp01(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

/** 0..1 for every stage, in order: finished stages 1, the one in flight part-way, the rest 0. */
export function deepSearchStageFills(input: DeepSearchProgressInput): number[] {
  const { status, stageIndex, stageCount, stageDepth, completedDepth, live } = input;
  return Array.from({ length: Math.max(0, stageCount) }, (_, i) => {
    const stage = i + 1;
    if (status === "done") return 1;
    if (stage < stageIndex) return 1;
    if (stage > stageIndex) return 0;
    // The stage in flight (or, after a stop, the last one started).
    if (stageDepth > 0 && completedDepth >= stageDepth) return 1;
    if (status !== "running" || !live || stageDepth <= 0) return 0;
    return clamp01((live.role === "after" ? 0.5 : 0) + 0.5 * clamp01(live.depth / stageDepth));
  });
}
