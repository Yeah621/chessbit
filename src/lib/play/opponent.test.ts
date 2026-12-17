import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { useEngineSettings, engineKeyFor } from "@/lib/engine/engine-settings-store";

import { opponentCaps, opponentName } from "./opponent";

const info = (over: Record<string, unknown>) => ({
  id: "sf19", name: "SF", ok: true, error: null, engineName: "Stockfish 19", hasElo: true, eloMin: 1320, eloMax: 3190, hasMultiPv: true, ...over,
});

beforeEach(() => {
  useEngineSettings.setState({
    analysisEngine: null, playEngine: null, localActive: { analysis: null, play: null },
    bridge: { state: "unknown", engines: [], error: null },
  });
});

test("the opponent is named after the engine that is really playing", () => {
  assert.equal(opponentName(), "Stockfish 19", "the browser engine by default");
  useEngineSettings.setState({ playEngine: "sf19", localActive: { analysis: null, play: null }, bridge: { state: "online", engines: [info({ id: "sf19", engineName: "Stockfish 19.1", name: "My SF" })], error: null } });
  assert.equal(opponentName(), "Stockfish 19", "chosen but not running (fell back): still the browser engine");
  useEngineSettings.setState({ localActive: { analysis: null, play: "sf19" } });
  assert.equal(opponentName(), "Stockfish 19.1");
  useEngineSettings.setState({ bridge: { state: "online", engines: [info({ id: "sf19", engineName: null, name: "My SF" })], error: null } });
  assert.equal(opponentName(), "My SF", "falls back to the configured name");
  useEngineSettings.setState({ bridge: { state: "offline", engines: [], error: "x" } });
  assert.equal(opponentName(), "sf19", "its id when nothing else is known");
});

test("level abilities are known only for a chosen engine on an online bridge", () => {
  assert.equal(opponentCaps(), null);
  useEngineSettings.setState({ playEngine: "sf19", bridge: { state: "offline", engines: [info({})], error: null } });
  assert.equal(opponentCaps(), null, "bridge offline: the browser engine plays, all levels");
  useEngineSettings.setState({ bridge: { state: "online", engines: [info({ hasElo: false, eloMin: null, eloMax: null })], error: null } });
  assert.deepEqual(opponentCaps(), { hasElo: false, eloMin: null, eloMax: null });
  useEngineSettings.setState({ bridge: { state: "online", engines: [info({ ok: false })], error: null } });
  assert.equal(opponentCaps(), null, "an engine that failed its probe is not trusted");
});

test("the engine key follows the settings", () => {
  assert.equal(engineKeyFor({ analysisEngine: null, playEngine: null }, "analysis"), "wasm");
  assert.equal(engineKeyFor({ analysisEngine: "sf19", playEngine: null }, "analysis"), "local:sf19");
  assert.equal(engineKeyFor({ analysisEngine: "sf19", playEngine: "reckless" }, "play"), "local:reckless");
  assert.equal(engineKeyFor({ analysisEngine: "sf19", playEngine: null }, "play"), "wasm");
});
