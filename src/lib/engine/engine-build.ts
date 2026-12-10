/**
 * Which Stockfish build to start, decided from what the person picked
 * (Lite or Penuh, Single or Multi), what scripts/copy-stockfish.mjs staged in
 * public/engine, and what this page can actually run.
 *
 * Pure on purpose (no DOM, no store): the client feeds it the manifest, the
 * saved choice and the environment, and gets back one plan. Anything that
 * cannot be honored is downgraded to the nearest build that works, and the
 * plan says why, so the settings menu can tell the person instead of the
 * engine silently doing something else.
 */

export type EngineStrength = "lite" | "full";
export type EngineThreading = "single" | "multi";
export type EngineKey = `${EngineStrength}-${EngineThreading}`;

export interface EngineFiles {
  worker: string;
  wasm: string | null;
}

/** public/engine/manifest.json. `worker` / `wasm` are the Lite single build, kept for older manifests. */
export interface EngineManifest {
  worker: string | null;
  wasm: string | null;
  builds?: Partial<Record<EngineKey, EngineFiles>>;
}

export interface EnginePrefs {
  strength: EngineStrength;
  threading: EngineThreading;
}

export interface EngineEnv {
  /** crossOriginIsolated with SharedArrayBuffer: what the multi-threaded builds need. */
  isolated: boolean;
  /** navigator.hardwareConcurrency */
  cores: number;
}

export type EngineFallback = "not-isolated" | "few-cores" | "missing" | "load-failed";

export interface EnginePlan {
  /** The build that will run. */
  key: EngineKey;
  /** The build that was asked for. */
  requested: EngineKey;
  worker: string;
  wasm: string | null;
  /** Search threads (the UCI `Threads` option); 1 for the single-threaded builds. */
  threads: number;
  /** Why `key` differs from `requested`, or null when it does not. */
  fallback: EngineFallback | null;
}

export const BASELINE: EngineKey = "lite-single";
export const MAX_THREADS = 8;

export const ENGINE_LABEL: Record<EngineKey, string> = {
  "lite-single": "Stockfish 19 lite · single",
  "lite-multi": "Stockfish 19 lite · multi",
  "full-single": "Stockfish 19 penuh · single",
  "full-multi": "Stockfish 19 penuh · multi",
};

export const FALLBACK_NOTE: Record<EngineFallback, string> = {
  "not-isolated": "Multi butuh halaman yang terisolasi (header COOP/COEP) dan di sini tidak tersedia, jadi memakai single.",
  "few-cores": "Perangkat ini hanya punya 1–2 core, jadi memakai single.",
  missing: "Build yang dipilih tidak ada di public/engine, jadi memakai yang terdekat. Jalankan npm install lagi.",
  "load-failed": "Build yang dipilih gagal dimuat, jadi kembali ke Lite single.",
};

export function engineKey(prefs: EnginePrefs): EngineKey {
  return `${prefs.strength}-${prefs.threading}`;
}

/** Threads to use on a multi build: all cores but one (the page needs one), at most MAX_THREADS. */
export function threadsFor(cores: number): number {
  const n = Number.isFinite(cores) ? Math.floor(cores) : 1;
  return Math.max(1, Math.min(MAX_THREADS, n - 1));
}

export function resolveBuild(manifest: EngineManifest, prefs: EnginePrefs, env: EngineEnv): EnginePlan | null {
  const requested = engineKey(prefs);

  // A manifest from before the builds table: only the Lite single build exists.
  if (manifest.builds === undefined) {
    if (!manifest.worker) return null;
    return {
      key: BASELINE,
      requested,
      worker: manifest.worker,
      wasm: manifest.wasm,
      threads: 1,
      fallback: requested === BASELINE ? null : "missing",
    };
  }

  const builds = manifest.builds;
  const threads = threadsFor(env.cores);
  let threading: EngineThreading = prefs.threading;
  let fallback: EngineFallback | null = null;

  if (threading === "multi" && !env.isolated) {
    threading = "single";
    fallback = "not-isolated";
  } else if (threading === "multi" && threads < 2) {
    threading = "single";
    fallback = "few-cores";
  }

  const wanted: EngineKey = `${prefs.strength}-${threading}`;
  const order: EngineKey[] = [wanted, `${prefs.strength}-single`, BASELINE];
  const key = order.find((k) => builds[k] !== undefined);
  if (key === undefined) return null;
  const files = builds[key] as EngineFiles;
  if (key !== wanted) fallback = "missing";

  return {
    key,
    requested,
    worker: files.worker,
    wasm: files.wasm,
    threads: key.endsWith("multi") ? threads : 1,
    fallback,
  };
}

/** What to start instead when the planned build's worker fails to load; null when it already was the baseline. */
export function loadFailedPlan(manifest: EngineManifest, failed: EnginePlan): EnginePlan | null {
  if (failed.key === BASELINE) return null;
  const files = manifest.builds?.[BASELINE];
  if (!files) return null;
  return { key: BASELINE, requested: failed.requested, worker: files.worker, wasm: files.wasm, threads: 1, fallback: "load-failed" };
}
