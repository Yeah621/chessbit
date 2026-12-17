"use client";

import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import {
  ARROW_STYLE_IDS,
  BOARD_PALETTES,
  ENGINE_LINE_CHOICES,
  PIECE_SETS,
  PIECE_SET_LABEL,
  useBoardUiStore,
} from "@/lib/chess/board-ui-store";
import { pieceSrc } from "@/lib/chess/pieces";
import { ENGINE_LABEL, FALLBACK_NOTE, type EngineStrength, type EngineThreading } from "@/lib/engine/engine-build";
import { useEngineSettings } from "@/lib/engine/engine-settings-store";
import { LocalEngineSettings } from "./local-engine-settings";
import {
  applyTheme,
  currentTheme,
  makeTheme,
  MODE_LABEL,
  STYLE_LABEL,
  themeMode,
  themeStyle,
  type Theme,
  type ThemeMode,
  type ThemeStyle,
} from "@/lib/theme";

const STYLES: readonly ThemeStyle[] = ["neo", "classic"];
const MODES: readonly ThemeMode[] = ["light", "dark"];
const STRENGTHS: ReadonlyArray<{ id: EngineStrength; label: string }> = [
  { id: "lite", label: "Lite" },
  { id: "full", label: "Penuh" },
];
const THREADINGS: ReadonlyArray<{ id: EngineThreading; label: string }> = [
  { id: "single", label: "Single" },
  { id: "multi", label: "Multi" },
];

/**
 * The "Pengaturan tampilan" button and its popover: piece set, board colors,
 * arrow style, and whether move arrows and classification badges show. It
 * closes on Esc and on a press anywhere outside it. The popover stays in the
 * DOM (hidden) so it can animate; while closed it is `visibility: hidden`, so
 * nothing in it can be tabbed to.
 */
