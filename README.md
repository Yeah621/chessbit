# ChessLens — chess game review

> **Redesign note.** The whole presentation layer was replaced with the
> ChessLens design (`ChessLens_Game_Review_3.html`); the analysis engine,
> stores and logic underneath are the original ones. The text further down was
> written for the earlier "Ply" interface, so names such as `GameInputPanel`,
> `ClassificationSummary` or `PositionExplorer` now live in the files below.
>
> | Design element | Where it lives |
> |---|---|
> | Header, view settings, sound, PGN download | `components/app-header.tsx`, `view-settings.tsx`, `pgn-actions.ts` |
> | Board, badge, check glow, capture ring, swipe | `components/board/chess-board.tsx` (still react-chessboard: drag, tap-to-move, "what if") |
> | Eval bar, player rows (captures, clock, accuracy) | `eval-bar.tsx`, `player-row.tsx` |
> | Controls, auto-play, floating quick controls | `board-controls.tsx`, `quick-controls.tsx`, `lib/chess/playback.ts` |
> | Coach card, engine status | `coach-card.tsx`, `engine-strip.tsx` |
> | Tabs: Ringkasan / Langkah / Engine / Fase | `review-panel.tsx`, `summary-tab.tsx`, `move-list.tsx`, `engine-tab.tsx`, `phases-tab.tsx` |
> | Graph, time per move, tables, key moments | `eval-graph.tsx`, `time-chart.tsx`, `result-tables.tsx`, `key-moments.tsx` |
> | Import sheet (PGN / FEN / Chess.com / Lichess) | `components/import-modal.tsx` |
> | Tokens and every style | `app/globals.css` |
>
> New pure logic, with tests: `lib/chess/captured.ts` (piece trays), `pgn-clocks.ts`
> (`[%clk]` clocks, time per move), `game-info.ts` (names, date, time control,
> opening), `lib/analysis/phase-grade.ts`. Seven piece sets and the move/capture
> sounds are under `public/` (`public/pieces/README.md` has a licence note).
>
> What is real data and what is an estimate:
>
> - **Opening name / ECO** — from the PGN's `[Opening]` tag when present, otherwise looked up
>   from the game's positions in the Lichess chess-openings dataset (CC0, ~3,500 openings).
>   `npm install` downloads it into `src/data/openings.json` (`npm run build:openings` redoes
>   it; offline it silently falls back to the PGN's tags, and the repo ships an empty table).
> - **Phase grades** — the label an average move in that phase would get on the app's own
>   win%-lost scale (`lib/analysis/phase-grade.ts`).
> - The win-chance bar has no draw segment because the review does not produce draw odds.
> - **Book** — a move is Book when its position is on one of the hand-written lines in
>   `lib/analysis/opening-book.ts` *or* is a named position in the Lichess dataset above
>   (loaded before a review starts; with no dataset only the hand-written lines apply).
> - **Live engine** — `components/board/live-engine.tsx` runs one Stockfish on the position on
>   the board and shares it through `lib/engine/live-engine-store.ts`: blue arrows for its top
>   1–5 lines (`lib/engine/engine-arrows.ts`, legality-checked), the lines in the Engine tab
>   (click one to play its first move), and a fallback evaluation for the eval bar when a ply
>   has no review result. It waits while a review or Deep Search runs. Settings: view popover.

# Ply — chess game analysis

A premium, adaptive-depth chess game review tool in the spirit of
Chess.com's Game Review and Chessigma: progressive Stockfish analysis,
Chess.com-style move classification with a proper icon system, an
animated evaluation bar and graph, and a clean dark/light UI built around
the board.

## Neo theme (Neo-Brutalism Soft)

Two styles, each in light and dark: **Neo** (the default) and **Klasik** (the original look), stored
as `neo`, `neo-dark`, `light` and `dark`. Neo is bubblegum pink and mint green with hard offset
shadows on soft round corners — ink strokes on white panels in light, cream strokes and pink shadows
on aubergine panels in dark (**Neo Gelap**).

- The header button flips light ↔ dark inside the current style (Neo ↔ Neo Gelap, Terang ↔ Gelap).
  *Pengaturan tampilan → Tema* switches Neo ↔ Klasik and *Mode* switches Terang ↔ Gelap; each keeps
  the other as it was.
- With nothing saved, Neo follows the system: `neo` on a light system, `neo-dark` on a dark one. A
  theme saved in the browser wins, so if you used the app before, press the header theme button once.
- All Neo styling is one block at the end of `src/app/globals.css`, written once for both modes
  (`:root[data-theme^="neo"]`). Only the token blocks at its top differ per mode (`--nb-line`,
  `--nb-shadow`, `--nb-paper`, `--nb-pink-50…200`, …), so a color is changed in one place. Klasik
  renders exactly as before.
- Default theme: `DEFAULT_THEME` in `src/lib/theme.ts` (also used for `data-theme` on `<html>` and
  for the dark counterpart in the init script). Set it to `"light"` to start in Klasik instead.
- The board follows the theme by default (palette "Ikuti tema": classic green in Klasik, pink in Neo,
  a touch softer in Neo Gelap). "Pink" and "Mint" are also selectable under *Warna papan*. A saved
  "Hijau" from the old default is migrated to "Ikuti tema" once (`version: 1` in
  `lib/chess/board-ui-store.ts`).
- The last move gets an outline in Neo (`--last-ring`); the destination square uses the move's
  classification color at `--last-to-mix` strength.

## What changed after "when a brilliant move shows up, can there be a 'what if' that shows why the engine calls it brilliant?"

**Yes: every Brilliant and Great move now gets a card with the engine's lines to play out on the board.**
It appears under the coach card whenever the move on the board carries one of those two labels,
whoever played it — including the opponent's brilliancy in a game you lost.

**What the research found first.** Chess.com's Game Review only *stamps* a move: Brilliant is a good piece
sacrifice that is best or near-best in a position that was not already completely winning, Great is the
critical, only-good move. The written reason is a paid coach feature there (the free part is the label,
"Show Line" and "Retry"); Lichess has no Brilliant label at all, and no free tool writes the reason in words.
So there was nothing to copy, and the card shows the review's own data instead — as lines to play, not as
sentences (an earlier version wrote sentences such as "Putih mengorbankan benteng ..." from these facts; they
read like canned text and were removed).

**What the card holds.** Only lines, no prose. They come from facts replayed with chess.js out of the lines the
review already stored for that move (MultiPV 2, the position before and after it) — there is no new engine
search. `explainMove` still returns those facts (the sacrifice and its net cost, the material along the line, a
forced mate, the alternative) because they decide *which* lines are offered, but nothing writes them out.

**Lines to play (the "what if").** Up to three buttons, each one an engine line from the
review: *Jika lawan memakannya* (the best reply and what follows; *Lanjutan terbaik mesin* when nothing was
sacrificed), *Jika lawan tidak memakannya* (the engine's second reply — only when something was sacrificed and
that reply really leaves it alone) and *Jika bukan langkah ini: …* / *Pilihan pertama mesin: …* (the best other
move, from the position *before* the move). A button opens the line on the board and starts auto-play.

- It opens as a "Garis mesin" in the what-if panel — a variation like the ones you play yourself, so the game,
  its move list and its stored analysis are untouched — but its moves are **not judged** (no verdict icons or
  badges: they are the engine's moves, not yours).
- It stays the engine's until you play a *different* move; then it becomes an ordinary "Jalur alternatif" and
  your moves are judged like any other what-if line.
- "Kembali ke partai" and Esc close it, land on the explained move (not on the branch point) and stop the
  auto-play. (The first browser run found a real bug here: auto-play kept running after leaving a line and
  moved the game on by one ply. Fixed and pinned.)
- The card has a chevron to collapse it; the choice is remembered (`showMoveExplanation` in
  `lib/chess/board-ui-store.ts`).

**What it does not do.** The engine says *that* a sacrifice works and shows *how* (the lines); it does not say
*why* in terms of ideas — an attack on the king, a pin, a passed pawn — so the card does not try. Material is
counted 1-3-3-5-9, and the lines are only as deep as the review's search was.

| What | Where |
|---|---|
| Facts and lines (pure, no UI) | `lib/analysis/explain-move.ts` |
| Engine lines as variations | `lib/chess/variation.ts` (`startEngineLine`, `variationExitPly`), `lib/chess/game-store.ts` (`openEngineLine`) |
| The card | `components/board/why-panel.tsx` (placed in `review-panel.tsx`) |
| Engine mode of the what-if panel and the coach card | `what-if-panel.tsx`, `coach-card.tsx` |
| Auto-play that starts (rather than toggles) | `startPlayback()` in `lib/chess/playback.ts` |

**How it is checked.** `explain-move.test.ts` (22 tests) runs on real positions of the Opera Game — the queen
sacrifice 16. Qb8+, the rook sacrifice 13. Rxd7 with its net-cost, regained and positional-compensation cases,
the mating 17. Rd8# as a Great move, and a colour-mirrored version — plus 7 tests for engine variations and 8
for the store. Twelve deliberate breakages of `explain-move.ts` and six of the variation/store code were each
caught by a test. In a browser (Playwright against the dev server) the Opera Game was reviewed and the card, the
three lines, auto-play, Esc, the collapse and a move of one's own were exercised at desktop width, at 390 px
and in the dark theme: 28 checks, no console errors. In that run 16. Qb8+ came out as Brilliant, with the
accepted line 16... Nxb8 17. Rd8# and the runner-up 16. Qb7 at +3.41.

**What this does not prove.** Those numbers are one run of the browser's Stockfish; another run or depth can
label and explain a move differently. The wording was read for the cases above, not for every position.

**Tests.** `npm test` now runs 348 tests.

Sources for the Chess.com side: [How are moves classified?](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant-and-etc)
and [Chess.com releases new Game Review](https://www.chess.com/news/view/chesscom-releases-new-game-review).

## What changed after "can the per-phase accuracy be made as accurate as possible, or is there a source from Lichess?"

**There is one, and it is now ported exactly.** Lichess computes a per-phase
accuracy itself: `AccuracyPercent.phaseAccuracies` in lila
(`modules/analyse/src/main/AccuracyPercent.scala`, master `2f7b7f5`, 2026-12-03),
shown on its analysis page. The app used to approximate it (whole-game weights
regrouped by phase); `phaseAccuracies` in `lib/analysis/game-stats.ts` now does
what lila does:

- **A phase is scored on its own.** Its slice is the positions inside the phase
  plus the one just before it, run through the whole-game algorithm again with
  its own window size (moves in the slice / 10, clamped to 2–8), its own padded
  first windows and its own volatility weights.
- **The first move of a phase starts from where the previous phase ended** (the
  evaluation of the last position before it, lila's own test
  `phase accuracy uses previous phase eval`).
- **A move belongs to the phase of the position it arrives at** (it used to be the
  position it was played from). The move counts, ACPL, grades, the "Langkah a–b"
  range and the key moments of each phase use the same rule, so everything in one
  phase's section is about the same moves; lila's Insight module assigns moves to
  phases the same way.
- **Where Lichess shows nothing, so does the app.** No phase accuracy at all
  for a game without a middlegame (`div.middle.so`), and none for a phase in which
  only one player moved (`gameAccuracy` needs both). The Phases tab now says why
  instead of showing two bare dashes. ACPL, move counts and grades are the app's
  own extras and stay.
- A game from a custom start position is divided by the game's own position
  numbers; lila's `JsonView.augmentLocalAnalysis` (analyses done by the browser's
  engine, like here) shifts the division by the start ply for the same effect.

**How it is checked.** `scripts/lila-reference.py` is a literal, line-by-line
Python port of the Scala (`WinPercent`, `Maths`, `gameAccuracy`, `phaseAccuracies`),
not of this app's TypeScript. It reproduces the whole-game numbers that were
already pinned, lila's own phase vector (White's middlegame ≈ 11.5, lila asserts
< 20), and produces the 11 golden games now in `lichess-parity.test.ts` (windows
from 2 to 8, a slice that starts after White's or after Black's move, scores past
the ±1000 cap, a phase with one player only, no middlegame, a middlegame from the
first position). The TypeScript agrees with all of them to 1e-9. I also broke the
port on purpose in three ways (judge the first move of a phase from its own
"before", assign a move to the phase it is played from, drop the both-players
rule): each is caught by a test. `python3 scripts/lila-reference.py` prints the
golden table again.

**What this does not prove.** The check is against lila's source, not against the
figures lichess.org shows for a real game, and the engine still differs (browser
Stockfish at a depth versus Lichess's server analysis), so a game's phase numbers
will be close to, not identical with, lichess.org's. Lichess shows them as whole
numbers; the app keeps one decimal.

**Tests.** `npm test` now runs 309 tests (the phase tests in `game-stats.test.ts`
were rewritten for the arrival rule; the new golden ones are in
`lichess-parity.test.ts`).

## What changed after "is the scoring exactly Lichess's? and remove the click sound"

**The click sound is gone.** Every button, tab and toggle used to play a short
synthesised "tick" (a 60 ms triangle-wave blip: `playTick` in `lib/sound.ts`,
fired by one capturing listener in `lib/use-ui-feedback.ts`). It was removed
outright: pressing a control makes no sound any more, only the soft press ripple
remains (still skipped under `prefers-reduced-motion`). The board's own move and
capture sounds (the standard Lichess samples) are untouched and still follow the
speaker button in the header; switching that off silences the board too.

**Scoring checked line by line against Lichess's current source** (lila master
`2f7b7f5`, 2026-12-03; scalachess `19e9ef9`; scalalib `d5eceb9`). The core maths
was already identical; three behaviours were not, and are fixed.

| Piece | Lichess (source) | Here | Verdict |
|---|---|---|---|
| Win% curve | `WinPercent.fromCentiPawns`: 50 + 50·(2/(1 + e^(−0.00368208·cp)) − 1), cp capped at ±1000, a mate = the cap | `win-percent.ts` | same |
| Per-move accuracy | `AccuracyPercent.fromWinPercents`: 103.1668…·e^(−0.0435441…·Δwin%) − 3.1669…, +1 bonus, clamped 0–100 | same | same |
| Game accuracy | mean of the volatility-weighted mean and the harmonic mean (each value floored at 1); window = clamp(moves / 10, 2, 8); weight = population σ of the window, clamped 0.5–12 | same | same |
| Start position | the engine's own reading (`Analysis.infosWithInitial`); the fixed +15cp only for very old analyses | the engine's own reading | **fixed** (the standard start used to be a fixed +15cp) |
| Inaccuracy / Mistake / Blunder | `CpAdvice`: winning chances fall by ≥ 0.1 / 0.2 / 0.3, read on the **raw** centipawns | same | **fixed** (scores were capped at ±1000 first, so a fall from +30 to +7.99 pawns went unflagged) |
| Which moves are judged | only when the engine's best move is not the move played (`info.hasVariation`) | same: the engine's top move is never flagged, but its accuracy still counts the raw drop | **fixed** (a 5-point "search noise" allowance stood in for this) |
| Mate rules | `MateAdvice`, the 999 / 700cp lines | same | same |
| ACPL | `AccuracyCP.diffsList`: ±1000, a mate = the cap, whole number (`Math.round`) | same, from the engine's start reading | same |
| Phases | scalachess `Divider` | same | same |
| Per-phase accuracy | every phase slice recomputed on its own | same since the newest pass, see the section above (it used whole-game weights) | **fixed** later |
| Brilliant / Great / Best / Excellent / Good / Miss / Book | none | Chess.com-style labels layered on top of Lichess's verdict | extra |
| Engine | server Stockfish (NNUE), 1,000,000 nodes per move for a game, cloud evaluations reused | browser Stockfish to a depth | close, not identical |

**What changes on screen.** The engine's first choice is now always "Best" (or
Great / Brilliant / Book when those apply), even when the deeper search disagreed
by a few points; those points are no longer swallowed by a label, but they still
cost accuracy exactly as in Lichess. Any other move is judged on the raw
centipawns, so a fall from a huge advantage (+30 pawns) to a merely huge one
(+7.99) can be an Inaccuracy, as on lichess.org. Accuracy and ACPL now begin from
what the engine said about the start position instead of +15cp, which only
touches the first move (and the first window).

