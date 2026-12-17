import type { AnalyzedMove, BoardOrientation, GameAnalysis, GameSource, MoveListEntry } from "@/types/chess";

/**
 * What survives a refresh: the finished review of recent games (so the same
 * game never has to be analysed twice) and the game that was last on the
 * board. Everything goes through a tiny async key-value interface, so the
 * browser's IndexedDB backs it in the app and a plain Map backs it in tests.
 */

export const CACHE_VERSION = 1;
/** How many finished reviews are kept; the oldest go first. */
export const MAX_CACHED_GAMES = 20;
/** A game longer than this is never stored or restored (a corrupt snapshot must not hang the page). */
const MAX_PLIES = 1500;

const ANALYSIS_PREFIX = "analysis:";
const INDEX_KEY = "analysis-index";
const LAST_GAME_KEY = "last-game";

export interface KeyValueStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
}

export function createMemoryStorage(): KeyValueStorage & { size(): number } {
  const map = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      const value = map.get(key);
      return value === undefined ? undefined : (structuredClone(value) as T);
    },
    async set(key, value) {
      map.set(key, structuredClone(value));
    },
    async delete(key) {
      map.delete(key);
    },
    size: () => map.size,
  };
}

/** IndexedDB-backed storage. Every call fails soft: a blocked or full database just means "nothing saved". */
export function createIdbStorage(dbName = "chesslens", storeName = "kv"): KeyValueStorage {
  let opened: Promise<IDBDatabase> | null = null;

  function open(): Promise<IDBDatabase> {
    if (!opened) {
      opened = new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("IndexedDB blocked"));
      });
      opened.catch(() => {
        opened = null;
      });
    }
    return opened;
  }

  async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = work(tx.objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    });
  }

  return {
    async get<T>(key: string) {
      try {
        return (await run("readonly", (s) => s.get(key))) as T | undefined;
      } catch {
        return undefined;
      }
    },
    async set(key, value) {
      try {
        await run("readwrite", (s) => s.put(value, key));
      } catch {
        /* a full or blocked database: the review simply is not kept */
      }
    },
    async delete(key) {
      try {
        await run("readwrite", (s) => s.delete(key));
      } catch {
        /* nothing to do */
      }
    },
  };
}

let defaultStorage: KeyValueStorage | null = null;

/** The app's storage: IndexedDB when the browser has it, otherwise memory (kept only for this tab). */
export function getDefaultStorage(): KeyValueStorage {
  if (!defaultStorage) {
    defaultStorage = typeof indexedDB !== "undefined" ? createIdbStorage() : createMemoryStorage();
  }
  return defaultStorage;
}

