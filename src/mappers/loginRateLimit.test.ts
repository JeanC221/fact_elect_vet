import { describe, it, expect } from "vitest";
import {
  EMPTY_STATE,
  isLockedOut,
  lockoutSecondsRemaining,
  recordFailure,
  recordSuccess,
  RATE_LIMIT_POLICIES,
  decideAttempt,
  releaseAttempt,
  type RateLimitState,
} from "./loginRateLimit";

const T0 = 1_700_000_000_000; // fixed epoch ms for deterministic tests
const { maxAttempts: MAX_ATTEMPTS, windowMs: WINDOW_MS, lockoutMs: LOCKOUT_MS } = RATE_LIMIT_POLICIES.email;

describe("isLockedOut", () => {
  it("is false for a fresh email with no attempts", () => {
    expect(isLockedOut(EMPTY_STATE, T0)).toBe(false);
  });

  it("is true while now is before lockedUntil", () => {
    const state = { attempts: [], lockedUntil: T0 + 60_000 };
    expect(isLockedOut(state, T0)).toBe(true);
  });

  it("is false once now reaches lockedUntil", () => {
    const state = { attempts: [], lockedUntil: T0 + 60_000 };
    expect(isLockedOut(state, T0 + 60_000)).toBe(false);
    expect(isLockedOut(state, T0 + 60_001)).toBe(false);
  });

  it("is false when lockedUntil is null even if attempts exist", () => {
    const state = { attempts: [T0, T0 + 1000], lockedUntil: null };
    expect(isLockedOut(state, T0 + 2000)).toBe(false);
  });
});

describe("lockoutSecondsRemaining", () => {
  it("is 0 when not locked out", () => {
    expect(lockoutSecondsRemaining(EMPTY_STATE, T0)).toBe(0);
  });

  it("rounds up to the nearest second while locked", () => {
    const state = { attempts: [], lockedUntil: T0 + 90_500 }; // 90.5s remaining
    expect(lockoutSecondsRemaining(state, T0)).toBe(91);
  });

  it("is 0 immediately after the lockout expires", () => {
    const state = { attempts: [], lockedUntil: T0 + 1000 };
    expect(lockoutSecondsRemaining(state, T0 + 1000)).toBe(0);
  });
});

describe("recordFailure", () => {
  it("appends a single failure without triggering a lockout below the threshold", () => {
    const next = recordFailure(EMPTY_STATE, T0, RATE_LIMIT_POLICIES.email);
    expect(next.attempts).toEqual([T0]);
    expect(next.lockedUntil).toBeNull();
  });

  it("accumulates attempts across calls within the window", () => {
    let state = EMPTY_STATE;
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      state = recordFailure(state, T0 + i * 1000, RATE_LIMIT_POLICIES.email);
    }
    expect(state.attempts).toHaveLength(MAX_ATTEMPTS - 1);
    expect(state.lockedUntil).toBeNull();
  });

  it("triggers a lockout exactly on the MAX_ATTEMPTS-th failure within the window", () => {
    let state = EMPTY_STATE;
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      state = recordFailure(state, T0 + i * 1000, RATE_LIMIT_POLICIES.email);
    }
    const now = T0 + (MAX_ATTEMPTS - 1) * 1000;
    state = recordFailure(state, now, RATE_LIMIT_POLICIES.email);
    expect(state.attempts).toHaveLength(MAX_ATTEMPTS);
    expect(state.lockedUntil).toBe(now + LOCKOUT_MS);
  });

  it("drops attempts older than WINDOW_MS before counting — old failures don't count toward a new lockout", () => {
    // 4 failures long ago (outside the window), then 1 recent one: should NOT lock out.
    const old = T0;
    let state: typeof EMPTY_STATE = { attempts: [old, old + 1, old + 2, old + 3], lockedUntil: null };
    const recentNow = old + WINDOW_MS + 1000; // just past the window
    state = recordFailure(state, recentNow, RATE_LIMIT_POLICIES.email);
    expect(state.attempts).toEqual([recentNow]); // old ones pruned
    expect(state.lockedUntil).toBeNull();
  });

  it("extends into a fresh lockout cycle after the window slides past old attempts", () => {
    const old = T0;
    let state: typeof EMPTY_STATE = { attempts: [old, old + 1, old + 2, old + 3], lockedUntil: null };
    const base = old + WINDOW_MS + 1000;
    for (let i = 0; i < MAX_ATTEMPTS - 1; i++) {
      state = recordFailure(state, base + i * 1000, RATE_LIMIT_POLICIES.email);
    }
    expect(state.lockedUntil).toBeNull(); // only 4 recent attempts so far
    const finalNow = base + (MAX_ATTEMPTS - 1) * 1000;
    state = recordFailure(state, finalNow, RATE_LIMIT_POLICIES.email);
    expect(state.lockedUntil).toBe(finalNow + LOCKOUT_MS);
  });
});