**Still not identical.** The engine and its depth (never compared with
lichess.org's output for the same game); a finished game counts as a decided
result (checkmate 100/0, stalemate 50) where Lichess leaves the mated final
position out of its sequence (negligible effect); the Chess.com-style labels,
which Lichess does not have.

**Tests.** `npm test` runs 301 tests. New ones pin: lila's own
`AccuracyPercentTest` vectors (15 games, same tolerances); the raw-centipawn
judgement down to the whole centipawn (+3000 → +799 is an Inaccuracy, → +800 is
not); "the engine's top move is never flagged, yet its accuracy sees the drop";
the engine's reading of the start position; and the window weights (floor,
ceiling, padded first windows). The golden-number games from the independent
reference pass unchanged.

## What changed after "add Deep Search and the other analyses"

The judging itself is unchanged (see the next section); this pass adds the
things a Lichess / Chess.com / Chessigma review shows around it, and re-checks
every place an evaluation or a label is displayed.

**Deep Search** (`deep-search.ts`, `deep-search-panel.tsx`). Pick a move, press
*Search to depth 24 / 28 / 32 / 40*. The two positions around the move are
searched again in stages of rising depth (20, 24, 28, 32, 36, 40, only those
between where the move stands and the target, then the target). After every
finished stage the move is re-judged with the same Lichess rules, so its label,
the graph, the game accuracy and the neighbouring move's verdict follow the
deeper reading. The card shows a bar per stage, the engine's live depth, score
and line, and *Stop*, which keeps the finished stages. A half-finished stage is
never applied, and a shallower reading never replaces a deeper one. The one
engine is shared: a review stops a Deep Search and waits for it, and Deep Search
is disabled while a review runs.

