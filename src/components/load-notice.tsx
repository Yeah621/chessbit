"use client";

import { useGameStore } from "@/lib/chess/game-store";

/**
 * A note about the game on the board when it loaded with a caveat (several
 * games were pasted and the first was taken; a bad move cut the game short).
 * Shown only while that very game is on the board, and dismissible.
 */
export function LoadNotice() {
  const notice = useGameStore((s) => s.loadNotice);
  const gameId = useGameStore((s) => s.gameId);
  const dismiss = useGameStore((s) => s.dismissNotice);
  if (!notice || notice.gameId !== gameId) return null;
  return (
    <div
      role="status"
      className="mx-3 mt-2 flex items-start gap-2 rounded-xl px-3 py-2 text-[13px]"
      style={{ background: "rgba(245,166,35,0.18)", color: "var(--tx)" }}
    >
      <span className="min-w-0 flex-1">{notice.text}</span>
      <button type="button" className="shrink-0 font-bold" onClick={dismiss} aria-label="Tutup catatan">
        ×
      </button>
    </div>
  );
}
