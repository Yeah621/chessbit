import type { StockfishClient } from "@/lib/engine/stockfish-client";
import type {
  AnalyzedMove,
  EngineEvaluation,
  GameAnalysis,
  MoveClassification,
  MoveListEntry,
} from "@/types/chess";
import { classifyMove } from "./classify-move";
import { gameAccuracy } from "./win-percent";
import { isEndgamePhase } from "./material";

/** Fast first pass over every position — tuned for "start with lower depth
 *  for speed" from the brief. */
export const QUICK_DEPTH = 12;
/** Automatic re-verification depth for whatever the quick pass flags as
 *  critical (see isCriticalPly below). */
export const DEEP_DEPTH = 18;
/** Ceiling for the user-triggered "deepen analysis" action. */
export const MAX_DEPTH = 24;
/** How many plies deeper the "Thorough pass" option searches, both passes. */
export const THOROUGH_DEPTH_BUMP = 3;

const ALWAYS_CRITICAL: ReadonlySet<MoveClassification> = new Set([
  "brilliant",
  "great",
  "miss",
  "inaccuracy",
  "mistake",
  "blunder",
]);

/** Extra rounds deepenMoves may spend on plies that a pass left resting on an
 *  uneven pair of evaluations (see deepenMoves). Each round only touches the
 *  few plies next to the previous one, so two is plenty and it always ends. */
const MAX_VERIFY_ROUNDS = 2;

/** Mover-perspective win% at/above which a position is "already decided". */
const DECIDED_WIN = 97;
/** ...and at/below which the mover is already completely lost. */
const DECIDED_LOSS = 3;

/**
 * A ply no deeper search could plausibly change: the mover was already
 * completely winning and stayed that way, or was completely lost and stayed
 * lost. The long tail of a lopsided endgame is all like this, and re-searching
 * it at a higher depth only re-confirms "still decided" — minutes of engine
 * time for nothing.
 */
function isDecided(move: { winPercentBefore: number; winPercentAfter: number }): boolean {
  const { winPercentBefore: before, winPercentAfter: after } = move;
  return (before >= DECIDED_WIN && after >= DECIDED_WIN) || (before <= DECIDED_LOSS && after <= DECIDED_LOSS);
}

/**
 * Positions worth the adaptive scan's extra scrutiny: a big eval swing, a
 * classification that's interesting enough to double-check (a shallow
 * search's "Brilliant"/"Great"/"Miss" is exactly the kind of call worth
 * confirming — and a "Mistake"/"Blunder" is worth confirming isn't actually
 * a "Miss" once seen deeper; an "Inaccuracy" is a call a depth-12 search
 * makes on a few points of win% and, measured against a much deeper
 * reference, is the label most often handed out wrongly), or an endgame
 * position where a couple of
 * plies of extra depth changes a lot — unless that endgame position is
 * already decided (see isDecided).
 */
function isCriticalPly(
  move: Pick<AnalyzedMove, "classification" | "winPercentLost" | "winPercentBefore" | "winPercentAfter" | "fen">
): boolean {
  if (ALWAYS_CRITICAL.has(move.classification)) return true;
  if (move.winPercentLost >= 8) return true;
  // The engine's own first choice is never flagged (its winPercentLost is 0),
  // but two searches disagreeing by this much about it is exactly what a
  // deeper pass should settle, so the raw before-minus-after drop counts too.
  if (move.winPercentBefore - move.winPercentAfter >= 8) return true;
  if (isEndgamePhase(move.fen) && !isDecided(move)) return true;
  return false;
}

/**
 * Indexes of the plies a deepen pass at `depth` would re-analyze: those not
 * already searched that deep and — unless `onlyCritical` is off — that
 * isCriticalPly flags. The single source of truth for deepenMoves AND for the
 * UI's "Deepen analysis" button, so the button only shows when clicking it
 * will actually do something (it used to check "is any ply below MAX_DEPTH",
 * which the plies a pass deliberately skips keep true forever).
 */
export function selectDeepenTargets(
  moves: readonly (AnalyzedMove | undefined)[],
  depth: number,
  onlyCritical = true
): number[] {
  const targets: number[] = [];
  moves.forEach((move, idx) => {
    if (!move) return;
    // Already at or beyond the target depth only when BOTH evaluations the
    // verdict rests on are: after a deepen pass a neighbouring ply holds the
    // deeper reading of the shared position on one side only, and judging it
    // "done" would leave a verdict built on an uneven pair unchecked.
    if (Math.min(move.evalBefore.depth, move.evalAfter.depth) >= depth) return;
    if (!onlyCritical || isCriticalPly(move)) targets.push(idx);
  });
  return targets;
}