**Evaluation graph** (`eval-graph.tsx`, `eval-graph-geometry.ts`). Replaces the
old recharts area chart (`recharts` is no longer a dependency). The vertical axis is White's win probability (the same
curve Lichess's graph uses), so a +3 and a +8 advantage no longer look alike
and a balanced game is not a flat line; it is drawn as the eval bar laid on its
side (light = White's share). The horizontal scale is fixed to the whole game, so
a running review grows the curve from the left instead of rescaling it every
move. Phase names along the top, a dot on every brilliant / great / mistake /
miss / blunder, the board's position marked, hover shows the move, score
(including `M3`) and label, click jumps there.

**Game insights** (`game-insights.tsx`, `game-stats.ts`, `game-phases.ts`).
Average centipawn loss per player (Lichess's definition: one White-perspective
sequence, scores capped at ±1000, a mate counts as the cap, the start position
worth the engine's own reading of it), and accuracy and ACPL for the opening,
middlegame and endgame.
The phases are Lichess's `Divider` (scalachess) ported as is, and a move belongs
to the phase of the position it arrives at (as in lila; it was first the position
it was played from, see the newest section above).

**Annotated PGN** (`pgn-export.ts`). *Copy PGN* / *Download .pgn* write the game
with `{ [%eval 0.34] }` after every analysed move (`[%eval #3]` for a mate, from
White's side, as Lichess writes it), the glyphs `$1 !`, `$3 !!`, `$6 ?!`, `$2 ?`,
`$4 ??`, and a sentence like `Mistake. Nf3 was best.` for flagged moves. Custom
start positions get `SetUp`/`FEN`, values are escaped, and the `Result` follows
the loaded game, then how it ended, then `*`.

**Smaller display fixes.** A green arrow and a "Best: X" line show the engine's
better move on an inaccuracy, mistake, miss or blunder (an eye button turns it
off; the choice is remembered), and the same hint sits in *Key moments*. Playing
a move off a loaded game no longer keeps that game's `Result` tag.

**Tests.** `npm test` now runs 210 tests (the new ones: Deep Search stages,
cancellation, no-progress guard and re-judging against a fake engine; the store's
guards between review and Deep Search; graph coordinates; progress bars; phase
ranges and stats; the PGN text). I broke the new logic on purpose 106 ways
(wrong thresholds, swapped signs, dropped guards, off-by-ones, a reused array):
105 were caught. The survivor is a defensive filter on the live readout that
cannot matter with the engine client as it is today. Two mutation rounds also
found real gaps in my own tests, which are now closed.

**What is not identical to Lichess, and what could not be verified**

- Nothing has run in a real browser with a real Stockfish and the real
  `chess.js`. I did render the actual components in Chromium (real React, real
  Tailwind, the real stores) with a stand-in worker for Stockfish and a stub for
  `chess.js`: hover, click, resizing, Deep Search running / stopping / finishing,
  Copy and Download all behaved, in light and dark themes and at phone width. In
  that stand-in the engine's best line shows as raw moves (`g1f3`); with the real
  `chess.js` it shows as SAN (`Nf3`).
- A Deep Search to depth 32 or 40 in browser WebAssembly is slow (minutes per
  position, two positions per stage). It is why *Stop* exists. Server analysis
  (Lichess) and a browser engine will not give identical numbers.
- ACPL is shown as a whole number, rounded the way Lichess does (`Math.round`).
  `game-phases.ts` was re-read against scalachess's `Divider` at its current
  source and matches; it has never been run against Lichess's own output.
- Not done: Chess.com's "Game Rating" (an estimate from its own proprietary
  model) and opening names (the book here knows positions, not names).

## Latest changes

**Alternative moves ("What if") and red squares on right-click.**

*What if.* Play a move the game did not play (drag it, or tap the piece and
then the square) and the board opens a side line beside the game, as in
Chess.com's Game Review. A panel appears above the move list with the line as a
row of clickable moves, a verdict on each move you try (the same labels and
symbols as the game's own moves), the engine's two best lines for the position
on the board, **Retry** and **Play best** after an error, and **Back to game**.

- The game is never touched. Before this change a different move cut the move
  list at that point and threw away the review of every later ply; now the move
  list, the graph, the accuracy and the PGN export stay exactly as they were.
  Moves on a *blank* board (New game, or a bare FEN) still extend the main line,
  and can be taken back, since there is no game there to protect; going back and
  trying something else there opens a side line too.
- If the move you play *is* the game's next move, the board just steps onto it.
- Leaving the line: **Back to game**, **Esc**, clicking any move of the game, or
  stepping back past the line's first move (← at the branch point goes one step
  back along the game). Home goes to the start of the game, End to the end of
  the line you are in. The move list shows a dashed outline on the move the line
  branches from.
- How the moves are judged: by `buildMove`, the very function the game review
  uses (win-percent loss, the same thresholds, "Miss" aware of the move into the
  branch point). The engine is its own Stockfish worker, started only when a
  line is open and stopped when it closes, searching every position of the line
  to depth 16 (`WHATIF_DEPTH`; the position on the board first). A move is
  labelled only once both positions around it have finished searching, so a
  label never flickers. Positions the game review already searched at least that
  deep are reused; finished searches are kept by FEN, so stepping out and back
  in is instant.
- Limits, on purpose: one line at a time (no variations inside variations);
  closing a line forgets its moves (not its evaluations); lines are not written
  into the annotated PGN; Deep Search, the graph and Game Insights are about the
  game, not the line. Chess.com's coach also *comments* on the move in words;
  this shows the label, the best move and the engine lines.

*Red squares.* Right-click a square to mark it, again to remove the mark.
Marks belong to one position: a left click on the board or any move to another
position clears them. A right-click *drag* is left to the board (arrows). The
browser's context menu no longer opens over the board. The square under the
pointer is worked out from the pointer position and the board's own geometry
(`board-geometry.ts`) rather than from an event the board component reports,
so it does not depend on react-chessboard's right-click callback.

Tests: `npm test` runs 255 tests, 43 of them new (`variation.test.ts`: what a
move on the board does; `game-store.variation.test.ts`: the same through the real
store with real moves, navigation, take back, blank boards;
`variation-runner.test.ts`: searching in order, stopping without a stale result,
reuse of the review, the cache, judging from finished searches only;
`board-geometry.test.ts`: pixel to square in both orientations). Each was checked
by breaking the code on purpose and seeing it fail. In Chromium the real components
(store, board, controls, move list, panel, engine host, `StockfishClient`) ran a
scripted session with real mouse and keyboard events: right-click on/off, right-drag,
left click clearing, marks dropped on navigation, opening a line, "Judging…" then the
verdict, Retry, Play best, walking and leaving the line by every route, and 240 queued
arrow presses inside a line with no console errors.

What that does not prove: the board there was a stand-in for react-chessboard
and chess.js was a minimal stand-in (the unit tests that play moves were run against
it here; on your machine `npm test` uses the real chess.js, and the moves in them are
plain opening moves that behave the same). The right-click mapping assumes the board
fills the square container it sits in and that mouse events reach it, as they do for
a normal DOM board; I could not run the real library. If right-click does nothing on
the real board, or the red square lands one square off, that is the first thing to
look at (`handleBoardMouseUp` in `chess-board.tsx`). The engine in the browser run
was a scripted fake, so the depth-16 timing on real Stockfish WASM is untested; if
verdicts take too long, lower `WHATIF_DEPTH` in `variation-analysis.ts`.

**Console error: "Maximum update depth exceeded" (blamed on `goToPly`).**
A development-only warning from React; it never appears in a production build.
Cause: `AnalysisBoard` reset the tapped-square selection with
`useEffect(() => setSelectedSquare(null), [currentFen])`. Every navigation step
committed, ran that effect and queued another update, and when steps arrive
back to back (an arrow key held down, key-repeat) React's follow-up renders
never get a turn, so its nested-update counter climbs past 50 and the warning
is reported at whatever update comes next — the one in `goToPly`.
What changed in `chess-board.tsx`:

- The selection is kept together with the position it was made in and is
  derived while rendering, so it needs no effect (it is cleared when the
  position changes, and does not reappear if you step back to that position).
- The board's `options` object and handlers are memoized, and the
  react-chessboard tree sits behind `React.memo` and `useDeferredValue`. The
  library's own effects (clearing arrows, starting the move animation) now run
  in a follow-up render instead of in every navigation commit, and an engine
  progress tick no longer re-renders the board at all.

How this was checked, and what that does not prove: the real components were
mounted in Chromium (React 19 dev build, StrictMode) around a *stand-in* for
react-chessboard, and real key events were queued back to back. Before the
change the exact warning reproduced with the same call path
(`handleKeyDown → stepForward → goToPly`); after it, none, across several
simulated render costs, with the board ending on the right position and the
tap-to-move selection behaving. The real react-chessboard and `chess.js`
could not be installed in that sandbox, so the library's internals were
imitated from its source, not run. If the warning still shows up in your
dev server, send the full call stack.

**Accuracy: harmonic-mean floor.** Lichess's harmonic mean takes each move's
accuracy as at least 1 before taking reciprocals (`HARMONIC_FLOOR` in
`win-percent.ts`; set it to 0 for the plain mathematical mean). This was first
taken from two third-party ports; it has since been confirmed in lila's own
helper (scalalib `Maths.harmonicMean`: `1 / Math.max(1, v)`), and so has the
population standard deviation (÷ n) behind the window weights
(`Maths.standardDeviation`). It only matters for a move that gave up nearly the
whole game (accuracy under 1, a win% drop of roughly 80 or more): e.g. 39 moves
at 92% plus one at 0% scores about 58.9 instead of 44.9.

**How close the numbers are to Lichess and to Chess.com**

- Lichess: the formulas, constants, windows, weights, judgement thresholds and
  the harmonic floor are ports checked against lila's own source and pinned by
  tests against an independent reference. Never compared with Lichess's output
  for the same game, and a browser Stockfish is not Lichess's server analysis,
  so expect close, not identical.
- The *per-phase* accuracy is lila's own function (`phaseAccuracies`): each phase
  slice recomputed on its own, each move assigned by the position it arrives at.
  It used to be a deliberate difference; it no longer is.
- Chess.com: only the labels, symbols and vocabulary are imitated. Its accuracy
  model, its thresholds and its Game Rating are proprietary and not replicated,
  so its numbers can differ by several points. To compare, import the same game
  into both and put the three per-side figures side by side.

## What changed after "imitate Lichess's analysis, keep Chess.com's symbols"

Move judging now follows Lichess's computer analysis, and the Chess.com-style
labels sit on top of that verdict instead of beside it. Each item below is one
constant or rule in `win-percent.ts` or `lichess-judgement.ts`, read from the
open-source code of lila / scalachess and pinned by `lichess-parity.test.ts`.

**Taken from Lichess**

- **Win chances.** Centipawns are capped at ±1000 before
  `2 / (1 + e^(−0.00368208·cp)) − 1` (`Cp.CEILING`). A mate is worth exactly
  that ceiling with the mate's sign, so mate in 1, mate in 40 and +10 pawns are
  all ~97.5%. (Before, nothing was capped: a mate or +15 pawns scored ~100%.)
- **Inaccuracy / Mistake / Blunder** are Lichess's: the mover's winning chances
  must drop by 0.1 / 0.2 / 0.3, which is 5 / 10 / 15 win% points (`CpAdvice`).
  (Before: 5 / 10 / 20, Chess.com-style.)
- **Mate rules** (`MateAdvice`). Allowing a forced mate against you is a
  Blunder, a Mistake if you already stood below −700cp, an Inaccuracy below
  −999cp. Letting your own forced mate slip is a Blunder, a Mistake if you still
  stand above +700cp, an Inaccuracy above +999cp. A longer mate for you is not
  flagged. Win% alone cannot see any of this: throwing away a mate into a
  +10-pawn position is a 0-point change on the ceiling.
- **One evaluation per position.** A position is the "after" of one move and
  the "before" of the next, and Lichess evaluates it once. Re-searching a
  critical ply deeper used to leave its neighbours judged against the old,
  shallower reading of that same position; now every position carries the
  deepest reading any ply holds for it, and both neighbours are re-judged
  (`harmonizeSharedEvaluations`).
- **Accuracy** keeps Lichess's per-move formula and windowed game weighting,
  fed from that single sequence of positions. (This pass counted the standard
  starting position at +15cp; the newest section replaced that with the engine's
  own reading, which is what current Lichess does.)

**Chess.com's vocabulary on top** (`classify-move.ts`). The Lichess verdict
comes first. Moves it does *not* flag then get the Chess.com label: Brilliant,
Great, Best, Excellent, Good (and Book before everything). Brilliant and Great
can never go to a move Lichess calls an Inaccuracy or worse, a thrown-away mate
included. Miss only re-labels a move Lichess flags (the opponent had just erred,
you were winning, you no longer are). Icons and colours are unchanged.

**Deliberate departures from Lichess**

- *(Removed since: the top-move "noise" allowance. The newest section replaced
  it with Lichess's own rule: the engine's top move is never judged at all.)*
- A finished game counts as a decided result (checkmate 100/0, stalemate 50);
  Lichess leaves the mated final position out of its sequence. The effect on
  accuracy is negligible.
- The eval bar fills completely for a mate (display only; the maths keeps the
  97.5% ceiling).

**What is not identical to Lichess, and what could not be verified**

- **The engine.** Lichess analyses on servers (1,000,000 nodes per move for a
  game or study, plus cached cloud evaluations); this app's Stockfish runs in the
  browser to a depth (quick scan,
  deeper re-check of critical plies, optional Deepen). The maths is Lichess's,
  the numbers feeding it are not, so expect close, not identical. Compare
  against Lichess's own analysis of the same game.
- **`Advice.scala`** (the 5/10/15 thresholds and the mate rules) was first read
  at an older lila commit. It has since been re-read at the current master (see
  the newest section): thresholds and mate rules are unchanged.
- **Standard deviation of the window weights**: ÷ n (population), as in
  scalalib's `Maths.standardDeviation`.
- Nothing here was run with a real Stockfish or with the real `chess.js` and
  react-chessboard (stand-ins were used; see "Latest changes"). WintrChess's own
  source was not read.

**Tests.** `npm test` runs 212 tests. `lichess-parity.test.ts` pins the win
curve, ceiling, mate mapping, per-move accuracy and whole-game accuracy
(10 games, including a start from a custom position, Black moving first, a
window capped at 8 and a zero-accuracy move) against golden numbers from a
separate Python implementation written from the same reading of the Lichess
source. That catches slips in the port (a wrong sign, a dropped "+1", a
mis-built window), not a misreading of the source. It also pins the
Inaccuracy / Mistake / Blunder boundaries to the whole centipawn, every
`MateAdvice` case, how the verdict reaches a move's label, and the
shared-evaluation behaviour (including a Miss that follows a neighbouring
move's refreshed verdict). I also broke the logic on purpose 55 ways
(thresholds, mate lines, label priority, window maths, tie rules...): 52 were
caught; the other 3 turned out to change nothing (a guard that the language
already provides, a branch the if-chain makes unreachable, a tie that swaps an
object for itself).

## What changed after the "mating move is a Blunder" report

A game ending in `63. Ra7#` was reviewed with that mating move labelled a
**Blunder**, and the mating side's accuracy came out below the loser's.
Causes and fixes:

- **Checkmate positions were never evaluated.** Stockfish answers a position
  with no legal moves with a bare `info depth 0 score mate 0` (no `multipv`,
  no `pv`) followed by `bestmove (none)`. `parseInfoLine` threw away every
  line without a PV, so the position after the mating move had *no
  evaluation at all*, and `classifyMove` read "no data" as 50% — a 100% → 50%
  "drop". Now:
  - the client keeps that report as a terminal line (`EngineLine.terminal`).
    The winner is taken from the side to move, because `mate 0` has no sign
    to flip (`0 × -1` is still `0`; the same trap is described in lila issue
    #21104). Stalemate is kept too, as a draw;
  - `lineWhiteWinPercent` maps it to 100/0 (checkmate) or 50 (stalemate), and
    the eval bar, graph and engine panel show `1-0` / `0-1` / `½-½`;
  - a missing "after" evaluation (e.g. Stop pressed mid-position) now means
    "the move changed nothing" instead of "50%", and a search cut short by
    Stop is never scored;
  - stalemating a won game is still (correctly) a Blunder — a draw is a real
    result, not missing data.
- **Classification follows Chess.com's published definitions plus the
  checks open-source classifiers use** (`classify-move.ts`,
  `board-safety.ts`; the open-source reference read was the `lazychess`
  Rust crate — WintrChess's own source could not be fetched, so none of
  this was checked against it).
  Priority: Book > Brilliant > Great > Best/Excellent/Good > Miss >
  Inaccuracy/Mistake/Blunder (the Inaccuracy/Mistake/Blunder cut-offs have
  since moved to Lichess's, see the newest section). This replaces the older
  note below that the Brilliant/Great/Miss rules "checked out" — they did not:
  - **Brilliant could never appear.** It required the mover's own material to
    drop immediately after the move, which a move cannot cause. It is now "a
    good piece sacrifice": best or near-best, a piece worth 3+ newly left en
    prise, and the engine's best reply actually takes it, plus the shared
    *critical move* gate (not the only legal move, not answering a check, not
    a queen promotion, not worse than equal afterwards, not already completely
    winning even with the second-best move).
  - **Great** is the best move by at least 10 win% over the runner-up (same
    gate; grabbing a piece that was simply hanging doesn't count). The old
    "tier swing" clause compared two numbers that are equal for a best move,
    so it only ever measured search noise.
  - **Miss**: the opponent just lost at least 10 win%, you were winning
    (> 70%) and no longer are. It used to fire while you were still winning.
  - **Book** is recognised before the engine's verdict, as on Chess.com.
- **Depth is visible and honest.** The scan shows the depth it is running at;
  the engine panel shows `d<reached>/<requested>`; a note under the review
  button states the quick and re-check depths (shifted by Thorough pass).
  "Deepen analysis · N" now shows only while N critical plies are still
  below depth 24 — before, it stayed forever because quiet plies never reach
  24. The deepen pass skips *decided* endgame plies (completely won or lost
  and staying that way), which used to be re-searched for nothing, and
  announces `0/N` immediately.
- **Summary table** (counts of each classification per side, in Chess.com's
  row order) under the accuracy numbers. Standalone classification icons now
  announce their label to screen readers.
- **The `Received NaN for the strokeWidth attribute` console error.** The
  earlier "wait for a non-zero container width" gate did not stop it. The
  likely cause is `arrowOptions`: react-chessboard's Options API lists every
  field except `colors` as a required number, and the code passed only
  `{ colors: { default } }` (the `options as any` cast hid that from
  TypeScript), so the arrow stroke width is computed from `undefined`. It
  only happens while an arrow is drawn, i.e. once a best move exists, which
  is why the final position (no best move) looked fine. `ARROW_OPTIONS` in
  `chess-board.tsx` is now the complete object. **This one is inferred from
  the docs, not confirmed in a running app** — if the error persists, compare
  the keys with the installed version's type definitions (dropping the
  `as any` on `<Chessboard>` lets TypeScript do it).

**Tests.** `npm install` (adds `tsx`), then `npm test`: a scripted fake
Stockfish worker plus hand-checked positions — mating moves for both colors,
stalemate, Stop, every classification rule, the board helpers and the depth
plumbing (including which `go depth N` actually reaches the engine). Run
against the code from before this change, 13 of the 27 tests that can run
there fail, including both mating-move cases.

**Limits.** None of this was run in a browser here (no network, so no
`npm install`): the UI changes were type-checked against hand-written shims
for the third-party libraries, and the logic was tested against a scripted
engine rather than a real Stockfish. `chess.js` and the opening book were
stubbed in those runs (neither installs offline), whereas `npm test` on your
machine loads the real ones. I re-ran the suite with a stand-in book that marks
1.e4 and 1.e4 e5 as theory and all 97 tests still pass, but that is not the same
as running the real library. "Is this piece en prise" is a static
attackers/defenders count (it ignores pins), as in the open-source reference
implementation. Chess.com's real classifier is private, so "like Chess.com"
means its published definitions plus the open-source rules above, not
identical numbers; WintrChess itself was not consulted at the source level.

## What changed after the first real run

The first time this was actually run (`npm run dev`), it surfaced things no
amount of reading could. Fixed, in order of how they showed up:

- **React key warning in the eval graph** (`ClassificationDot` returned
  un-keyed elements into a list Recharts builds) — now returns `null` for
  "no dot" and keys the real ones by ply.
- **NaN `strokeWidth` from react-chessboard** — the board-size slider
  animated the container's `max-width` while `<Chessboard>` stayed mounted,
  so it kept measuring a width still in motion. The CSS transition is gone.
- **The page scrolled itself down as you stepped through a game, taking the
  board off-screen.** `MoveCell` used `scrollIntoView`, which walks *every*
  scrollable ancestor — including the page — not just the move list. It now
  scrolls only its own list container.
- **The caption under the board could hang on a stale move** ("5. Qxf3"
  while the board was on move 16): an `AnimatePresence mode="wait"` exit
  animation that stalls under rapid stepping. The callout (and the new
  on-board badge) are now entrance-only, so they always show the current
  position.
- **Classification badges now sit on the board itself**, pinned to the
  top-right of the square a move landed on, the way Chess.com does — and
  the symbols now follow the same convention: `!!` Brilliant (teal), `!`
  Great (blue), star Best, thumbs-up Excellent, check Good, book Book,
  `?!` Inaccuracy (yellow), `?` Mistake (orange), target Miss, `??`
  Blunder (red). Drawn as shapes, not text, so they render identically
  everywhere. Colors live in one place (`classification-style.ts`) and
  drive the badge, board tint, graph dots, and move list together.
- **Accuracy is now an exact port of Lichess's algorithm**, not an
  approximation (extended since: one evaluation per position, and the start
  taken from the engine's own reading — see the newest section). Verified against lila's actual source
  (`AccuracyPercent.scala`): the per-move formula includes the "+1
  uncertainty bonus" an earlier port had dropped, and the game score uses
  Lichess's volatility-weighted mean (sliding windows of total-plies/10,
  clamped to 2–8; each window's standard deviation, clamped to 0.5–12, is
  its weight) averaged with the harmonic mean. The TypeScript was executed
  and cross-checked against a separate line-by-line transliteration of the
  Scala on 4,000 random games (max difference ~6e-14).
- **A departure that no longer exists**: this pass forgave a measured drop of
  under 5 win-percent points on the engine's own top move in the *label*. That
  allowance is gone, replaced by Lichess's own rule (the engine's top move is
  never judged at all) — see the newest section.

**About scores that look lower than Chess.com's.** Lichess's formula is not
the strict one: in every side-by-side comparison of the same game that turned
up, Lichess scored *higher* than Chess.com, whose metric is rating-influenced
and private. So a lower number here comes from the analysis feeding the
formula — a lite, single-threaded engine in the browser at depth 12 has real
evaluation noise, and measured against the real accuracy code, a player who
*only* plays the engine's top move scores roughly 89–94% at typical
noise (30–50 cp) — noise alone costs several points. Tick **Thorough pass**
to search deeper, and compare against Lichess's own analysis of the same
game rather than Chess.com's: same formula, so the gap should mostly close.

## What changed in this pass

This round focused on the five things flagged as outstanding: board/piece
rendering quality, classification icons, analysis accuracy, board resize,
and keyboard navigation — plus a general bug sweep. Unlike the previous
pass, this one had live web access (no `npm install` still — see
"Getting started" — but real access to documentation and reference data),
which changed how several of these were actually diagnosed.

**Board & pieces — root-caused, not just restyled.** The piece SVGs
themselves were verified byte-for-byte against the authentic
python-chess/cburnett source (see "Piece set" below) and are exactly
right — the "pawns look too small and asymmetrical" problem was never the
artwork. It was `pieces.tsx` reading a custom-piece prop shape
(`squareWidth`, `isDragging`) that doesn't exist in react-chessboard v5's
real API, confirmed against the library's own current Options API docs.
`squareWidth` was always `undefined`, so every piece rendered at a
hard-coded fixed size regardless of the board's actual rendered square
size, and `svgStyle` — the real mechanism v5 gives a custom piece for
sizing itself correctly — was ignored entirely. `pieces.tsx` now reads the
real props and sizes each piece at ~100% of its square the way
Lichess/Chessground do (the cburnett artwork already carries its own
internal margin), rather than shrinking an already-wrong size further.
`chess-board.tsx`'s `arrowOptions.color` was also fixed (real field is
`colors.default`; the old key was a silent no-op), and dragging now gets
its own lift/shadow/ghost via `draggingPieceStyle`/`draggingPieceGhostStyle`
— the real v5 mechanism, since per-piece `isDragging` no longer exists.

**Classification icons.** The existing 10-icon system, colors, and move
list/Key Moments integration were already solid on review — no rework
needed. Added the one piece that was missing: the board itself now tints
the last-moved squares with the played move's own classification color
(a red-tinted landing square for a blunder, violet for a brilliancy),
not just the move list off to the side.

**Analysis accuracy.** The Expected-Points math (win% formula, the
accuracy-from-loss curve, the Best/Excellent/Good/Inaccuracy/Mistake/
Blunder thresholds) checked out against known-correct references and was
left alone at the time (Inaccuracy/Mistake/Blunder have since moved to
Lichess's own thresholds, see the newest section). (The Brilliant/Great/Miss special cases were also believed fine
at the time; they were not — see the top section.) Two real
improvements: the opening book is both much broader now (~130 lines
across all the common openings, up from ~50) and matches by *position*
rather than by move-order text, so transpositions (1.Nf3 d5 2.c4 vs.
1.c4 d5 2.Nf3 reaching the same position) are correctly recognized as
book either way — a move-order string match can never do that. Also
fixed: `makeMove` (branching off to explore a move on the board) computed
move color/number from array-index parity, which silently mislabels
everything for a game that starts with Black to move (a custom
`[FEN]`/`[SetUp]` PGN) — the same bug already fixed elsewhere in this
codebase for game loading, just missed here.

**Board size control (new).** A shrink/grow slider plus +/− buttons next
to the board, 50%–100% of the board's natural fluid width, persisted
across sessions (`board-ui-store.ts`).

**Keyboard navigation (new).** ← / → for previous/next move, Home/End
for start/end, from anywhere on the page except while actually typing in
a field or operating another control with its own arrow-key behavior
(`use-keyboard-navigation.ts`).

**Other bugs fixed:** a stale-closure bug in the new board-tint code
(caught in self-review before shipping); the "Load a game" dialog kept
showing a PGN error after switching to the FEN/Samples/Import tab.

## What changed in the previous pass

This codebase had already been through earlier phases (see git history /
prior notes) but had never actually been run — no `npm install`, no dev
server, nothing. That pass audited it against a real console error
(`Received NaN for the` `strokeWidth` `attribute`, in `chess-board.tsx`),
fixed everything found, and rebuilt the UI from the ground up.

**Bugs fixed**

- **The NaN `strokeWidth` console error.** react-chessboard measures its
  own container to size its internal SVG (arrows, notation); mounting it
  before that container had a real, laid-out width fed it 0/undefined and
  produced this warning on every load. `chess-board.tsx` now measures the
  container itself (`ResizeObserver`) and doesn't mount `<Chessboard>`
  until it has a confirmed non-zero width, showing a skeleton placeholder
  until then. This removes the whole class of bug rather than patching
  the specific NaN.
- **Move numbers and colors were wrong for any game starting with Black
  to move** (a FEN/PGN with a custom `[FEN]`/`[SetUp]` tag). They were
  assigned from array-index parity (`index % 2 === 0 ? "w" : "b"`) instead
  of the actual position, so such a game had every move mislabeled —
  wrong move numbers, White's and Black's moves swapped. Fixed in
  `game-store.ts` to read `.turn()` and the FEN's own fullmove counter at
  each step.
- **Stale analysis could be shown for the wrong game.** The "is this
  analysis still current" check compared move lists but not game
  identity, so loading a *second* game that happened to start from the
  same FEN as a first (e.g. two standard-start games — extremely common)
  would keep showing the first game's classifications and eval against
  the second game's moves. Fixed by giving the game store a `gameId` that
  changes on every load and keying stored analysis to it
  (`analyze-game.ts`'s `isAnalysisCurrent`, `game-store.ts`).
- A null-narrowing bug in the analysis store (`current?.startFen ===
  startFen ? current.moves : []` — the ternary's true branch can't
  actually see through the optional-chained condition) that would have
  been a build-time type error.
- `formatEval` no longer prints the nonsensical `-M0` if the engine is
  ever asked to evaluate an already-checkmated position. (That only fixed
  the label; the missing evaluation itself is fixed in the top section.)
- `scripts/copy-stockfish.mjs` now reads the exact `.wasm` filename the
  chosen `.js` build expects out of its own source, instead of picking
  the "best-scoring" `.wasm` independently — the two were previously only
  linked by filename heuristics, which is fine in the common case but
  could in principle pair a `.js` with the wrong `.wasm`.
- Every file was also run through a full TypeScript project check
  (hand-built ambient type shims for every dependency, since this sandbox
  has no network access to actually `npm install` and get real ones) to
  catch anything a read-through alone would miss.

**Rebuilt for the "adaptive depth" and "progressive analysis" requirements**
(previously: a fixed depth selector, and results that only appeared once
the *entire* game finished analyzing):

- `analyzeGame` now runs a fast pass over every position first (depth 12
  by default), classifying and streaming each move to the UI as soon as
  it's ready — usually within one ply of the scan itself.
- It then automatically re-verifies whatever came out **critical** —
  a Brilliant/Great/Miss/Mistake/Blunder call, a big evaluation swing, or
  an endgame position — at a higher depth (18), again streaming updates
  as they land. See `isCriticalPly` in `analyze-game.ts`.
- A "Deepen analysis" action re-verifies the same critical set at depth
  24, and a "Thorough pass" checkbox raises both depths up front.
- The whole thing is cancelable mid-scan and shows which phase it's in.

**Rebuilt UI**, dark by default (soft near-black, not pure black) with a
full light theme, an indigo/violet accent, and Fraunces (display) + Inter
(UI) + JetBrains Mono (notation/eval). Notable pieces:

- A ten-classification icon system (`classification-icon.tsx`) — colored
  badges (Brilliant gets its own diamond silhouette; everything else is a
  circle) with a distinct glyph and color per tier, appearing inline in
  the move list, in a "just played" callout above the board, and in Key
  Moments — with tooltips explaining each one.
- Tap-to-move on the board (select a piece, see legal-move dots and
  capture rings, tap a destination) alongside drag-and-drop, plus
  last-move and check highlighting — all `squareStyles`-driven.
- "Load a game" moved out of a permanent sidebar card and into a header
  action that opens a dialog (PGN / FEN / Samples / Import tabs), so the
  board is the first and only thing in view once a game is loaded.
- The old always-mounted manual "Engine" panel is now "Explore this
  position" — collapsed by default, and it only boots its Stockfish
  worker once actually expanded, rather than on every page load.
- Framer Motion throughout: the eval bar's fill, classification icons
  popping in as they resolve, the theme toggle, dialog/tooltip
  transitions.

## Tech stack

Next.js 15 (App Router) + TypeScript · Tailwind CSS 4 · chess.js ·
react-chessboard (Clariity, v5) · Stockfish WASM via a Web Worker
(`stockfish` npm package, nmrugg/Stockfish.js — Stockfish 19, lite or full,
single- or multi-threaded, your choice in the settings menu) · Zustand · Recharts (eval graph) · Framer Motion · Radix
(Dialog, Tabs, Tooltip, Label, Slot) primitives styled directly, no
external UI kit.

## Getting started

This was built and checked in a sandbox with no network access, so it's
never been through an actual `npm install` or dev server — see
"What wasn't (and couldn't be) verified here" below. On your machine:

```bash
npm install     # also stages the Stockfish engine files — see below
npm run dev     # http://localhost:3000
```

`npm install` triggers `scripts/copy-stockfish.mjs` (a postinstall hook),
which finds the Stockfish 19 builds inside `node_modules/stockfish` and
copies each one (plus its `.wasm`) into `public/engine/`, along with a small
manifest so the app knows which filenames to load (the package may bake a
content hash into them, which changes across versions). If that script ever warns that it
couldn't find a match (an npm package layout change), `public/engine/`
will be empty and analysis will fail to start; the warning it prints
explains what to check.

## Engine choice (Lite / Penuh, Single / Multi)

*Pengaturan tampilan → Mesin analisis* has two switches, saved in the browser:

| | Single | Multi |
|---|---|---|
| **Lite** (default) | `stockfish-19-lite-single` — about 1.7 MB, runs everywhere | `stockfish-19-lite` — about 1.6 MB, several cores |
| **Penuh** | `stockfish-19-single` — about 94 MB, much stronger network, slower per position | `stockfish-19` — about 94 MB, strongest and fastest |

(Sizes from the package's README.) The menu shows which build is actually running. A change applies the
next time an engine starts, so the menu offers "Terapkan (muat ulang)".

- **Multi needs a cross-origin-isolated page** (`SharedArrayBuffer`). `next.config.mjs` now sends
  `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` on every
  page. Check `crossOriginIsolated` in the browser console. Anything the page loads from another site
  must then allow it; this app only loads its own files and CORS `fetch`es, which is fine. If you add
  cross-origin images or scripts and they break, host them yourself or start with
  `CHESSLENS_NO_ISOLATION=1` (headers off, Multi unavailable).
- **It never leaves you without an engine.** If Multi is chosen but the page is not isolated (or the
  device has 1–2 cores), the same strength runs Single; if a chosen build is missing or fails to load,
  Lite single starts. The menu says which and why. Multi uses all cores but one (at most 8) as the UCI
  `Threads` option.
- `npm install` stages all four builds (about 190 MB of Full ones in `public/engine/`, which is
  git-ignored). `STOCKFISH_BUILDS=lite npm install` stages only the two Lite builds.
- Logic: `src/lib/engine/engine-build.ts` (unit-tested), the choice: `engine-settings-store.ts`, the boot:
  `stockfish-client.ts`. The analysis numbers shift with the engine: Penuh at the same depth is a better
  opinion than Lite, so labels can differ between the two on close calls.

## Saved reviews, mistake training, opening explorer and tablebase

**Saved across refreshes** (`lib/persist/`, wired by `components/analysis-persistence.tsx`): the finished review of the last 20 games is kept in the browser's IndexedDB, keyed by a fingerprint of the start position and the moves, so loading the same game again brings the review back instead of re-running it. The game that was on the board is restored after a refresh. A review is stored only when every ply has its verdict, and restored only when the stored moves match the game exactly. Games being played against the engine are never saved.

**Latihan tab** (`lib/training/`, `components/board/training-tab.tsx`): "learn from your mistakes". Pick a side; each of that side's blunders, mistakes and misses (optionally inaccuracies) becomes a question. The board opens on the position before the move; play a better move. The engine's first choice and any other stored line within 3 win-% of it count as right, so an equally good alternative is not marked wrong. A wrong try puts the board back; a hint tints the piece, a second shows the move. While a question waits, the live engine's arrows are hidden so they cannot give it away. Answers are judged from the lines stored in the review (MultiPV 2), so a good move the engine did not list can be marked wrong — "Lihat jawaban" shows what it preferred.

**Database tab** (`components/board/database-tab.tsx`): the Lichess opening explorer (masters or Lichess games; clicking a move plays it as a side line) and, with seven pieces or fewer and no castling rights, the endgame tablebase. Both go through server routes (`app/api/explorer`, `app/api/tablebase`) so the browser's requests stay same-origin under the cross-origin-isolation headers, and repeated lookups are cached.

- **The explorer needs a token.** Lichess stopped answering anonymous explorer requests. Create a personal access token (no scopes) at <https://lichess.org/account/oauth/token> and set `LICHESS_API_TOKEN` (`.env.local`, or Vercel → Settings → Environment Variables, then redeploy). It stays on the server. Without it the explorer section explains this and the tablebase still works (it needs no token).
- The tablebase's per-move result is given for the side that *answers*; the panel mirrors it so each move reads from the mover's side (a "loss" for the answerer is a win for you).
- Not wired into move classification: the review's labels still come from the engine alone.

## Local engines (.exe) through a bridge

Analysis and the opponent in Main can run on a native UCI engine instead of the browser's WASM Stockfish: Stockfish 19, Reckless, your own — whatever you list. A page cannot start an `.exe`, so a small Node script (`bridge/bridge.mjs`, `npm run bridge`) on your PC runs the engines you list in `bridge/engines.json` and relays UCI text over a WebSocket on `127.0.0.1`. Setup for Windows is in [bridge/README.md](bridge/README.md).

- `StockfishClient` talks UCI through an `EngineTransport` (`lib/engine/engine-transport.ts`): a Worker for WASM, `BridgeTransport` (`bridge-transport.ts`) for a local engine. Nothing above the client (review, Deep Search, live panel, what-if lines, Main, Latihan) knows the difference. `new StockfishClient("analysis" | "play")` picks the engine chosen for that purpose in the settings.
- **Fallback, always:** if the bridge is not running, the engine id is not in its list, or the handshake fails, the client boots the browser's Stockfish. If the connection drops mid-session, what was waiting fails with a clear message ("Koneksi ke engine lokal terputus.") and the next use starts afresh (falling back if need be) instead of hanging.
- **Reviews are keyed by engine** (`gameFingerprint(..., engineKey)`): a review made with one engine is never offered for another. Reviews saved before this existed are the browser engine's and stay valid.
- **Capabilities** come from the bridge's probe at start-up: an opponent without `UCI_Elo` offers only the Maksimum level, one with it has the level's rating clamped to its range. The finished game's PGN names the engine that really played.
- **Security:** the bridge listens on 127.0.0.1 only, accepts only the `allowedOrigins` you list and localhost Host headers, takes engine *ids* (never paths) from the page, lets through only plain UCI commands, and refuses `setoption` names that point at files or folders (set those in `engines.json`). It caps concurrent engines.
- Score scale: move labels and accuracy use a win-% curve fitted to Stockfish's centipawns, so another engine's review can differ and is not comparable.

## Importing PGNs from the web (what is repaired, what is refused)

`loadPgn` no longer hands the text to chess.js as it is (`lib/chess/pgn-normalize.ts`). PGN copied from an article, a broadcast page or a database viewer often is not strict PGN, and chess.js refuses it whole. Now:

- **Repaired silently:** figurine pieces (♘f3), `½-½` and long dashes in results and castling (`1–0`, `O–O`), `e.p.`, evaluation symbols (`⩲ ∞ +-`), a unicode ellipsis, nested braces in comments, `;` comments, BOM / CRLF / non-breaking spaces, and broken header tags (unquoted, stray quotes — or dropped, since no tag is needed to analyse a game).
- **Several games in one text:** the first loads, a note says so, and the import sheet lists the games to pick from.
- **A bad or unreadable move mid-game** (a typo, a null move `--`): the game loads up to it and a dismissible note says where it was cut. A first move that is illegal is still an error.
- **Variants** (Chess960, Crazyhouse, …) are refused with a clear message — chess.js and the engine play standard chess only. Account imports leave variant games out of the list (Chess.com's `rules` field; Lichess's `perfType` filter plus a check on `variant`).

## Piece set

Ships with **cburnett** (Lichess/Chessground's default, and Wikipedia's)
rather than the requested Merida: Merida's licensing is murkier and
wasn't available from a source this build could pull from with
confidence, so cburnett stands in as the clean, unambiguously-licensed —
and itself "Lichess-style" — choice. All 12 SVGs under
`public/pieces/cburnett/` have been verified byte-for-byte against the
authentic set embedded in python-chess's `chess/svg.py` (GPL-licensed,
the same well-known cburnett source Lichess and Wikipedia both use) — not
just visually similar, exactly identical. To swap in Merida (or anything
else), replace the 12 same-named files in that folder — no code changes
needed, since `pieces.tsx` sizes whatever it's given at ~100% of the
square rather than assuming particular artwork proportions.

## What wasn't (and couldn't be) verified here

- **Local engines:** the bridge was tested against a fake UCI engine and against the real Stockfish 19 run under Node (origin and host checks, command filter, option order, process cleanup, concurrency cap, the client's local path, fallback and mid-session loss). Not run: a Windows `.exe`, Reckless or a home-made engine, a browser's WebSocket to `127.0.0.1` from an HTTPS page (Chrome/Firefox allow it; Safari blocks it — not tried), and the settings panel's layout.

- **Saved reviews, mistake training, explorer and tablebase** were verified headlessly only: the stores and pure logic against the real game and analysis stores, the two API routes against a mocked `fetch`, and the pages and routes on a dev server. There was no browser (IndexedDB itself, the board interactions of the Latihan tab, the new tabs' layout on a phone) and no route to Lichess (the explorer's and tablebase's live responses — their parsers follow the documented JSON). Try them once in a browser after deploying.

No network access for *running* anything in this sandbox means no `npm
install`, so nothing here has actually been executed — no dev server, no
real build, no bundler, no real `tsc` against the actual installed
dependency types. That constraint is unchanged from the previous pass.
What's different this round: web access for *reading* was available, so
several things that were previously educated guesses are now confirmed
against real sources rather than approximated —

- react-chessboard v5's actual `options` API (the `pieces` render-prop
  shape, `arrowOptions`, `draggingPieceStyle`/`draggingPieceGhostStyle`,
  `onPieceDrop`/`onSquareClick` payloads) was fetched from the library's
  own current docs (`docs/D_OptionsApi.mdx` and its migration guide) and
  the board/piece code was corrected to match exactly, rather than
  inferred from summaries. This is what surfaced the actual piece-sizing
  bug (see above) — the previous pass's version rendered, just at the
  wrong size, so it wasn't the kind of thing a type-checker alone would
  ever catch.
- All 12 piece SVGs were diffed byte-for-byte against a verified-authentic
  reference (see "Piece set" above) rather than assumed correct.
- The Chess.com and Lichess import routes' assumed JSON shapes
  (`games[].pgn`/`.white`/`.black`/`.end_time`/`.time_class` for
  Chess.com; `players.white.user.name` / `players.white.rating` for
  Lichess) were checked against real documentation and a published Rust
  client's field-for-field type definitions and match what's implemented.

Still true from before:

- A full TypeScript project check (hand-written ambient type shims for
  every dependency) was run again over everything touched, the same way
  as last pass, to catch what a read-through alone would miss.
- A small number of narrow, manually-verified-safe gaps remain in that
  check (mainly: native DOM event handlers on plain
  `<input>`/`<textarea>` elements read as `any` rather than their real
  event types) — none affect runtime behavior, only how strictly the
  check harness itself could confirm it.
- The opening book (see above) is a broad, hand-picked sample of known
  main-line theory, not a real opening database — it recognizes common
  theory and won't recognize genuine sidelines, by design (see the note
  at the top of `opening-book.ts`).

**First things worth checking after `npm install && npm run dev`:** that
the board renders with no console errors and pieces look right at
various board sizes; that "Review game" actually starts producing
classified moves; that the board-size slider and ← → / Home / End
navigation feel smooth; and that "Explore this position" successfully
boots its own engine instance when expanded.
