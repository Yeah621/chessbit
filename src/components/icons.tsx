import type { SVGProps } from "react";

/**
 * The ChessLens icon set — the exact glyphs from the design, drawn on a 24px
 * grid with a 2px round stroke. They are static markup (never user input), so
 * they go in as the <svg>'s inner HTML instead of being re-typed as JSX; a
 * glyph's own `fill="none"` still wins over the svg-level `currentColor` fill.
 */
const PATHS = {
  first: "<path d=\"M6 5v14\" fill=\"none\"/><path d=\"M19 6l-9 6 9 6z\"/>",
  prev: "<path d=\"M17 5.5l-9 6.5 9 6.5z\"/>",
  next: "<path d=\"M7 5.5l9 6.5-9 6.5z\"/>",
  last: "<path d=\"M18 5v14\" fill=\"none\"/><path d=\"M5 6l9 6-9 6z\"/>",
  play: "<path d=\"M7 4.5l12 7.5-12 7.5z\"/>",
  pause: "<rect x=\"6\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/><rect x=\"14\" y=\"5\" width=\"4\" height=\"14\" rx=\"1\"/>",
  flip: "<path d=\"M7 20V5M7 5L3.5 8.5M7 5l3.5 3.5M17 4v15M17 19l-3.5-3.5M17 19l3.5-3.5\" fill=\"none\"/>",
  on: "<path d=\"M4 9.5v5h3.5l5 4v-13l-5 4z\"/><path d=\"M16 9a4 4 0 010 6M18.8 6.5a8 8 0 010 11\" fill=\"none\"/>",
  off: "<path d=\"M4 9.5v5h3.5l5 4v-13l-5 4z\"/><path d=\"M16.5 9.5l5 5M21.5 9.5l-5 5\" fill=\"none\"/>",
  sun: "<circle cx=\"12\" cy=\"12\" r=\"4\"/><path d=\"M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8\" fill=\"none\"/>",
  moon: "<path d=\"M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z\"/>",
  neo: "<path d=\"M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z\"/><path d=\"M19 3.5v3M17.5 5h3\" fill=\"none\"/>",
  x: "<path d=\"M6 6l12 12M18 6L6 18\" fill=\"none\"/>",
  dl: "<path d=\"M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M12 11v6M9.5 14.5L12 17l2.5-2.5\" fill=\"none\"/>",
  imp: "<path d=\"M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14\" fill=\"none\"/>",
  tune: "<path d=\"M4 7h9M19 7h1M4 17h1M11 17h9\" fill=\"none\"/><circle cx=\"16\" cy=\"7\" r=\"2.5\" fill=\"none\"/><circle cx=\"8\" cy=\"17\" r=\"2.5\" fill=\"none\"/>",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, ...props }: { name: IconName } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
      dangerouslySetInnerHTML={{ __html: PATHS[name] }}
    />
  );
}
