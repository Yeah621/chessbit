"use client";

import { create } from "zustand";

/** The one-line toast at the bottom of the screen ("FEN disalin", "PGN diunduh"). */
interface ToastState {
  message: string | null;
  /** Bumps on every show(), so the same message shown twice still restarts the timer. */
  nonce: number;
  show: (message: string) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>()((set) => ({
  message: null,
  nonce: 0,
  show: (message) => set((s) => ({ message, nonce: s.nonce + 1 })),
  hide: () => set({ message: null }),
}));

export function toast(message: string): void {
  useToastStore.getState().show(message);
}
