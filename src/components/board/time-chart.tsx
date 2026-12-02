"use client";

import { useMemo } from "react";

import { useGameStore } from "@/lib/chess/game-store";
import { parseTimeControl, timeSpentPerPly } from "@/lib/chess/pgn-clocks";
import { stopPlayback } from "@/lib/chess/playback";
import { useReveal } from "@/lib/use-reveal";

const WIDTH = 300;
const HEIGHT = 64;
/** Bars are scaled so the slowest ordinary move fills most of the height. */
const MIN_SCALE_SECONDS = 10;

/** The number at this fraction of the sorted values — the scale ignores a single huge think. */
function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))]!;
}

/**
 * How long each ply took, one bar per ply — White's bright, Black's muted —
 * from the clocks in the PGN. Click a bar to jump to that move. Not shown for
 * games without clock data; the Summary tab only mounts it when there is some.
 */
export function TimeChart() {
  const moveList = useGameStore((s) => s.moveList);
  const clocks = useGameStore((s) => s.clocks);
  const headers = useGameStore((s) => s.headers);
  const currentMoveIndex = useGameStore((s) => s.currentMoveIndex);
  const goToPly = useGameStore((s) => s.goToPly);
  const ref = useReveal<HTMLDivElement>();

  const spent = useMemo(() => timeSpentPerPly(clocks, parseTimeControl(headers.TimeControl)), [clocks, headers.TimeControl]);
  const scale = useMemo(() => {
    const known = spent.filter((value): value is number => value !== null).sort((a, b) => a - b);
    return Math.max(MIN_SCALE_SECONDS, percentile(known, 0.95));
  }, [spent]);

  const count = spent.length;
  if (count === 0 || spent.every((value) => value === null)) return null;

  const slot = WIDTH / count;
  const barWidth = Math.min(7.2, slot * 0.76);

  return (
    <div
      ref={ref}
      className="chart-box time-chart"
      role="img"
      aria-label="Waktu yang dipakai tiap langkah. Klik sebuah batang untuk melompat ke langkah itu."
    >
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block w-full">
        <rect width={WIDTH} height={HEIGHT} fill="var(--g0)" />
        {spent.map((seconds, index) => {
          if (seconds === null) return null;
          const barHeight = Math.max(1.5, Math.min(1, seconds / scale) * 52);
          return (
            <rect
              key={index}
              data-i={index + 1}
              className={index === currentMoveIndex ? "cur" : undefined}
              style={{ ["--d" as string]: index, cursor: "pointer" }}
              x={(index + 0.5) * slot - barWidth / 2}
              y={HEIGHT - 2 - barHeight}
              width={barWidth}
              height={barHeight}
              rx={1.5}
              fill={index % 2 === 1 ? "#7b8194" : "#f4f4f4"}
              onClick={() => {
                stopPlayback();
                goToPly(index);
              }}
            >
              <title>{`${moveList[index]?.moveNumber ?? ""}${moveList[index]?.color === "w" ? "." : "..."} ${moveList[index]?.san ?? ""} — ${seconds.toFixed(1)} dtk`}</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}
