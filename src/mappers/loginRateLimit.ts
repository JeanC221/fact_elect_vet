/** What a rate-limit row counts: one email, or one client IP (task 8.5, §13.2-D.6). */
export type RateLimitKind = "email" | "ip";

export interface RateLimitPolicy {
  maxAttempts: number;
  windowMs: number;
  lockoutMs: number;
}

/**
 * §13.2-D.6 — design values, not measured. The IP limit is high on purpose:
 * the clinic reaches the internet through one NAT address, and 5 per IP would
 * bring back F8 (one person's typos locking out the whole front desk).
 */
export const RATE_LIMIT_POLICIES: Readonly<Record<RateLimitKind, RateLimitPolicy>> = {
  email: { maxAttempts: 5, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 },
  ip: { maxAttempts: 30, windowMs: 15 * 60 * 1000, lockoutMs: 15 * 60 * 1000 },
};

/** Persisted failed-attempt record for one key (email or IP). */
export interface RateLimitState {
  /** Failure timestamps (ms epoch) within the current window, oldest first. */
  attempts: number[];
  /** Set when a lockout is active; null once expired/never triggered. */
  lockedUntil: number | null;
}

export const EMPTY_STATE: RateLimitState = { attempts: [], lockedUntil: null };

/** Whether a login attempt should be blocked right now, given the persisted state and current time. */
export function isLockedOut(state: RateLimitState, now: number): boolean {
  return state.lockedUntil !== null && now < state.lockedUntil;
}

/** Seconds remaining in the lockout, rounded up; 0 if not locked. */
export function lockoutSecondsRemaining(state: RateLimitState, now: number): number {
  if (!isLockedOut(state, now)) return 0;
  return Math.ceil((state.lockedUntil! - now) / 1000);
}

export function recordFailure(state: RateLimitState, now: number, policy: RateLimitPolicy): RateLimitState {
  const recent = state.attempts.filter((t) => now - t < policy.windowMs);
  recent.push(now);
  const lockedUntil = recent.length >= policy.maxAttempts ? now + policy.lockoutMs : state.lockedUntil;
  return { attempts: recent, lockedUntil };
}

/** Reset on successful login — clears the record entirely for that email. */
export function recordSuccess(): RateLimitState {
  return EMPTY_STATE;
}

export interface KeyedRateLimitState {
  kind: RateLimitKind;
  state: RateLimitState;
}

export type AttemptDecision =
  | { allowed: false; retryAfterSeconds: number }
  /** `next[i]` is the new state of `states[i]`. */
  | { allowed: true; next: RateLimitState[] };

/**
 * §13.2-D.3 — the reservation, decided on the rows the store holds locked:
 * the attempt is counted as a failure BEFORE the password is derived, so N
 * concurrent attempts can never all read «4 failures» and all go through.
 * Blocked if ANY key is locked (and then nothing is counted on any key: a
 * blocked attempt reaches no password check); otherwise every key records it.
 * A key whose lockout this very attempt starts still lets THIS attempt through
 * (the 5th try of a person may be the right password), not the next one.
 */
export function decideAttempt(states: readonly KeyedRateLimitState[], now: number): AttemptDecision {
  const retryAfterSeconds = Math.max(0, ...states.map((s) => lockoutSecondsRemaining(s.state, now)));
  if (retryAfterSeconds > 0) return { allowed: false, retryAfterSeconds };
  return { allowed: true, next: states.map((s) => recordFailure(s.state, now, RATE_LIMIT_POLICIES[s.kind])) };
}

/**
 * Undo one reservation made at `reservedAt` (§13.2-D.5: the IP row after a
 * success; every row when no password was checked). Removes one occurrence of
 * that timestamp. A lockout that started at or after it counted it, so it is
 * recomputed as `recordFailure` set it: lifted if, without this attempt, fewer
 * than `maxAttempts` remain in the window that ended where it started. A
 * lockout that started earlier never counted it and stays. An attempt that
 * already left the row has nothing left to undo.
 */
export function releaseAttempt(state: RateLimitState, reservedAt: number, policy: RateLimitPolicy): RateLimitState {
  const index = state.attempts.lastIndexOf(reservedAt);
  if (index === -1) return state;
  const attempts = state.attempts.filter((_, i) => i !== index);
  if (state.lockedUntil === null) return { attempts, lockedUntil: null };
  const lockStart = state.lockedUntil - policy.lockoutMs;
  if (reservedAt > lockStart) return { attempts, lockedUntil: state.lockedUntil };
  const counted = attempts.filter((t) => t <= lockStart && lockStart - t < policy.windowMs).length;
  return { attempts, lockedUntil: counted >= policy.maxAttempts ? state.lockedUntil : null };
}
