/**
 * Tests for the annotated PGN export (pgn-export.ts): the exact text it writes
 * for a small game, the eval tags and glyphs, move numbering around comments,
 * header handling (escaping, custom start, result), and line wrapping.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { analysed, line } from "@/lib/analysis/analyzed-move-fixture";
import {
  evalTag,
  exportAnnotatedPgn,
  gameResult,
  moveComment,
  moveNote,
  nagOf,
  pgnFileName,
  type PgnExportInput,
} from "@/lib/analysis/pgn-export";
import type { AnalyzedMove, MoveClassification, MoveListEntry } from "@/types/chess";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

function entry(moveNumber: number, color: "w" | "b", san: string): MoveListEntry {
  return { moveNumber, color, san, fen: "x", from: "e2", to: "e4" };
}

const GAME: MoveListEntry[] = [entry(1, "w", "e4"), entry(1, "b", "e5"), entry(2, "w", "Qh5")];

/** 1. e4 (book, +0.25)  1... e5 (good, +0.30)  2. Qh5 (a blunder, -3.00: Nf3 was best). */
function analysedGame(): AnalyzedMove[] {
  return [
    analysed({ moveNumber: 1, color: "w", san: "e4", classification: "book" }, line({ cp: 20 }), line({ cp: 25 })),
    analysed({ moveNumber: 1, color: "b", san: "e5", classification: "good" }, line({ cp: 25 }), line({ cp: 30 })),
    analysed({ moveNumber: 2, color: "w", san: "Qh5", classification: "blunder", bestMoveSan: "Nf3" }, line({ cp: 30 }), line({ cp: -300 })),
  ];
}

const input = (over: Partial<PgnExportInput> = {}): PgnExportInput => ({
  startFen: START,
  moveList: GAME,
  moves: analysedGame(),
  ...over,
});

// ---------------------------------------------------------------------------
// The text of a whole export
// ---------------------------------------------------------------------------

test("export: the exact text for a small analysed game", () => {
  const pgn = exportAnnotatedPgn(
    input({
      headers: { Event: "Casual", Date: "2026.11.25", White: "Alice", Black: "Bob", Result: "*" },
      annotator: "Ply + Stockfish",
    })
  );
  assert.equal(
    pgn,
    [
      '[Event "Casual"]',
      '[Site "?"]',
      '[Date "2026.11.25"]',
      '[Round "?"]',
      '[White "Alice"]',
      '[Black "Bob"]',
      '[Result "*"]',
      '[Annotator "Ply + Stockfish"]',
      "",
      "1. e4 { [%eval 0.25] } 1... e5 { [%eval 0.30] } 2. Qh5 $4",
      "{ [%eval -3.00] Blunder. Nf3 was best. } *",
      "",
    ].join("\n")
  );
});

test("export: a game that was not analysed is plain movetext, with no repeated Black move numbers", () => {
  const pgn = exportAnnotatedPgn(input({ moves: [] }));
  assert.ok(pgn.endsWith("\n\n1. e4 e5 2. Qh5 *\n"), pgn);
});

test("export: Black's move number is written after a comment, and only then", () => {
  const moveList = [entry(1, "w", "e4"), entry(1, "b", "e5"), entry(2, "w", "Nf3"), entry(2, "b", "Nc6")];
  // Only White's first move has a comment; everything after it is plain.
  const moves = [
    analysed({ moveNumber: 1, color: "w", san: "e4", classification: "best" }, line(), line({ cp: 20 })),
  ];
  const movetext = exportAnnotatedPgn({ startFen: START, moveList, moves }).split("\n\n")[1];
  assert.equal(movetext, "1. e4 { [%eval 0.20] } 1... e5 2. Nf3 Nc6 *\n");
});

test("export: comments only for the analysed moves of a review that is still running", () => {
  const pgn = exportAnnotatedPgn(input({ moves: analysedGame().slice(0, 2) }));
  assert.ok(pgn.includes("1. e4 { [%eval 0.25] } 1... e5 { [%eval 0.30] } 2. Qh5 *"), pgn);
});

