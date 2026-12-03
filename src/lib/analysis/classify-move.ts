import { uciLineToSan } from "@/lib/engine/uci-to-san";
import type { EngineEvaluation, EngineLine, MoveClassification } from "@/types/chess";
import {
  PIECE_VALUE,
  capturedValue,
  isInCheck,
  isPieceSafe,
  parseFen,
  squareIndex,
  unsafePieces,
  type Board,
  type Color,
} from "./board-safety";
import { JUDGEMENT_WIN_PERCENT, lichessJudgement, povScoreOf } from "./lichess-judgement";
import { isBookMove } from "./opening-book";
import { lineWhiteWinPercent, winPercentFor, moveAccuracyFromLoss } from "./win-percent";

export interface ClassifyMoveInput {
  moverColor: "w" | "b";
  fenBefore: string;
  fenAfter: string;
  /** UCI form of the move actually played, e.g. "e2e4" or "e7e8q". */
  playedUci: string;
  /** Engine evaluation of the position before this move (multi-PV). */
  evalBefore: EngineEvaluation;
  /** Engine evaluation of the position after this move (multi-PV). */
  evalAfter: EngineEvaluation;
  /** 0-based ply index of this move within the game. */
  plyIndex: number;
  /** The opponent's own win%-lost on the move immediately before this one, if any. */
  previousMoveWinPercentLost: number | null;
}

export interface ClassifyMoveResult {
  classification: MoveClassification;
  winPercentBefore: number;
  winPercentAfter: number;
  /** Win% points this move gave up, as used for the labels. For the engine's
   *  own top move, search noise below the inaccuracy line is forgiven (see
   *  ENGINE_TOP_MOVE_NOISE_ALLOWANCE), so this can be 0 where the raw
   *  before-minus-after difference is a few points. */
  winPercentLost: number;
  /** Per-move accuracy from the RAW before-minus-after difference, i.e.
   *  exactly what Lichess would compute — no forgiveness applied. */
  moveAccuracy: number;
  isBestMove: boolean;
  bestMoveSan: string | null;
}

/**
 * Collaborators classifyMove can be given instead of its defaults. The
 * opening book replays hundreds of lines through chess.js when its module
 * loads, so tests hand in their own instead of depending on it.
 */
export interface ClassifyDeps {
  isBookMove: (fen: string, plyIndex: number) => boolean;
}

const DEFAULT_DEPS: ClassifyDeps = { isBookMove };

// ---------------------------------------------------------------------------
// How a move gets its label. Two layers, deliberately kept apart:
//
//  1. Lichess's verdict (lichess-judgement.ts): Inaccuracy / Mistake / Blunder
//     by Lichess's own thresholds and mate rules. Whatever Lichess would flag,
//     this app flags the same way.
//  2. Chess.com's vocabulary on top, for moves Lichess would NOT flag:
//     Book, Brilliant, Great, and Best / Excellent / Good — plus Miss, which
//     re-labels a flagged move when the opponent had just erred.
//
// Tunables below are the second layer. Win% is the mover's own probability
// (0-100) on the Lichess curve used everywhere else in this app (see
// win-percent.ts).
// ---------------------------------------------------------------------------

/** "Best or nearly best": a Brilliant/Great move may give up at most this much. */
const NEAR_BEST_MAX_LOSS = 2;

/** At or above this a position is "completely winning" — about +7 pawns
 *  (+700cp); this app's own cutoff. If even the SECOND-best move keeps you
 *  this far ahead, finding the best one wasn't critical. */
const COMPLETELY_WINNING = 93;

/** A critical move must leave the mover no worse than equal ("you should not
 *  be in a bad position after a Brilliant move"). */
const CRITICAL_MIN_WIN_AFTER = 50;

/** Great: the runner-up move must be at least this many win% points worse
 *  than the best one — where Lichess starts calling a move a Mistake, so
 *  passing up the best move would have been a real error. This app's own
 *  threshold. */
const GREAT_MIN_GAP = 10;

/** Miss: the opponent's previous move must have cost them at least this much
 *  (a "mistake" or worse) for there to have been an error to punish. */
const MISS_MIN_OPPONENT_ERROR = 10;

/** Chess.com's "winning position" line, shared with nothing else here but
 *  named so the Miss rule reads like its definition. */
const WINNING_ABOVE = 70;

/** A sacrificed piece must be worth at least a minor piece. */
const MIN_SACRIFICE_VALUE = 3;

function lineAt(evaluation: EngineEvaluation, multipv: number): EngineLine | null {
  return evaluation.lines.find((l) => l.multipv === multipv) ?? null;
}

