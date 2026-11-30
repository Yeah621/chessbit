export interface ImportedGame {
  id: string;
  pgn: string;
  white: string;
  black: string;
  whiteRating: number | null;
  blackRating: number | null;
  /** PGN-style result: "1-0" | "0-1" | "1/2-1/2" | "*". */
  result: string;
  /** Unix seconds, when available. */
  endTime: number | null;
  timeClass: string | null;
  url: string | null;
}

export interface ImportResponse {
  games: ImportedGame[];
}

export interface ImportErrorResponse {
  error: string;
}