/** cyrb53: a fast, well-spread 53-bit string hash (no crypto needed — the stored moves are re-checked on restore). */
function cyrb53(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/** Identifies a game by where it starts, which moves were played and which engine reviewed it — the same game loaded twice gets the same key. */
export function gameFingerprint(
  startFen: string,
  moveList: ReadonlyArray<Pick<MoveListEntry, "from" | "to" | "promotion">>,
  /** The engine that made (or will make) the review: "wasm" or "local:<id>". Reviews by different engines never share a key. */
  engineKey = "wasm"
): string {
  const moves = moveList.map((m) => `${m.from}${m.to}${m.promotion ?? ""}`).join(" ");
  // The browser engine adds nothing to the text, so reviews saved before engines could be chosen stay valid.
  const engine = engineKey === "wasm" ? "" : `|${engineKey}`;
  return `g${CACHE_VERSION}-${cyrb53(`${startFen}|${moves}${engine}`)}`;
}

interface CachedAnalysis {
  v: number;
  fingerprint: string;
  savedAt: number;
  depth: number;
  accuracy: { white: number; black: number };
  moves: AnalyzedMove[];
}

interface IndexEntry {
  key: string;
  savedAt: number;
}

/** A review is worth keeping only when every ply has its verdict. */
export function isCompleteAnalysis(moves: ReadonlyArray<AnalyzedMove | null | undefined>, moveList: readonly MoveListEntry[]): boolean {
  if (moves.length === 0 || moves.length !== moveList.length) return false;
  return moves.every((m, i) => !!m && m.san === moveList[i]!.san && m.from === moveList[i]!.from && m.to === moveList[i]!.to);
}

export async function saveAnalysis(
  storage: KeyValueStorage,
  fingerprint: string,
  analysis: Pick<GameAnalysis, "moves" | "accuracy" | "depth">,
  moveList: readonly MoveListEntry[],
  now: number = Date.now()
): Promise<boolean> {
  if (moveList.length > MAX_PLIES || !isCompleteAnalysis(analysis.moves, moveList)) return false;
  const key = ANALYSIS_PREFIX + fingerprint;
  const record: CachedAnalysis = {
    v: CACHE_VERSION,
    fingerprint,
    savedAt: now,
    depth: analysis.depth,
    accuracy: analysis.accuracy,
    moves: analysis.moves,
  };
  await storage.set(key, record);

  const index = ((await storage.get<IndexEntry[]>(INDEX_KEY)) ?? []).filter((e) => e.key !== key);
  index.push({ key, savedAt: now });
  index.sort((a, b) => b.savedAt - a.savedAt);
  const dropped = index.splice(MAX_CACHED_GAMES);
  await storage.set(INDEX_KEY, index);
  for (const old of dropped) await storage.delete(old.key);
  return true;
}

/** The stored review for this game, or null when there is none or it does not match the moves exactly. */
export async function loadAnalysis(
  storage: KeyValueStorage,
  fingerprint: string,
  moveList: readonly MoveListEntry[]
): Promise<Pick<GameAnalysis, "moves" | "accuracy" | "depth"> | null> {
  const record = await storage.get<CachedAnalysis>(ANALYSIS_PREFIX + fingerprint);
  if (!record || record.v !== CACHE_VERSION || !Array.isArray(record.moves)) return null;
  if (!isCompleteAnalysis(record.moves, moveList)) return null;
  const sane = record.moves.every((m) => m.evalBefore && m.evalAfter && typeof m.classification === "string");
  if (!sane) return null;
  return { moves: record.moves, accuracy: record.accuracy, depth: record.depth };
}

/** The game that was on the board, so a refresh brings it back. */
export interface LastGameSnapshot {
  v: number;
  source: Extract<GameSource, "pgn" | "sample">;
  startFen: string;
  moveList: MoveListEntry[];
  currentMoveIndex: number;
  orientation: BoardOrientation;
  gameLabel: string | null;
  headers: Record<string, string>;
  clocks: Array<number | null>;
}

export async function saveLastGame(storage: KeyValueStorage, snapshot: Omit<LastGameSnapshot, "v">): Promise<void> {
  if (snapshot.moveList.length === 0 || snapshot.moveList.length > MAX_PLIES) return;
  await storage.set(LAST_GAME_KEY, { v: CACHE_VERSION, ...snapshot });
}

function isEntry(value: unknown): value is MoveListEntry {
  if (!value || typeof value !== "object") return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.san === "string" &&
    typeof e.fen === "string" &&
    typeof e.from === "string" &&
    typeof e.to === "string" &&
    (e.color === "w" || e.color === "b") &&
    typeof e.moveNumber === "number"
  );
}

export async function loadLastGame(storage: KeyValueStorage): Promise<LastGameSnapshot | null> {
  const s = await storage.get<LastGameSnapshot>(LAST_GAME_KEY);
  if (!s || s.v !== CACHE_VERSION || typeof s.startFen !== "string") return null;
  if (s.source !== "pgn" && s.source !== "sample") return null;
  if (!Array.isArray(s.moveList) || s.moveList.length === 0 || s.moveList.length > MAX_PLIES) return null;
  if (!s.moveList.every(isEntry)) return null;
  const index = Number.isInteger(s.currentMoveIndex) ? Math.max(-1, Math.min(s.currentMoveIndex, s.moveList.length - 1)) : s.moveList.length - 1;
  return {
    ...s,
    currentMoveIndex: index,
    orientation: s.orientation === "black" ? "black" : "white",
    gameLabel: typeof s.gameLabel === "string" ? s.gameLabel : null,
    headers: s.headers && typeof s.headers === "object" ? s.headers : {},
    clocks: Array.isArray(s.clocks) ? s.clocks : [],
  };
}
