"use client";

import { useEffect, useRef } from "react";

/**
 * Lets a section's entrance animation wait until it is actually on screen
 * (the design's "results animate in as you scroll to them"). The element
 * gets `rv`, which pauses its animations, and `vis` once it is at least 15%
 * visible, which releases them. With reduced motion — or no
 * IntersectionObserver — it does nothing and the content just shows.
 */
export function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    node.classList.add("rv");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("vis");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.15 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return ref;
}