/**
 * The preliminary gate Brilliant and Great share (Chess.com: "moves that were
 * critical to the outcome"). The checks are modelled on the "critical
 * candidate" gate open-source Chess.com-style classifiers use, and are this
 * app's own implementation. A move cannot be critical if:
 *  - there was nothing to find: it was the only legal move;
 *  - it answered a check (forced, no ingenuity required);
 *  - it is a queen promotion (too obvious);
 *  - it leaves the mover worse than equal afterwards;
 *  - the mover was completely winning even with the second-best move.
 */
function isCriticalCandidate(args: {
  hasEvaluations: boolean;
  isOnlyMove: boolean;
  inCheckBefore: boolean;
  promotion: string | null;
  winPercentAfter: number;
  secondWinPercent: number | null;
}): boolean {
  if (!args.hasEvaluations) return false;
  if (args.isOnlyMove) return false;
  if (args.inCheckBefore) return false;
  if (args.promotion === "q") return false;
  if (args.winPercentAfter < CRITICAL_MIN_WIN_AFTER) return false;
  if (args.secondWinPercent !== null && args.secondWinPercent >= COMPLETELY_WINNING) return false;
  return true;
}

/** Did the move capture something the opponent had simply left hanging? */
function capturesFreeMaterial(board: Board, playedUci: string, moverColor: Color): boolean {
  const to = squareIndex(playedUci.slice(2, 4));
  const target = to >= 0 ? board.squares[to] : null;
  if (!target || target.color === moverColor || target.type === "k") return false;
  return !isPieceSafe(board, { ...target, square: to });
}

/**
 * "Great": a move that was critical to the outcome — the best move by a wide
 * margin, i.e. the runner-up would have been clearly worse (turning a losing
 * position into an equal one, an equal one into a winning one, or finding the
 * only good move all show up as a big gap between the engine's #1 and #2).
 * Grabbing free material doesn't count: that's too easy to find.
 *
 * NOTE this compares the best line with the SECOND-best line. It used to also
 * accept a "tier swing" between the position before and after the move, but
 * for a best move those two evaluations are the same number by construction,
 * so that clause only ever measured search noise at a tier boundary.
 */
function checkGreat(args: {
  critical: boolean;
  winPercentLost: number;
  winPercentBefore: number;
  secondWinPercent: number | null;
  capturesFreeMaterial: boolean;
}): boolean {
  if (!args.critical) return false;
  if (args.winPercentLost > NEAR_BEST_MAX_LOSS) return false;
  if (args.capturesFreeMaterial) return false;
  if (args.secondWinPercent === null) return false;
  return args.winPercentBefore - args.secondWinPercent >= GREAT_MIN_GAP;
}

/**
 * "Brilliant": a good piece sacrifice (Chess.com: "a Brilliant move is when
 * you find a good piece sacrifice"). On top of the shared critical-move gate
 * and being best or nearly best:
 *
 *  - the move leaves a piece worth 3+ en prise that wasn't before (pieces
 *    worth no more than whatever the move just captured are a willing trade,
 *    not a sacrifice; a move that only rescues a hanging piece is not one
 *    either);
 *  - and the sacrifice is real — the engine's own best reply captures a piece.
 *
 * "Is this piece en prise" is a static attackers/defenders count (see
 * board-safety.ts), the same simplification open-source Chess.com-style
 * classifiers make; the engine's evaluation, which gates everything above,
 * is what says the sacrifice actually works.
 *
 * (This used to test whether the mover's *material balance* dropped right
 * after the move. A move can never lower its own side's material — only the
 * reply can — so that test could not pass and Brilliant never appeared.)
 */
function checkBrilliant(args: {
  critical: boolean;
  winPercentLost: number;
  promotion: string | null;
  playedUci: string;
  moverColor: Color;
  boardBefore: Board;
  boardAfter: Board;
  replyUci: string | null;
}): boolean {
  const { critical, winPercentLost, promotion, playedUci, moverColor, boardBefore, boardAfter, replyUci } = args;
  if (!critical || promotion) return false;
  if (winPercentLost > NEAR_BEST_MAX_LOSS) return false;

  const from = squareIndex(playedUci.slice(0, 2));
  const to = squareIndex(playedUci.slice(2, 4));
  const traded = capturedValue(boardBefore, playedUci);

  const hangingBefore = unsafePieces(boardBefore, moverColor, traded);
  const hangingAfter = unsafePieces(boardAfter, moverColor, traded);

  // Something that wasn't hanging before is hanging now. (A piece that moved
  // is followed to its new square, so relocating an already-hanging piece
  // doesn't count as newly hanging.)
  const newlyHanging = hangingAfter.filter((piece) => {
    const origin = piece.square === to ? from : piece.square;
    return !hangingBefore.some((before) => before.square === origin);
  });
  if (newlyHanging.length === 0) return false;

  // Merely moving a piece out of danger isn't a sacrifice.
  if (hangingAfter.length < hangingBefore.length) return false;

  // The sacrifice has to be accepted: the opponent's best reply takes a piece.
  if (!replyUci) return false;
  const victim = boardAfter.squares[squareIndex(replyUci.slice(2, 4))];
  return (
    victim !== null &&
    victim !== undefined &&
    victim.color === moverColor &&
    victim.type !== "k" &&
    PIECE_VALUE[victim.type] >= MIN_SACRIFICE_VALUE
  );
}

