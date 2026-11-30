"use client";

import type { CSSProperties } from "react";

const PIECE_CODES = [
  "wP",
  "wN",
  "wB",
  "wR",
  "wQ",
  "wK",
  "bP",
  "bN",
  "bB",
  "bR",
  "bQ",
  "bK",
] as const;

type PieceCode = (typeof PIECE_CODES)[number];

/** Change this if you swap in a different piece set folder under public/pieces/. */
const PIECE_SET_DIR = "cburnett";

/**
 * react-chessboard v5's *real*, current `options.pieces` render-prop shape
 * (confirmed against the library's own Options API docs — see
 * docs/D_OptionsApi.mdx in the react-chessboard repo — not guessed from
 * migration-note summaries):
 *
 *   Record<string, (props?: {
 *     fill?: string;
 *     square?: string;
 *     svgStyle?: React.CSSProperties;
 *   }) => React.JSX.Element>
 *
 * There is no `squareWidth` and no `isDragging` — an earlier version of
 * this file read those two (they don't exist on this API), so `squareWidth`
 * was always `undefined` and every piece silently fell back to a
 * hard-coded 64px square regardless of the board's real rendered size, and
 * `svgStyle` — the library's own mechanism for telling a custom piece
 * exactly how to size/position itself inside whatever wrapper it renders
 * pieces into — was dropped on the floor entirely. That mismatch, not the
 * artwork, was the actual cause of pieces looking wrong: the SVGs
 * themselves are byte-identical to the authentic cburnett set (see
 * public/pieces/cburnett/README.md).
 *
 * `svgStyle` is applied last (after our own sane fallbacks) so the
 * library's real intent always wins when it's provided; our fallbacks
 * only matter if a future version ever omits it. Dragging's visual
 * treatment (scale/shadow on the lifted piece, ghost opacity left behind)
 * is no longer a per-piece concern in v5 — it's the top-level
 * `draggingPieceStyle` / `draggingPieceGhostStyle` options, set once in
 * chess-board.tsx, applied by the library around whatever this returns.
 */
interface PieceRenderProps {
  fill?: string;
  square?: string;
  svgStyle?: CSSProperties;
}

function makePiece(code: PieceCode) {
  const Piece = ({ svgStyle }: PieceRenderProps = {}) => {
    const style: CSSProperties = {
      // Fill the square exactly the way chessground/Lichess do — the
      // cburnett artwork already carries its own internal margin inside
      // its 45x45 viewBox, so a piece rendered at 100% of the square
      // reads at the same proportions Lichess itself uses. Shrinking
      // this further (an earlier version used ~86%) is what made pieces
      // — pawns most visibly, being the simplest shape — read as
      // undersized.
      width: "100%",
      height: "100%",
      display: "block",
      pointerEvents: "none",
      userSelect: "none",
      // A soft contact shadow gives otherwise-flat piece art a bit of
      // depth against the board — subtle by design, not a cartoon bevel.
      filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,0.35))",
      ...svgStyle,
    };
    return (
      <img
        src={`/pieces/${PIECE_SET_DIR}/${code}.svg`}
        alt={code}
        draggable={false}
        style={style}
      />
    );
  };
  Piece.displayName = `ChessPiece_${code}`;
  return Piece;
}

/**
 * Custom piece set for react-chessboard's `options.pieces`.
 *
 * Ships with the **cburnett** set by Colin M. L. Burnett — the default
 * piece set in Lichess's Chessground and the one Wikipedia uses, under a
 * license clear enough to bundle directly — rather than Merida: Merida's
 * own license terms are murkier and it isn't available from a source this
 * build could pull from with confidence, so cburnett stands in as the
 * clean, premium-looking, unambiguously-licensed choice (and is, itself,
 * "Lichess-style" — it's Lichess's own default). Swapping in Merida (or
 * any other set) later is just a matter of replacing these 12 same-named
 * SVG files under public/pieces/ — see that folder's README — no code
 * changes needed.
 */
export function getPieceSet() {
  return Object.fromEntries(
    PIECE_CODES.map((code) => [code, makePiece(code)])
  ) as Record<PieceCode, ReturnType<typeof makePiece>>;
}
