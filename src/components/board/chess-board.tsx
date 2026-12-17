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
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Chessboard } from "react-chessboard";
import { Chess, type Square } from "chess.js";

import { ARROW_STYLES, paletteOf, useBoardUiStore } from "@/lib/chess/board-ui-store";
import { useGameStore } from "@/lib/chess/game-store";
import { getPieceSet, pieceSrc } from "@/lib/chess/pieces";
import { stopPlayback } from "@/lib/chess/playback";
import { engineArrows } from "@/lib/engine/engine-arrows";
import { useLiveEngineStore } from "@/lib/engine/live-engine-store";
import { isPlayLocked, usePlayStore } from "@/lib/play/play-store";
import { useTrainingBoardHint, useTrainingHidesHints } from "@/lib/training/use-training-hint";
import { squareAtPoint, squareOrigin } from "@/lib/chess/board-geometry";
import { bestLineOf, useViewedMove } from "@/lib/analysis/use-current-evaluation";
import { CLASSIFICATION_STYLES, ERROR_CLASSIFICATIONS } from "@/lib/analysis/classification-style";
import type { MoveClassification } from "@/types/chess";
import { ClassificationIcon } from "./classification-icon";
import { EvalBar } from "./eval-bar";

/** Chess.com's right-click square highlight. */
const MARK_COLOR = "rgba(235, 97, 80, 0.8)";
/** Shared "no marks" value, so an empty set keeps one identity between renders. */
const NO_SQUARES: readonly Square[] = [];

/** Arrows the person draws themselves (right-click drag). */
const USER_ARROW_COLOR = "#f5a623";
/** The move that should have been played instead of a flagged one. */
const BEST_ALTERNATIVE_ARROW_COLOR = "#96bc4b";
/**
 * The live engine's recommended moves, best first: one blue, fading with each
 * rank (alpha rides on the color, on top of the arrow style's own opacity).
 */
const ENGINE_ARROW_COLORS = [
  "rgba(37,99,235,1)",
  "rgba(37,99,235,0.72)",
  "rgba(37,99,235,0.56)",
  "rgba(37,99,235,0.46)",
  "rgba(37,99,235,0.38)",
] as const;
/** The from-square of the move just played. */
// A CSS variable so each theme picks its own (yellow in Terang/Gelap, rose in Neo).
const LAST_MOVE_FROM_TINT = "var(--last-move)";
// An outline on both squares of the last move (none in Terang/Gelap, an ink ring in Neo).
const LAST_MOVE_RING = "var(--last-ring)";

const CHECK_GLOW =
  "radial-gradient(circle at 50% 50%, rgba(255,59,59,0.95) 0, rgba(255,59,59,0.55) 34%, rgba(255,59,59,0) 74%)";

/** Classifications whose badge gets a ring burst, and the ones that also shake. */
const BADGE_RING = new Set<MoveClassification>(["brilliant", "great", "blunder", "mistake", "miss"]);
const BADGE_SHAKE = new Set<MoveClassification>(["blunder", "mistake", "miss"]);

/**
 * react-chessboard v5's `arrowOptions` must be the COMPLETE object: every
 * field except `colors` is a required number, and an arrow's stroke width is
 * computed from `arrowWidthDenominator` ("5 = 1/5 of a square width"). Passing
 * only `{ colors }` leaves those undefined and React reports "Received NaN
 * for the `strokeWidth` attribute" as soon as an arrow is on the board. The
 * modifier colors keep the library's own values so right-click-drag arrows
 * still change color with a modifier held.
 */
function arrowOptionsFor(style: keyof typeof ARROW_STYLES) {
  const { width, opacity } = ARROW_STYLES[style];
  return {
    colors: {
      default: USER_ARROW_COLOR,
      shift: "#4caf50",
      ctrl: "#f44336",
      alt: "#9c27b0",
      meta: "#fbbf24",
    },
    arrowLengthReducerDenominator: 8,
    sameTargetArrowLengthReducerDenominator: 4,
    arrowWidthDenominator: Math.round((1 / width) * 100) / 100,
    activeArrowWidthMultiplier: 0.9,
    opacity,
    activeOpacity: 0.5,
    arrowStartOffset: 0,
  };
}

