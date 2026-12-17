"use client";

import { useEffect, useState } from "react";

import { refreshBridge } from "@/lib/engine/bridge-status";
import { DEFAULT_BRIDGE_URL } from "@/lib/engine/bridge-transport";
import { useEngineSettings } from "@/lib/engine/engine-settings-store";
import { usePlayStore } from "@/lib/play/play-store";

interface ChoiceProps {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}

/** "Bawaan (WASM)" plus one button per engine the bridge lists; a saved choice the bridge no longer offers stays visible. */
function EngineChoice({ label, value, onChange, disabled }: ChoiceProps) {
  const engines = useEngineSettings((s) => s.bridge.engines);
  const usable = engines.filter((e) => e.ok);
  const missing = value !== null && !usable.some((e) => e.id === value);
  return (
    <>
      <h5 style={{ marginTop: 10 }}>{label}</h5>
      <div className="segmented" role="group" aria-label={label} style={{ flexWrap: "wrap" }}>
        <button type="button" className={value === null ? "on" : undefined} aria-pressed={value === null} disabled={disabled} onClick={() => onChange(null)}>
          Bawaan (WASM)
        </button>
        {usable.map((e) => (
          <button key={e.id} type="button" className={value === e.id ? "on" : undefined} aria-pressed={value === e.id} disabled={disabled} onClick={() => onChange(e.id)}>
            {e.name}
          </button>
        ))}
        {missing && (
          <button type="button" className="on" aria-pressed disabled={disabled} title="Engine ini belum tersedia di jembatan">
            {value} (offline)
          </button>
        )}
      </div>
    </>
  );
}

/**
 * Settings for running the analysis and/or the opponent on a native engine
 * (an .exe) through the local bridge (bridge/bridge.mjs). The browser's
 * Stockfish stays the default and the fallback.
 */
export function LocalEngineSettings() {
  const bridge = useEngineSettings((s) => s.bridge);
  const bridgeUrl = useEngineSettings((s) => s.bridgeUrl);
  const analysisEngine = useEngineSettings((s) => s.analysisEngine);
  const playEngine = useEngineSettings((s) => s.playEngine);
  const localActive = useEngineSettings((s) => s.localActive);
  const setBridgeUrl = useEngineSettings((s) => s.setBridgeUrl);
  const setAnalysisEngine = useEngineSettings((s) => s.setAnalysisEngine);
  const setPlayEngine = useEngineSettings((s) => s.setPlayEngine);
  const playing = usePlayStore((s) => s.phase === "playing");
  const [urlDraft, setUrlDraft] = useState(bridgeUrl);

  useEffect(() => {
    void refreshBridge();
  }, []);

  const broken = bridge.engines.filter((e) => !e.ok);
  const status =
    bridge.state === "online"
      ? `Jembatan terhubung · ${bridge.engines.filter((e) => e.ok).length} engine siap`
      : bridge.state === "checking"
        ? "Memeriksa jembatan…"
        : bridge.state === "offline"
          ? "Jembatan tidak terdeteksi"
          : "Belum diperiksa";

  return (
    <>
      <h5 style={{ marginTop: 16 }}>Engine lokal (.exe)</h5>
      <p className="settings-note" aria-live="polite">
        <b>{status}</b>{" "}
        <button type="button" className="pill-btn" onClick={() => void refreshBridge()} disabled={bridge.state === "checking"}>
          Cek koneksi
        </button>
      </p>
      {bridge.state === "offline" && (
        <p className="settings-note">
          Jalankan <code>node bridge/bridge.mjs</code> di komputer ini (lihat bridge/README.md). Di Chrome, izinkan akses ke perangkat lokal bila diminta. Selama belum tersambung, aplikasi memakai Stockfish bawaan.
        </p>
      )}
      {broken.length > 0 && (
        <p className="settings-note">
          Tidak bisa dijalankan: {broken.map((e) => `${e.id} (${e.error ?? "gagal"})`).join(", ")}.
        </p>
      )}

      <EngineChoice label="Analisis dan engine langsung" value={analysisEngine} onChange={setAnalysisEngine} />
      {analysisEngine !== null && (
        <p className="settings-note">
          {localActive.analysis === null && bridge.state !== "online"
            ? "Jembatan tidak tersambung, jadi analisis memakai Stockfish bawaan."
            : "Review yang sudah selesai tidak diulang otomatis; jalankan ulang untuk memakai engine ini. Label langkah dan akurasi dikalibrasi untuk Stockfish, jadi hasil engine lain bisa berbeda dan tidak sebanding."}
        </p>
      )}

      <EngineChoice label="Lawan di Main" value={playEngine} onChange={setPlayEngine} disabled={playing} />
      {playing && <p className="settings-note">Lawan tidak bisa diganti saat game berjalan.</p>}
      {playEngine !== null && bridge.state === "online" && (
        <p className="settings-note">Level dengan peringkat memakai UCI_Elo; engine tanpa opsi itu hanya menawarkan level Maksimum.</p>
      )}

      <details style={{ marginTop: 8 }}>
        <summary className="settings-note" style={{ cursor: "pointer" }}>
          Alamat jembatan
        </summary>
        <input
          className="field"
          style={{ width: "100%", marginTop: 6 }}
          value={urlDraft}
          spellCheck={false}
          aria-label="Alamat jembatan engine"
          onChange={(e) => setUrlDraft(e.target.value)}
          onBlur={() => {
            const next = urlDraft.trim() || DEFAULT_BRIDGE_URL;
            if (/^wss?:\/\//i.test(next)) {
              setBridgeUrl(next);
              void refreshBridge();
            } else {
              setUrlDraft(bridgeUrl);
            }
          }}
        />
      </details>
    </>
  );
}
