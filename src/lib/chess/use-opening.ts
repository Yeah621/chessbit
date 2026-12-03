"use client";

import { useEffect, useMemo, useState } from "react";

import { registerBookLoader, setExtraBookPositions } from "@/lib/analysis/opening-book";
import { buildOpeningTable, findOpening, type OpeningTable } from "@/lib/analysis/opening-names";
import { chooseOpening, type OpeningInfo } from "./game-info";
import { useGameStore } from "./game-store";

// The table is a few hundred KB, so it is loaded on first use (once), not
// bundled into the first page. An empty or missing table is fine: the lookup
// then finds nothing and the PGN's own tags are used.
let tablePromise: Promise<OpeningTable> | null = null;
function loadTable(): Promise<OpeningTable> {
  tablePromise ??= import("@/data/openings.json")
    .then((module) => buildOpeningTable(module.default as unknown as ReadonlyArray<readonly [string, string, string]>))
    .catch(() => new Map() as OpeningTable);
  return tablePromise;
}

// The same table that names openings also tells the review which positions are
// "Book": every named opening position counts as theory. The review awaits this
// before it classifies a single move (see runAnalysis in analysis-store.ts).
registerBookLoader(async () => {
  const table = await loadTable();
  setExtraBookPositions(new Set(table.keys()));
});

/** The opening of the loaded game: its PGN tag, else the Lichess dataset's name for it, else Chess.com's. */
export function useOpening(): OpeningInfo {
  const headers = useGameStore((s) => s.headers);
  const moveList = useGameStore((s) => s.moveList);
  const [table, setTable] = useState<OpeningTable | null>(null);

  useEffect(() => {
    let alive = true;
    void loadTable().then((loaded) => {
      if (alive) setTable(loaded);
    });
    return () => {
      alive = false;
    };
  }, []);

  return useMemo(() => {
    const found = table && moveList.length > 0 ? findOpening(table, moveList.map((entry) => entry.fen)) : null;
    return chooseOpening(headers, found ? { eco: found.eco, name: found.name } : null);
  }, [table, headers, moveList]);
}
