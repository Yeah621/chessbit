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
 * Colors follow Chess.com's Game Review semantics (and the ChessLens design)
 * so the set reads at a glance to anyone who's used it: teal for Brilliant
 * ("!!"), blue for Great ("!"), a green family for Best/Excellent/Good,
 * brown for Book, and yellow-to-red for the error tiers ("?!", "?", "??").
 * The labels keep Chess.com's English names; the descriptions shown in
 * tooltips are Indonesian. Every tier also gets
 * its own glyph (see classification-icon.tsx), so the set never depends on
 * color alone.
 */
export const CLASSIFICATION_STYLES: Record<MoveClassification, ClassificationStyle> = {
  brilliant: {
    label: "Brilliant",
    description: "Pengorbanan material yang tepat.",
    glyph: "!!",
    color: "#1BACA6",
    soft: "rgba(27,172,166,0.16)",
  },
  great: {
    label: "Great",
    description: "Langkah terbaik dalam posisi ini.",
    glyph: "!",
    color: "#5C8BB0",
    soft: "rgba(92,139,176,0.16)",
  },
  best: {
    label: "Best",
    description: "Langkah terbaik.",
    glyph: "\u2713",
    color: "#96BC4B",
    soft: "rgba(150,188,75,0.16)",
  },
  excellent: {
    label: "Excellent",
    description: "Setara dengan langkah terbaik.",
    glyph: "\u2713",
    color: "#96BC4B",
    soft: "rgba(150,188,75,0.16)",
  },
  good: {
    label: "Good",
    description: "Langkah solid.",
    glyph: "\u25CF",
    color: "#A6C07B",
    soft: "rgba(166,192,123,0.16)",
  },
  book: {
    label: "Book",
    description: "Langkah teori pembukaan.",
    glyph: "B",
    color: "#A88865",
    soft: "rgba(168,136,101,0.16)",
  },
  inaccuracy: {
    label: "Inaccuracy",
    description: "Sedikit merugikan posisi.",
    glyph: "?!",
    color: "#F7C631",
    soft: "rgba(247,198,49,0.16)",
  },
  mistake: {
    label: "Mistake",
    description: "Merugikan posisi.",
    glyph: "?",
    color: "#E58F2A",
    soft: "rgba(229,143,42,0.16)",
  },
  miss: {
    label: "Miss",
    description: "Melewatkan kesempatan menghukum kesalahan lawan.",
    glyph: "\u2715!",
    color: "#E0602F",
    soft: "rgba(224,96,47,0.16)",
  },
  blunder: {
    label: "Blunder",
    description: "Merugikan posisi secara signifikan.",
    glyph: "??",
    color: "#CA3431",
    soft: "rgba(202,52,49,0.16)",
  },
};

/** Classification tiers worth surfacing in "Key moments" — the swings that
 *  actually shaped the game, good and bad. */
export const HIGHLIGHT_CLASSIFICATIONS: MoveClassification[] = ["brilliant", "great"];
export const LOWLIGHT_CLASSIFICATIONS: MoveClassification[] = ["blunder", "mistake", "miss"];

/** The labels that say a better move was available — where it is worth showing
 *  what that move was (the "Best: Nf3" hint and the green arrow on the board). */
export const ERROR_CLASSIFICATIONS: readonly MoveClassification[] = ["inaccuracy", "mistake", "miss", "blunder"];