export function lastLoss(moves: readonly AnalyzedMove[], idx: number): number | null {
  if (idx <= 0) return null;
  return moves[idx - 1]?.winPercentLost ?? null;
}

export function buildMove(
  entry: MoveListEntry,
  fenBefore: string,
  evalBefore: EngineEvaluation,
  evalAfter: EngineEvaluation,
  plyIndex: number,
  previousMoveWinPercentLost: number | null
): AnalyzedMove {
  const playedUci = `${entry.from}${entry.to}${entry.promotion ?? ""}`;
  const result = classifyMove({
    moverColor: entry.color,
    fenBefore,
    fenAfter: entry.fen,
    playedUci,
    evalBefore,
    evalAfter,
    plyIndex,
    previousMoveWinPercentLost,
  });

  return {
    ...entry,
    classification: result.classification,
    evalBefore,
    evalAfter,
    winPercentBefore: result.winPercentBefore,
    winPercentAfter: result.winPercentAfter,
    winPercentLost: result.winPercentLost,
    moveAccuracy: result.moveAccuracy,
    isBestMove: result.isBestMove,
    bestMoveSan: result.bestMoveSan,
  };
}

export function fenBeforePly(startFen: string, moveList: MoveListEntry[], idx: number): string {
  if (idx === 0) return startFen;
  return moveList[idx - 1]?.fen ?? startFen;
}

/** Everything about a move's result that a different evaluation could change. */
function sameResult(a: AnalyzedMove, b: AnalyzedMove): boolean {
  return (
    a.evalBefore === b.evalBefore &&
    a.evalAfter === b.evalAfter &&
    a.classification === b.classification &&
    a.winPercentBefore === b.winPercentBefore &&
    a.winPercentAfter === b.winPercentAfter &&
    a.winPercentLost === b.winPercentLost &&
    a.moveAccuracy === b.moveAccuracy &&
    a.isBestMove === b.isBestMove &&
    a.bestMoveSan === b.bestMoveSan
  );
}

/**
 * Lichess evaluates every position once and judges each move from the two
 * evaluations either side of it. Here a position is the "after" of one ply and
 * the "before" of the next, and a re-search only refreshes the plies it was
 * asked about — so after deepening ply i, ply i-1 still judged its move
 * against the old, shallower evaluation of the very position that ply i now
 * starts from (and ply i+1 likewise at the other end).
 *
 * This hands every position the deepest evaluation any ply holds for it and
 * re-judges what that changes, in order (a move's verdict can depend on the
 * previous move's loss, via Miss). Pure and cheap — no engine. Returns the
 * indexes of the plies whose result changed; unchanged plies keep their
 * identity.
 */
export function harmonizeSharedEvaluations(
  startFen: string,
  moveList: MoveListEntry[],
  moves: readonly AnalyzedMove[]
): { moves: AnalyzedMove[]; changed: number[] } {
  const next = [...moves];
  const changed: number[] = [];

  // Position p is the "after" of ply p-1 and the "before" of ply p.
  const deepest: Array<EngineEvaluation | undefined> = [];
  for (let p = 0; p <= moves.length; p++) {
    const asAfter = p > 0 ? moves[p - 1]?.evalAfter : undefined;
    const asBefore = moves[p]?.evalBefore;
    deepest[p] = asAfter && asBefore ? (asBefore.depth > asAfter.depth ? asBefore : asAfter) : (asAfter ?? asBefore);
  }

  for (let j = 0; j < moves.length; j++) {
    const move = next[j];
    const entry = moveList[j];
    const sharedBefore = deepest[j];
    const sharedAfter = deepest[j + 1];
    if (!move || !entry || !sharedBefore || !sharedAfter) continue;

    // Only ever swap in a strictly deeper evaluation; a tie keeps what the ply has.
    const evalBefore = sharedBefore.depth > move.evalBefore.depth ? sharedBefore : move.evalBefore;
    const evalAfter = sharedAfter.depth > move.evalAfter.depth ? sharedAfter : move.evalAfter;

    const rebuilt = buildMove(
      entry,
      fenBeforePly(startFen, moveList, j),
      evalBefore,
      evalAfter,
      j,
      lastLoss(next, j)
    );
    if (!sameResult(move, rebuilt)) {
      next[j] = rebuilt;
      changed.push(j);
    }
  }

  return { moves: next, changed };
}

