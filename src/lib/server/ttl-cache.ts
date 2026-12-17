/** A small in-memory cache with a lifetime per entry and a size cap (oldest out first) — per server instance, which is all these lookups need. */
export function createTtlCache<T>(ttlMs: number, maxEntries: number, now: () => number = Date.now) {
  const map = new Map<string, { value: T; expires: number }>();
  return {
    get(key: string): T | undefined {
      const hit = map.get(key);
      if (!hit) return undefined;
      if (hit.expires <= now()) {
        map.delete(key);
        return undefined;
      }
      return hit.value;
    },
    set(key: string, value: T) {
      map.delete(key);
      map.set(key, { value, expires: now() + ttlMs });
      while (map.size > maxEntries) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        map.delete(oldest);
      }
    },
    size: () => map.size,
  };
}
