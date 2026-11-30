import type { EngineLine } from "@/types/chess";

/** Formats a White's-perspective score for display, e.g. "+0.34", "-1.20", "M3", "-M2". */
export function formatEval(cp: number | null, mate: number | null): string {
  if (mate !== null) {
    if (mate === 0) return "#"; // already checkmate — a bare score can't say who won; see formatLineEval
    return `${mate > 0 ? "M" : "-M"}${Math.abs(mate)}`;
  }
  if (cp === null) return "—";
  const pawns = cp / 100;
  const sign = pawns > 0 ? "+" : "";
  return `${sign}${pawns.toFixed(2)}`;
}

/**
 * Formats a whole engine line for display. Prefer this over formatEval
 * whenever you hold the EngineLine: a position that is already over shows
 * its actual result ("1-0" / "0-1" for checkmate, "½-½" for stalemate) —
 * the one thing the bare (cp, mate) pair cannot express, since `mate 0`
 * has no sign.
 */
export function formatLineEval(line: EngineLine): string {
  const terminal = line.terminal;
  if (terminal) {
    if (terminal.kind === "stalemate") return "½-½";
    return terminal.winner === "w" ? "1-0" : "0-1";
  }
  return formatEval(line.cp, line.mate);
}