test("export: wrapping changes only whitespace, and a token longer than the width gets a line to itself", () => {
  const long: MoveListEntry[] = [];
  const moves: AnalyzedMove[] = [];
  for (let i = 0; i < 24; i++) {
    const color = i % 2 === 0 ? "w" : "b";
    const san = ["Nf3", "Nc6", "Bb5", "a6", "Ba4", "Nf6"][i % 6] as string;
    const flagged = i === 5;
    long.push(entry(Math.floor(i / 2) + 1, color, san));
    moves.push(
      analysed(
        { moveNumber: Math.floor(i / 2) + 1, color, san, classification: flagged ? "mistake" : "good", bestMoveSan: flagged ? "d4" : null },
        line({ cp: 10 * i }),
        line({ cp: 10 * i + 7 })
      )
    );
  }
  const WIDTH = 20;
  const wide = exportAnnotatedPgn({ startFen: START, moveList: long, moves, lineWidth: 100000 });
  const narrow = exportAnnotatedPgn({ startFen: START, moveList: long, moves, lineWidth: WIDTH });
  const movetextOf = (pgn: string) => pgn.split("\n\n")[1] ?? "";
  assert.equal(movetextOf(wide).trimEnd().split("\n").length, 1, "unwrapped, the movetext is one line");
  assert.equal(movetextOf(narrow).replace(/\s+/g, " ").trim(), movetextOf(wide).replace(/\s+/g, " ").trim());

  const lines = movetextOf(narrow).trimEnd().split("\n");
  assert.ok(lines.length > 10, "it really wrapped");
  const isOneToken = (text: string) => /^\{[^}]*\}$/.test(text) || !/\s/.test(text);
  for (const wrapped of lines) {
    assert.ok(wrapped.length <= WIDTH || isOneToken(wrapped), `a line over ${WIDTH} columns that is not a single token: ${wrapped}`);
  }
  // The one comment longer than the width (the flagged move's) is on a line of its own, whole.
  assert.ok(lines.includes("{ [%eval 0.57] Mistake. d4 was best. }"), lines.join("\n"));
});

test("export: a line may be exactly as wide as the limit, and no wider", () => {
  const two = [entry(1, "w", "e4"), entry(1, "b", "e5")]; // the movetext tokens are "1. e4", "e5" and "*"
  const movetext = (lineWidth: number) => exportAnnotatedPgn({ startFen: START, moveList: two, moves: [], lineWidth }).split("\n\n")[1];
  assert.equal(movetext(10), "1. e4 e5 *\n", "ten columns is exactly what '1. e4 e5 *' needs");
  assert.equal(movetext(9), "1. e4 e5\n*\n", "one column less and the result moves to the next line");
});

// ---------------------------------------------------------------------------
// Glyphs, tags, sentences
// ---------------------------------------------------------------------------

test("glyphs: the standard numeric annotation for the labels that have one", () => {
  const expected: Record<MoveClassification, number | null> = {
    brilliant: 3, // !!
    great: 1, // !
    best: null,
    excellent: null,
    good: null,
    book: null,
    inaccuracy: 6, // ?!
    mistake: 2, // ?
    miss: null,
    blunder: 4, // ??
  };
  for (const [label, nag] of Object.entries(expected)) {
    assert.equal(nagOf(label as MoveClassification), nag, label);
  }
});

test("the glyph is written right after the move", () => {
  const pgn = exportAnnotatedPgn(input());
  assert.ok(pgn.includes("2. Qh5 $4"), pgn);
  assert.ok(!pgn.includes("e4 $"), "a book move has no glyph");
});

test("eval tags: pawns from White's point of view, a mate as #n", () => {
  assert.equal(evalTag(line({ cp: 34 })), "[%eval 0.34]");
  assert.equal(evalTag(line({ cp: -120 })), "[%eval -1.20]");
  assert.equal(evalTag(line({ cp: 5 })), "[%eval 0.05]");
  assert.equal(evalTag(line({ cp: -5 })), "[%eval -0.05]");
  assert.equal(evalTag(line({ cp: 0 })), "[%eval 0.00]");
  assert.equal(evalTag(line({ cp: -0 })), "[%eval 0.00]", "never '-0.00'");
  assert.equal(evalTag(line({ cp: 1534 })), "[%eval 15.34]");
  assert.equal(evalTag(line({ cp: null, mate: 3 })), "[%eval #3]");
  assert.equal(evalTag(line({ cp: null, mate: -2 })), "[%eval #-2]");
});

