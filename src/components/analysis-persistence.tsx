"use client";

import { useEffect } from "react";

import { getDefaultStorage } from "@/lib/persist/analysis-cache";
import { startSessionPersistence } from "@/lib/persist/session-persistence";

/**
 * Renders nothing: keeps the game on the board and its finished review in
 * the browser (IndexedDB), so a refresh or a second visit does not start
 * from an empty board or re-run the analysis.
 */
export function AnalysisPersistence() {
  useEffect(() => startSessionPersistence(getDefaultStorage()), []);
  return null;
}
