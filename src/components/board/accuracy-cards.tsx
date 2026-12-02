"use client";

import { useEffect, useState } from "react";

import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { pieceSrc } from "@/lib/chess/pieces";

/** Counts up from 0 to `target` (ease-out); jumps straight there under reduced motion. */
function useCountUp(target: number, durationMs = 1200): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);
  return value;
}

export interface AccuracyCardData {
  name: string;
  /** 0-100, or null when this side has nothing to measure (shown as a dash). */
  accuracy: number | null;
  /** Small line under the bar, e.g. "Perkiraan rating 1720" or "ACPL 24". */
  caption?: string;
}

function Card({ color, data }: { color: "w" | "b"; data: AccuracyCardData }) {
  const pieceSet = useBoardUiStore((s) => s.pieceSet);
  const shown = useCountUp(data.accuracy ?? 0);
  return (
    <div>
      <small>
        <span className="mini">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={pieceSrc(pieceSet, color === "w" ? "wK" : "bK")} alt="" />
        </span>
        {data.name}
      </small>
      <strong>{data.accuracy === null ? "—" : shown.toFixed(1)}</strong>
      <div className="bar">
        <i style={{ width: `${data.accuracy === null ? 0 : shown}%`, transition: "none" }} />
      </div>
      {data.caption && <span>{data.caption}</span>}
    </div>
  );
}

/** The two accuracy cards: a king, the name, the number (counting up) and a bar. */
export function AccuracyCards({ white, black }: { white: AccuracyCardData; black: AccuracyCardData }) {
  return (
    <div className="acc-cards">
      <Card color="w" data={white} />
      <Card color="b" data={black} />
    </div>
  );
}