export interface DeepenOptions {
  startFen: string;
  moveList: MoveListEntry[];
  /** Current per-ply results to refine (same length as, or shorter than,
   *  moveList — e.g. a cancelled quick pass). Positions this doesn't
   *  already cover are left alone. */
  moves: AnalyzedMove[];
  client: StockfishClient;
  depth: number;
  /** true (default): only re-run plies isCriticalPly flags. false: every
   *  ply — used by the "deepen whole game" path. */
  onlyCritical?: boolean;
  onMove?: (move: AnalyzedMove, index: number) => void;
  onProgress?: (completed: number, total: number) => void;
  isCancelled?: () => boolean;
}

/**
 * Re-analyzes a subset of an existing per-move result at a higher depth,
 * in place. Shared by analyzeGame's own automatic second pass and by the
 * store's user-triggered "deepen analysis" action, so both go through the
 * same targeting and caching logic. Positions are cached by FEN within one
 * call, so two flagged plies that share a boundary position (ply i's
 * "after" is ply i+1's "before") only cost one extra engine search.
 */
export async function deepenMoves(options: DeepenOptions): Promise<AnalyzedMove[]> {
  const { startFen, moveList, client, depth, onlyCritical = true, onMove, onProgress, isCancelled } = options;
  let current = [...options.moves];

  // A pass re-searches the plies it targets, then hands the plies next to
  // them the deeper reading of the position they share. That leaves such a
  // neighbour holding one deep and one shallow evaluation, and a verdict
  // built on an uneven pair is the likeliest to be wrong. A neighbour that
  // ends up critical on that evidence (flagged, say) is therefore searched
  // properly too, until none is left: with min(depth) as the "already deep
  // enough" test, selectDeepenTargets finds exactly those plies.
  for (let round = 0; round <= MAX_VERIFY_ROUNDS; round++) {
    if (isCancelled?.()) break;
    const { moves: after, processed } = await deepenPass({
      startFen,
      moveList,
      moves: current,
      client,
      depth,
      onlyCritical,
      onMove,
      onProgress,
      isCancelled,
    });
    current = after;
    if (processed === 0) break;
  }
  return current;
}

async function deepenPass(options: DeepenOptions): Promise<{ moves: AnalyzedMove[]; processed: number }> {
  const { startFen, moveList, moves, client, depth, onlyCritical = true, onMove, onProgress, isCancelled } =
    options;

  const next = [...moves];

  const targets = selectDeepenTargets(next, depth, onlyCritical);

  const cache = new Map<string, EngineEvaluation>();
  // A position some ply already holds at (or past) the target depth needs no
  // second search: the plies next to a re-searched one carry its deeper
  // reading on the shared side only (see harmonizeSharedEvaluations).
  next.forEach((move, idx) => {
    const entry = moveList[idx];
    if (!move || !entry) return;
    const seed = (fen: string, evaluation: EngineEvaluation) => {
      if (evaluation.depth >= depth && evaluation.lines.length > 0 && !cache.has(fen)) cache.set(fen, evaluation);
    };
    seed(fenBeforePly(startFen, moveList, idx), move.evalBefore);
    seed(entry.fen, move.evalAfter);
  });
  async function evalAt(fen: string): Promise<EngineEvaluation> {
    const hit = cache.get(fen);
    if (hit) return hit;
    const evaluation = await client.analyzeOnce(fen, depth);
    cache.set(fen, evaluation);
    return evaluation;
  }

  // Announce the pass up front so the UI switches to "refining" straight away
  // rather than after the first (possibly slow) position finishes.
  if (targets.length > 0) onProgress?.(0, targets.length);

  let processed = 0;

  for (let k = 0; k < targets.length; k++) {
    if (isCancelled?.()) break;
    const idx = targets[k];
    if (idx === undefined) continue;
    const entry = moveList[idx];
    if (!entry) continue;
    const fenBefore = fenBeforePly(startFen, moveList, idx);

    const before = await evalAt(fenBefore);
    if (isCancelled?.()) break;
    const after = await evalAt(entry.fen);
    // client.stop() resolves an in-flight search early with whatever it had
    // reached (possibly nothing). Scoring a move against that half-finished
    // result would overwrite a good earlier classification with garbage.
    if (isCancelled?.()) break;

    const updated = buildMove(entry, fenBefore, before, after, idx, lastLoss(next, idx));
    next[idx] = updated;
    processed++;
    onProgress?.(k + 1, targets.length);
    onMove?.(updated, idx);
  }

  // The plies either side of a re-searched one share a position with it; give
  // them the same (deeper) evaluation of it, even if the pass was cut short.
  if (processed === 0) return { moves: next, processed };
  const { moves: harmonized, changed } = harmonizeSharedEvaluations(startFen, moveList, next);
  for (const idx of changed) {
    const move = harmonized[idx];
    if (move) onMove?.(move, idx);
  }
  return { moves: harmonized, processed };
}

