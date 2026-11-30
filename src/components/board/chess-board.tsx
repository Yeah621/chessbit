"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";
import { motion } from "framer-motion";

import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { getPieceSet } from "@/lib/chess/pieces";
import { bestLineOf, useCurrentPositionEvaluation } from "@/lib/analysis/use-current-evaluation";
import { CLASSIFICATION_STYLES, ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import { useAnalyzedMoveAt } from "./move-list";
import { ClassificationIcon } from "./classification-icon";

const ARROW_COLOR = "#8b7cf6";
/** The move that should have been played instead of a flagged one (Chess.com's green). */
const BEST_ALTERNATIVE_ARROW_COLOR = "#81b64c";

/**
 * The COMPLETE `arrowOptions` object — the library's documented defaults with
 * only the plain-drag color swapped for the app's accent.
 *
 * Why complete: per react-chessboard's Options API docs, every field of
 * `arrowOptions` except `colors` is a required number, and an arrow's stroke
 * width comes from `arrowWidthDenominator` ("5 = 1/5 of a square width").
 * Passing only `{ colors: { default } }` — which the `options as any` cast on
 * <Chessboard> below hid from the type checker — most likely leaves those
 * numbers undefined, so the width is computed from `undefined` and React
 * reports "Received NaN for the `strokeWidth` attribute". That can only
 * happen while an arrow is on the board (i.e. once analysis has produced a
 * best move). Measuring the container first (useMeasuredWidth) never touched
 * this.
 *
 * The modifier colors (shift/ctrl/alt/meta) keep the library's own values so
 * right-click-drag arrows still change color with the modifier held.
 */
const ARROW_OPTIONS = {
  colors: {
    default: ARROW_COLOR,
    shift: "#4caf50",
    ctrl: "#f44336",
    alt: "#9c27b0",
    meta: "#fbbf24",
  },
  arrowLengthReducerDenominator: 8,
  sameTargetArrowLengthReducerDenominator: 4,
  arrowWidthDenominator: 5,
  activeArrowWidthMultiplier: 0.9,
  opacity: 0.65,
  activeOpacity: 0.5,
  arrowStartOffset: 0,
};

const DARK_SQUARE_STYLE: CSSProperties = { backgroundColor: "var(--color-board-dark)" };
const LIGHT_SQUARE_STYLE: CSSProperties = { backgroundColor: "var(--color-board-light)" };
const DRAGGING_PIECE_STYLE: CSSProperties = {
  transform: "scale(1.12)",
  filter: "drop-shadow(0 10px 14px rgba(0,0,0,0.35))",
  cursor: "grabbing",
};
const DRAGGING_PIECE_GHOST_STYLE: CSSProperties = { opacity: 0.2 };

const MemoizedChessboard = memo(Chessboard);

/**
 * The react-chessboard tree on its own, as a leaf that is both memoized and
 * deferred.
 *
 * Memoized: it re-renders only when the `options` object it is handed changes
 * (AnalysisBoard memoizes that object), not every time AnalysisBoard itself
 * re-renders for an unrelated reason such as an engine-progress tick.
 *
 * Deferred: the library reacts to a new position from its own effects (it
 * clears drawn arrows and starts the move animation, each of which sets
 * state). If that happened inside the same synchronous commit as every
 * navigation step, then stepping quickly (an arrow key held down) would
 * queue effect-driven updates faster than React can get to them, and React's
 * dev build would eventually report "Maximum update depth exceeded". Reading
 * `options` through useDeferredValue moves that work to a follow-up,
 * interruptible render: the urgent update (move list, eval bar, graph, …)
 * commits first without touching the board's effects, and the board catches
 * up right after — or, if more steps keep arriving, once they pause. Everything
 * the library draws (pieces, highlights, arrows, handlers) comes from this one
 * snapshot, so it never shows a mixture of two positions.
 */
const BoardCanvas = memo(function BoardCanvas({ options }: { options: Record<string, unknown> }) {
  const deferredOptions = useDeferredValue(options);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return <MemoizedChessboard options={deferredOptions as any} />;
});

const PROMOTION_PIECES = ["q", "r", "b", "n"] as const;
type PromotionPiece = (typeof PROMOTION_PIECES)[number];

/** Whether dropping a piece from `from` to `to` in `fen` is a pawn reaching
 *  the back rank — used to offer the promotion picker after the drop. */
function isPawnPromotion(fen: string, from: Square, to: Square): boolean {
  try {
    const piece = new Chess(fen).get(from);
    return piece?.type === "p" && (to[1] === "8" || to[1] === "1");
  } catch {
    return false;
  }
}

/** Pixel offset of a square's top-left corner within the board, given the
 *  board's own rendered width and orientation — used to place the
 *  on-board classification badge (see AnalysisBoard) without needing any
 *  hook into react-chessboard's own internals: it's a plain absolutely-
 *  positioned overlay layered on top, computed independently. */
function squareOrigin(
  square: Square,
  orientation: "white" | "black",
  boardWidth: number
): { x: number; y: number; size: number } {
  const size = boardWidth / 8;
  const file = square.charCodeAt(0) - 97; // 'a' -> 0 .. 'h' -> 7
  const rank = Number(square[1]); // 1..8
  const col = orientation === "white" ? file : 7 - file;
  const row = orientation === "white" ? 8 - rank : rank - 1;
  return { x: col * size, y: row * size, size };
}

/**
 * Measures a container's rendered pixel width via ResizeObserver, starting
 * at 0. The board is never mounted while this reads 0 (see AnalysisBoard
 * below), which avoids drawing it before its container has a real, laid-out
 * size, and gives the on-board classification badge a width to position
 * itself with.
 *
 * NOTE: this gate was once credited with preventing the "Received NaN for
 * the `strokeWidth` attribute" console error, but the error kept appearing
 * with it in place. It most likely comes from an incomplete `arrowOptions`
 * instead; see ARROW_OPTIONS above.
 */
function useMeasuredWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;

    setWidth(Math.floor(node.getBoundingClientRect().width));
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

export function AnalysisBoard() {
  const currentFen = useGameStore((s) => s.currentFen);
  const orientation = useGameStore((s) => s.orientation);
  const moveList = useGameStore((s) => s.moveList);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const makeMove = useGameStore((s) => s.makeMove);
  const stepBackward = useGameStore((s) => s.stepBackward);
  const evaluation = useCurrentPositionEvaluation();
  const playedMove = useAnalyzedMoveAt(currentMoveIndex);
  const playedClassification = playedMove?.classification ?? null;
  const showBestAlternative = useBoardUiStore((s) => s.showBestAlternative);

  const pieces = useMemo(() => getPieceSet(), []);
  const [containerRef, containerWidth] = useMeasuredWidth<HTMLDivElement>();

  // The tap-selected square. Kept together with the position it was chosen
  // in, and only honored while that same position is on the board — so a
  // selection never outlives a step/jump/branch.
  //
  // This used to be a plain `Square | null` that a `useEffect([currentFen])`
  // reset to null after every move. That effect is what made React's dev
  // build report "Maximum update depth exceeded … setState inside useEffect"
  // (blamed on `goToPly`) while an arrow key was held: every navigation step
  // committed, the effect ran and queued a fresh state update, and when steps
  // arrive back-to-back the follow-up renders never get a turn, so React's
  // nested-update counter climbs past 50. Deriving the value during render
  // needs no effect (and no extra render) at all.
  const [selection, setSelection] = useState<{ square: Square; fen: string } | null>(null);
  if (selection !== null && selection.fen !== currentFen) {
    // Dropping a selection made in another position is "adjusting state
    // while rendering" (the pattern the React docs recommend instead of an
    // effect): React re-runs this render immediately, before anything is
    // committed or any effect is queued.
    setSelection(null);
  }
  const selectedSquare = selection !== null && selection.fen === currentFen ? selection.square : null;

  // v5 dropped the built-in promotion dialog. This always completes a
  // promotion as a queen immediately (so a drop never hangs waiting on a
  // picker whose positioning would depend on board orientation/size), then
  // offers a moment to change it — which just undoes and replays that one
  // move with a different piece, reusing the same branch-off machinery
  // makeMove already has for "explore a different move from here".
  const [pendingPromotion, setPendingPromotion] = useState<{ from: Square; to: Square } | null>(
    null
  );

  const attemptMove = useCallback(
    (from: Square, to: Square): boolean => {
      const promotes = isPawnPromotion(currentFen, from, to);
      const moved = makeMove(from, to, "q");
      setPendingPromotion(moved && promotes ? { from, to } : null);
      return moved;
    },
    [currentFen, makeMove]
  );

  // react-chessboard v5's `onPieceDrop` payload shape isn't fully confirmed
  // from the docs available while building this (see pieces.tsx for the
  // same caveat) — typed loosely here and read defensively, so a field
  // rename upstream degrades to "drops don't move pieces" rather than a
  // build failure.
  const handlePieceDrop = useCallback(
    (args: { sourceSquare?: Square; targetSquare?: Square | null }): boolean => {
      setSelection(null);
      const { sourceSquare, targetSquare } = args ?? {};
      if (!sourceSquare || !targetSquare) return false;
      return attemptMove(sourceSquare, targetSquare);
    },
    [attemptMove]
  );

  // Tap-to-move, for anyone who'd rather not (or can't reliably) drag —
  // especially on mobile. Coexists with dragging: react-chessboard's own
  // drag handling never routes through this.
  const { legalTargets, captureTargets } = useMemo(() => {
    if (!selectedSquare) return { legalTargets: new Set<Square>(), captureTargets: new Set<Square>() };
    try {
      const chess = new Chess(currentFen);
      const legal = chess.moves({ square: selectedSquare, verbose: true });
      return {
        legalTargets: new Set(legal.map((m) => m.to as Square)),
        captureTargets: new Set(legal.filter((m) => m.captured).map((m) => m.to as Square)),
      };
    } catch {
      return { legalTargets: new Set<Square>(), captureTargets: new Set<Square>() };
    }
  }, [selectedSquare, currentFen]);

  const handleSquareClick = useCallback(
    (args: { square?: Square }): void => {
      const square = args?.square;
      if (!square) return;

      if (selectedSquare && legalTargets.has(square)) {
        attemptMove(selectedSquare, square);
        setSelection(null);
        return;
      }

      try {
        const chess = new Chess(currentFen);
        const piece = chess.get(square);
        if (piece && piece.color === chess.turn()) {
          setSelection(selectedSquare === square ? null : { square, fen: currentFen });
        } else {
          setSelection(null);
        }
      } catch {
        setSelection(null);
      }
    },
    [selectedSquare, legalTargets, currentFen, attemptMove]
  );

  function changePromotion(piece: PromotionPiece) {
    if (!pendingPromotion) return;
    stepBackward();
    makeMove(pendingPromotion.from, pendingPromotion.to, piece);
    setPendingPromotion(null);
  }

  // Highlights: the last move played, the tap-selected square, legal-move
  // dots (a ring around capturable squares, a dot on empty ones), and the
  // king in check — all as one squareStyles map.
  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};
    const merge = (square: string, style: CSSProperties) => {
      styles[square] = { ...styles[square], ...style };
    };

    if (currentMoveIndex >= 0) {
      const played = moveList[currentMoveIndex];
      if (played) {
        // Once this ply has a classification, tint its two squares with
        // that classification's own color instead of the generic accent
        // tint — a red-tinted landing square for a blunder, violet for a
        // brilliancy, and so on, the same "the board itself tells the
        // story" feedback Chess.com's Game Review gives, not just the
        // move list off to the side. Falls back to the neutral tint for
        // any move analysis hasn't reached yet (or a branched-off,
        // unanalyzed exploratory move).
        const tint = playedClassification
          ? CLASSIFICATION_STYLES[playedClassification].soft
          : "var(--last-move-tint)";
        merge(played.from, { backgroundColor: tint });
        merge(played.to, { backgroundColor: tint });
      }
    }

    if (selectedSquare) {
      merge(selectedSquare, { backgroundColor: "var(--select-tint)" });
    }

    legalTargets.forEach((square) => {
      merge(
        square,
        captureTargets.has(square)
          ? {
              backgroundImage:
                "radial-gradient(circle, transparent 56%, var(--legal-dot) 59%, var(--legal-dot) 65%, transparent 68%)",
            }
          : { backgroundImage: "radial-gradient(circle, var(--legal-dot) 17%, transparent 19%)" }
      );
    });

    try {
      const chess = new Chess(currentFen);
      if (chess.inCheck()) {
        const turn = chess.turn();
        for (const file of "abcdefgh") {
          for (const rank of "12345678") {
            const square = `${file}${rank}` as Square;
            const occupant = chess.get(square);
            if (occupant && occupant.type === "k" && occupant.color === turn) {
              merge(square, { boxShadow: "inset 0 0 0 9999px var(--check-tint)" });
            }
          }
        }
      }
    } catch {
      // Defensive only — currentFen always comes from chess.js itself.
    }

    return styles;
  }, [
    moveList,
    currentMoveIndex,
    playedClassification,
    selectedSquare,
    legalTargets,
    captureTargets,
    currentFen,
  ]);

  // Best-move arrow, from the current position's stored analysis (see
  // use-current-evaluation.ts) — nothing shows until a game scan has run.
  // v5 renamed `customArrows`/`customArrowColor` to `arrows`/`arrowOptions`,
  // and also changed each arrow's shape from a [from, to] tuple (v4) to an
  // { startSquare, endSquare, color } object.
  const bestMoveUci = bestLineOf(evaluation)?.bestMoveUci ?? null;
  // When the move just played was flagged (inaccuracy / mistake / miss / blunder),
  // a second, green arrow shows what should have been played instead: the
  // engine's best move in the position BEFORE it (the arrow above is the best
  // move from the position now on the board). Can be switched off in the
  // callout above the board (BoardControls).
  const betterMoveUci =
    showBestAlternative && playedMove && playedMove.bestMoveSan && ERROR_CLASSIFICATIONS.includes(playedMove.classification)
      ? (bestLineOf(playedMove.evalBefore)?.bestMoveUci ?? null)
      : null;
  const arrows = useMemo(() => {
    const drawn: Array<{ startSquare: Square; endSquare: Square; color: string }> = [];
    if (betterMoveUci && betterMoveUci.length >= 4) {
      drawn.push({
        startSquare: betterMoveUci.slice(0, 2) as Square,
        endSquare: betterMoveUci.slice(2, 4) as Square,
        color: BEST_ALTERNATIVE_ARROW_COLOR,
      });
    }
    if (bestMoveUci && bestMoveUci.length >= 4) {
      drawn.push({
        startSquare: bestMoveUci.slice(0, 2) as Square,
        endSquare: bestMoveUci.slice(2, 4) as Square,
        color: ARROW_COLOR,
      });
    }
    return drawn;
  }, [bestMoveUci, betterMoveUci]);

  // Memoized so the board's `options` object only changes when something it
  // actually shows changes. (It used to be rebuilt on every render of this
  // component — i.e. on every engine-progress tick of a running scan too —
  // which re-rendered the whole react-chessboard tree each time.)
  const options = useMemo(
    () => ({
      position: currentFen,
      boardOrientation: orientation,
      pieces,
      allowDragging: true,
      showNotation: true,
      animationDurationInMs: 200,
      darkSquareStyle: DARK_SQUARE_STYLE,
      lightSquareStyle: LIGHT_SQUARE_STYLE,
      squareStyles,
      onPieceDrop: handlePieceDrop,
      onSquareClick: handleSquareClick,
      arrows,
      // Colors live under `colors.<modifier>` (a plain top-level `color`
      // silently does nothing), which makes right-click-drawn arrows use the
      // app's accent instead of react-chessboard's default amber. Must be the
      // COMPLETE object, not just `colors` — see ARROW_OPTIONS. The best-move
      // arrow itself still carries its own `color` per-arrow (in `arrows`
      // above), which is what v5 reads for it.
      arrowOptions: ARROW_OPTIONS,
      // v5 moved "how a dragged piece looks" out of the per-piece render
      // props (there's no more `isDragging`) and into these two top-level
      // options instead — a slightly lifted, shadowed piece while held, and
      // a faint ghost left on its origin square, the way Lichess/chess.com
      // both do it.
      draggingPieceStyle: DRAGGING_PIECE_STYLE,
      draggingPieceGhostStyle: DRAGGING_PIECE_GHOST_STYLE,
      id: "analysis-board",
    }),
    [currentFen, orientation, pieces, squareStyles, handlePieceDrop, handleSquareClick, arrows]
  );

  const promotionColor = pendingPromotion?.to[1] === "8" ? "w" : "b";

  // On-board classification badge — the same little icon Chess.com pins
  // to the square a move just landed on, not only in the move list off to
  // the side. A plain absolutely-positioned overlay on top of the board,
  // placed with squareOrigin() above; react-chessboard doesn't need to
  // know it exists.
  const lastMoveTo = currentMoveIndex >= 0 ? moveList[currentMoveIndex]?.to : undefined;
  const badgeOrigin =
    lastMoveTo && containerWidth > 0 ? squareOrigin(lastMoveTo, orientation, containerWidth) : null;

  return (
    <div className="flex w-full flex-col gap-3">
      <div
        ref={containerRef}
        className="relative aspect-square w-full overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_48px_-24px_rgba(0,0,0,0.35)]"
      >
        {containerWidth > 0 ? (
          <BoardCanvas options={options} />
        ) : (
          <div className="shimmer h-full w-full" />
        )}

        {/* Entrance-only (no AnimatePresence exit): stepping quickly through a
            game must never leave a badge stranded on a previous move's
            square, and a keyed remount per move still gives each new badge
            its little pop-in. */}
        {playedClassification && badgeOrigin && (
          <motion.div
            key={`${lastMoveTo}-${currentMoveIndex}`}
            initial={{ scale: 0.3, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 24 }}
            style={{
              position: "absolute",
              left: badgeOrigin.x + badgeOrigin.size * 0.5,
              top: badgeOrigin.y,
              width: badgeOrigin.size * 0.5,
              height: badgeOrigin.size * 0.5,
              pointerEvents: "none",
              zIndex: 5,
            }}
          >
            <ClassificationIcon classification={playedClassification} size={badgeOrigin.size * 0.5} />
          </motion.div>
        )}
      </div>

      {pendingPromotion && (
        <div className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 shadow-sm">
          <span className="text-xs text-[var(--ink-muted)]">Promoted to queen &mdash; change?</span>
          <div className="ml-auto flex gap-1">
            {PROMOTION_PIECES.map((piece) => (
              <button
                key={piece}
                onClick={() => changePromotion(piece)}
                aria-label={`Promote to ${piece}`}
                className="rounded-lg p-1.5 transition-colors hover:bg-[var(--bg-elevated-2)]"
              >
                <img
                  src={`/pieces/cburnett/${promotionColor}${piece.toUpperCase()}.svg`}
                  alt={piece}
                  className="size-6"
                />
              </button>
            ))}
          </div>
          <button
            onClick={() => setPendingPromotion(null)}
            aria-label="Dismiss"
            className="rounded-full p-1 text-xs text-[var(--ink-muted)] transition-colors hover:bg-[var(--bg-elevated-2)] hover:text-[var(--ink)]"
          >
            &#10005;
          </button>
        </div>
      )}
    </div>
  );
}