export function ViewSettings() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement | null>(null);
  // null until the popover first opens: <html> already has the right theme, this only mirrors it.
  const [theme, setTheme] = useState<Theme | null>(null);

  const pieceSet = useBoardUiStore((s) => s.pieceSet);
  const boardColor = useBoardUiStore((s) => s.boardColor);
  const arrowStyle = useBoardUiStore((s) => s.arrowStyle);
  const showArrows = useBoardUiStore((s) => s.showArrows);
  const showBadges = useBoardUiStore((s) => s.showBadges);
  const setPieceSet = useBoardUiStore((s) => s.setPieceSet);
  const setBoardColor = useBoardUiStore((s) => s.setBoardColor);
  const setArrowStyle = useBoardUiStore((s) => s.setArrowStyle);
  const setShowArrows = useBoardUiStore((s) => s.setShowArrows);
  const setShowBadges = useBoardUiStore((s) => s.setShowBadges);
  const liveEngine = useBoardUiStore((s) => s.liveEngine);
  const showEngineArrows = useBoardUiStore((s) => s.showEngineArrows);
  const engineLines = useBoardUiStore((s) => s.engineLines);
  const setLiveEngine = useBoardUiStore((s) => s.setLiveEngine);
  const setShowEngineArrows = useBoardUiStore((s) => s.setShowEngineArrows);
  const setEngineLines = useBoardUiStore((s) => s.setEngineLines);

  const strength = useEngineSettings((s) => s.strength);
  const threading = useEngineSettings((s) => s.threading);
  const active = useEngineSettings((s) => s.active);
  const setStrength = useEngineSettings((s) => s.setStrength);
  const setThreading = useEngineSettings((s) => s.setThreading);
  // The choice only takes effect when an engine boots, so a change made while one is running waits for a reload.
  const pendingReload = active !== null && active.requested !== `${strength}-${threading}`;

  useEffect(() => {
    if (!open) return;
    setTheme(currentTheme());
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function pickTheme(next: Theme) {
    applyTheme(next);
    setTheme(next);
  }

  return (
    <span ref={rootRef} style={{ display: "contents" }}>
      <button
        type="button"
        className="icon-btn"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label="Pengaturan tampilan"
        title="Pengaturan tampilan"
      >
        <Icon name="tune" />
      </button>
      <div className={`settings-pop${open ? " open" : ""}`} role="group" aria-label="Pengaturan tampilan">
        <h5>Tema</h5>
        <div className="segmented" role="group" aria-label="Tema">
          {STYLES.map((id) => {
            const on = theme !== null && themeStyle(theme) === id;
            return (
              <button key={id} type="button" className={on ? "on" : undefined} aria-pressed={on} onClick={() => pickTheme(makeTheme(id, themeMode(theme ?? currentTheme())))}>
                {STYLE_LABEL[id]}
              </button>
            );
          })}
        </div>
        <h5>Mode</h5>
        <div className="segmented" role="group" aria-label="Mode">
          {MODES.map((id) => {
            const on = theme !== null && themeMode(theme) === id;
            return (
              <button key={id} type="button" className={on ? "on" : undefined} aria-pressed={on} onClick={() => pickTheme(makeTheme(themeStyle(theme ?? currentTheme()), id))}>
                {MODE_LABEL[id]}
              </button>
            );
          })}
        </div>
        <h5>Set bidak</h5>
        <div className="piece-grid">
          {PIECE_SETS.map((id) => (
            <button
              key={id}
              type="button"
              className={pieceSet === id ? "on" : undefined}
              aria-pressed={pieceSet === id}
              aria-label={PIECE_SET_LABEL[id]}
              title={PIECE_SET_LABEL[id]}
              onClick={() => setPieceSet(id)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pieceSrc(id, "wN")} alt="" />
            </button>
          ))}
        </div>
        <h5>Warna papan</h5>
        <div className="swatches">
          {BOARD_PALETTES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={boardColor === p.id ? "on" : undefined}
              aria-pressed={boardColor === p.id}
              aria-label={p.label}
              title={p.label}
              style={{ background: `linear-gradient(135deg, ${p.light} 50%, ${p.dark} 50%)` }}
              onClick={() => setBoardColor(p.id)}
            />
          ))}
        </div>
        <h5>Gaya panah</h5>
        <div className="segmented">
          {ARROW_STYLE_IDS.map((id) => (
            <button key={id} type="button" className={arrowStyle === id ? "on" : undefined} aria-pressed={arrowStyle === id} onClick={() => setArrowStyle(id)}>
              {id}
            </button>
          ))}
        </div>
        <button type="button" className={`toggle-row${showArrows ? " on" : ""}`} role="switch" aria-checked={showArrows} onClick={() => setShowArrows(!showArrows)}>
          Panah langkah
          <i />
        </button>
        <button type="button" className={`toggle-row${showBadges ? " on" : ""}`} role="switch" aria-checked={showBadges} onClick={() => setShowBadges(!showBadges)}>
          Lencana klasifikasi
          <i />
        </button>
        <button type="button" className={`toggle-row${liveEngine ? " on" : ""}`} role="switch" aria-checked={liveEngine} onClick={() => setLiveEngine(!liveEngine)}>
          Engine langsung
          <i />
        </button>
        <button
          type="button"
          className={`toggle-row${liveEngine && showEngineArrows ? " on" : ""}`}
          role="switch"
          aria-checked={liveEngine && showEngineArrows}
          disabled={!liveEngine}
          style={liveEngine ? undefined : { opacity: 0.5 }}
          onClick={() => setShowEngineArrows(!showEngineArrows)}
        >
          Panah rekomendasi engine
          <i />
        </button>
        <h5 style={{ marginTop: 12 }}>Garis engine (cabang)</h5>
        <div className="segmented" role="group" aria-label="Jumlah garis engine">
          {ENGINE_LINE_CHOICES.map((n) => (
            <button key={n} type="button" className={engineLines === n ? "on" : undefined} aria-pressed={engineLines === n} onClick={() => setEngineLines(n)}>
              {n}
            </button>
          ))}
        </div>
        <h5 style={{ marginTop: 12 }}>Mesin analisis</h5>
        <div className="segmented" role="group" aria-label="Kekuatan mesin">
          {STRENGTHS.map(({ id, label }) => (
            <button key={id} type="button" className={strength === id ? "on" : undefined} aria-pressed={strength === id} onClick={() => setStrength(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Thread mesin">
          {THREADINGS.map(({ id, label }) => (
            <button key={id} type="button" className={threading === id ? "on" : undefined} aria-pressed={threading === id} onClick={() => setThreading(id)}>
              {label}
            </button>
          ))}
        </div>
        <p className="settings-note">
          {strength === "full"
            ? "Penuh: jaringan neural besar (±94 MB, diunduh sekali). Jauh lebih kuat, tapi lebih berat."
            : "Lite: ±1,7 MB, cepat dimuat, lebih lemah."}{" "}
          {threading === "multi" ? "Multi memakai beberapa core dan butuh halaman terisolasi." : "Single jalan di semua browser."}
        </p>
        {active !== null && (
          <p className="settings-note" aria-live="polite">
            Aktif: <b>{ENGINE_LABEL[active.key]}</b>
            {active.threads > 1 ? ` · ${active.threads} thread` : ""}
            {active.fallback !== null && !pendingReload ? ` — ${FALLBACK_NOTE[active.fallback]}` : ""}
          </p>
        )}
        {pendingReload && (
          <button type="button" className="pill-btn" onClick={() => window.location.reload()}>
            Terapkan (muat ulang)
          </button>
        )}
        <LocalEngineSettings />
      </div>
    </span>
  );
}
