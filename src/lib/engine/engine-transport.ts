/**
 * The two-way text pipe a StockfishClient talks UCI through. A browser
 * Worker already looks like this; so does the WebSocket to the local bridge
 * (bridge-transport.ts), which is how a .exe engine plugs in without the
 * client knowing the difference.
 */
export interface EngineTransport {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  postMessage(command: string): void;
  terminate(): void;
}

/** What the bridge says about one of the engines listed in the person's engines.json (never a file path). */
export interface BridgeEngineInfo {
  id: string;
  name: string;
  ok: boolean;
  error: string | null;
  engineName: string | null;
  /** UCI_Elo support, for the opponent's levels in Main. */
  hasElo: boolean;
  eloMin: number | null;
  eloMax: number | null;
  hasMultiPv: boolean;
}
