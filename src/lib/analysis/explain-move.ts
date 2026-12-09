import { Chess, type Square } from "chess.js";

import { formatLineEval } from "@/lib/engine/format-eval";
import type { AnalyzedMove, EngineEvaluation, EngineLine, MoveClassification, MoveListEntry } from "@/types/chess";
import { PIECE_VALUE, type PieceType } from "./board-safety";
import { materialBalance } from "./material";
import { lineWhiteWinPercent, winPercentFor } from "./win-percent";

/**
 * "Why is this move brilliant?" — what the engine already said, as facts and
 * as lines to play out.
 *
 * Chess.com's Game Review only STAMPS a move (Brilliant, Great, ...); the
 * reason is a paid coach feature there, and Lichess has no such label at all.
 * Neither engine writes the reason down, so none can be copied: what this file
 * does is read the facts OFF the review's own data. Everything below is derived
 * from three things that the review already stored for the move:
 *
 *  - the engine's lines for the position BEFORE it (MultiPV: the best move and
 *    the runner-up), which say what the alternatives were worth;
 *  - the engine's lines for the position AFTER it, whose first line is the
 *    opponent's best reply and the continuation that follows — the piece it
 *    takes, the material along the way, a mate when there is one;
 *  - the win% the classifier measured.
 *
 * Replaying those lines with chess.js (never guessing at moves) gives the
 * facts. No sentences are written from them: the engine does not say WHY a
 * sacrifice works (an attack, a pin, a passed pawn), only that it does and how,
 * so each line is returned as moves that can be played out on the board (see
 * ExplainedLine) and the person judges it by looking.
 */

/** The labels that get an explanation. */
export const EXPLAINED_CLASSIFICATIONS: readonly MoveClassification[] = ["brilliant", "great"];

/** How many plies of an engine line are replayed: for the material count, and for the line offered to the board. */
export const LINE_PLIES = 10;

export type ExplainedLineId = "accepted" | "declined" | "alternative";

/** A line of play the person can step through on the board, starting from a position of the game. */
export interface ExplainedLine {
  id: ExplainedLineId;
  /** What the line shows, e.g. "Jika lawan memakannya". */
  title: string;
  /** The line the way a score sheet writes it: "13... Nxb8 14. Rd8#". */
  text: string;
  /** The engine's score for the line, White's point of view ("+1.20", "M3"). */
  score: string;
  /** Ply of the game the line branches from (-1 = the start position) and the position there. */
  branchIndex: number;
  baseFen: string;
  moves: MoveListEntry[];
  /** The explained move's own ply — where "back to the game" lands. */
  returnTo: number;
}

/** A piece of the mover's that the engine expects the opponent to take. */
export interface Sacrifice {
  piece: PieceType;
  square: string;
  /** Material value of the piece (pawn 1, minor piece 3, rook 5, queen 9). */
  value: number;
  /** The engine's best reply, the capture. */
  replySan: string;
  /** Value of whatever the move itself captured (0 when it captured nothing). */
  traded: number;
  /** `value` minus `traded`: what the move really costs. */
  net: number;
}

export interface MaterialSwing {
  /** Mover's material minus the opponent's: before the move, then after each ply of the line (the move itself first). */
  balances: number[];
  /** How far below the starting balance the mover sinks at the lowest point (0 = never). */
  deficit: number;
  /** The move of the line that brings the balance back to the start (score-sheet form), when one does. */
  regainedBy: string | null;
  /** How many plies of the engine's reply line the balance was followed over. */
  plies: number;
}

/** The best other move of the position, and what it was worth. */
export interface Alternative {
  /** "runner-up": the engine's second choice (the played move is its first). "engine-top": the engine's first choice, which was not played. */
  kind: "runner-up" | "engine-top";
  san: string;
  uci: string;
  /** Mover's win% after it, and the win% points between it and the played move (always >= 0). */
  winPercent: number;
  gap: number;
}

export interface ExplanationFacts {
  sacrifice: Sacrifice | null;
  material: MaterialSwing;
  /** The move itself gives checkmate. */
  checkmate: boolean;
  /** The engine sees a forced mate for the mover after the move: moves to mate (White's-view convention of EngineLine.mate, flipped to the mover). */
  mateIn: number | null;
  alternative: Alternative | null;
}

