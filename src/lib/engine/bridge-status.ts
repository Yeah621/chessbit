import { listBridgeEngines } from "./bridge-transport";

/**
 * Chrome asks the person for permission before a public page (the Vercel site) may connect to
 * 127.0.0.1; the check waits long enough for them to answer. A bridge that is simply not running
 * refuses at once, so this costs nothing in that case.
 */
const CHECK_TIMEOUT_MS = 20000;
import { useEngineSettings } from "./engine-settings-store";

/** Asks the local bridge which engines it offers and records the answer (online + list, or offline + why). */
export async function refreshBridge(): Promise<void> {
  const { bridgeUrl, bridge, setBridge } = useEngineSettings.getState();
  setBridge({ state: "checking", engines: bridge.engines, error: null });
  try {
    const engines = await listBridgeEngines(bridgeUrl, CHECK_TIMEOUT_MS);
    setBridge({ state: "online", engines, error: null });
  } catch (err) {
    setBridge({ state: "offline", engines: [], error: err instanceof Error ? err.message : String(err) });
  }
}
