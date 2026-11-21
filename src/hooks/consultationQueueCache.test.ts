import { describe, it, expect } from "vitest";
import {
  readQueueCache,
  writeQueueCache,
  buildInitialRows,
  decideAfterFetch,
  readLastPollAt,
  markPolled,
  shouldPollNow,
  diagnoseEmptyQueue,
  readVerifiedInvoicedIds,
  writeVerifiedInvoicedIds,
  directEmissionFromMeta,
} from "./consultationQueueCache";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";

/** Minimal Storage shim backed by a Map for node-environment tests. */
function fakeStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k: string) => (map.has(k) ? (map.get(k) as string) : null),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    removeItem: (k: string) => {
      map.delete(k);
    },
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
  } as Storage;
}

const row = (over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({
  id: "CON-001",
  clientId: "CLI-001",
  clientName: "María García",
  clientDoc: "CC 1234567890",
  identificationType: "CC",
  identificationNumber: "1234567890",
  email: "maria.garcia@email.com",
  phone: "3105550101",
  items: [],
  patientName: "Max",
  total: 95200,
  paymentMethod: "Tarjeta Crédito",
  provetStatus: "closed",
  createdAt: new Date("2026-08-15T09:30:00.000Z"),
  totalMismatch: null,
  fullyReversed: false,
  hasCreditNote: false,
  ...over,
});

describe("readQueueCache / writeQueueCache", () => {
  it("does not rehydrate queueState from the snapshot", () => {
    const s = fakeStorage();
    const state = { state: "FACTURADO", reason: null, message: null, since: "2026-10-06T10:00:00.000Z" };
    writeQueueCache([row({ id: "CON-1", queueState: state as never })], s);
    const out = readQueueCache(s);
    expect(out?.[0].id).toBe("CON-1");
    expect(out?.[0]).not.toHaveProperty("queueState");
  });

  it("F.6 — does not rehydrate an old Siigo verdict (externalMatch) either", () => {
    const s = fakeStorage();
    writeQueueCache([row({ id: "CON-1", externalMatch: { kind: "none" } })], s);
    expect(readQueueCache(s)?.[0]).not.toHaveProperty("externalMatch");
  });

  it("returns null when the cache key is absent", () => {
    expect(readQueueCache(fakeStorage())).toBeNull();
  });

  it("round-trips rows and rehydrates createdAt as a Date", () => {
    const s = fakeStorage();
    const rows = [row({ id: "CON-1" }), row({ id: "CON-2" })];
    writeQueueCache(rows, s);
    const out = readQueueCache(s);
    expect(out).toHaveLength(2);
    expect(out?.[0].id).toBe("CON-1");
    expect(out?.[1].id).toBe("CON-2");
    expect(out?.[0].createdAt).toBeInstanceOf(Date);
    expect(out?.[0].createdAt.toISOString()).toBe("2026-08-15T09:30:00.000Z");
  });

  it("returns null on corrupt JSON", () => {
    const s = fakeStorage();
    s.setItem("fact_vet.consultationQueue", "{not json");
    expect(readQueueCache(s)).toBeNull();
  });

  it("returns null when the parsed value is not an array", () => {
    const s = fakeStorage();
    s.setItem("fact_vet.consultationQueue", JSON.stringify({ rows: [] }));
    expect(readQueueCache(s)).toBeNull();
  });
});

describe("buildInitialRows", () => {
  it("returns cached rows when present", () => {
    const cached = [row({ id: "CON-1" })];
    expect(buildInitialRows(cached)).toBe(cached);
  });

  it("returns an empty array (not mocks) when cache is null/empty", () => {
    expect(buildInitialRows(null)).toEqual([]);
    expect(buildInitialRows([])).toEqual([]);
  });
});

describe("decideAfterFetch", () => {
  it("returns the live rows untouched on success (nothing carried over from prev)", () => {
    const prev = [row({ id: "CON-1", total: 1 })];
    const live = [row({ id: "CON-1", total: 2 })];
    const out = decideAfterFetch(live, prev, false);
    expect(out).toBe(live);
  });

  it("returns empty on success with no live rows (not an error)", () => {
    expect(decideAfterFetch([], [], false)).toEqual([]);
  });

  it("returns no rows on network error when prev is empty (never invented rows)", () => {
    expect(decideAfterFetch([], [], true)).toEqual([]);
  });

  it("keeps prev rows on network error when prev is non-empty", () => {
    const prev = [row({ id: "CON-1", total: 1 })];
    const out = decideAfterFetch([], prev, true);
    expect(out).toBe(prev);
  });

  it("drops prev rows absent from a successful live payload", () => {
    const prev = [row({ id: "OLD-1", total: 1 })];
    const live = [row({ id: "NEW-1" })];
    const out = decideAfterFetch(live, prev, false);
    expect(out.map((r) => r.id)).toEqual(["NEW-1"]);
  });
});
describe("cross-tab poll throttle", () => {
  const MIN = 20_000;

  it("allows the very first poll when no stamp exists", () => {
    expect(readLastPollAt(fakeStorage())).toBeNull();
    expect(shouldPollNow(null, 1_000_000, MIN)).toBe(true);
  });

  it("blocks a second poll fired inside the interval (interval + focus + visibilitychange on one device)", () => {
    const store = fakeStorage();
    markPolled(1_000_000, store);
    expect(readLastPollAt(store)).toBe(1_000_000);
    // focus fires 5ms later, then visibilitychange 6ms later: both suppressed.
    expect(shouldPollNow(readLastPollAt(store), 1_000_005, MIN)).toBe(false);
    expect(shouldPollNow(readLastPollAt(store), 1_000_006, MIN)).toBe(false);
  });

  it("allows a poll again once the interval has elapsed", () => {
    const store = fakeStorage();
    markPolled(1_000_000, store);
    expect(shouldPollNow(readLastPollAt(store), 1_000_000 + MIN - 1, MIN)).toBe(false);
    expect(shouldPollNow(readLastPollAt(store), 1_000_000 + MIN, MIN)).toBe(true);
  });

  it("shares the stamp across tabs on the same device (localStorage, not per-tab sessionStorage)", () => {
    const sharedDevice = fakeStorage();
    // Tab A claims the slot.
    expect(shouldPollNow(readLastPollAt(sharedDevice), 500_000, MIN)).toBe(true);
    markPolled(500_000, sharedDevice);
    // Tab B, reading the same localStorage, backs off instead of duplicating
    // 6 more Provet calls.
    expect(shouldPollNow(readLastPollAt(sharedDevice), 500_100, MIN)).toBe(false);
  });

  it("fails OPEN on a corrupt stamp — a bad value must never wedge the queue into never refreshing", () => {
    const store = fakeStorage();
    store.setItem("fact_vet.lastQueuePoll", "no-soy-un-numero");
    expect(readLastPollAt(store)).toBeNull();
    expect(shouldPollNow(null, 1_000_000, MIN)).toBe(true);
  });

  it("fails OPEN on a future-dated stamp (clock skew)", () => {
    expect(shouldPollNow(9_999_999_999, 1_000_000, MIN)).toBe(true);
  });

  it("returns null and no-ops when storage is unavailable (privacy mode)", () => {
    expect(readLastPollAt(null)).toBeNull();
    expect(() => markPolled(1_000, null)).not.toThrow();
  });
});

describe("empty-queue diagnosis", () => {
  it("says nothing when the queue has rows", () => {
    expect(diagnoseEmptyQueue(3, { provetConsultations: 3, syncWindowDays: 30 })).toBeNull();
  });

  it("reports a genuinely empty Provet result as a diagnosable state, not a blank screen", () => {
    // A 30-day window against a tenant whose data is older returns 0 on every
    // endpoint, and that looks exactly like "nothing left to invoice".
    const n = diagnoseEmptyQueue(0, { provetConsultations: 0, syncWindowDays: 30 });
    expect(n).not.toBeNull();
    expect(n!.message).toContain("30");
    expect(n!.message).toContain("Provet");
    expect(n!.severity).toBe("warning");
  });

  it("M-21: sin jerga (ventana de sincronización / credenciales) y manda a administración", () => {
    const n = diagnoseEmptyQueue(0, { provetConsultations: 0, syncWindowDays: 7 });
    expect(n!.message).toBe("Provet no devolvió consultas de los últimos 7 días. Si esperaba ver consultas, avise al área que corresponde.");
  });

  it("distinguishes 'Provet returned consultations but none are billable' from 'Provet returned nothing'", () => {
    const noneAtAll = diagnoseEmptyQueue(0, { provetConsultations: 0, syncWindowDays: 30 });
    const someButFiltered = diagnoseEmptyQueue(0, { provetConsultations: 12, syncWindowDays: 30 });
    expect(someButFiltered).not.toBeNull();
    expect(someButFiltered!.message).not.toBe(noneAtAll!.message);
    expect(someButFiltered!.message).toContain("12");
  });

  it("stays quiet when there is no meta (cached render, mock fallback)", () => {
    expect(diagnoseEmptyQueue(0, undefined)).toBeNull();
  });
});

describe("13.12 — verified FACTURADO set in localStorage", () => {
  const KEY = "fact_vet.verifiedInvoicedConsultations.v1";

  it("round-trips the set", () => {
    const store = fakeStorage();
    writeVerifiedInvoicedIds(new Set(["101", "102"]), store);
    expect([...(readVerifiedInvoicedIds(store) ?? [])].sort()).toEqual(["101", "102"]);
  });

  it("missing key or no storage ⇒ null (the caller keeps its in-memory set)", () => {
    expect(readVerifiedInvoicedIds(fakeStorage())).toBeNull();
    expect(readVerifiedInvoicedIds(null)).toBeNull();
  });

  it.each([
    ["not JSON", "{oops"],
    ["an object", '{"ids":["1"]}'],
    ["a number", "42"],
    ["null", "null"],
    ["non-string ids", '["1", 2]'],
    ["empty-string id", '["1", ""]'],
  ])("corrupt key (%s) ⇒ empty set, never an exception", (_case, raw) => {
    const store = fakeStorage();
    store.setItem(KEY, raw);
    expect(() => readVerifiedInvoicedIds(store)).not.toThrow();
    expect(readVerifiedInvoicedIds(store)?.size).toBe(0);
  });

  it("a throwing storage ⇒ null on read, silent no-op on write", () => {
    const broken = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("QuotaExceededError"); },
    } as unknown as Storage;
    expect(readVerifiedInvoicedIds(broken)).toBeNull();
    expect(() => writeVerifiedInvoicedIds(new Set(["1"]), broken)).not.toThrow();
  });

  it("uses a versioned key separate from the per-tab queue cache", () => {
    const store = fakeStorage();
    writeVerifiedInvoicedIds(new Set(["1"]), store);
    expect(store.getItem(KEY)).toBe('["1"]');
  });
});

describe("Plan D · D3 — meta.directEmission (the server switch the queue reads)", () => {
  const meta = { provetConsultations: 3, syncWindowDays: 30 };
  it("absent (older server) ⇒ off", () => expect(directEmissionFromMeta(meta)).toBe(false));
  it("no meta (failed fetch / cache) ⇒ off", () => expect(directEmissionFromMeta(undefined)).toBe(false));
  it("only a literal true turns it on", () => {
    expect(directEmissionFromMeta({ ...meta, directEmission: true })).toBe(true);
    expect(directEmissionFromMeta({ ...meta, directEmission: false })).toBe(false);
    expect(directEmissionFromMeta({ ...meta, directEmission: "true" } as never)).toBe(false);
  });
});