/**
 * A move the engine itself picked (the played move IS the first move of
 * its own principal variation for the position before it) can't have been
 * a real loss — by definition the engine believes nothing is better. Any
 * measured drop is just two separate depth-limited searches (the parent
 * position's best line vs. the child position's own search, one ply
 * deeper) disagreeing slightly — and at browser-engine depths that
 * disagreement is routine noise, enough on its own to score a player who
 * only ever plays the engine's top move well under 100% and to label an
 * engine-recommended move "Excellent"/"Good" when the label for "Best"
 * literally reads "the engine's top choice".
 *
 * So up to this many win-percent points of drop are treated as search
 * noise *for that engine-top move only*. Anything larger is left exactly as
 * measured — those are the discrepancies worth a deeper re-check (see
 * isCriticalPly in analyze-game.ts), not noise. The line is deliberately
 * the same 5-point boundary that separates "Good" from "Inaccuracy" in
 * baseTierFromLoss, so this can never launder a real inaccuracy into a
 * "Best" — it only stops noise below the inaccuracy line from demoting a
 * move the engine itself recommended.
 *
 * This is the one place the LABELS depart from a pure "before-eval minus
 * after-eval" reading (which is otherwise exactly Lichess's method); it
 * exists to compensate for shallow search, not to flatter anyone. It applies
 * strictly below the line, because Lichess flags an Inaccuracy from exactly 5
 * points. It does NOT touch the accuracy score: moveAccuracy and the game
 * accuracy are built from the raw difference, as Lichess builds them.
 */
const ENGINE_TOP_MOVE_NOISE_ALLOWANCE = JUDGEMENT_WIN_PERCENT.inaccuracy;

/**
 * Where a move lands by the win% it gave up. From the inaccuracy line up this
 * is Lichess's own scale (5 / 10 / 15 points, see lichess-judgement.ts); below
 * it the Chess.com vocabulary takes over — Best, Excellent (up to Chess.com's
 * 0.02 expected points) and Good.
 */
export function baseTierFromLoss(winPercentLost: number): MoveClassification {
  if (winPercentLost >= JUDGEMENT_WIN_PERCENT.blunder) return "blunder";
  if (winPercentLost >= JUDGEMENT_WIN_PERCENT.mistake) return "mistake";
  if (winPercentLost >= JUDGEMENT_WIN_PERCENT.inaccuracy) return "inaccuracy";
  if (winPercentLost < 0.5) return "best";
  if (winPercentLost <= 2) return "excellent";
  return "good";
}

/**
 * Classifies one move. Priority, highest first (this app's ordering,
 * modelled on Chess.com's Game Review): an opening-book move is recognised
 * BEFORE anything else looks at the engine:
 *
 *   Book > Brilliant > Great > Best / Excellent / Good > Miss >
 *   Inaccuracy / Mistake / Blunder
 *
 * (Book used to sit below Best/Excellent/Good, which meant an ordinary
 * theory move — always "best" or close — got the engine label and Book only
 * appeared on moves the engine disliked.)
 */