export interface AnalyzeGameOptions {
  gameId: string;
  startFen: string;
  moveList: MoveListEntry[];
  client: StockfishClient;
  quickDepth?: number;
  deepDepth?: number;
  /** Called every time a move's classification is (re)computed — first from
   *  the quick pass, then again if the deepen pass touches it — so the UI
   *  can render results move-by-move as they arrive rather than waiting for
   *  the whole scan to finish. */
  onMove?: (move: AnalyzedMove, index: number) => void;
  onProgress?: (completed: number, total: number, phase: "quick" | "deepen") => void;
  /** Polled between positions; returning true stops the scan after the
   *  position currently in flight resolves (call client.stop() alongside
   *  this for a prompt cancel rather than waiting out a slow position). */
  isCancelled?: () => boolean;
}

/**
 * Runs one full game through the engine, adaptively: every position gets a
 * fast pass first (so the move list starts filling in almost immediately),
 * then whatever came out critical — a Brilliant/Great/Miss/Mistake/Blunder
 * call, a big swing, or an endgame position — is automatically re-verified
 * at a higher depth. Cancelling stops after the in-flight position and
 * returns everything finished so far; accuracy is computed only from that.
 */
export async function analyzeGame(options: AnalyzeGameOptions): Promise<GameAnalysis> {
  const {
    gameId,
    startFen,
    moveList,
    client,
    quickDepth = QUICK_DEPTH,
    deepDepth = DEEP_DEPTH,
    onMove,
    onProgress,
    isCancelled,
  } = options;

  const positions = [startFen, ...moveList.map((m) => m.fen)];
  const evaluations: EngineEvaluation[] = [];
  let moves: AnalyzedMove[] = [];

  // ---- Phase 1: quick pass, one position at a time. A move needs both its
  // before- and after-position eval, so move i finishes (and fires onMove)
  // right after position i+1 resolves — a one-position lag behind the scan
  // itself, which is effectively immediate.
  for (let i = 0; i < positions.length; i++) {
    if (isCancelled?.()) break;
    const fen = positions[i];
    if (fen === undefined) break;

    const evaluation = await client.analyzeOnce(fen, quickDepth);
    // Same reason as in deepenMoves: a search cut short by stop() hands back
    // a partial (possibly empty) evaluation that must not be scored.
    if (isCancelled?.()) break;
    evaluations[i] = evaluation;
    onProgress?.(i + 1, positions.length, "quick");

    if (i > 0) {
      const plyIndex = i - 1;
      const entry = moveList[plyIndex];
      const evalBefore = evaluations[plyIndex];
      if (entry && evalBefore) {
        const fenBefore = fenBeforePly(startFen, moveList, plyIndex);
        const move = buildMove(entry, fenBefore, evalBefore, evaluation, plyIndex, lastLoss(moves, plyIndex));
        moves[plyIndex] = move;
        onMove?.(move, plyIndex);
      }
    }
  }

  // ---- Phase 2: automatically deepen whatever came out critical. Skipped
  // outright when there's nothing to gain (deepDepth no higher than what
  // phase 1 already used) so re-running "deepen further" at the same depth
  // twice never happens.
  if (!isCancelled?.() && moves.length > 0 && deepDepth > quickDepth) {
    moves = await deepenMoves({
      startFen,
      moveList,
      moves,
      client,
      depth: deepDepth,
      onlyCritical: true,
      onMove,
      onProgress: (completed, total) => onProgress?.(completed, total, "deepen"),
      isCancelled,
    });
  }

  const accuracy = gameAccuracy(moves);

  return {
    gameId,
    startFen,
    moves,
    accuracy,
    depth: moves.length > 0 && deepDepth > quickDepth ? deepDepth : quickDepth,
  };
}

/**
 * Whether a stored analysis still applies to the game currently loaded —
 * matched by gameId (not the position), so two different games that happen
 * to share a starting FEN (e.g. two standard-start games) are never
 * confused. Written to stay true *while a scan is still in progress*
 * (result.moves grows one ply at a time) rather than only once it's
 * complete, so progressively-arriving results can be shown as they land:
 * it only asks that everything analyzed so far hasn't been outgrown or
 * outdated by the move list — not that the scan has finished.
 */
export function isAnalysisCurrent(
  result: GameAnalysis | null,
  gameId: string,
  moveList: MoveListEntry[]
): boolean {
  if (!result) return false;
  if (result.gameId !== gameId) return false;
  if (result.moves.length > moveList.length) return false;
  if (result.moves.length === 0) return true;
  const lastAnalyzedIdx = result.moves.length - 1;
  return result.moves[lastAnalyzedIdx]?.fen === moveList[lastAnalyzedIdx]?.fen;
}