test("eval tags: none for a finished game, a line without a score, or no line at all", () => {
  assert.equal(evalTag(line({ cp: null, mate: 0, pv: [], bestMoveUci: null, terminal: { kind: "checkmate", winner: "w" } })), null);
  assert.equal(evalTag(line({ cp: 0, pv: [], bestMoveUci: null, terminal: { kind: "stalemate" } })), null);
  assert.equal(evalTag(line({ cp: null, mate: null })), null);
  assert.equal(evalTag(line({ cp: null, mate: 0 })), null, "a mate in 0 that is not marked as finished still has nothing to report");
  assert.equal(evalTag(null), null);
  assert.equal(evalTag(undefined), null);
});

test("sentences: flagged moves say what was best, the praised ones just say so, the rest say nothing", () => {
  const sentence = (classification: MoveClassification, bestMoveSan: string | null) =>
    moveNote(analysed({ moveNumber: 1, color: "w", san: "x", classification, bestMoveSan }, line(), line()));
  assert.equal(sentence("blunder", "Nf3"), "Blunder. Nf3 was best.");
  assert.equal(sentence("mistake", "d4"), "Mistake. d4 was best.");
  assert.equal(sentence("inaccuracy", "Be2"), "Inaccuracy. Be2 was best.");
  assert.equal(sentence("miss", "Qxh7+"), "Miss. Qxh7+ was best.");
  assert.equal(sentence("blunder", null), "Blunder.", "no best move to name, no dangling sentence");
  assert.equal(sentence("brilliant", null), "Brilliant move.");
  assert.equal(sentence("great", null), "Great move.");
  // The best move of a praised move is usually the move itself: no "Nxf7 was best" after "Brilliant move."
  assert.equal(sentence("brilliant", "Nxf7"), "Brilliant move.");
  assert.equal(sentence("great", "Qd4"), "Great move.");
  for (const quiet of ["best", "excellent", "good", "book"] as const) assert.equal(sentence(quiet, null), null, quiet);
});

test("comments: eval and sentence together, either alone, or nothing", () => {
  const withBoth = analysed({ moveNumber: 1, color: "w", san: "x", classification: "mistake", bestMoveSan: "d4" }, line(), line({ cp: -150 }));
  assert.equal(moveComment(withBoth), "{ [%eval -1.50] Mistake. d4 was best. }");

  const evalOnly = analysed({ moveNumber: 1, color: "w", san: "x", classification: "good" }, line(), line({ cp: 10 }));
  assert.equal(moveComment(evalOnly), "{ [%eval 0.10] }");

  const mate = line({ cp: null, mate: 0, pv: [], bestMoveUci: null, terminal: { kind: "checkmate", winner: "w" } });
  const sentenceOnly = analysed({ moveNumber: 1, color: "w", san: "Qg7#", classification: "brilliant" }, line(), mate);
  assert.equal(moveComment(sentenceOnly), "{ Brilliant move. }");

  const nothing = analysed({ moveNumber: 1, color: "w", san: "Qg7#", classification: "best" }, line(), mate);
  assert.equal(moveComment(nothing), null);
  assert.equal(moveComment(undefined), null);
});

// ---------------------------------------------------------------------------
// Tags and the result
// ---------------------------------------------------------------------------

test("tags: the seven-tag roster first, with '?' for what is not known; the other tags follow", () => {
  const pgn = exportAnnotatedPgn(input({ moves: [], headers: { White: "Alice", WhiteElo: "2100", Termination: "Time forfeit" } }));
  const tags = pgn.split("\n\n")[0]?.split("\n");
  assert.deepEqual(tags, [
    '[Event "?"]',
    '[Site "?"]',
    '[Date "????.??.??"]',
    '[Round "?"]',
    '[White "Alice"]',
    '[Black "?"]',
    '[Result "*"]',
    '[WhiteElo "2100"]',
    '[Termination "Time forfeit"]',
  ]);
});

test("tags: quotes, backslashes and line breaks in a value cannot break the tag", () => {
  const pgn = exportAnnotatedPgn(input({ moves: [], headers: { White: 'Smith "Jr" \\ Co', Event: "Line one\nLine two" } }));
  assert.ok(pgn.includes('[White "Smith \\"Jr\\" \\\\ Co"]'), pgn);
  assert.ok(pgn.includes('[Event "Line one Line two"]'), pgn);
});

