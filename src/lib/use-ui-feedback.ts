"use client";

import { useEffect } from "react";

import { useBoardUiStore } from "@/lib/chess/board-ui-store";
import { playTick } from "@/lib/sound";

/** Controls that ripple when pressed. */
const RIPPLE = ".icon-btn, .primary-btn, .controls button, .fab button, .pill-btn, .chip-toggle";
/** Controls that also tick (when sound is on). */
const TICK =
  ".icon-btn, .primary-btn, .pill-btn, .chip-toggle, .segmented button, .tabs button, .toggle-row, .swatches button, .piece-grid button, .controls [data-k='flip'], .controls .play, .fab .fp";

/**
 * The design's pressed-button feedback, for every control at once from one
 * capturing listener: a soft ripple from the press point and a faint tick.
 * The ripple is skipped under prefers-reduced-motion; the tick follows the
 * sound setting.
 */
export function useUiFeedback() {
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;

      if (target.closest(TICK) && useBoardUiStore.getState().soundOn) playTick();

      const button = target.closest<HTMLElement>(RIPPLE);
      if (!button || reduceMotion.matches || (button as HTMLButtonElement).disabled) return;
      const rect = button.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height) * 2;
      const ripple = document.createElement("span");
      ripple.className = "rip";
      ripple.style.cssText = `width:${size}px;height:${size}px;left:${event.clientX - rect.left - size / 2}px;top:${event.clientY - rect.top - size / 2}px`;
      button.append(ripple);
      window.setTimeout(() => ripple.remove(), 650);
    }

    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);
}
