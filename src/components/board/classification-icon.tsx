"use client";

import { CLASSIFICATION_STYLES } from "@/lib/analysis/classification-style";
import { cn } from "@/lib/utils";
import type { MoveClassification } from "@/types/chess";

/**
 * The glyph inside each classification's badge. Kept as vector shapes
 * (paths/lines/circles) rather than an icon font or emoji so every badge
 * renders identically everywhere — no font fallback, no emoji-style
 * differences across platforms.
 *
 * The error tiers and the two "wow" tiers use the standard chess
 * annotation symbols — "!!" Brilliant, "!" Great, "?!" Inaccuracy, "?"
 * Mistake, "??" Blunder — the same convention Chess.com's Game Review
 * (and every PGN annotator) uses, drawn as shapes (a rounded bar + dot for
 * "!", a stroked hook + dot for "?") so they don't depend on any font.
 */

/** A single "!" — a rounded bar over a dot — centered on `cx`. */
function Bang({ cx, top, height, width, dotR, gap }: {
  cx: number;
  top: number;
  height: number;
  width: number;
  dotR: number;
  gap: number;
}) {
  return (
    <>
      <rect x={cx - width / 2} y={top} width={width} height={height} rx={width / 2} fill="white" />
      <circle cx={cx} cy={top + height + gap + dotR} r={dotR} fill="white" />
    </>
  );
}

/** A single "?" drawn in a 24-unit box, optionally scaled/shifted with
 *  `transform` to sit beside a second glyph ("?!" and "??"). */
const QUESTION_HOOK =
  "M8.9 9.1C8.9 7.3 10.2 6.1 12 6.1C13.9 6.1 15.1 7.3 15.1 8.9C15.1 10.3 14.3 11 13.3 11.8C12.4 12.5 12 13 12 14.2";

function Question({ transform, stroke, dotR }: { transform?: string; stroke: number; dotR: number }) {
  return (
    <g transform={transform}>
      <path
        d={QUESTION_HOOK}
        fill="none"
        stroke="white"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={12} cy={17.8} r={dotR} fill="white" />
    </g>
  );
}

