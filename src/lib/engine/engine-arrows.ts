import type { EngineEvaluation } from "@/types/chess";

export interface EngineArrow {
  from: string;
  to: string;
  /** 1 = the engine's best move, 2 = its second choice, … */
  rank: number;
}

const UCI_MOVE = /^([a-h][1-8])([a-h][1-8])[qrbn]?$/;

/**
 * The arrows for the engine's recommended moves in the position on the board:
 * the first move of each of its top `count` lines.
 *
 * Only an evaluation OF this position is used (`evaluation.fen === fen`), so a
 * slow engine can never draw the previous position's moves on the new one; and
 * when `legalMoves` is given (from+to, e.g. "e2e4"), a move that is not legal
 * here is dropped as well — a last guard against a late line from the search
 * of a position that has just been left. Two lines that start with the same
 * move produce one arrow, at the better rank.
 */
export function engineArrows(
  evaluation: EngineEvaluation | null,
  fen: string,
  count: number,
  legalMoves?: ReadonlySet<string>
): EngineArrow[] {
  if (!evaluation || evaluation.fen !== fen || count < 1) return [];

  const arrows: EngineArrow[] = [];
  const seen = new Set<string>();
  const lines = [...evaluation.lines].sort((a, b) => a.multipv - b.multipv);
  for (const line of lines) {
    if (line.multipv > count || line.terminal || !line.bestMoveUci) continue;
    const match = UCI_MOVE.exec(line.bestMoveUci);
    if (!match) continue;
    const [, from, to] = match as unknown as [string, string, string];
    const key = `${from}${to}`;
    if (seen.has(key) || (legalMoves && !legalMoves.has(key))) continue;
    seen.add(key);
    arrows.push({ from, to, rank: line.multipv });
  }
  return arrows;
}
