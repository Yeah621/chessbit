import type { BridgeEngineInfo, EngineTransport } from "./engine-transport";

/** Where the bridge listens unless the person changed it. Port and host match bridge/engines.example.json. */
export const DEFAULT_BRIDGE_URL = "ws://127.0.0.1:8765";
/** Connecting to a bridge that is not running fails fast; this is the longest we wait. */
export const BRIDGE_CONNECT_TIMEOUT_MS = 2500;

export function bridgeEngineUrl(base: string, engineId: string): string {
  const url = new URL(base);
  url.searchParams.set("engine", engineId);
  return url.toString();
}

export function bridgeListUrl(base: string): string {
  const url = new URL(base);
  url.searchParams.set("list", "1");
  return url.toString();
}

/** Opens a WebSocket (the browser's; tests swap in a Node one) and rejects if it does not open in time. */
function openSocket(url: string, timeoutMs: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
      return;
    }
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("Jembatan engine tidak menjawab."));
    }, timeoutMs);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve(ws);
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Tidak bisa terhubung ke jembatan engine."));
    };
    ws.onclose = () => {
      clearTimeout(timer);
      reject(new Error("Jembatan engine menolak koneksi."));
    };
  });
}

/** One engine process on the bridge, spoken to like a Worker: text in, text out. */
export class BridgeTransport implements EngineTransport {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message?: string }) => void) | null = null;
  /** Fires when the connection ends for any reason other than terminate(). */
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  private done = false;

  private constructor(private readonly ws: WebSocket) {
    ws.onmessage = (event) => this.onmessage?.({ data: event.data });
    ws.onerror = () => this.onerror?.({ message: "Koneksi ke engine lokal bermasalah." });
    ws.onclose = (event) => {
      const wasDone = this.done;
      this.done = true;
      if (!wasDone) this.onclose?.({ code: event.code, reason: event.reason });
    };
  }

  static async connect(url: string, timeoutMs = BRIDGE_CONNECT_TIMEOUT_MS): Promise<BridgeTransport> {
    return new BridgeTransport(await openSocket(url, timeoutMs));
  }

  postMessage(command: string): void {
    if (this.done) return;
    this.ws.send(command);
  }

  terminate(): void {
    if (this.done) return;
    this.done = true;
    this.ws.close();
  }
}

/** Asks the bridge which engines it offers; rejects when it is not running. */
export async function listBridgeEngines(base: string, timeoutMs = BRIDGE_CONNECT_TIMEOUT_MS): Promise<BridgeEngineInfo[]> {
  const ws = await openSocket(bridgeListUrl(base), timeoutMs);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("Jembatan engine tidak mengirim daftar."));
    }, timeoutMs);
    ws.onmessage = (event) => {
      clearTimeout(timer);
      try {
        const body = JSON.parse(String(event.data)) as { type?: string; engines?: BridgeEngineInfo[] };
        if (body.type !== "engines" || !Array.isArray(body.engines)) throw new Error("bad list");
        resolve(body.engines);
      } catch {
        reject(new Error("Jawaban jembatan tidak dikenali."));
      } finally {
        ws.close();
      }
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Koneksi ke jembatan terputus."));
    };
    ws.onclose = () => clearTimeout(timer);
  });
}