function Glyph({ classification }: { classification: MoveClassification }) {
  switch (classification) {
    case "brilliant": // "!!"
      return (
        <>
          <Bang cx={8.3} top={5.6} height={8.2} width={2.4} dotR={1.4} gap={1.6} />
          <Bang cx={15.7} top={5.6} height={8.2} width={2.4} dotR={1.4} gap={1.6} />
        </>
      );
    case "great": // "!"
      return <Bang cx={12} top={5.2} height={8.8} width={2.7} dotR={1.6} gap={1.7} />;
    case "best": // star
      return (
        <path
          d="M12.00 5.00 L13.82 9.89 L19.04 10.11 L14.95 13.36 L16.35 18.39 L12.00 15.50 L7.65 18.39 L9.05 13.36 L4.96 10.11 L10.18 9.89Z"
          fill="white"
          stroke="white"
          strokeWidth={0.6}
          strokeLinejoin="round"
        />
      );
    case "excellent": // thumbs-up
      return (
        <>
          <rect x={5.4} y={11.2} width={2.9} height={7.2} rx={0.9} fill="white" />
          <path
            d="M9.4 11.4 12.3 5.9C12.7 5.2 13.7 5.2 14.1 5.8C14.5 6.4 14.6 7.2 14.3 7.9L13.7 9.6H17.6C18.6 9.6 19.3 10.6 19 11.5L17.6 16.7C17.4 17.5 16.7 18 15.9 18H9.4Z"
            fill="white"
          />
        </>
      );
    case "good": // check
      return (
        <path
          d="M7 12.6 10.3 15.8 17 8.8"
          fill="none"
          stroke="white"
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      );
    case "book":
      return (
        <>
          <path
            d="M12 8.3c-1.3-1-3-1.4-4.6-1.4-.5 0-1 .04-1.5.1v8.6c.5-.07 1-.1 1.5-.1 1.6 0 3.3.4 4.6 1.4V8.3Z"
            fill="white"
          />
          <path
            d="M12 8.3c1.3-1 3-1.4 4.6-1.4.5 0 1 .04 1.5.1v8.6c-.5-.07-1-.1-1.5-.1-1.6 0-3.3.4-4.6 1.4V8.3Z"
            fill="white"
          />
        </>
      );
    case "inaccuracy": // "?!"
      return (
        <>
          <Question transform="translate(0.04 2.1) scale(0.78)" stroke={2.6} dotR={1.8} />
          <Bang cx={16.8} top={6.2} height={7.0} width={2.3} dotR={1.3} gap={1.5} />
        </>
      );
    case "mistake": // "?"
      return <Question stroke={2.3} dotR={1.5} />;
    case "miss":
      return (
        <>
          <circle cx={12} cy={12} r={4} fill="none" stroke="white" strokeWidth={1.6} />
          <circle cx={12} cy={12} r={1} fill="white" />
          <line x1={12} y1={4.6} x2={12} y2={6.8} stroke="white" strokeWidth={1.6} strokeLinecap="round" />
          <line x1={12} y1={17.2} x2={12} y2={19.4} stroke="white" strokeWidth={1.6} strokeLinecap="round" />
          <line x1={4.6} y1={12} x2={6.8} y2={12} stroke="white" strokeWidth={1.6} strokeLinecap="round" />
          <line x1={17.2} y1={12} x2={19.4} y2={12} stroke="white" strokeWidth={1.6} strokeLinecap="round" />
        </>
      );
    case "blunder": // "??"
      return (
        <>
          <Question transform="translate(0.08 3.62) scale(0.66)" stroke={3.0} dotR={2.0} />
          <Question transform="translate(8.08 3.62) scale(0.66)" stroke={3.0} dotR={2.0} />
        </>
      );
    default:
      return null;
  }
}

interface ClassificationIconProps {
  classification: MoveClassification;
  /** Pixel size of the badge (square). */
  size?: number;
  className?: string;
  /** Skip the drop-shadow — used when stacking many icons where the shadow
   *  reads as visual noise (e.g. a dense move list). */
  flat?: boolean;
  /** Set when the label is already written out next to the icon, so screen
   *  readers don't announce it twice. Left off (the default), the icon
   *  announces its own label — a bare badge on the board or in the move list
   *  would otherwise say nothing at all. */
  decorative?: boolean;
}

/** A single classification as a colored circular badge with its glyph in
 *  white — the same shape language as Chess.com's Game Review, and still
 *  never dependent on color alone since every tier has its own glyph. */
export function ClassificationIcon({
  classification,
  size = 20,
  className,
  flat,
  decorative = false,
}: ClassificationIconProps) {
  const style = CLASSIFICATION_STYLES[classification];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn("shrink-0", !flat && "drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]", className)}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : style.label}
      aria-hidden={decorative ? "true" : undefined}
    >
      <circle cx={12} cy={12} r={11} fill={style.color} />
      <Glyph classification={classification} />
    </svg>
  );
}

interface ClassificationBadgeProps {
  classification: MoveClassification;
  size?: number;
  showLabel?: boolean;
  className?: string;
}

/** The icon plus its label in a soft pill — for spots with room to spare,
 *  like the "just played" callout above the board or the key-moments list. */
export function ClassificationBadge({
  classification,
  size = 22,
  showLabel = true,
  className,
}: ClassificationBadgeProps) {
  const style = CLASSIFICATION_STYLES[classification];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-sm font-medium leading-none",
        className
      )}
      style={{ backgroundColor: style.soft, color: style.color }}
    >
      <ClassificationIcon classification={classification} size={size} flat decorative={showLabel} />
      {showLabel && <span>{style.label}</span>}
    </span>
  );
}
