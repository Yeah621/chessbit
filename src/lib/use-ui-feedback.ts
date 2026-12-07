"use client";

import { useEffect } from "react";

/** Controls that ripple when pressed. */
const RIPPLE = ".icon-btn, .primary-btn, .controls button, .fab button, .pill-btn, .chip-toggle";

/**
 * The design's pressed-button feedback, for every control at once from one
 * capturing listener: a soft ripple from the press point. It is purely visual:
 * pressing a control makes no sound (the little "tick" that used to play was
 * removed), and the ripple is skipped under prefers-reduced-motion.
 */
export function useUiFeedback() {
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element)) return;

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
