import { singleFlight, type JoinOptions } from "./singleFlight";

export interface TtlFlight<K, T> {
  run(key: K, fn: () => Promise<T>, join?: JoinOptions): Promise<T>;
  /** Drops every cached value; runs already in flight will not store theirs. */
  clear(): void;
  /**
   * Drops the value of `key` and detaches its flight: the next `run(key)` reads
   * afresh instead of joining a run that started before. Runs already in
   * flight (any key) will not store theirs.
   */
  invalidate(key: K): void;
}

/**
 * `singleFlight` plus a short per-key cache of the last RESOLVED value. A hit
 * within `ttlMs` returns that value without calling `fn`; a miss runs (or
 * joins) the flight. The TTL counts from when the leader's `fn` STARTED, so a
 * hit never serves data read more than `ttlMs` ago, and after a success the
 * next leader of that key starts no sooner than `ttlMs` later (a run slower
 * than `ttlMs` is not stored, but single-flight still keeps runs of one key
 * from overlapping). A rejection is never cached (`singleFlight` already drops
 * it): the next call runs `fn` again. Every hit returns the SAME value — treat
 * it as read-only. Scope: one process.
 */
export function ttlFlight<K, T>(ttlMs: number, now: () => number = () => Date.now()): TtlFlight<K, T> {
  const flight = singleFlight<K, T>();
  const cache = new Map<K, { value: T; expiresAt: number }>();
  let generation = 0;

  return {
    run(key, fn, join) {
      const hit = cache.get(key);
      if (hit && now() < hit.expiresAt) return Promise.resolve(hit.value);
      if (hit) cache.delete(key);
      return flight.run(
        key,
        async () => {
          const startedAt = now();
          const startedIn = generation;
          const value = await fn();
          const expiresAt = startedAt + ttlMs;
          if (startedIn === generation && now() < expiresAt) cache.set(key, { value, expiresAt });
          return value;
        },
        join,
      );
    },
    clear() {
      generation++;
      cache.clear();
    },
    invalidate(key) {
      generation++;
      cache.delete(key);
      flight.forget(key);
    },
  };
}
