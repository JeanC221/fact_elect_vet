import type { Deadline } from "./httpTimeout";

/** How a caller that joins someone else's flight bounds its wait. */
export interface JoinOptions {
  /** The joiner's own budget; it never waits longer than `deadline.remainingMs()`. */
  deadline?: Deadline;
  /** Error thrown to the joiner when its budget runs out first. */
  onExhausted: () => Error;
}

export interface SingleFlight<K, T> {
  run(key: K, fn: () => Promise<T>, join?: JoinOptions): Promise<T>;
  /** The next `run(key)` starts a new flight; callers already waiting keep theirs. */
  forget(key: K): void;
}

/**
 * Shares the in-flight promise per key. The entry is removed when the promise
 * settles — resolved or rejected — so errors are never cached and the next
 * call retries. A caller that joins an existing flight races it against its
 * own deadline; losing the race rejects only that caller and leaves the
 * flight running for the others.
 */
export function singleFlight<K, T>(): SingleFlight<K, T> {
  const inflight = new Map<K, Promise<T>>();

  return {
    run(key, fn, join) {
      const existing = inflight.get(key);
      if (!existing) {
        const p = fn().finally(() => {
          if (inflight.get(key) === p) inflight.delete(key);
        });
        inflight.set(key, p);
        return p;
      }
      const remaining = join?.deadline?.remainingMs();
      if (!join || remaining === undefined) return existing;
      if (remaining <= 0) return Promise.reject(join.onExhausted());

      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(join.onExhausted()), remaining);
        existing.then(
          (v) => {
            clearTimeout(timer);
            resolve(v);
          },
          (e: unknown) => {
            clearTimeout(timer);
            reject(e);
          },
        );
      });
    },
    forget(key) {
      inflight.delete(key);
    },
  };
}
