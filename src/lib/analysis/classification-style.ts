import type { MoveClassification } from "@/types/chess";

export interface ClassificationStyle {
  label: string;
  /** One-line explanation, shown in tooltips. */
  description: string;
  /** Standard chess annotation mark, used as a text fallback / in copy. */
  glyph: string;
  /** Icon + text color. */
  color: string;
  /** Low-opacity tint of `color`, for badge backgrounds and row highlights. */
  soft: string;
}

/**
 * Ten labels, in the priority order classify-move.ts applies when more than
 * one could qualify (modelled on Chess.com's definitions — a book move is
 * recognised before the engine is consulted): Book > Brilliant > Great >
 * Best/Excellent/Good > Miss > Inaccuracy/Mistake/Blunder.
 *
 * Colors follow Chess.com's Game Review semantics so the set reads at a
 * glance to anyone who's used it: teal for Brilliant ("!!"), blue for Great
 * ("!"), a green family for Best/Excellent/Good, brown for Book, and
 * yellow-to-red for the error tiers ("?!", "?", "??"). Every tier also gets
 * its own glyph (see classification-icon.tsx), so the set never depends on
 * color alone.
 */
export const CLASSIFICATION_STYLES: Record<MoveClassification, ClassificationStyle> = {
  brilliant: {
    label: "Brilliant",
    description: "A hard-to-find move that offers material for a winning idea.",
    glyph: "!!",
    color: "#22B8B0",
    soft: "rgba(34,184,176,0.16)",
  },
  great: {
    label: "Great Move",
    description: "The only move that holds your advantage here.",
    glyph: "!",
    color: "#5B9BE6",
    soft: "rgba(91,155,230,0.16)",
  },
  best: {
    label: "Best Move",
    description: "The engine's top choice in this position.",
    glyph: "\u2713",
    color: "#81B64C",
    soft: "rgba(129,182,76,0.16)",
  },
  excellent: {
    label: "Excellent",
    description: "Nearly as strong as the best move available.",
    glyph: "\u2713",
    color: "#6BB86E",
    soft: "rgba(107,184,110,0.16)",
  },
  good: {
    label: "Good",
    description: "A solid, reasonable move.",
    glyph: "\u25CF",
    color: "#9CB38A",
    soft: "rgba(156,179,138,0.16)",
  },
  book: {
    label: "Book",
    description: "A well-established opening move.",
    glyph: "B",
    color: "#B3906A",
    soft: "rgba(179,144,106,0.16)",
  },
  inaccuracy: {
    label: "Inaccuracy",
    description: "A meaningfully better move was available.",
    glyph: "?!",
    color: "#F2C037",
    soft: "rgba(242,192,55,0.16)",
  },
  mistake: {
    label: "Mistake",
    description: "A clearly better move was available.",
    glyph: "?",
    color: "#F0883E",
    soft: "rgba(240,136,62,0.16)",
  },
  miss: {
    label: "Miss",
    description: "Missed the chance to punish your opponent's error.",
    glyph: "\u2715!",
    color: "#F0653E",
    soft: "rgba(240,101,62,0.16)",
  },
  blunder: {
    label: "Blunder",
    description: "A serious error that changes the outcome.",
    glyph: "??",
    color: "#EF4444",
    soft: "rgba(239,68,68,0.16)",
  },
};

/** Classification tiers worth surfacing in "Key moments" — the swings that
 *  actually shaped the game, good and bad. */
export const HIGHLIGHT_CLASSIFICATIONS: MoveClassification[] = ["brilliant", "great"];
export const LOWLIGHT_CLASSIFICATIONS: MoveClassification[] = ["blunder", "mistake", "miss"];

/** The labels that say a better move was available — where it is worth showing
 *  what that move was (the "Best: Nf3" hint and the green arrow on the board). */
export const ERROR_CLASSIFICATIONS: readonly MoveClassification[] = ["inaccuracy", "mistake", "miss", "blunder"];
