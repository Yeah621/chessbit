"use client";

import { useId, useState } from "react";

import { CoachCard } from "./coach-card";
import { DatabaseTab } from "./database-tab";
import { EngineStrip } from "./engine-strip";
import { EngineTab } from "./engine-tab";
import { MoveList } from "./move-list";
import { PhasesTab } from "./phases-tab";
import { SummaryTab } from "./summary-tab";
import { TrainingTab } from "./training-tab";
import { WhatIfPanel } from "./what-if-panel";
import { WhyPanel } from "./why-panel";

const TABS = [
  { id: "summary", label: "Ringkasan" },
  { id: "moves", label: "Langkah" },
  { id: "engine", label: "Engine" },
  { id: "phases", label: "Fase" },
  { id: "training", label: "Latihan" },
  { id: "database", label: "Database" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * The panel beside (or below) the board: the engine status line, the coach
 * card for the move on the board, why that move is Brilliant or Great when it
 * is, the "what if" card while a side line is open, and the tabs. Only the open tab is mounted, so the live engine
 * on the Engine tab searches only while you are looking at it.
 */
export function ReviewPanel({ onImport }: { onImport: () => void }) {
  const [tab, setTab] = useState<TabId>("summary");
  const baseId = useId();
  const activeIndex = TABS.findIndex((t) => t.id === tab);

  return (
    <aside className="review" aria-label="Panel review">
      <EngineStrip />
      <CoachCard />
      <WhyPanel />
      <WhatIfPanel />
      <div className={`tabs${TABS.length > 4 ? " tabs-scroll" : ""}`} role="tablist" aria-label="Bagian review">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${baseId}-tab-${t.id}`}
            aria-controls={`${baseId}-panel-${t.id}`}
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
        {TABS.length <= 4 && (
          <span className="tab-underline" style={{ transform: `translateX(${activeIndex * 100}%)` }} aria-hidden="true" />
        )}
      </div>
      <div role="tabpanel" id={`${baseId}-panel-${tab}`} aria-labelledby={`${baseId}-tab-${tab}`}>
        {tab === "summary" && <SummaryTab onImport={onImport} />}
        {tab === "moves" && (
          <div className="tab-page flush">
            <MoveList />
          </div>
        )}
        {tab === "engine" && <EngineTab />}
        {tab === "phases" && <PhasesTab />}
        {tab === "training" && <TrainingTab />}
        {tab === "database" && <DatabaseTab />}
      </div>
    </aside>
  );
}