const DARK_SQUARE_STYLE: CSSProperties = { backgroundColor: "var(--dk)" };
const LIGHT_SQUARE_STYLE: CSSProperties = { backgroundColor: "var(--lt)" };
const NOTATION_BASE: CSSProperties = { fontWeight: 800, fontSize: "clamp(8px, 1.9cqw, 13px)" };
// Coordinates take the color of the OTHER square color, as in the design.
const LIGHT_SQUARE_NOTATION_STYLE: CSSProperties = { ...NOTATION_BASE, color: "var(--dk)" };
const DARK_SQUARE_NOTATION_STYLE: CSSProperties = { ...NOTATION_BASE, color: "var(--lt)" };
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
 * up right after. Everything the library draws comes from this one snapshot,
 * so it never shows a mixture of two positions.
 */
const BoardCanvas = memo(function BoardCanvas({ options }: { options: Record<string, unknown> }) {
  const deferredOptions = useDeferredValue(options);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return <MemoizedChessboard options={deferredOptions as any} />;
});

const PROMOTION_PIECES = [
  ["q", "Vezir"],
  ["r", "Benteng"],
  ["b", "Gajah"],
  ["n", "Kuda"],
] as const;
type PromotionPiece = (typeof PROMOTION_PIECES)[number][0];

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

/**
 * Measures a container's rendered pixel width via ResizeObserver, starting at
 * 0. The board is never mounted while this reads 0 (see AnalysisBoard), which
 * avoids drawing it before its container has a real, laid-out size and gives
 * the on-board badge a width to position itself with.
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

/** A horizontal swipe longer than this (px), and clearly more sideways than up/down, steps the game. */
const SWIPE_DISTANCE = 44;
const SWIPE_DOMINANCE = 1.6;

/** In a game against the engine: whether the person may move in `fen` — their own turn, at the end of the game. */
function mayMoveInGame(fen: string): boolean {
  const game = useGameStore.getState();
  if (game.variation !== null || game.currentMoveIndex !== game.moveList.length - 1) return false;
  return fen.split(" ")[1] === usePlayStore.getState().humanColor;
}