export interface MoveExplanation {
  classification: "brilliant" | "great";
  /** Lines to play out on the board to see the reasons for oneself. */
  lines: ExplainedLine[];
  facts: ExplanationFacts;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function valueOf(type: string | undefined): number {
  return type !== undefined && type in PIECE_VALUE ? PIECE_VALUE[type as PieceType] : 0;
}

function lineAt(evaluation: EngineEvaluation, multipv: number): EngineLine | null {
  return evaluation.lines.find((line) => line.multipv === multipv) ?? null;
}

/** The lines of an evaluation, best first. */
function sortedLines(evaluation: EngineEvaluation): EngineLine[] {
  return [...evaluation.lines].sort((a, b) => a.multipv - b.multipv);
}

/**
 * Replays UCI moves from `fen` and returns each as the entry the game store
 * keeps for a played move (so the result can be opened on the board as is).
 * Stops at the first move that is not legal — engine output should never have
 * one, but a display helper must not throw — and after `maxPlies` moves.
 */
export function playLine(fen: string, ucis: readonly string[], maxPlies: number = LINE_PLIES): MoveListEntry[] {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return [];
  }

  const entries: MoveListEntry[] = [];
  for (const uci of ucis.slice(0, maxPlies)) {
    const color = chess.turn();
    const moveNumber = Number.parseInt(chess.fen().split(" ")[5] ?? "1", 10) || 1;
    try {
      const move = chess.move({
        from: uci.slice(0, 2) as Square,
        to: uci.slice(2, 4) as Square,
        promotion: uci.length > 4 ? uci.slice(4, 5) : undefined,
      });
      if (!move) break;
      entries.push({
        moveNumber,
        color,
        san: move.san,
        fen: chess.fen(),
        from: move.from,
        to: move.to,
        captured: move.captured,
        promotion: move.promotion,
      });
    } catch {
      break;
    }
  }
  return entries;
}

/** One move the way a score sheet writes it: "13. Rxd7" for White, "13... Nxd7" for Black. */
export function moveLabel(entry: Pick<MoveListEntry, "moveNumber" | "color" | "san">): string {
  return `${entry.moveNumber}${entry.color === "w" ? "." : "..."} ${entry.san}`;
}

/** A whole line: numbers on White's moves (and on a first move by Black), nothing on the rest. */
export function lineText(entries: readonly MoveListEntry[]): string {
  return entries.map((entry, index) => (entry.color === "w" || index === 0 ? moveLabel(entry) : entry.san)).join(" ");
}

/** Where the square of the piece an en passant capture takes is (it is not the landing square). */
function victimSquare(entry: MoveListEntry, fenBeforeCapture: string): string {
  if (entry.captured !== "p") return entry.to;
  try {
    if (new Chess(fenBeforeCapture).get(entry.to)) return entry.to;
  } catch {
    return entry.to;
  }
  return `${entry.to[0]}${entry.from[1]}`;
}

// ---------------------------------------------------------------------------
// The facts
// ---------------------------------------------------------------------------

function findSacrifice(move: AnalyzedMove, reply: MoveListEntry | undefined): Sacrifice | null {
  if (!reply || reply.captured === undefined) return null;
  const piece = reply.captured as PieceType;
  if (!(piece in PIECE_VALUE) || piece === "k") return null;
  const value = valueOf(piece);
  const traded = valueOf(move.captured);
  return {
    piece,
    square: victimSquare(reply, move.fen),
    value,
    replySan: reply.san,
    traded,
    net: value - traded,
  };
}

/** Mover's material minus the opponent's in `fen`. */
function moverBalance(fen: string, color: "w" | "b"): number {
  const balance = materialBalance(fen);
  return color === "w" ? balance : -balance;
}

function followMaterial(move: AnalyzedMove, fenBefore: string, reply: readonly MoveListEntry[]): MaterialSwing {
  const chain: readonly MoveListEntry[] = [move, ...reply];
  const balances = [moverBalance(fenBefore, move.color), ...chain.map((entry) => moverBalance(entry.fen, move.color))];
  const start = balances[0] ?? 0;

  let lowest = start;
  let lowestAt = 0;
  balances.forEach((balance, index) => {
    if (balance < lowest) {
      lowest = balance;
      lowestAt = index;
    }
  });
  const deficit = start - lowest;

  let regainedBy: string | null = null;
  if (deficit > 0) {
    for (let index = lowestAt + 1; index < balances.length; index++) {
      if ((balances[index] ?? 0) >= start) {
        const entry = chain[index - 1];
        regainedBy = entry ? moveLabel(entry) : null;
        break;
      }
    }
  }
  return { balances, deficit, regainedBy, plies: reply.length };
}

/**
 * The best move of the position other than the one played — the engine's
 * runner-up when the played move is its first choice, otherwise its first
 * choice — with the engine line it came from.
 */
