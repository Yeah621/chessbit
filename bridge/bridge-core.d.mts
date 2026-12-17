export interface BridgeEngineInfo {
  id: string;
  name: string;
  ok: boolean;
  error: string | null;
  engineName: string | null;
  hasElo: boolean;
  eloMin: number | null;
  eloMax: number | null;
  hasMultiPv: boolean;
}
export interface EngineDef {
  id: string;
  name: string;
  path: string;
  args: string[];
  cwd: string;
  options: Array<[string, string]>;
}
export interface BridgeConfig {
  port: number;
  host: string;
  allowedOrigins: Set<string>;
  maxConnections: number;
  engines: Map<string, EngineDef>;
}
export const DEFAULT_PORT: number;
export function sanitizeCommand(raw: string): { ok: true; line: string } | { ok: false; reason: string };
export function loadConfig(raw: unknown): BridgeConfig;
export function probeEngine(def: EngineDef, opts?: { timeoutMs?: number }): Promise<BridgeEngineInfo & { options: string[] }>;
export function publicInfo(infos: Array<BridgeEngineInfo & { options?: string[] }>): BridgeEngineInfo[];
export function createBridge(
  config: BridgeConfig,
  opts?: { log?: (line: string) => void }
): { readonly infos: BridgeEngineInfo[]; start(): Promise<{ port: number }>; stop(): Promise<void> };