test("tags: a game from a custom position carries SetUp and FEN, once, and Black's first move is numbered", () => {
  const fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 1";
  const pgn = exportAnnotatedPgn({
    startFen: fen,
    moveList: [entry(1, "b", "Ke7")],
    moves: [],
    headers: { SetUp: "1", FEN: "something else entirely" },
  });
  const tags = pgn.split("\n\n")[0] ?? "";
  assert.equal(tags.split("\n").filter((t) => t.startsWith("[SetUp")).length, 1);
  assert.equal(tags.split("\n").filter((t) => t.startsWith("[FEN")).length, 1);
  assert.ok(tags.includes(`[FEN "${fen}"]`));
  assert.ok(tags.includes('[SetUp "1"]'));
  assert.ok(pgn.includes("\n\n1... Ke7 *\n"), pgn);
});

test("tags: the ordinary start position writes no SetUp or FEN, even if the source PGN had them", () => {
  const pgn = exportAnnotatedPgn(input({ moves: [], headers: { SetUp: "1", FEN: START } }));
  assert.ok(!pgn.includes("[SetUp"));
  assert.ok(!pgn.includes("[FEN"));
});

test("tags: an annotator replaces the source's own Annotator tag instead of duplicating it", () => {
  const pgn = exportAnnotatedPgn(input({ moves: [], headers: { Annotator: "Somebody" }, annotator: "Ply + Stockfish" }));
  assert.equal(pgn.split("\n").filter((t) => t.startsWith("[Annotator")).length, 1);
  assert.ok(pgn.includes('[Annotator "Ply + Stockfish"]'));
});

test("result: the loaded game's own result wins; otherwise it is read from how the game ended", () => {
  const base = { moveList: GAME, moves: [] as AnalyzedMove[] };
  assert.equal(gameResult({ ...base, headers: { Result: "0-1" } }), "0-1");
  assert.equal(gameResult({ ...base, headers: { Result: "1/2-1/2" } }), "1/2-1/2");
  assert.equal(gameResult({ ...base, headers: { Result: "*" } }), "*");
  assert.equal(gameResult(base), "*");

  const whiteMates = [entry(1, "w", "Qg7#")];
  assert.equal(gameResult({ moveList: whiteMates, moves: [], headers: { Result: "*" } }), "1-0");
  const blackMates = [entry(1, "w", "f3"), entry(1, "b", "e5"), entry(2, "w", "g4"), entry(2, "b", "Qh4#")];
  assert.equal(gameResult({ moveList: blackMates, moves: [] }), "0-1");

  const stalemate = line({ cp: 0, pv: [], bestMoveUci: null, terminal: { kind: "stalemate" } });
  const stalemated = [analysed({ moveNumber: 1, color: "w", san: "Qg6", classification: "good" }, line(), stalemate)];
  assert.equal(gameResult({ moveList: [entry(1, "w", "Qg6")], moves: stalemated }), "1/2-1/2");
});

test("result: the Result tag and the last token of the movetext always agree", () => {
  const cases: Array<Record<string, string>> = [{ Result: "1-0" }, { Result: "0-1" }, { Result: "1/2-1/2" }, { Result: "*" }, {}];
  for (const headers of cases) {
    const pgn = exportAnnotatedPgn(input({ headers }));
    const result = /\[Result "([^"]*)"\]/.exec(pgn)?.[1];
    const lastToken = pgn.trim().split(/\s+/).pop();
    assert.equal(lastToken, result, JSON.stringify(headers));
  }
});

test("a game with no moves still exports its tags and a result", () => {
  const pgn = exportAnnotatedPgn({ startFen: START, moveList: [], moves: [] });
  assert.ok(pgn.endsWith('\n\n*\n'), pgn);
});

// ---------------------------------------------------------------------------
// File name
// ---------------------------------------------------------------------------

test("file name: players and date when they are known, a plain name when not", () => {
  assert.equal(pgnFileName({ White: "Magnus Carlsen", Black: "Hikaru", Date: "2026.11.25" }), "Magnus_Carlsen_vs_Hikaru_2026.11.25.pgn");
  assert.equal(pgnFileName({ White: "Alice", Black: "Bob", Date: "????.??.??" }), "Alice_vs_Bob.pgn");
  assert.equal(pgnFileName({ White: "?", Black: "?" }), "game-analysis.pgn");
  assert.equal(pgnFileName(undefined), "game-analysis.pgn");
  assert.equal(pgnFileName({ White: "../../etc/passwd", Black: "x/y" }), "etc_passwd_vs_x_y.pgn", "no path separators survive");
});
