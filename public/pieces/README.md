# Piece sets

One folder per set, twelve SVGs each (`wK wQ wR wB wN wP bK bQ bR bB bN bP`).
The settings popover lists them in the order of `PIECE_SETS` in
`src/lib/chess/board-ui-store.ts`; a new set is a new folder of the same twelve
file names plus one entry there (and one in `PIECE_SET_LABEL`).

| Folder      | Notes |
|-------------|-------|
| `cburnett`  | Colin M. L. Burnett's set (GFDL / BSD / GPL) — see `cburnett/README.md`. The default. |
| `merida`, `alpha`, `staunty`, `cardinal`, `pirouetti`, `kosal` | Taken from the ChessLens design file (`ChessLens_Game_Review_3.html`), which embeds them. These are the sets Lichess also ships. |

**Licences differ per set, and some Lichess sets are non-commercial or
share-alike.** Before publishing or redistributing this project, check each
set's licence upstream and drop the ones you cannot use.