describe("recordSuccess", () => {
  it("resets to the empty state regardless of prior failures", () => {
    const dirty = { attempts: [T0, T0 + 1, T0 + 2], lockedUntil: T0 + 60_000 };
    expect(recordSuccess()).toEqual(EMPTY_STATE);
    void dirty; // recordSuccess takes no args by design — success always fully clears
  });
});
describe("RATE_LIMIT_POLICIES (task 8.5, §13.2-D.6)", () => {
  it("email 5 / 15 min ⇒ 15 min; IP 30 / 15 min ⇒ 15 min", () => {
    expect(RATE_LIMIT_POLICIES.email).toEqual({ maxAttempts: 5, windowMs: 900_000, lockoutMs: 900_000 });
    expect(RATE_LIMIT_POLICIES.ip).toEqual({ maxAttempts: 30, windowMs: 900_000, lockoutMs: 900_000 });
    expect([MAX_ATTEMPTS, WINDOW_MS, LOCKOUT_MS]).toEqual([5, 900_000, 900_000]);
  });
});

describe("decideAttempt (task 8.5)", () => {
  const ip = (state: RateLimitState) => ({ kind: "ip" as const, state });
  const email = (state: RateLimitState) => ({ kind: "email" as const, state });

  it("counts the attempt on every key, each with its own policy", () => {
    const four = { attempts: [T0, T0 + 1, T0 + 2, T0 + 3], lockedUntil: null };
    const d = decideAttempt([ip(four), email(four)], T0 + 10);
    expect(d.allowed).toBe(true);
    if (!d.allowed) return;
    expect(d.next[0]).toEqual({ attempts: [...four.attempts, T0 + 10], lockedUntil: null }); // 5 of 30
    expect(d.next[1]).toEqual({ attempts: [...four.attempts, T0 + 10], lockedUntil: T0 + 10 + LOCKOUT_MS }); // 5 of 5
  });

  it("the attempt that starts a lockout still goes through; the next one is blocked", () => {
    let state = EMPTY_STATE;
    const outcomes: boolean[] = [];
    for (let i = 0; i < 7; i++) {
      const d = decideAttempt([email(state)], T0 + i);
      outcomes.push(d.allowed);
      if (d.allowed) state = d.next[0];
    }
    expect(outcomes).toEqual([true, true, true, true, true, false, false]);
  });

  it("IP allows exactly 30 before blocking", () => {
    let state = EMPTY_STATE;
    let allowed = 0;
    for (let i = 0; i < 40; i++) {
      const d = decideAttempt([ip(state)], T0 + i);
      if (d.allowed) { allowed++; state = d.next[0]; }
    }
    expect(allowed).toBe(30);
  });

  it("blocked by ANY key → nothing counted, retry = the longest lockout, rounded up", () => {
    const d = decideAttempt([ip({ attempts: [], lockedUntil: T0 + 1500 }), email({ attempts: [], lockedUntil: T0 + 90_500 })], T0);
    expect(d).toEqual({ allowed: false, retryAfterSeconds: 91 });
  });

  it("an expired lockout no longer blocks", () => {
    expect(decideAttempt([email({ attempts: [], lockedUntil: T0 })], T0).allowed).toBe(true);
  });
});

describe("releaseAttempt (task 8.5)", () => {
  const policy = RATE_LIMIT_POLICIES.ip;

  it("removes one occurrence of the reserved timestamp", () => {
    const state = { attempts: [T0, T0 + 5, T0 + 5], lockedUntil: null };
    expect(releaseAttempt(state, T0 + 5, policy)).toEqual({ attempts: [T0, T0 + 5], lockedUntil: null });
  });

  it("lifts the lockout that attempt started", () => {
    const state = { attempts: [T0], lockedUntil: T0 + policy.lockoutMs };
    expect(releaseAttempt(state, T0, policy)).toEqual({ attempts: [], lockedUntil: null });
  });

  it("lifts a later lockout this attempt counted toward, once fewer than max remain", () => {
    // 28 failures, A reserves (#29), B's typo (#30) starts the lockout, A succeeds.
    const earlier = Array.from({ length: 28 }, (_, i) => T0 + i);
    const a = T0 + 100;
    const b = T0 + 105;
    const state = { attempts: [...earlier, a, b], lockedUntil: b + policy.lockoutMs };
    expect(releaseAttempt(state, a, policy)).toEqual({ attempts: [...earlier, b], lockedUntil: null });
  });

  it("keeps a later lockout that still has max attempts without this one", () => {
    const earlier = Array.from({ length: 30 }, (_, i) => T0 + i);
    const a = T0 + 100;
    const lock = T0 + 105 + policy.lockoutMs;
    const state = { attempts: [...earlier, a, T0 + 105], lockedUntil: lock };
    expect(releaseAttempt(state, a, policy).lockedUntil).toBe(lock);
  });

  it("keeps a lockout that started before this attempt (it never counted it)", () => {
    const lock = T0 + policy.lockoutMs;
    const state = { attempts: [T0, T0 + 50], lockedUntil: lock };
    expect(releaseAttempt(state, T0 + 50, policy)).toEqual({ attempts: [T0], lockedUntil: lock });
  });

  it("attempts outside the window that ended at the lockout's start do not keep it", () => {
    const old = Array.from({ length: 29 }, (_, i) => T0 + i);
    const a = T0 + policy.windowMs + 10;
    const state = { attempts: [...old, a], lockedUntil: a + policy.lockoutMs };
    expect(releaseAttempt(state, a, policy).lockedUntil).toBeNull();
  });

  it("an attempt no longer in the row → the same object (nothing to write)", () => {
    const state = { attempts: [T0 + 1], lockedUntil: null };
    expect(releaseAttempt(state, T0, policy)).toBe(state);
  });
});
