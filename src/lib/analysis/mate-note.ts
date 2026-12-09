import type { AnalyzedMove } from "@/types/chess";
import { mateEvent, povScoreOf } from "./lichess-judgement";

/** Labels Lichess's mate rule can produce (Miss re-labels a flagged move). */
const FLAGGED = new Set<string>(["inaccuracy", "mistake", "blunder", "miss"]);

/**
 * A one-line explanation for a flagged move whose verdict rests on a forced
 * mate rather than on how much the win% fell — or null when there is nothing
 * to add. Lichess marks a move that ALLOWS a forced mate (or throws one
 * away) even when the position was already so lopsided that the win% hardly
 * moved, which otherwise reads as "an ordinary move called a mistake".
 *
 * Only a flagged move gets a note, and never the engine's own first choice
 * (Lichess never flags that one either).
 */
export function mateNote(
  move: Pick<AnalyzedMove, "classification" | "color" | "isBestMove" | "evalBefore" | "evalAfter" | "winPercentBefore" | "winPercentAfter">
): string | null {
  if (!FLAGGED.has(move.classification) || move.isBestMove) return null;
  const before = move.evalBefore.lines.find((l) => l.multipv === 1);
  const after = move.evalAfter.lines.find((l) => l.multipv === 1);
  if (!before || !after) return null;

  const event = mateEvent(povScoreOf(before, move.color), povScoreOf(after, move.color));
  if (!event) return null;

  const what =
    event.kind === "created"
      ? `Langkah ini membuka jalan skakmat paksa untuk lawan (mat dalam ${event.mateIn}).`
      : `Langkah ini melewatkan skakmat paksa (mat dalam ${event.mateIn}).`;

  const drop = Math.max(0, move.winPercentBefore - move.winPercentAfter);
  if (drop >= 5) return what;
  const dropText = drop < 1 ? "kurang dari 1%" : `${Math.round(drop)}%`;
  return `${what} Aturan mate Lichess tetap menandainya meski peluang menang hanya turun ${dropText}.`;
}
