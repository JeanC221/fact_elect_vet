import { describe, it, expect } from "vitest";
import { queueRowState, type QueueClaimInput, type QueueLockInput, type QueueStateInput } from "./queueState";

/**
 * PC6 (H-3b) — `sameUser`: the SAME person on ANOTHER workstation. It only ever
 * decorates a row (the text PC7 shows); the fiscal state never reads it.
 */
const NOW = new Date("2026-11-19T15:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const inSec = (s: number) => new Date(NOW.getTime() + s * 1000);
const NO_HISTORY = { hasRows: false, claimRowStatus: null };

const lock = (extra: Partial<QueueLockInput> = {}): QueueLockInput => ({ role: "employee", since: minAgo(2), until: inSec(60), mine: false, ...extra });
const claim = (extra: Partial<QueueClaimInput> = {}): QueueClaimInput => ({
  status: "pending", invoiceId: null, lastError: null, attemptStartedAt: minAgo(1), attemptName: "Andrea", ...extra,
});
const input = (extra: Partial<QueueStateInput> = {}): QueueStateInput => ({
  claim: null, history: NO_HISTORY, lock: null, now: NOW, minAgeMinutes: 15, ...extra,
});

describe("editing.sameUser", () => {
  it.each([
    ["true", true, true],
    ["false", false, false],
    ["absent (a caller that does not know)", undefined, false],
  ])("lock.sameUser %s ⇒ editing.sameUser %s, and the row is EN_EDICION either way", (_l, given, expected) => {
    const row = queueRowState(input({ lock: lock({ sameUser: given }) }));
    expect(row).toMatchObject({ state: "EN_EDICION", reason: "editing_elsewhere" });
    expect(row.editing?.sameUser).toBe(expected);
  });

  it("our own workstation's lock is never «same user, other puesto»", () => {
    expect(queueRowState(input({ lock: lock({ mine: true, sameUser: true }) })).editing?.sameUser).toBe(false);
  });

  it("the fiscal state of a row does not depend on it", () => {
    const strip = (r: ReturnType<typeof queueRowState>) => ({ ...r, editing: undefined });
    const base = strip(queueRowState(input({ lock: lock({ sameUser: false }) })));
    for (const sameUser of [true, undefined]) expect(strip(queueRowState(input({ lock: lock({ sameUser }) })))).toEqual(base);
  });
});

describe("attemptSameUser", () => {
  it.each([
    ["pending, live → EN_PROCESO", claim(), "EN_PROCESO"],
    ["pending, stale → orphan ERROR", claim({ attemptStartedAt: minAgo(40) }), "ERROR"],
    ["annulling, live → EN_PROCESO", claim({ status: "annulling", invoiceId: "inv-1" }), "EN_PROCESO"],
  ])("%s: true / false / absent", (_l, base, state) => {
    for (const [given, expected] of [[true, true], [false, false], [undefined, false]] as const) {
      const row = queueRowState(input({ claim: { ...base, attemptSameUser: given } }));
      expect(row.state).toBe(state);
      expect(row.attemptSameUser).toBe(expected);
    }
  });

  it("a finished claim names nobody: no attemptSameUser", () => {
    const row = queueRowState(input({ claim: claim({ status: "emitted", invoiceId: "inv-1", attemptSameUser: true }), history: { hasRows: true, claimRowStatus: "Accepted" } }));
    expect(row).not.toHaveProperty("attemptSameUser");
  });

  it("the same state with or without it", () => {
    const a = queueRowState(input({ claim: claim({ attemptSameUser: true }) }));
    const b = queueRowState(input({ claim: claim({ attemptSameUser: false }) }));
    expect({ ...a, attemptSameUser: undefined }).toEqual({ ...b, attemptSameUser: undefined });
  });
});