export function AnalysisBoard() {
  const currentFen = useGameStore((s) => s.currentFen);
  const orientation = useGameStore((s) => s.orientation);
  const makeMove = useGameStore((s) => s.makeMove);
  const takeBack = useGameStore((s) => s.takeBack);
  const stepBackward = useGameStore((s) => s.stepBackward);
  const stepForward = useGameStore((s) => s.stepForward);
  // The move that led to the position on the board: the game's own ply, or
  // the "what if" line's move when one is open (see useViewedMove).
  const { entry: lastMove, analyzed: playedMove } = useViewedMove();
  const playedClassification = playedMove?.classification ?? null;

  const pieceSet = useBoardUiStore((s) => s.pieceSet);
  const boardColor = useBoardUiStore((s) => s.boardColor);
  const arrowStyle = useBoardUiStore((s) => s.arrowStyle);
  const showArrows = useBoardUiStore((s) => s.showArrows);
  const showBadges = useBoardUiStore((s) => s.showBadges);
  const showBestAlternative = useBoardUiStore((s) => s.showBestAlternative);
  const liveEngine = useBoardUiStore((s) => s.liveEngine);
  const showEngineArrows = useBoardUiStore((s) => s.showEngineArrows);
  const engineLines = useBoardUiStore((s) => s.engineLines);
  const liveEvaluation = useLiveEngineStore((s) => s.evaluation);

  const pieces = useMemo(() => getPieceSet(pieceSet), [pieceSet]);
  const palette = paletteOf(boardColor);
  const [containerRef, containerWidth] = useMeasuredWidth<HTMLDivElement>();

  // The tap-selected square. Kept together with the position it was chosen
  // in, and only honored while that same position is on the board — so a
  // selection never outlives a step/jump/branch. Derived during render
  // (the pattern the React docs recommend) rather than reset in an effect:
  // an effect that sets state after every navigation step makes React's dev
  // build report "Maximum update depth exceeded" while an arrow key is held.
  const [selection, setSelection] = useState<{ square: Square; fen: string } | null>(null);
  if (selection !== null && selection.fen !== currentFen) {
    setSelection(null);
  }
  const selectedSquare = selection !== null && selection.fen === currentFen ? selection.square : null;

  // Squares marked with a right-click (Chess.com's red squares). Like the
  // selection, they belong to one position and are dropped, while rendering,
  // the moment another is shown.
  const [marks, setMarks] = useState<{ fen: string; squares: readonly Square[] }>({
    fen: currentFen,
    squares: NO_SQUARES,
  });
  if (marks.fen !== currentFen) setMarks({ fen: currentFen, squares: NO_SQUARES });
  const markedSquares = marks.fen === currentFen ? marks.squares : NO_SQUARES;

  // Right-click is mapped to a square from the pointer position and the
  // board's own geometry: a plain press-and-release of the right button on ONE
  // square toggles its mark, while a right-drag (which the board turns into an
  // arrow) is left alone. A left press anywhere on the board clears the marks.
  const rightPressedOn = useRef<Square | null>(null);
  function squareUnderPointer(event: { clientX: number; clientY: number }): Square | null {
    const node = containerRef.current;
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return squareAtPoint(
      event.clientX - rect.left - node.clientLeft,
      event.clientY - rect.top - node.clientTop,
      node.clientWidth,
      orientation
    );
  }
  function preventBrowserMenu(event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault();
  }
  function handleBoardMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.button === 2) {
      rightPressedOn.current = squareUnderPointer(event);
    } else if (event.button === 0 && marks.squares.length > 0) {
      setMarks({ fen: currentFen, squares: NO_SQUARES });
    }
  }
  function handleBoardMouseUp(event: ReactMouseEvent<HTMLDivElement>) {
    if (event.button !== 2) return;
    const pressed = rightPressedOn.current;
    rightPressedOn.current = null;
    const released = squareUnderPointer(event);
    if (!pressed || pressed !== released) return;
    setMarks((previous) => {
      const base = previous.fen === currentFen ? previous.squares : NO_SQUARES;
      return {
        fen: currentFen,
        squares: base.includes(released) ? base.filter((square) => square !== released) : [...base, released],
      };
    });
  }

  // Touch: a horizontal swipe steps through the game. It never starts on a
  // piece the side to move could pick up, so it cannot fight a piece drag.
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    swipeStart.current = null;
    if (event.pointerType === "mouse") return;
    const square = squareUnderPointer(event);
    if (square) {
      try {
        const chess = new Chess(currentFen);
        const piece = chess.get(square);
        if (piece && piece.color === chess.turn()) return;
      } catch {
        return;
      }
    }
    swipeStart.current = { x: event.clientX, y: event.clientY };
  }
  function handlePointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) > SWIPE_DISTANCE && Math.abs(dx) > Math.abs(dy) * SWIPE_DOMINANCE) {
      // In a game against the engine the board belongs to the game; it is not stepped through.
      if (isPlayLocked()) return;
      stopPlayback();
      if (dx < 0) stepForward();
      else stepBackward();
    }
  }

  // v5 dropped the built-in promotion dialog. This always completes a
  // promotion as a queen immediately (so a drop never hangs waiting on a
  // picker), then offers a moment to change it — which takes that one move
  // back and replays it with a different piece. Kept with the position the
  // promotion produced, like `selection`, so it can never outlive it.
  // `deferred`: in a game against the engine the move is NOT made until a
  // piece is picked (a promotion cannot be taken back once the engine answers).
  const [promotionState, setPromotionState] = useState<{
    from: Square;
    to: Square;
    fen: string;
    deferred?: boolean;
  } | null>(null);
  if (promotionState !== null && promotionState.fen !== currentFen) {
    setPromotionState(null);
  }
  const pendingPromotion = promotionState !== null && promotionState.fen === currentFen ? promotionState : null;

  const attemptMove = useCallback(
    (from: Square, to: Square): boolean => {
      const promotes = isPawnPromotion(currentFen, from, to);
      if (isPlayLocked()) {
        // A game against the engine: only the person's own pieces, only on their turn, only on the latest position.
        if (!mayMoveInGame(currentFen)) return false;
        if (promotes) {
          try {
            const legal = new Chess(currentFen).moves({ square: from, verbose: true });
            if (!legal.some((m) => m.to === to)) return false;
          } catch {
            return false;
          }
          setPromotionState({ from, to, fen: currentFen, deferred: true });
          return false;
        }
      }
      const moved = makeMove(from, to, "q");
      setPromotionState(
        moved && promotes ? { from, to, fen: useGameStore.getState().currentFen } : null
      );
      return moved;
    },
    [currentFen, makeMove]
  );

  // react-chessboard v5's `onPieceDrop` payload shape isn't fully confirmed
  // from the docs available — typed loosely and read defensively, so a field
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
  // especially on mobile. Coexists with dragging: react-chessboard's own drag
  // handling never routes through this.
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
        if (piece && piece.color === chess.turn() && (!isPlayLocked() || mayMoveInGame(currentFen))) {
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
    if (pendingPromotion.deferred) {
      const { from, to } = pendingPromotion;
      setPromotionState(null);
      makeMove(from, to, piece);
      return;
    }
    // Take the queen promotion back (a move of the line being played), or — when
    // it was the game's own next move, which can't be taken back — step off it.
    if (!takeBack()) stepBackward();
    makeMove(pendingPromotion.from, pendingPromotion.to, piece);
    setPromotionState(null);
  }

  // Mistake training: a hint tints the piece to move (and the target once shown), and while a
  // question waits for its answer the engine's arrows stay off so they cannot give it away.
  const trainingHint = useTrainingBoardHint();
  const trainingHidesHints = useTrainingHidesHints();

  // Highlights: the last move played (its from-square yellow, its to-square in
  // the move's classification color), the tap-selected square, legal-move dots
  // (a ring around capturable squares, a dot on empty ones), and a pulsing red
  // glow behind the king in check — all as one squareStyles map.
  const squareStyles = useMemo(() => {
    const styles: Record<string, CSSProperties> = {};
    const merge = (square: string, style: CSSProperties) => {
      styles[square] = { ...styles[square], ...style };
    };

    if (lastMove) {
      merge(lastMove.from, { backgroundColor: LAST_MOVE_FROM_TINT, boxShadow: LAST_MOVE_RING });
      merge(lastMove.to, {
        backgroundColor: playedClassification
          ? `color-mix(in srgb, ${CLASSIFICATION_STYLES[playedClassification].color} var(--last-to-mix), transparent)`
          : LAST_MOVE_FROM_TINT,
        boxShadow: LAST_MOVE_RING,
      });
    }

    if (selectedSquare) {
      merge(selectedSquare, { backgroundColor: "var(--select-tint)" });
    }

    // Dark on purpose, whatever the board colors: a dot on an empty square, a
    // ring just inside the edges of a square that holds a capturable piece.
    legalTargets.forEach((square) => {
      merge(
        square,
        captureTargets.has(square)
          ? {
              backgroundImage:
                "radial-gradient(circle closest-side, transparent 76%, var(--legal-dot) 78%, var(--legal-dot) 94%, transparent 96%)",
            }
          : { backgroundImage: "radial-gradient(circle closest-side, var(--legal-dot) 0, var(--legal-dot) 32%, transparent 35%)" }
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
              merge(square, {
                backgroundImage: CHECK_GLOW,
                backgroundRepeat: "no-repeat",
                backgroundPosition: "center",
                backgroundSize: "100% 100%",
                animation: "check-pulse 1.1s var(--ease)",
              });
            }
          }
        }
      }
    } catch {
      // Defensive only — currentFen always comes from chess.js itself.
    }

    if (trainingHint) {
      merge(trainingHint.from, { backgroundColor: "rgba(129,182,76,0.6)" });
      if (trainingHint.to) merge(trainingHint.to, { backgroundColor: "rgba(129,182,76,0.45)" });
    }

    // Right-click marks go on last so they read over every other tint.
    for (const square of markedSquares) merge(square, { backgroundColor: MARK_COLOR });

    return styles;
  }, [lastMove, markedSquares, playedClassification, selectedSquare, legalTargets, captureTargets, currentFen, trainingHint]);

  // Arrows, in the design's order: when the move just played was flagged
  // (inaccuracy / mistake / miss / blunder) a green arrow for what should have
  // been played instead — the engine's best move in the position BEFORE it —
  // then an arrow for the move that was played, in its classification color.
  // Both obey "Panah langkah"; the green one also has its own eye toggle in
  // the coach card.
  const betterMoveUci =
    showArrows &&
    showBestAlternative &&
    playedMove &&
    playedMove.bestMoveSan &&
    ERROR_CLASSIFICATIONS.includes(playedMove.classification)
      ? (bestLineOf(playedMove.evalBefore)?.bestMoveUci ?? null)
      : null;
  const playedFrom = lastMove?.from;
  const playedTo = lastMove?.to;
  // The engine's recommendations come first so they sit UNDER the review's own
  // arrows. Only moves legal in this exact position are drawn (see engineArrows).
  const legalUci = useMemo(() => {
    try {
      return new Set(new Chess(currentFen).moves({ verbose: true }).map((m) => `${m.from}${m.to}`));
    } catch {
      return new Set<string>();
    }
  }, [currentFen]);
  const recommended = useMemo(
    () => (liveEngine && showEngineArrows && !trainingHidesHints ? engineArrows(liveEvaluation, currentFen, engineLines, legalUci) : []),
    [liveEngine, showEngineArrows, trainingHidesHints, liveEvaluation, currentFen, engineLines, legalUci]
  );

  const arrows = useMemo(() => {
    const drawn: Array<{ startSquare: Square; endSquare: Square; color: string }> = [];
    // Drawn from the weakest to the best so the best arrow ends up on top.
    for (const arrow of [...recommended].reverse()) {
      drawn.push({
        startSquare: arrow.from as Square,
        endSquare: arrow.to as Square,
        color: ENGINE_ARROW_COLORS[Math.min(arrow.rank, ENGINE_ARROW_COLORS.length) - 1]!,
      });
    }
    if (betterMoveUci && betterMoveUci.length >= 4) {
      drawn.push({
        startSquare: betterMoveUci.slice(0, 2) as Square,
        endSquare: betterMoveUci.slice(2, 4) as Square,
        color: BEST_ALTERNATIVE_ARROW_COLOR,
      });
    }
    if (trainingHint?.to) {
      drawn.push({
        startSquare: trainingHint.from as Square,
        endSquare: trainingHint.to as Square,
        color: BEST_ALTERNATIVE_ARROW_COLOR,
      });
    }
    if (showArrows && playedClassification && playedFrom && playedTo) {
      drawn.push({
        startSquare: playedFrom,
        endSquare: playedTo,
        color: CLASSIFICATION_STYLES[playedClassification].color,
      });
    }
    return drawn;
  }, [recommended, betterMoveUci, trainingHint, showArrows, playedClassification, playedFrom, playedTo]);

  const arrowOptions = useMemo(() => arrowOptionsFor(arrowStyle), [arrowStyle]);

  // Memoized so the board's `options` object only changes when something it
  // actually shows changes — otherwise every engine-progress tick of a running
  // scan would re-render the whole react-chessboard tree.
  const options = useMemo(
    () => ({
      position: currentFen,
      boardOrientation: orientation,
      pieces,
      allowDragging: true,
      showNotation: true,
      animationDurationInMs: 280,
      darkSquareStyle: DARK_SQUARE_STYLE,
      lightSquareStyle: LIGHT_SQUARE_STYLE,
      darkSquareNotationStyle: DARK_SQUARE_NOTATION_STYLE,
      lightSquareNotationStyle: LIGHT_SQUARE_NOTATION_STYLE,
      squareStyles,
      onPieceDrop: handlePieceDrop,
      onSquareClick: handleSquareClick,
      arrows,
      arrowOptions,
      // v5 moved "how a dragged piece looks" out of the per-piece render props
      // and into these two top-level options: a slightly lifted, shadowed piece
      // while held, and a faint ghost left on its origin square.
      draggingPieceStyle: DRAGGING_PIECE_STYLE,
      draggingPieceGhostStyle: DRAGGING_PIECE_GHOST_STYLE,
      id: "analysis-board",
    }),
    [currentFen, orientation, pieces, squareStyles, handlePieceDrop, handleSquareClick, arrows, arrowOptions]
  );

  const promotionColor = pendingPromotion?.to[1] === "8" ? "w" : "b";

  // Overlays that sit ON the board but outside its clipping box (the badge
  // pokes past the square's corner): plain absolutely-positioned elements
  // placed with squareOrigin() — react-chessboard doesn't need to know they
  // exist. Keyed per position, so each new move replays its little entrance
  // without anything left stranded on a previous move's square.
  const lastMoveTo = lastMove?.to;
  const origin =
    lastMoveTo && containerWidth > 0 ? squareOrigin(lastMoveTo, orientation, containerWidth) : null;
  const classColor = playedClassification ? CLASSIFICATION_STYLES[playedClassification].color : "#fff";
  const badgeSize = origin ? origin.size * 0.46 : 0;

  const wrapStyle = { "--lt": palette.light, "--dk": palette.dark } as CSSProperties;

  return (
    <div className="board-wrap" style={wrapStyle}>
      <EvalBar />
      <div
        ref={containerRef}
        className="board-clip"
        onMouseDown={handleBoardMouseDown}
        onMouseUp={handleBoardMouseUp}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          swipeStart.current = null;
        }}
        // No browser menu on the board: right-click is for marking squares.
        onContextMenu={preventBrowserMenu}
      >
        {containerWidth > 0 ? <BoardCanvas options={options} /> : <div className="shimmer h-full w-full" />}

        {pendingPromotion && (
          <div className="promotion-bar" role="group" aria-label="Ganti promosi">
            <span className="text-[var(--mu)]">{pendingPromotion.deferred ? "Pilih bidak promosi" : "Promosi ke vezir — ganti?"}</span>
            <div className="ml-auto flex gap-1">
              {PROMOTION_PIECES.map(([piece, name]) => (
                <button
                  key={piece}
                  type="button"
                  onClick={() => changePromotion(piece)}
                  aria-label={`Promosi ke ${name.toLowerCase()}`}
                  className="rounded-lg p-1 hover:bg-[var(--p2)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pieceSrc(pieceSet, `${promotionColor}${piece.toUpperCase()}`)} alt="" className="size-7" />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setPromotionState(null)}
              aria-label="Tutup"
              className="rounded-full px-1.5 text-[var(--mu)] hover:bg-[var(--p2)]"
            >
              &#10005;
            </button>
          </div>
        )}
      </div>

      {origin && lastMove?.captured && (
        <div
          key={`burst-${lastMove.fen}`}
          className="board-burst"
          style={{ left: origin.x, top: origin.y, width: origin.size, height: origin.size, "--bc": classColor } as CSSProperties}
          aria-hidden="true"
        />
      )}

      {showBadges && playedClassification && origin && (
        <div
          key={`badge-${lastMoveTo}-${lastMove?.fen}`}
          className={`board-badge${BADGE_RING.has(playedClassification) ? " fx" : ""}${BADGE_SHAKE.has(playedClassification) ? " bad" : ""}`}
          style={
            {
              left: origin.x + origin.size * 0.7,
              top: origin.y - origin.size * 0.16,
              width: badgeSize,
              height: badgeSize,
              "--bc": classColor,
            } as CSSProperties
          }
        >
          <ClassificationIcon classification={playedClassification} size={badgeSize} flat decorative />
        </div>
      )}
    </div>
  );
}
