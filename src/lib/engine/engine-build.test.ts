import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BASELINE,
  engineKey,
  loadFailedPlan,
  resolveBuild,
  threadsFor,
  type EngineEnv,
  type EngineManifest,
  type EnginePrefs,
} from "./engine-build";

const f = (name: string) => ({ worker: `${name}.js`, wasm: `${name}.wasm` });
const ALL: EngineManifest = {
  worker: "stockfish-19-lite-single.js",
  wasm: "stockfish-19-lite-single.wasm",
  builds: {
    "lite-single": f("stockfish-19-lite-single"),
    "lite-multi": f("stockfish-19-lite"),
    "full-single": f("stockfish-19-single"),
    "full-multi": f("stockfish-19"),
  },
};
const LEGACY: EngineManifest = { worker: "stockfish-19-lite-single.js", wasm: "stockfish-19-lite-single.wasm" };
const ISOLATED: EngineEnv = { isolated: true, cores: 8 };
const PLAIN: EngineEnv = { isolated: false, cores: 8 };
const pick = (strength: EnginePrefs["strength"], threading: EnginePrefs["threading"]): EnginePrefs => ({ strength, threading });

test("the default choice is the Lite single build, with no fallback", () => {
  const plan = resolveBuild(ALL, pick("lite", "single"), PLAIN)!;
  assert.equal(plan.key, "lite-single");
  assert.equal(plan.worker, "stockfish-19-lite-single.js");
  assert.equal(plan.threads, 1);
  assert.equal(plan.fallback, null);
});

test("every Lite/Penuh × Single/Multi choice maps to its own build on an isolated page", () => {
  for (const strength of ["lite", "full"] as const) {
    for (const threading of ["single", "multi"] as const) {
      const plan = resolveBuild(ALL, pick(strength, threading), ISOLATED)!;
      assert.equal(plan.key, engineKey(pick(strength, threading)));
      assert.equal(plan.fallback, null);
      assert.equal(plan.threads, threading === "multi" ? 7 : 1, "all cores but one on a multi build, 1 on a single build");
    }
  }
});

test("Multi on a page that is not cross-origin isolated falls back to the same strength, single", () => {
  const full = resolveBuild(ALL, pick("full", "multi"), PLAIN)!;
  assert.deepEqual([full.key, full.requested, full.fallback, full.threads], ["full-single", "full-multi", "not-isolated", 1]);
  const lite = resolveBuild(ALL, pick("lite", "multi"), PLAIN)!;
  assert.deepEqual([lite.key, lite.fallback], ["lite-single", "not-isolated"]);
});

test("thread count: all cores but one, at most 8, and a one- or two-core device skips Multi", () => {
  assert.equal(threadsFor(4), 3);
  assert.equal(threadsFor(16), 8);
  assert.equal(threadsFor(1), 1);
  assert.equal(threadsFor(Number.NaN), 1);
  const two = resolveBuild(ALL, pick("lite", "multi"), { isolated: true, cores: 2 })!;
  assert.deepEqual([two.key, two.fallback, two.threads], ["lite-single", "few-cores", 1]);
  const four = resolveBuild(ALL, pick("lite", "multi"), { isolated: true, cores: 4 })!;
  assert.deepEqual([four.key, four.threads], ["lite-multi", 3]);
});

test("a build missing from public/engine falls back to the nearest one", () => {
  const liteOnly: EngineManifest = { ...ALL, builds: { "lite-single": ALL.builds!["lite-single"], "lite-multi": ALL.builds!["lite-multi"] } };
  const penuh = resolveBuild(liteOnly, pick("full", "multi"), ISOLATED)!;
  assert.deepEqual([penuh.key, penuh.requested, penuh.fallback, penuh.threads], ["lite-single", "full-multi", "missing", 1], "Penuh is gone, so the Lite single build, never a silent Lite multi");
  const noMulti: EngineManifest = { ...ALL, builds: { "lite-single": ALL.builds!["lite-single"], "full-single": ALL.builds!["full-single"] } };
  const single = resolveBuild(noMulti, pick("full", "multi"), ISOLATED)!;
  assert.deepEqual([single.key, single.fallback], ["full-single", "missing"]);
});

test("an older manifest (no builds table) only has the Lite single build", () => {
  const ok = resolveBuild(LEGACY, pick("lite", "single"), PLAIN)!;
  assert.deepEqual([ok.key, ok.worker, ok.fallback], [BASELINE, "stockfish-19-lite-single.js", null]);
  const asked = resolveBuild(LEGACY, pick("full", "multi"), ISOLATED)!;
  assert.deepEqual([asked.key, asked.requested, asked.fallback, asked.threads], [BASELINE, "full-multi", "missing", 1]);
});

test("nothing staged means no plan", () => {
  assert.equal(resolveBuild({ worker: null, wasm: null }, pick("lite", "single"), PLAIN), null);
  assert.equal(resolveBuild({ worker: null, wasm: null, builds: {} }, pick("lite", "single"), PLAIN), null);
});

test("a build that fails to load is replaced once by Lite single, and the baseline itself is not retried", () => {
  const failed = resolveBuild(ALL, pick("full", "multi"), ISOLATED)!;
  const next = loadFailedPlan(ALL, failed)!;
  assert.deepEqual([next.key, next.requested, next.fallback, next.threads], ["lite-single", "full-multi", "load-failed", 1]);
  assert.equal(loadFailedPlan(ALL, next), null);
  assert.equal(loadFailedPlan(LEGACY, failed), null, "no builds table, nothing to fall back to");
});
