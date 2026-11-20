import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * F.2b — the cross both queue routes share. `readQueueState` is mocked (its SQL
 * and the cutoff column are pinned in `queueStateStore.test.ts` / `.pg.test.ts`);
 * this pins how the cutoff meets each row, and the light poll's facts.
 */

vi.mock("@/services/queueStateStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/queueStateStore")>()),
  readQueueState: vi.fn(),
}));

import { crossQueueState, cutoffFromFacts, queueCutoffFacts, QUEUE_CUTOFF_FACTS_TTL_MS, type CutoffLookup } from "./queueStateCross";
import { readQueueState, QueueStateReadError, type QueueStateRow } from "@/services/queueStateStore";
import { createDeadline } from "@/services/httpTimeout";

const NOW = new Date("2026-10-20T15:00:00.000Z");
const CUTOFF = new Date("2026-10-20T12:00:00.000Z");
const NO_CLAIM: QueueStateRow = { claim: null, history: { hasRows: false, claimRowStatus: null }, lock: null };
const EMITTED: QueueStateRow = {
  claim: { status: "emitted", invoiceId: "inv-9", lastError: null, attemptStartedAt: NOW },
  history: { hasRows: true, claimRowStatus: "Accepted" },
  lock: null,
};
const OTHER_LOCK: QueueStateRow = {
  ...NO_CLAIM,
  lock: { role: "employee", since: new Date(NOW.getTime() - 60_000), until: new Date(NOW.getTime() + 60_000), mine: false, name: "Andrea" },
};

function snapshot(rows: Record<string, QueueStateRow>, billingStartAt: Date | null) {
  vi.mocked(readQueueState).mockResolvedValue({ serverNow: NOW, rows: new Map(Object.entries(rows)), billingStartAt });
}

const cross = (ids: string[], lookup: CutoffLookup) => crossQueueState(ids, null, createDeadline(10_000), lookup, "test");

beforeEach(() => {
  vi.mocked(readQueueState).mockReset();
  queueCutoffFacts.clear();
});

describe("crossQueueState (F.2b)", () => {
  it("no cutoff saved ⇒ the lookup is never asked; states as before F.2", async () => {
    snapshot({ "1": NO_CLAIM }, null);
    const lookup = vi.fn<CutoffLookup>(() => "before");
    const { states } = await cross(["1"], lookup);
    expect(states?.get("1")).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("a cutoff: before/unknown ⇒ FUERA_DE_CORTE, after or «does not apply» ⇒ the plain state", async () => {
    snapshot({ "1": NO_CLAIM, "2": NO_CLAIM, "3": NO_CLAIM, "4": NO_CLAIM }, CUTOFF);
    const classes: Record<string, ReturnType<CutoffLookup>> = { "1": "before", "2": "unknown", "3": "after", "4": null };
    const { states } = await cross(["1", "2", "3", "4"], (id) => classes[id]);
    expect(states?.get("1")).toMatchObject({ state: "FUERA_DE_CORTE", reason: "before_billing_start" });
    expect(states?.get("2")).toMatchObject({ state: "FUERA_DE_CORTE", reason: "finalized_at_unknown" });
    expect(states?.get("3")).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(states?.get("4")).toMatchObject({ state: "PENDIENTE", reason: null });
  });

  it("the lookup receives the saved cutoff", async () => {
    snapshot({ "1": NO_CLAIM }, CUTOFF);
    const lookup = vi.fn<CutoffLookup>(() => "after");
    await cross(["1"], lookup);
    expect(lookup).toHaveBeenCalledWith("1", CUTOFF);
  });

  it("«cannot tell» (undefined) withholds a billable row — EN_EDICION included — and never a claim state", async () => {
    snapshot({ "1": NO_CLAIM, "2": OTHER_LOCK, "9": EMITTED }, CUTOFF);
    const lookup = vi.fn<CutoffLookup>(() => undefined);
    const { states } = await cross(["1", "2", "9"], lookup);
    expect(states?.has("1")).toBe(false);
    expect(states?.has("2")).toBe(false);
    expect(states?.get("9")).toMatchObject({ state: "FACTURADO", invoiceId: "inv-9" });
    expect(lookup).not.toHaveBeenCalledWith("9", expect.anything());
  });

  it.each([
    ["settings_missing", new QueueStateReadError("settings_missing", "x")],
    ["timeout", new QueueStateReadError("timeout", "x")],
    ["a bug", new Error("boom")],
  ])("%s ⇒ states null (unavailable), logged", async (_label, err) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(readQueueState).mockRejectedValue(err);
    expect(await cross(["1"], () => "after")).toEqual({ states: null, serverNow: null });
    expect(log).toHaveBeenCalled();
    if (err instanceof QueueStateReadError) expect(log.mock.calls[0][0]).toContain(err.code);
    log.mockRestore();
  });

  it("a lookup that throws is a bug: unavailable, never a PENDIENTE", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    snapshot({ "1": NO_CLAIM }, CUTOFF);
    expect((await cross(["1"], () => { throw new Error("bug"); })).states).toBeNull();
  });
});