function findAlternative(move: AnalyzedMove, fenBefore: string): { alternative: Alternative; line: EngineLine } | null {
  const playedUci = `${move.from}${move.to}${move.promotion ?? ""}`;
  const lines = sortedLines(move.evalBefore);
  const top = lines[0];
  if (!top) return null;

  const playedIsTop = top.bestMoveUci === playedUci;
  const other = lines.find((line) => line.bestMoveUci !== null && line.bestMoveUci !== playedUci);
  if (!other?.bestMoveUci) return null;

  const otherWin = winPercentFor(move.color, lineWhiteWinPercent(other));
  const playedWin = playedIsTop ? move.winPercentBefore : move.winPercentAfter;
  return {
    line: other,
    alternative: {
      kind: playedIsTop ? "runner-up" : "engine-top",
      san: playLine(fenBefore, [other.bestMoveUci], 1)[0]?.san ?? other.bestMoveUci,
      uci: other.bestMoveUci,
      winPercent: otherWin,
      gap: Math.abs(playedWin - otherWin),
    },
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function explainedLine(args: {
  id: ExplainedLineId;
  title: string;
  engineLine: EngineLine;
  baseFen: string;
  branchIndex: number;
  returnTo: number;
  moves: MoveListEntry[];
}): ExplainedLine {
  const { id, title, engineLine, baseFen, branchIndex, returnTo, moves } = args;
  return { id, title, text: lineText(moves), score: formatLineEval(engineLine), branchIndex, baseFen, moves, returnTo };
}

/**
 * Explains a Brilliant or Great move from the engine data stored with it.
 * Returns null for any other label, which has nothing special to explain.
 *
 * `fenBefore` is the position the move was played from and `plyIndex` the
 * move's index in the game (the lines it returns branch from the game at
 * `plyIndex` — after the move — or `plyIndex - 1` — before it).
 */
export function explainMove(move: AnalyzedMove, fenBefore: string, plyIndex: number): MoveExplanation | null {
  const classification = move.classification;
  if (classification !== "brilliant" && classification !== "great") return null;

  const afterBest = lineAt(move.evalAfter, 1);
  const afterSecond = lineAt(move.evalAfter, 2);

  // What follows the move: the engine's best line, played out from the position after it.
  const reply = afterBest && !afterBest.terminal ? playLine(move.fen, afterBest.pv) : [];
  const sacrifice = findSacrifice(move, reply[0]);
  const material = followMaterial(move, fenBefore, reply);

  let checkmate = false;
  try {
    checkmate = new Chess(move.fen).isCheckmate();
  } catch {
    checkmate = false;
  }
  const moverMate = afterBest && afterBest.mate !== null ? (move.color === "w" ? afterBest.mate : -afterBest.mate) : null;
  const mateIn = moverMate !== null && moverMate > 0 ? moverMate : null;

  const found = findAlternative(move, fenBefore);
  const alternative = found?.alternative ?? null;

  const facts: ExplanationFacts = { sacrifice, material, checkmate, mateIn, alternative };

  const lines: ExplainedLine[] = [];
  if (afterBest && reply.length > 0) {
    lines.push(
      explainedLine({
        id: "accepted",
        title: sacrifice ? "Jika lawan memakannya" : "Lanjutan terbaik mesin",
        engineLine: afterBest,
        baseFen: move.fen,
        branchIndex: plyIndex,
        returnTo: plyIndex,
        moves: reply,
      })
    );
  }

  // The opponent leaves the sacrifice alone: the engine's second-best reply, when it really does.
  if (sacrifice && afterSecond && !afterSecond.terminal) {
    const declined = playLine(move.fen, afterSecond.pv);
    const first = declined[0];
    if (first && first.to !== sacrifice.square) {
      lines.push(
        explainedLine({
          id: "declined",
          title: "Jika lawan tidak memakannya",
          engineLine: afterSecond,
          baseFen: move.fen,
          branchIndex: plyIndex,
          returnTo: plyIndex,
          moves: declined,
        })
      );
    }
  }

  // What the mover would have had without this move.
  if (found && alternative) {
    const instead = playLine(fenBefore, found.line.pv);
    if (instead.length > 0) {
      lines.push(
        explainedLine({
          id: "alternative",
          title:
            alternative.kind === "runner-up" ? `Jika bukan langkah ini: ${alternative.san}` : `Pilihan pertama mesin: ${alternative.san}`,
          engineLine: found.line,
          baseFen: fenBefore,
          branchIndex: plyIndex - 1,
          returnTo: plyIndex,
          moves: instead,
        })
      );
    }
  }

  return {
    classification,
    lines,
    facts,
  };
}
