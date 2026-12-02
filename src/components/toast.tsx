"use client";

import { useEffect } from "react";

import { useToastStore } from "@/lib/toast";

const VISIBLE_MS = 2400;

/** Polite live region, so screen readers announce "PGN diunduh" without stealing focus. */
export function Toast() {
  const message = useToastStore((s) => s.message);
  const nonce = useToastStore((s) => s.nonce);
  const hide = useToastStore((s) => s.hide);

  useEffect(() => {
    if (message === null) return;
    const timer = window.setTimeout(hide, VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [message, nonce, hide]);

  return (
    <div className={`toast${message !== null ? " on" : ""}`} role="status" aria-live="polite">
      {message}
    </div>
  );
}
