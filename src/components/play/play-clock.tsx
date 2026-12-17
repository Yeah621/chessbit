"use client";

import { useEffect, useState } from "react";

import { useGameStore } from "@/lib/chess/game-store";
import { formatPlayClock, type Side } from "@/lib/play/play-config";
import { usePlayStore } from "@/lib/play/play-store";

/**
 * One player's live clock for a game against the engine. It counts down only
 * on the side to move, shows tenths under ten seconds, and turns red under
 * ten seconds. The time it shows is computed from the store's start mark on
 * every tick, never accumulated, so a slow tick cannot make it drift.
 */
export function PlayClock({ color }: { color: Side }) {
  const remaining = usePlayStore((s) => s.remaining[color]);
  const since = usePlayStore((s) => s.since);
  const phase = usePlayStore((s) => s.phase);
  const turn = useGameStore((s) => s.currentFen.split(" ")[1]);
  const [now, setNow] = useState(0);

  const running = phase === "playing" && since !== null && turn === color;

  useEffect(() => {
    if (!running) return;
    setNow(performance.now());
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, [running, since]);

  const ms = running && since !== null ? Math.max(0, remaining - (Math.max(now, since) - since)) : remaining;
  const low = phase !== "setup" && ms < 10_000;

  return (
    <span className={`clock${running ? " on" : ""}${low ? " low" : ""}`} title="Sisa waktu">
      {formatPlayClock(ms)}
    </span>
  );
}
