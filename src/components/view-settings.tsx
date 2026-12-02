"use client";

import { useEffect, useRef, useState } from "react";

import { Icon } from "@/components/icons";
import {
  ARROW_STYLE_IDS,
  BOARD_PALETTES,
  PIECE_SETS,
  PIECE_SET_LABEL,
  useBoardUiStore,
} from "@/lib/chess/board-ui-store";
import { pieceSrc } from "@/lib/chess/pieces";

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

  useEffect(() => {
    if (!open) return;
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
      </div>
    </span>
  );
}
