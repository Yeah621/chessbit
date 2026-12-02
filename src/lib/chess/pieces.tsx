"use client";

import type { CSSProperties } from "react";

import type { PieceSetId } from "./board-ui-store";

const PIECE_CODES = ["wP", "wN", "wB", "wR", "wQ", "wK", "bP", "bN", "bB", "bR", "bQ", "bK"] as const;

type PieceCode = (typeof PIECE_CODES)[number];

/** Where a piece image lives: one folder per set under public/pieces/, one SVG per piece code. */
export function pieceSrc(set: PieceSetId, code: string): string {
  return `/pieces/${set}/${code}.svg`;
}

/**
 * react-chessboard v5's `options.pieces` render-prop shape (confirmed against
 * the library's own Options API docs):
 *
 *   Record<string, (props?: {
 *     fill?: string;
 *     square?: string;
 *     svgStyle?: React.CSSProperties;
 *   }) => React.JSX.Element>
 *
 * There is no `squareWidth` and no `isDragging`; `svgStyle` is the library's
 * own way of telling a piece how to size itself inside its wrapper, so it is
 * applied last and always wins. How a dragged piece looks is the top-level
 * `draggingPieceStyle` / `draggingPieceGhostStyle` options (chess-board.tsx).
 */
interface PieceRenderProps {
  fill?: string;
  square?: string;
  svgStyle?: CSSProperties;
}

function makePiece(set: PieceSetId, code: PieceCode) {
  const Piece = ({ svgStyle }: PieceRenderProps = {}) => {
    const style: CSSProperties = {
      // Every set is drawn to fill its square: the artwork already carries
      // its own margin inside its viewBox.
      width: "100%",
      height: "100%",
      display: "block",
      pointerEvents: "none",
      userSelect: "none",
      // The design's soft contact shadow, so flat artwork sits on the board.
      filter: "drop-shadow(0 1.5px 1px rgba(0,0,0,0.24))",
      ...svgStyle,
    };
    return <img src={pieceSrc(set, code)} alt={code} draggable={false} style={style} />;
  };
  Piece.displayName = `ChessPiece_${set}_${code}`;
  return Piece;
}

type PieceMap = Record<PieceCode, ReturnType<typeof makePiece>>;

// One map per set, built once: react-chessboard compares piece components by
// identity, so a fresh map on every render would remount every piece.
const cache = new Map<PieceSetId, PieceMap>();

/**
 * The pieces for react-chessboard's `options.pieces`. Seven sets ship under
 * public/pieces/ (see the README there); adding another is a new folder of
 * the same twelve file names plus one entry in PIECE_SETS (board-ui-store.ts).
 */
export function getPieceSet(set: PieceSetId = "cburnett"): PieceMap {
  let map = cache.get(set);
  if (!map) {
    map = Object.fromEntries(PIECE_CODES.map((code) => [code, makePiece(set, code)])) as PieceMap;
    cache.set(set, map);
  }
  return map;
}
