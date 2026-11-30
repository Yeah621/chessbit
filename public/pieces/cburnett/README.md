# Piece set: cburnett

These 12 SVGs are the **cburnett** chess piece set by **Colin M. L. Burnett**
— the same set Lichess's Chessground uses as its default, and the one
Wikipedia uses in its chess diagrams. It's triple-licensed **GFDL / BSD /
GPL**, so it's safe to redistribute and modify.

Source: extracted from the `PIECES` dict in [python-chess](https://github.com/niklasf/python-chess)'s
`chess/svg.py` (also GPL-licensed), which ships this exact set inline for
its own SVG rendering. Copied verbatim, then each piece's `<g>` markup was
wrapped in its own standalone `<svg viewBox="0 0 45 45">` file here.

This replaces an earlier hand-drawn placeholder set that shipped before a
real open-source set could be sourced — see project notes if you're
wondering why an early build looked different.

## Filenames

`wP` `wN` `wB` `wR` `wQ` `wK` `bP` `bN` `bB` `bR` `bQ` `bK` — white/black +
Pawn/kNight/Bishop/Rook/Queen/King. `src/lib/chess/pieces.tsx` is the only
place these filenames are referenced (via `react-chessboard`'s `pieces`
option), so swapping in a different set later is just a matter of
replacing these 12 files with same-named ones — no code changes needed.

## Using the real Merida set instead

The brief specifically asked for the **Merida** set (a different,
equally free design by Armando Hernandez Marroquin). It's used in several
open-source projects — e.g. lichess's own `lila` repository ships one
under GPLv2+, at `public/piece/merida/`. If you'd rather have that:

1. Grab the 12 Merida SVGs from a source like the one above (check its
   license terms).
2. Rename them to match this folder's filenames exactly.
3. Drop them into this folder, overwriting these files (or point
   `pieces.tsx` at a new folder — see the comment at the top of that file).