export function classifyMove(input: ClassifyMoveInput, deps: ClassifyDeps = DEFAULT_DEPS): ClassifyMoveResult {
  const {
    moverColor,
    fenBefore,
    fenAfter,
    playedUci,
    evalBefore,
    evalAfter,
    plyIndex,
    previousMoveWinPercentLost,
  } = input;

  const best = lineAt(evalBefore, 1);
  const second = lineAt(evalBefore, 2);
  const resultLine = lineAt(evalAfter, 1);

  const whiteWinBefore = best ? lineWhiteWinPercent(best) : 50;
  // A missing "after" line means we simply don't know what the move led to
  // (a scan that was cancelled mid-position, an engine hiccup) — NOT that the
  // position is 50/50. Defaulting to 50 here used to turn "no data" into a
  // fabricated swing (100% -> 50% = a "Blunder") for whoever was winning.
  // Fall back to "the move changed nothing" instead: an unknown result must
  // never be able to punish a move. (A genuinely finished game — checkmate or
  // stalemate — is not "missing": the engine client returns it as a proper
  // terminal line, see EngineLine.terminal.)
  const whiteWinAfter = resultLine ? lineWhiteWinPercent(resultLine) : whiteWinBefore;
  const winPercentBefore = winPercentFor(moverColor, whiteWinBefore);
  const winPercentAfter = winPercentFor(moverColor, whiteWinAfter);
  const isBestMove = best?.bestMoveUci != null && best.bestMoveUci === playedUci;
  const rawWinPercentLost = Math.max(0, winPercentBefore - winPercentAfter);
  const winPercentLost =
    isBestMove && rawWinPercentLost < ENGINE_TOP_MOVE_NOISE_ALLOWANCE ? 0 : rawWinPercentLost;
  // Accuracy is Lichess's own: the raw before-minus-after difference, with no
  // forgiveness for search noise (see ENGINE_TOP_MOVE_NOISE_ALLOWANCE).
  const moveAccuracy = moveAccuracyFromLoss(rawWinPercentLost);

  const bestMoveSan =
    !isBestMove && best?.bestMoveUci ? uciLineToSan(fenBefore, [best.bestMoveUci], 1) || null : null;

  // Lichess's verdict first: it also knows about a lost or created forced mate,
  // which the win% alone cannot see. The loss bands cover what it doesn't flag.
  const judgement =
    best && resultLine ? lichessJudgement(povScoreOf(best, moverColor), povScoreOf(resultLine, moverColor)) : null;
  const baseTier: MoveClassification = judgement ?? baseTierFromLoss(winPercentLost);
  // Brilliant / Great / Best / Excellent / Good are for moves Lichess would not flag.
  const unflagged = baseTier === "best" || baseTier === "excellent" || baseTier === "good";

  // ---- context for the special classes
  const boardBefore = parseFen(fenBefore);
  const boardAfter = parseFen(fenAfter);
  const promotion = playedUci.length > 4 ? playedUci.slice(4) : null;
  // Stockfish reports fewer lines than MultiPV when there aren't that many
  // legal moves, so "no second line" means the mover had exactly one move.
  const isOnlyMove = best !== null && second === null;
  const secondWinPercent = second ? winPercentFor(moverColor, lineWhiteWinPercent(second)) : null;

  const critical = isCriticalCandidate({
    hasEvaluations: best !== null && resultLine !== null,
    isOnlyMove,
    inCheckBefore: isInCheck(boardBefore, moverColor),
    promotion,
    winPercentAfter,
    secondWinPercent,
  });

  const qualifiesBook = deps.isBookMove(fenAfter, plyIndex);
  const qualifiesBrilliant = checkBrilliant({
    critical,
    winPercentLost,
    promotion,
    playedUci,
    moverColor,
    boardBefore,
    boardAfter,
    replyUci: resultLine?.bestMoveUci ?? null,
  });
  const qualifiesGreat = checkGreat({
    critical,
    winPercentLost,
    winPercentBefore,
    secondWinPercent,
    capturesFreeMaterial: capturesFreeMaterial(boardBefore, playedUci, moverColor),
  });

  // Miss (Chess.com): "you fail to capitalize on your opponent's mistake and
  // miss the opportunity to gain a winning position, often resulting in an
  // equal or worse outcome" — the opponent just erred, a winning position was
  // there for the taking, and after this move it no longer is.
  const opponentJustErred =
    previousMoveWinPercentLost !== null && previousMoveWinPercentLost >= MISS_MIN_OPPONENT_ERROR;
  const squanderedWin = winPercentBefore > WINNING_ABOVE && winPercentAfter <= WINNING_ABOVE;
  const qualifiesMiss = opponentJustErred && squanderedWin && !unflagged;

  let classification: MoveClassification;
  if (qualifiesBook) classification = "book";
  else if (unflagged && qualifiesBrilliant) classification = "brilliant";
  else if (unflagged && qualifiesGreat) classification = "great";
  else if (unflagged) classification = baseTier;
  else if (qualifiesMiss) classification = "miss";
  else classification = baseTier;

  return {
    classification,
    winPercentBefore,
    winPercentAfter,
    winPercentLost,
    moveAccuracy,
    isBestMove,
    bestMoveSan,
  };
}