describe("queueCutoffFacts / cutoffFromFacts (F.2b)", () => {
  const T0 = 1_000_000;

  it("holds only the last queue, replaced wholesale", () => {
    queueCutoffFacts.remember([{ id: "1", provetStatus: "closed", finalizedAt: "2026-10-20T13:00:00.000Z" }], T0);
    queueCutoffFacts.remember([{ id: "2", provetStatus: "pending" }], T0);
    expect(queueCutoffFacts.get("1", T0)).toBeUndefined();
    expect(queueCutoffFacts.get("2", T0)).toEqual({ provetStatus: "pending", finalizedAt: null });
  });

  it(`facts older than ${QUEUE_CUTOFF_FACTS_TTL_MS} ms are not served`, () => {
    queueCutoffFacts.remember([{ id: "1", provetStatus: "closed", finalizedAt: null }], T0);
    expect(queueCutoffFacts.get("1", T0 + QUEUE_CUTOFF_FACTS_TTL_MS - 1)).toBeDefined();
    expect(queueCutoffFacts.get("1", T0 + QUEUE_CUTOFF_FACTS_TTL_MS)).toBeUndefined();
  });

  it("clear() forgets everything", () => {
    queueCutoffFacts.remember([{ id: "1", provetStatus: "closed", finalizedAt: null }]);
    queueCutoffFacts.clear();
    expect(queueCutoffFacts.get("1")).toBeUndefined();
  });

  it("the light lookup: Finalized fact ⇒ its class; no fact or not Finalized ⇒ cannot tell", () => {
    queueCutoffFacts.remember([
      { id: "1", provetStatus: "closed", finalizedAt: "2026-10-20T11:00:00.000Z" },
      { id: "2", provetStatus: "closed", finalizedAt: "2026-10-20T12:00:00.000Z" },
      { id: "3", provetStatus: "closed", finalizedAt: null },
      { id: "4", provetStatus: "pending", finalizedAt: null },
    ]);
    expect(cutoffFromFacts("1", CUTOFF)).toBe("before");
    expect(cutoffFromFacts("2", CUTOFF)).toBe("after");
    expect(cutoffFromFacts("3", CUTOFF)).toBe("unknown");
    expect(cutoffFromFacts("4", CUTOFF)).toBeUndefined();
    expect(cutoffFromFacts("5", CUTOFF)).toBeUndefined();
  });
});

describe("crossQueueState — PC6 passes the session's person to the read", () => {
  it("userId is the 4th argument of readQueueState; omitted ⇒ null", async () => {
    snapshot({ "1": NO_CLAIM }, null);
    const USER = "00000000-0000-4000-8000-00000000000a";
    await crossQueueState(["1"], null, createDeadline(10_000), () => null, "test", USER);
    await crossQueueState(["1"], null, createDeadline(10_000), () => null, "test");
    expect(vi.mocked(readQueueState).mock.calls.map((c) => c[3])).toEqual([USER, null]);
  });
});

describe("crossQueueState — Plan V · V3.2: a dismissed billable row is DESCARTADA", () => {
  const AT = new Date("2026-11-20T14:00:00.000Z");
  const DISMISSED: QueueStateRow = { ...NO_CLAIM, dismissal: { at: AT, name: "Andrea" } };

  it("no cutoff ⇒ DESCARTADA with who and since", async () => {
    snapshot({ "11260000001": DISMISSED }, null);
    const { states } = await cross(["11260000001"], () => null);
    expect(states?.get("11260000001")).toEqual({ state: "DESCARTADA", reason: null, message: "Descartada por Andrea", since: AT });
  });

  it("with a cutoff: DESCARTADA wins over the cutoff, and the lookup is not even asked", async () => {
    snapshot({ "11260000001": DISMISSED }, CUTOFF);
    const lookup = vi.fn<CutoffLookup>(() => "before");
    const { states } = await cross(["11260000001"], lookup);
    expect(states?.get("11260000001")).toMatchObject({ state: "DESCARTADA" });
    expect(lookup).not.toHaveBeenCalled();
  });

  it("a claim state wins over the dismissal (an invoiced row stays FACTURADO)", async () => {
    snapshot({ "11260000009": { ...EMITTED, dismissal: { at: AT, name: "Andrea" } } }, null);
    const { states } = await cross(["11260000009"], () => null);
    expect(states?.get("11260000009")).toMatchObject({ state: "FACTURADO", invoiceId: "inv-9" });
  });
});
