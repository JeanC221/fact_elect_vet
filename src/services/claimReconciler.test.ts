import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ClaimIdentity, ReconcileCandidate } from "@/services/claimReconciliationStore";
import type { Deadline } from "@/services/httpTimeout";
import type { DianRefreshSummary } from "@/services/dianRefresher";

/**
 * Task 6.7 — the reconciliation pass. Siigo is the real lookup code behind a
 * fake `fetch` (so page counts, the cap and the cut on a non-2xx are the real
 * ones); the decision is the real mapper (6.6); the store (6.5) is a fake
 * whose `inTransaction` snapshots/restores the claims and the history rows, so
 * "one transaction" and "claim intact after a database failure" are observable.
 */

interface FakeClaim { status: string; invoiceId: string | null }

const { fake } = vi.hoisted(() => {
  const fake = {
    claims: new Map<string, FakeClaim>(),
    history: [] as { invoiceId: string; consultationId: string }[],
    tx: [] as string[],
    candidates: [] as unknown[],
    leaseError: null as Error | null,
    changed: new Set<string>(),
    /** Task 8.11 — `attempt_by` of each claim (absent = `NULL`). */
    attemptBy: new Map<string, string>(),
    failInsert: false,
    partials: [] as string[],
    mode: "production" as string | Error,
    remaining: 280_000,
    // Siigo
    invoicePages: [] as unknown[][],
    invoiceDetails: new Map<string, unknown>(),
    creditNotePages: [] as unknown[][],
    creditNoteDetails: new Map<string, unknown>(),
    statusFor: null as null | ((url: string, n: number) => number | undefined),
    calls: [] as string[],
    afterCall: null as null | ((url: string) => void),
    queries: [] as string[],
    invalidRow: false,
    // Task 6.12 — history orphans (3a–3c): listed while their document has no history row.
    orphans: [] as { kind: "invoice" | "annulment" | "partial_credit_note"; documentId: string; consultationId: string }[],
    repairError: null as Error | null,
    recentlyFailed: [] as string[],
    /** Every audit row written in the test, so the orphan fake can apply the backoff to them. */
    audit: [] as { event: string; outcome: string; document_id?: string | null; detail?: Record<string, unknown> }[],
  };
  return { fake };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async (sql: string) => {
      fake.queries.push(sql);
      if (sql.includes("catalog_mapping")) return { rowCount: 1, rows: [{ payments: [] }] };
      if (sql.includes("credit_note_claims")) return { rowCount: fake.partials.length, rows: fake.partials.map((id) => ({ siigo_credit_note_id: id })) };
      if (sql.includes("credentials_config")) {
        if (fake.mode instanceof Error) throw fake.mode;
        return { rowCount: 1, rows: [{ mode: fake.mode }] };
      }
      throw new Error(`SQL inesperado: ${sql}`);
    },
  }),
}));

vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: { event: string; outcome: string; document_id?: string | null; detail?: Record<string, unknown> }) => {
    fake.audit.push(event);
  }),
}));

vi.mock("@/services/claimReconciliationStore", () => {
  const changed = (i: ClaimIdentity) => fake.changed.has(i.consultationId);
  return {
    MAX_LEASE: 10,
    leaseCandidates: vi.fn(async () => {
      if (fake.leaseError) throw fake.leaseError;
      return fake.candidates;
    }),
    inTransaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => {
      const claims = new Map([...fake.claims].map(([k, v]) => [k, { ...v }]));
      const history = [...fake.history];
      fake.tx.push("BEGIN");
      try {
        const result = await fn({ query: vi.fn() });
        fake.tx.push("COMMIT");
        return result;
      } catch (err) {
        fake.claims = claims;
        fake.history = history;
        fake.tx.push("ROLLBACK");
        throw err;
      }
    }),
    closeFoundInvoice: vi.fn(async (_client: unknown, i: ClaimIdentity, invoiceId: string) => {
      if (changed(i)) return { outcome: "claim_changed" };
      fake.claims.set(i.consultationId, { status: "emitted", invoiceId });
      return { outcome: "ok", attemptBy: fake.attemptBy.get(i.consultationId) ?? null };
    }),
    lockClaimIdentity: vi.fn(async (_client: unknown, i: ClaimIdentity) =>
      changed(i) ? null : { absentCount: 0, absentGapElapsed: false, attemptStartReliable: true, lastError: null, attemptBy: fake.attemptBy.get(i.consultationId) ?? null },
    ),
    recordCheck: vi.fn(async (i: ClaimIdentity) => (changed(i) ? { outcome: "claim_changed" } : { outcome: "ok" })),
    recordAbsent: vi.fn(async (i: ClaimIdentity) => (changed(i) ? { outcome: "claim_changed" } : { outcome: "ok", absentCount: 1, firstAbsentAt: new Date() })),
    markAmbiguous: vi.fn(async (i: ClaimIdentity) => {
      if (changed(i)) return { outcome: "claim_changed" };
      if (i.status !== "annulling") fake.claims.set(i.consultationId, { status: "unknown", invoiceId: i.invoiceId });
      return { outcome: "ok" };
    }),
    releaseIfProven: vi.fn(async (i: ClaimIdentity) => {
      fake.claims.delete(i.consultationId);
      return { outcome: "released" };
    }),
    releaseAnnulmentIfProven: vi.fn(async (i: ClaimIdentity) => {
      fake.claims.set(i.consultationId, { status: "emitted", invoiceId: i.invoiceId });
      return { outcome: "released" };
    }),
  };
});

vi.mock("@/services/invoiceHistoryStore", () => ({
  InvalidHistoryEntryError: class InvalidHistoryEntryError extends Error {},
  insertHistoryRow: vi.fn(async (_client: unknown, entry: { invoiceId: string; consultationId: string }) => {
    if (fake.invalidRow) {
      const { InvalidHistoryEntryError } = await import("@/services/invoiceHistoryStore");
      throw new InvalidHistoryEntryError(entry.invoiceId);
    }
    fake.history.push({ invoiceId: entry.invoiceId, consultationId: entry.consultationId });
    if (fake.failInsert) throw new Error("insert failed");
    return { entry, inserted: true };
  }),
  writeAnnulmentRows: vi.fn(async (_client: unknown, target: { consultationId: string }, response: { id: string }) => {
    fake.history.push({ invoiceId: response.id, consultationId: target.consultationId });
    return { entry: {}, annulledOriginal: null, originalAnnulled: true };
  }),
}));

vi.mock("@/services/invoiceHistoryRepair", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/invoiceHistoryRepair")>();
  const hasRow = (id: string) => fake.history.some((h) => h.invoiceId === id);
  // `(a.detail->>'persistent')::boolean AND outcome <> 'ok'`, over what the passes in this test audited.
  const backedOff = (id: string) =>
    fake.recentlyFailed.includes(id) ||
    fake.audit.some((e) => e.event === "history.repair" && e.document_id === id && e.outcome !== "ok" && e.detail?.persistent === true);
  return {
    ...real,
    // The SQL contract: backoff before the limit, on the non-ok `history.repair` rows the pass marked `persistent`.
    listHistoryOrphans: vi.fn(async (options: { limit?: number; skipPersistentFailuresWithinHours?: number } = {}) =>
      fake.orphans
        .filter((o) => !hasRow(o.documentId) && !(options.skipPersistentFailuresWithinHours && backedOff(o.documentId)))
        .slice(0, options.limit ?? Infinity)
        .map((o) => ({ ...o, resolvedAt: null })),
    ),
    // The 4.7 contract: no Siigo when the row exists; otherwise ONE read through `getSiigo`, then the row.
    repairHistoryOrphan: vi.fn(async (documentId: string, deps: { getSiigo: () => Promise<unknown> }) => {
      const orphan = fake.orphans.find((o) => o.documentId === documentId);
      if (!orphan) return { outcome: "not_found" };
      const entry = { invoiceId: documentId, consultationId: orphan.consultationId };
      if (hasRow(documentId)) return { outcome: "already_present", entry };
      await deps.getSiigo();
      if (fake.repairError) throw fake.repairError;
      fake.history.push(entry);
      return { outcome: "repaired", kind: orphan.kind, entry, annulledOriginal: null };
    }),
  };
});

vi.mock("@/services/invoiceClaims", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/invoiceClaims")>();
  return {
    ...real,
    closeAnnulmentClaim: vi.fn(async (consultationId: string, cn: { creditNoteId: string; invoiceId: string; creditNoteStatus?: string }) => {
      const accepted = cn.creditNoteStatus === "Accepted";
      fake.claims.set(consultationId, { status: accepted ? "annulled" : "annulling", invoiceId: accepted ? cn.creditNoteId : cn.invoiceId });
      return true;
    }),
  };
});

const fetchMock = vi.fn(async (input: string | URL) => {
  const url = String(input);
  fake.calls.push(url);
  const status = fake.statusFor?.(url, fake.calls.length);
  fake.afterCall?.(url);
  const reply = (body: unknown, code = status ?? 200) =>
    ({ ok: code >= 200 && code < 300, status: code, json: async () => body }) as unknown as Response;
  const page = Number(new URL(url).searchParams.get("page") ?? "1");
  const path = new URL(url).pathname;
  if (path === "/v1/invoices") return reply({ results: fake.invoicePages[page - 1] ?? [] });
  if (path.startsWith("/v1/invoices/")) return reply(fake.invoiceDetails.get(decodeURIComponent(path.split("/").pop()!)) ?? {}, status ?? (fake.invoiceDetails.has(decodeURIComponent(path.split("/").pop()!)) ? 200 : 404));
  if (path === "/v1/credit-notes") return reply({ results: fake.creditNotePages[page - 1] ?? [] });
  if (path.startsWith("/v1/credit-notes/")) return reply(fake.creditNoteDetails.get(decodeURIComponent(path.split("/").pop()!)) ?? {});
  throw new Error(`URL inesperada: ${url}`);
});
vi.stubGlobal("fetch", fetchMock);

import {
  clusterByWindow,
  readSiigoRequestCap,
  reconcileSettings,
  runClaimReconciliation,
  SIIGO_REQUEST_CAP,
  type ReconcileRunOptions,
} from "@/services/claimReconciler";
import { writeAuditEvent } from "@/services/auditLog";
import * as store from "@/services/claimReconciliationStore";
import { closeAnnulmentClaim } from "@/services/invoiceClaims";
import { insertHistoryRow, writeAnnulmentRows } from "@/services/invoiceHistoryStore";
import { listHistoryOrphans, repairHistoryOrphan } from "@/services/invoiceHistoryRepair";
import { SiigoApiError } from "@/services/siigoApi";

const NOW = new Date("2026-10-05T15:00:00Z");
const MIN = 60_000;
const DAY = 86_400_000;

function candidate(id: string, over: Partial<ReconcileCandidate> & { status?: ClaimIdentity["status"]; invoiceId?: string | null } = {}): ReconcileCandidate {
  const { status = "pending", invoiceId = null, ...rest } = over;
  const startedAt = rest.attemptStartedAt ?? new Date(NOW.getTime() - 60 * MIN);
  fake.claims.set(id, { status, invoiceId });
  return {
    identity: { consultationId: id, status, idempotencyKey: `KEY${id}`, invoiceId, attemptStartedUs: String(startedAt.getTime() * 1000) },
    attemptStartedAt: startedAt,
    claimedAt: startedAt,
    attemptStartReliable: true,
    lastError: null,
    absentCount: 0,
    firstAbsentAt: null,
    ...rest,
  };
}

// F-14 — names the claim's own consultation (`candidate` keys are `KEY<consultationId>`), as `buildObservations` does.
const listed = (id: string, key: string) => ({ id, number: 7, observations: `Consulta Provet #${key.replace(/^KEY/, "")} · FEV:${key}` });
const filler = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `F-${i}`, observations: `FEV:OTHER${i}` }));
const invoiceBody = (id: string) => ({ id, number: 7, name: "FV-1-7", payments: [{ id: 5, value: 1000 }], stamp: { status: "Accepted", cufe: "CUFE-7" } });

const deadline: Deadline = { remainingMs: () => fake.remaining, expired: () => fake.remaining <= 0 };
const getSiigo = vi.fn(async () => ({ accessToken: "tok", partnerId: "P1" }));
const settings = { autoRelease: false, minAgeMin: 15, absentGapMin: 10 };

function run(over: Partial<ReconcileRunOptions> = {}) {
  return runClaimReconciliation({ trigger: "cron", maxSiigoRequests: SIIGO_REQUEST_CAP.production, settings, ...over }, { getSiigo, deadline, now: () => NOW });
}

const events = (name: string) => vi.mocked(writeAuditEvent).mock.calls.map(([e]) => e).filter((e) => e.event === name);

beforeEach(() => {
  fake.claims = new Map();
  fake.history = [];
  fake.tx = [];
  fake.candidates = [];
  fake.leaseError = null;
  fake.changed = new Set();
  fake.attemptBy = new Map();
  fake.failInsert = false;
  fake.partials = [];
  fake.mode = "production";
  fake.remaining = 280_000;
  fake.invoicePages = [];
  fake.invoiceDetails = new Map();
  fake.creditNotePages = [];
  fake.creditNoteDetails = new Map();
  fake.statusFor = null;
  fake.calls = [];
  fake.afterCall = null;
  fake.queries = [];
  fake.invalidRow = false;
  fake.orphans = [];
  fake.repairError = null;
  fake.recentlyFailed = [];
  fake.audit = [];
  vi.mocked(listHistoryOrphans).mockClear();
  vi.mocked(repairHistoryOrphan).mockClear();
  fetchMock.mockClear();
  getSiigo.mockClear();
  getSiigo.mockImplementation(async () => ({ accessToken: "tok", partnerId: "P1" }));
  vi.mocked(writeAuditEvent).mockClear();
  vi.mocked(insertHistoryRow).mockClear();
  for (const fn of [store.leaseCandidates, store.recordCheck, store.recordAbsent, store.markAmbiguous, store.releaseIfProven, store.releaseAnnulmentIfProven, store.closeFoundInvoice, store.inTransaction]) {
    vi.mocked(fn).mockClear();
  }
  vi.mocked(closeAnnulmentClaim).mockClear();
  vi.mocked(writeAnnulmentRows).mockClear();
});

describe("runClaimReconciliation — no candidates", () => {
  it("touches no Siigo and still writes ops.reconcile_run", async () => {
    const summary = await run();
    expect(summary).toMatchObject({ candidates: 0, decided: 0, siigoRequests: 0, stop: null });
    expect(getSiigo).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(events("ops.reconcile_run")).toEqual([
      expect.objectContaining({ outcome: "ok", actor_role: "system", code: null, detail: { trigger: "cron", candidates: 0, decided: 0, skipped: 0, siigoRequests: 0 } }),
    ]);
  });

  it("leases with the configured minimum age and the claim limit", async () => {
    await run({ maxClaims: 1, settings: { ...settings, minAgeMin: 20 } });
    expect(store.leaseCandidates).toHaveBeenCalledWith(20, 1);
  });
});

describe("runClaimReconciliation — F-14, the marker on ANOTHER consultation's document", () => {
  it("V2.4 — a document with this claim's marker naming document key 11260099999 is not 11260012345's: no emitted, no history", async () => {
    fake.candidates = [candidate("11260012345")];
    fake.invoicePages = [[{ id: "INV-C9", number: 7, observations: "Consulta Provet #11260099999 · FEV:KEY11260012345" }]];
    fake.invoiceDetails.set("INV-C9", invoiceBody("INV-C9"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await run();
    warn.mockRestore();
    expect(fake.claims.get("11260012345")).toEqual({ status: "pending", invoiceId: null });
    expect(fake.history).toEqual([]);
  });
});

describe("runClaimReconciliation — pending with its document in Siigo", () => {
  beforeEach(() => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
  });

  it("→ emitted + history row in ONE transaction, and one `ok` event", async () => {
    const summary = await run();
    expect(fake.claims.get("C1")).toEqual({ status: "emitted", invoiceId: "INV-1" });
    expect(fake.history).toEqual([{ invoiceId: "INV-1", consultationId: "C1" }]);
    expect(fake.tx).toEqual(["BEGIN", "COMMIT"]);
    expect(store.closeFoundInvoice).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ candidates: 1, decided: 1, siigoRequests: 2, stop: null });
    expect(summary.results).toEqual([{ consultationId: "C1", previousStatus: "pending", code: "emitted", persisted: true, documentId: "INV-1" }]);
    expect(events("claim.reconcile")).toEqual([
      expect.objectContaining({
        outcome: "ok",
        code: "emitted",
        consultation_id: "C1",
        document_id: "INV-1",
        detail: { previousStatus: "pending", absentCount: 0, trigger: "cron", persisted: true },
      }),
    ]);
  });

  it("searches the window of the attempt, not today's", async () => {
    fake.candidates = [candidate("C1", { attemptStartedAt: new Date("2026-09-20T15:00:00Z") })];
    await run();
    expect(fake.calls[0]).toContain("created_start=2026-09-19&created_end=2026-09-22");
  });

  it("database fails after Siigo answered → persisted:false, no throw, claim and history untouched", async () => {
    fake.failInsert = true;
    const summary = await run();
    expect(fake.claims.get("C1")).toEqual({ status: "pending", invoiceId: null });
    expect(fake.history).toEqual([]);
    expect(fake.tx).toEqual(["BEGIN", "ROLLBACK"]);
    expect(summary.results[0]).toMatchObject({ code: "emitted", persisted: false });
    expect(summary.decided).toBe(0);
    expect(events("claim.reconcile")[0]).toMatchObject({ outcome: "uncertain", code: "emitted", detail: expect.objectContaining({ persisted: false }) });
  });

  it("a document that yields no valid row → the claim is closed alone (persisted:false), never retried forever", async () => {
    fake.invalidRow = true;
    const summary = await run();
    expect(fake.claims.get("C1")).toEqual({ status: "emitted", invoiceId: "INV-1" });
    expect(fake.history).toEqual([]);
    expect(fake.tx).toEqual(["BEGIN", "ROLLBACK", "BEGIN", "COMMIT"]);
    expect(summary.results[0]).toMatchObject({ code: "emitted", persisted: false });
  });

  it("claim changed under the lock → claim_changed, no history row", async () => {
    fake.changed.add("C1");
    const summary = await run();
    expect(fake.history).toEqual([]);
    expect(summary.results[0]).toMatchObject({ code: "claim_changed", persisted: false });
  });

  it("detail GET 404 → the pass is cut, nothing decided, claim only checked", async () => {
    fake.invoiceDetails.clear();
    const summary = await run();
    expect(summary.stop).toBe("siigo_error");
    expect(fake.claims.get("C1")?.status).toBe("pending");
    expect(store.recordCheck).toHaveBeenCalledTimes(1);
    expect(summary.results[0]).toMatchObject({ code: "error", documentId: "INV-1" });
  });

  it("the admin trigger writes as admin", async () => {
    await run({ trigger: "admin" });
    expect(events("claim.reconcile")[0]).toMatchObject({ actor_role: "admin", detail: expect.objectContaining({ trigger: "admin" }) });
    expect(events("ops.reconcile_run")[0]).toMatchObject({ actor_role: "admin" });
  });

  it("T8 (8.12): the admin's id is the actor of every event of the pass; a system pass has none", async () => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    await run({ trigger: "admin", actorUserId: id });
    expect(events("claim.reconcile")[0]).toMatchObject({ actor_user_id: id });
    expect(events("ops.reconcile_run")[0]).toMatchObject({ actor_user_id: id });
    vi.mocked(writeAuditEvent).mockClear();
    await run();
    expect(events("ops.reconcile_run")[0]).toMatchObject({ actor_role: "system", actor_user_id: null });
  });
});

describe("runClaimReconciliation — one listing for several markers", () => {
  it("3 claims of the same day → 1 list GET; each gets its own verdict", async () => {
    fake.candidates = [candidate("A"), candidate("B"), candidate("C")];
    fake.invoicePages = [[listed("INV-A", "KEYA"), listed("INV-B1", "KEYB"), listed("INV-B2", "KEYB")]];
    fake.invoiceDetails.set("INV-A", invoiceBody("INV-A"));
    const summary = await run();
    expect(fake.calls.filter((u) => u.includes("/v1/invoices?"))).toHaveLength(1);
    expect(summary.results.map((r) => [r.consultationId, r.code])).toEqual([
      ["A", "emitted"],
      ["B", "ambiguous"],
      ["C", "absent"],
    ]);
    expect(store.markAmbiguous).toHaveBeenCalledWith(expect.objectContaining({ consultationId: "B" }), 2);
    expect(store.recordAbsent).toHaveBeenCalledWith(expect.objectContaining({ consultationId: "C" }));
    expect(summary.decided).toBe(3);
  });
});

describe("runClaimReconciliation — claims that skip Siigo", () => {
  it("an unknown already known to be ambiguous is not scanned again", async () => {
    fake.candidates = [candidate("C1", { status: "unknown", lastError: "Siigo tiene 2 facturas con la marca FEV:KEYC1; no se eligió ninguna." })];
    const summary = await run();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getSiigo).not.toHaveBeenCalled();
    expect(store.recordCheck).toHaveBeenCalledTimes(1);
    expect(summary.results[0]).toMatchObject({ code: "ambiguous", persisted: true });
    expect(summary.decided).toBe(0);
  });

  it("a key that forms no searchable marker fails alone; the others of its window are still scanned", async () => {
    const bad = candidate("BAD");
    fake.candidates = [{ ...bad, identity: { ...bad.identity, idempotencyKey: "bad-key" } }, candidate("C2")];
    const summary = await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summary.results.map((r) => [r.consultationId, r.code])).toEqual([
      ["BAD", "error"],
      ["C2", "absent"],
    ]);
  });
});

describe("runClaimReconciliation — absence", () => {
  const second = (id: string) => candidate(id, { absentCount: 1, firstAbsentAt: new Date(NOW.getTime() - 20 * MIN) });

  it("first absence → recorded, never released", async () => {
    fake.candidates = [candidate("C1")];
    const summary = await run({ settings: { ...settings, autoRelease: true } });
    expect(store.recordAbsent).toHaveBeenCalledTimes(1);
    expect(store.releaseIfProven).not.toHaveBeenCalled();
    expect(summary.results[0]).toMatchObject({ code: "absent", persisted: true });
    expect(events("claim.reconcile")[0]).toMatchObject({ outcome: "uncertain", detail: expect.objectContaining({ absentCount: 1 }) });
  });

  it("proven absence with auto-release off → absent_proven, not released", async () => {
    fake.candidates = [second("C1")];
    const summary = await run();
    expect(store.releaseIfProven).not.toHaveBeenCalled();
    expect(summary.results[0].code).toBe("absent_proven");
    expect(fake.claims.has("C1")).toBe(true);
  });

  it("proven absence with auto-release on → released through the store (which re-checks)", async () => {
    fake.candidates = [second("C1")];
    const summary = await run({ settings: { ...settings, autoRelease: true } });
    expect(store.releaseIfProven).toHaveBeenCalledWith(expect.objectContaining({ consultationId: "C1" }), { absentGapMin: 10 });
    expect(summary.results[0]).toMatchObject({ code: "released", persisted: true });
    expect(events("claim.reconcile")[0]).toMatchObject({ outcome: "ok", code: "released" });
  });

  it("the store not proving it (database clock) → absent, not released", async () => {
    fake.candidates = [second("C1")];
    vi.mocked(store.releaseIfProven).mockResolvedValueOnce({ outcome: "not_proven", absentCount: 2, firstAbsentAt: NOW });
    const summary = await run({ settings: { ...settings, autoRelease: true } });
    expect(summary.results[0]).toMatchObject({ code: "absent", persisted: true });
  });

  it("an unreliable start never counts an absence", async () => {
    fake.candidates = [candidate("C1", { attemptStartReliable: false })];
    const summary = await run();
    expect(store.recordAbsent).not.toHaveBeenCalled();
    expect(store.recordCheck).toHaveBeenCalledTimes(1);
    expect(summary.results[0].code).toBe("unreliable_start");
  });
});

describe("runClaimReconciliation — Siigo quota and failures", () => {
  it("sandbox cap of 4 is never exceeded: 2 truncated listings, then the pass stops", async () => {
    fake.mode = "sandbox";
    const cap = await readSiigoRequestCap();
    fake.candidates = [
      candidate("OLD", { attemptStartedAt: new Date(NOW.getTime() - 20 * DAY) }),
      candidate("NEW"),
      candidate("ANN", { status: "annulling", invoiceId: "INV-9" }),
    ];
    fake.invoicePages = [filler(100), filler(100), filler(100), filler(100), filler(100)];
    const summary = await run({ maxSiigoRequests: cap });
    expect(cap).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(summary).toMatchObject({ siigoRequests: 4, stop: "siigo_cap", skipped: 1 });
    expect(summary.results.map((r) => r.code)).toEqual(["truncated", "truncated"]);
    expect(events("ops.reconcile_run")[0]).toMatchObject({ code: "siigo_cap", detail: expect.objectContaining({ skipped: 1, siigoRequests: 4 }) });
  });

  it("a 429 cuts the pass: nothing decided, no further Siigo call", async () => {
    fake.candidates = [
      candidate("OLD", { attemptStartedAt: new Date(NOW.getTime() - 20 * DAY) }),
      candidate("NEW"),
      candidate("ANN", { status: "annulling", invoiceId: "INV-9" }),
    ];
    fake.statusFor = () => 429;
    const summary = await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summary.stop).toBe("siigo_error");
    // A throwing scan reports no count: the pages it was allowed are counted as spent (conservative).
    expect(summary.siigoRequests).toBe(5);
    expect(summary.decided).toBe(0);
    expect(summary.results).toEqual([expect.objectContaining({ consultationId: "OLD", code: "error" })]);
    expect(summary.skipped).toBe(2);
    for (const fn of [store.recordAbsent, store.markAmbiguous, store.releaseIfProven, store.closeFoundInvoice]) expect(fn).not.toHaveBeenCalled();
    expect(events("ops.reconcile_run")[0]).toMatchObject({ outcome: "uncertain", code: "siigo_error" });
  });

  it("with < 70 s left nothing is leased", async () => {
    fake.remaining = 69_999;
    fake.candidates = [candidate("C1")];
    const summary = await run();
    expect(store.leaseCandidates).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ candidates: 0, stop: "deadline" });
    expect(events("ops.reconcile_run")[0]).toMatchObject({ code: "deadline" });
  });

  it("budget dropping below 70 s after a listing → no other claim is started", async () => {
    fake.candidates = [candidate("OLD", { attemptStartedAt: new Date(NOW.getTime() - 20 * DAY) }), candidate("NEW")];
    fake.afterCall = () => {
      fake.remaining = 60_000;
    };
    const summary = await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ stop: "deadline", skipped: 1 });
    expect(summary.results).toEqual([expect.objectContaining({ consultationId: "OLD", code: "absent" })]);
  });

  it("Siigo never gets the last 30 s: they are kept for the writes", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [filler(100), filler(100)];
    fake.afterCall = () => {
      fake.remaining = 29_000;
    };
    const summary = await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ stop: "deadline" });
    expect(summary.results).toEqual([expect.objectContaining({ consultationId: "C1", code: "error", persisted: true })]);
  });

  it("6.10 — the queue's own budget: 40 s, start ≥ 20 s, 10 s write reserve → Siigo still gets the next page", async () => {
    fake.remaining = 40_000;
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [filler(100), []];
    fake.afterCall = () => {
      fake.remaining = 29_000;
    };
    const summary = await run({ trigger: "queue", maxClaims: 1, minClaimBudgetMs: 20_000, writeReserveMs: 10_000 });
    expect(store.leaseCandidates).toHaveBeenCalledWith(15, 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(summary).toMatchObject({ stop: null });
    expect(summary.results).toEqual([expect.objectContaining({ consultationId: "C1", code: "absent", persisted: true })]);
  });

  it.each([30_000, 30_001, -1, Number.NaN])("6.10 — write reserve %s with a 30 s start minimum → RangeError, nothing leased", async (writeReserveMs) => {
    fake.candidates = [candidate("C1")];
    await expect(run({ minClaimBudgetMs: 30_000, writeReserveMs })).rejects.toThrow(RangeError);
    expect(store.leaseCandidates).not.toHaveBeenCalled();
  });

  it("6.10 — with the default reserve, a 40 s budget would not even lease", async () => {
    fake.remaining = 40_000;
    fake.candidates = [candidate("C1")];
    const summary = await run({ trigger: "queue", maxClaims: 1 });
    expect(store.leaseCandidates).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ stop: "deadline" });
  });

  it("payment mappings are read once per pass, not per found invoice", async () => {
    fake.candidates = [candidate("A"), candidate("B")];
    fake.invoicePages = [[listed("INV-A", "KEYA"), listed("INV-B", "KEYB")]];
    fake.invoiceDetails.set("INV-A", invoiceBody("INV-A"));
    fake.invoiceDetails.set("INV-B", invoiceBody("INV-B"));
    const summary = await run();
    expect(summary.results.map((r) => r.code)).toEqual(["emitted", "emitted"]);
    expect(fake.queries.filter((q) => q.includes("catalog_mapping"))).toHaveLength(1);
    expect(summary.siigoRequests).toBe(3);
  });

  it("Siigo auth failure → no claim touched, stop siigo_auth", async () => {
    fake.candidates = [candidate("C1")];
    getSiigo.mockRejectedValueOnce(new Error("auth"));
    const summary = await run();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ stop: "siigo_auth", skipped: 1, results: [] });
  });

  it("lease failure → throws, and ops.reconcile_run says database_unavailable", async () => {
    fake.leaseError = new Error("db down");
    await expect(run()).rejects.toThrow("db down");
    expect(events("ops.reconcile_run")[0]).toMatchObject({ outcome: "failed", code: "database_unavailable" });
  });

  it("an invalid cap throws before anything", async () => {
    await expect(run({ maxSiigoRequests: 0 })).rejects.toBeInstanceOf(RangeError);
    expect(store.leaseCandidates).not.toHaveBeenCalled();
  });
});

/** Task 8.11 — the reconciled row carries the attempt owner (the system only confirmed the document). */
describe("runClaimReconciliation — attempt owner (task 8.11)", () => {
  it("pending claim with attempt_by, reconciled → the history row's emitted_by is that id", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    fake.attemptBy.set("C1", "u-1");
    await run();
    expect(insertHistoryRow).toHaveBeenCalledTimes(1);
    expect(insertHistoryRow).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ invoiceId: "INV-1", consultationId: "C1" }), "u-1");
  });

  it("pending claim without attempt_by → emitted_by NULL", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    await run();
    expect(insertHistoryRow).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ invoiceId: "INV-1" }), null);
  });

  it("annulling claim → the credit note's rows carry the annulment's owner from the locked claim", async () => {
    fake.candidates = [candidate("ANN", { status: "annulling", invoiceId: "INV-9", claimedAt: new Date(NOW.getTime() - 30 * DAY) })];
    fake.creditNotePages = [[{ id: "NC-1", invoice: { id: "INV-9" } }]];
    fake.creditNoteDetails.set("NC-1", { id: "NC-1", invoice: { id: "INV-9" }, stamp: { status: "Accepted", cufe: "CUDE" } });
    fake.attemptBy.set("ANN", "u-annul");
    await run();
    expect(writeAnnulmentRows).toHaveBeenCalledWith(expect.anything(), { consultationId: "ANN", invoiceId: "INV-9" }, expect.objectContaining({ id: "NC-1" }), expect.any(Date), "u-annul");
  });

  it("credit note not accepted by the DIAN (claim stays annulling) → its row still carries the annulment's owner", async () => {
    fake.candidates = [candidate("ANN", { status: "annulling", invoiceId: "INV-9", claimedAt: new Date(NOW.getTime() - 30 * DAY) })];
    fake.creditNotePages = [[{ id: "NC-1", invoice: { id: "INV-9" } }]];
    fake.creditNoteDetails.set("NC-1", { id: "NC-1", invoice: { id: "INV-9" }, stamp: { status: "Rejected", cufe: "CUDE" } });
    fake.attemptBy.set("ANN", "u-annul");
    await run();
    expect(closeAnnulmentClaim).toHaveBeenCalledWith("ANN", expect.objectContaining({ creditNoteStatus: "Rejected" }), expect.anything());
    expect(writeAnnulmentRows).toHaveBeenCalledWith(expect.anything(), { consultationId: "ANN", invoiceId: "INV-9" }, expect.objectContaining({ id: "NC-1" }), expect.any(Date), "u-annul");
  });
});

describe("runClaimReconciliation — annulling", () => {
  const ann = () => candidate("ANN", { status: "annulling", invoiceId: "INV-9", claimedAt: new Date(NOW.getTime() - 30 * DAY) });

  it("Accepted credit note → annulled with its rows in one transaction; known partial notes are excluded", async () => {
    fake.candidates = [ann()];
    fake.partials = ["PARTIAL"];
    fake.creditNotePages = [[{ id: "PARTIAL", invoice: { id: "INV-9" } }, { id: "NC-1", invoice: { id: "INV-9" } }]];
    fake.creditNoteDetails.set("NC-1", { id: "NC-1", invoice: { id: "INV-9" }, stamp: { status: "Accepted", cufe: "CUDE" } });
    const summary = await run();
    expect(closeAnnulmentClaim).toHaveBeenCalledWith("ANN", expect.objectContaining({ creditNoteId: "NC-1", invoiceId: "INV-9", creditNoteStatus: "Accepted" }), expect.anything());
    expect(writeAnnulmentRows).toHaveBeenCalledWith(expect.anything(), { consultationId: "ANN", invoiceId: "INV-9" }, expect.objectContaining({ id: "NC-1" }), expect.any(Date), null);
    expect(fake.claims.get("ANN")).toEqual({ status: "annulled", invoiceId: "NC-1" });
    expect(fake.tx).toEqual(["BEGIN", "COMMIT"]);
    expect(summary.results[0]).toMatchObject({ code: "annulled", persisted: true, documentId: "NC-1" });
    expect(summary.siigoRequests).toBe(2);
  });

  it("a partial credit note of this app whose claim row is gone is never taken for the annulment", async () => {
    fake.candidates = [ann()];
    fake.creditNotePages = [[{ id: "NC-P", invoice: { id: "INV-9" }, observations: "NC Provet #77 · devolución" }]];
    const summary = await run();
    expect(closeAnnulmentClaim).not.toHaveBeenCalled();
    expect(summary.results[0]).toMatchObject({ code: "absent" });
    expect(fake.claims.get("ANN")?.status).toBe("annulling");
  });

  it("Rejected credit note → annulment_unconfirmed (claim stays annulling)", async () => {
    fake.candidates = [ann()];
    fake.creditNotePages = [[{ id: "NC-1", invoice: { id: "INV-9" } }]];
    fake.creditNoteDetails.set("NC-1", { id: "NC-1", invoice: { id: "INV-9" }, stamp: { status: "Rejected" } });
    const summary = await run();
    expect(summary.results[0].code).toBe("annulment_unconfirmed");
    expect(fake.claims.get("ANN")?.status).toBe("annulling");
  });

  it("a detail for another invoice is never used", async () => {
    fake.candidates = [ann()];
    fake.creditNotePages = [[{ id: "NC-1", invoice: { id: "INV-9" } }]];
    fake.creditNoteDetails.set("NC-1", { id: "NC-1", invoice: { id: "INV-OTHER" }, stamp: { status: "Accepted" } });
    const summary = await run();
    expect(closeAnnulmentClaim).not.toHaveBeenCalled();
    expect(summary.results[0].code).toBe("error");
  });

  it("two full credit notes → ambiguous, state unchanged", async () => {
    fake.candidates = [ann()];
    fake.creditNotePages = [[{ id: "NC-1", invoice: { id: "INV-9" } }, { id: "NC-2", invoice: { id: "INV-9" } }]];
    const summary = await run();
    expect(store.markAmbiguous).toHaveBeenCalledWith(expect.objectContaining({ consultationId: "ANN" }), 2);
    expect(fake.claims.get("ANN")?.status).toBe("annulling");
    expect(summary.results[0].code).toBe("ambiguous");
  });

  it("proven absence with auto-release on → releaseAnnulmentIfProven", async () => {
    fake.candidates = [candidate("ANN", { status: "annulling", invoiceId: "INV-9", claimedAt: new Date(NOW.getTime() - 30 * DAY), absentCount: 1, firstAbsentAt: new Date(NOW.getTime() - 15 * MIN) })];
    const summary = await run({ settings: { ...settings, autoRelease: true } });
    expect(store.releaseAnnulmentIfProven).toHaveBeenCalledTimes(1);
    expect(summary.results[0].code).toBe("annulment_released");
  });

  it("annulling without invoice id → not_eligible, no Siigo", async () => {
    fake.candidates = [candidate("ANN", { status: "annulling", invoiceId: null })];
    const summary = await run();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(summary.results[0].code).toBe("not_eligible");
  });
});

describe("clusterByWindow", () => {
  it("joins attempts whose union window stays within 7 days, splits otherwise", () => {
    const at = (d: string) => candidate(d, { attemptStartedAt: new Date(`${d}T15:00:00Z`) });
    const clusters = clusterByWindow([at("2026-09-10"), at("2026-09-01"), at("2026-09-03"), at("2026-09-30")]);
    expect(clusters.map((c) => [c.window, c.claims.map((x) => x.identity.consultationId)])).toEqual([
      [{ start: "2026-08-31", end: "2026-09-05" }, ["2026-09-01", "2026-09-03"]],
      [{ start: "2026-09-09", end: "2026-09-12" }, ["2026-09-10"]],
      [{ start: "2026-09-29", end: "2026-10-02" }, ["2026-09-30"]],
    ]);
  });
});

describe("reconcileSettings / readSiigoRequestCap", () => {
  it("auto-release only with RECONCILE_AUTO_RELEASE=on; minimum age defaults to 15", () => {
    expect(reconcileSettings({})).toEqual({ autoRelease: false, minAgeMin: 15, absentGapMin: 10 });
    expect(reconcileSettings({ RECONCILE_AUTO_RELEASE: " ON ", RECONCILE_MIN_AGE_MINUTES: "30" })).toEqual({ autoRelease: true, minAgeMin: 30, absentGapMin: 10 });
    expect(reconcileSettings({ RECONCILE_AUTO_RELEASE: "true", RECONCILE_MIN_AGE_MINUTES: "abc" })).toEqual({ autoRelease: false, minAgeMin: 15, absentGapMin: 10 });
  });

  it("production → 12; sandbox, unknown or unreadable → 4", async () => {
    fake.mode = "production";
    expect(await readSiigoRequestCap()).toBe(12);
    fake.mode = "sandbox";
    expect(await readSiigoRequestCap()).toBe(4);
    fake.mode = new Error("db down");
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    expect(await readSiigoRequestCap()).toBe(4);
  });
});

describe("runClaimReconciliation — history orphans (6.12)", () => {
  const ORPHAN = { kind: "invoice" as const, documentId: "INV-9", consultationId: "C9" };

  it("a 3a orphan gets its row; the second pass finds nothing to repair and never calls Siigo", async () => {
    fake.orphans = [ORPHAN];
    const first = await run();
    expect(fake.history).toEqual([{ invoiceId: "INV-9", consultationId: "C9" }]);
    expect(first.historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "repaired" }]);
    expect(first).toMatchObject({ siigoRequests: 1, stop: null });
    expect(events("history.repair")).toEqual([
      expect.objectContaining({ outcome: "ok", actor_role: "system", code: "repaired", document_id: "INV-9", consultation_id: "C9", detail: { trigger: "cron", kind: "invoice" } }),
    ]);

    getSiigo.mockClear();
    const second = await run();
    expect(second.historyRepairs).toEqual([]);
    expect(second.siigoRequests).toBe(0);
    expect(getSiigo).not.toHaveBeenCalled();
    expect(repairHistoryOrphan).toHaveBeenCalledTimes(1);
  });

  it("a row already present → already_present, no Siigo request counted", async () => {
    fake.orphans = [ORPHAN];
    vi.mocked(listHistoryOrphans).mockResolvedValueOnce([{ ...ORPHAN, resolvedAt: null }]);
    fake.history = [{ invoiceId: "INV-9", consultationId: "C9" }];
    const summary = await run();
    expect(summary.historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "already_present" }]);
    expect(summary.siigoRequests).toBe(0);
    expect(getSiigo).not.toHaveBeenCalled();
  });

  it("at most 2 per pass, after the claims, inside the same Siigo cap", async () => {
    fake.orphans = ["A", "B", "C"].map((x) => ({ kind: "invoice" as const, documentId: `INV-${x}`, consultationId: `C${x}` }));
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    const summary = await run({ maxSiigoRequests: 3 });
    // Claim: 1 list + 1 detail = 2; one repair fits the cap of 3, the second does not start.
    expect(summary.results.map((r) => r.code)).toEqual(["emitted"]);
    expect(summary.historyRepairs).toEqual([{ documentId: "INV-A", kind: "invoice", outcome: "repaired" }]);
    // Every claim was reached: the repair step never turns that into a cut pass.
    expect(summary).toMatchObject({ siigoRequests: 3, stop: null });

    const wide = await run();
    expect(wide.historyRepairs.map((r) => r.documentId)).toEqual(["INV-B", "INV-C"]);
  });

  it("a pass already cut repairs nothing", async () => {
    fake.orphans = [ORPHAN];
    fake.candidates = [candidate("C1")];
    fake.statusFor = () => 429;
    const summary = await run();
    expect(summary.stop).toBe("siigo_error");
    expect(listHistoryOrphans).not.toHaveBeenCalled();
    expect(summary.historyRepairs).toEqual([]);
  });

  it("a Siigo failure during a repair ends the step: audited as failed with Siigo's code, the next orphan is not tried, stop untouched", async () => {
    fake.orphans = [ORPHAN, { kind: "invoice", documentId: "INV-8", consultationId: "C8" }];
    fake.repairError = new SiigoApiError("default", "HTTP 429", 429);
    const summary = await run();
    expect(summary.historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "error" }]);
    expect(summary.stop).toBeNull();
    expect(fake.history).toEqual([]);
    expect(events("history.repair")).toEqual([expect.objectContaining({ outcome: "failed", code: "default", document_id: "INV-9" })]);
    expect(events("ops.reconcile_run")).toEqual([expect.objectContaining({ outcome: "ok", code: null })]);
  });

  it("a Siigo auth failure ends the step without marking the pass", async () => {
    fake.orphans = [ORPHAN, { kind: "invoice", documentId: "INV-8", consultationId: "C8" }];
    getSiigo.mockRejectedValue(new Error("auth down"));
    const summary = await run();
    expect(summary.historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "error" }]);
    expect(getSiigo).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ stop: null, siigoRequests: 0 });
    expect(events("history.repair")).toEqual([expect.objectContaining({ outcome: "failed", code: "siigo_auth" })]);
  });

  it("an orphan whose automatic repair failed in the last 24 h is skipped, so it cannot hide the older ones", async () => {
    fake.orphans = [ORPHAN, { kind: "annulment", documentId: "NC-2", consultationId: "C2" }, { kind: "invoice", documentId: "INV-1", consultationId: "C1" }];
    fake.recentlyFailed = ["INV-9"];
    const summary = await run();
    expect(summary.historyRepairs.map((r) => r.documentId)).toEqual(["NC-2", "INV-1"]);
    // Only the slots it can use, with the backoff applied in the same query (never every orphan).
    expect(listHistoryOrphans).toHaveBeenCalledWith({ limit: 2, skipPersistentFailuresWithinHours: 24 });
  });

  it("a refusal is audited with the admin route's code", async () => {
    fake.orphans = [ORPHAN];
    vi.mocked(repairHistoryOrphan).mockResolvedValueOnce({ outcome: "mismatch", detail: "otra factura" });
    const summary = await run();
    expect(summary.historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "mismatch" }]);
    expect(events("history.repair")).toEqual([
      expect.objectContaining({ outcome: "blocked", code: "history_repair_mismatch", detail: { trigger: "cron", persistent: true } }),
    ]);
  });

  it("a persistent refusal in an admin pass backs the orphan off for the next passes, cron or admin", async () => {
    fake.orphans = [ORPHAN, { kind: "invoice", documentId: "INV-8", consultationId: "C8" }];
    vi.mocked(repairHistoryOrphan).mockResolvedValueOnce({ outcome: "mismatch", detail: "otra factura" });
    const first = await run({ trigger: "admin" });
    expect(first.historyRepairs.map((r) => [r.documentId, r.outcome])).toEqual([["INV-9", "mismatch"], ["INV-8", "repaired"]]);
    expect(events("history.repair")[0]).toMatchObject({ actor_role: "admin", outcome: "blocked", detail: { trigger: "admin", persistent: true } });

    fake.orphans.push({ kind: "invoice", documentId: "INV-7", consultationId: "C7" });
    const second = await run();
    expect(second.historyRepairs.map((r) => r.documentId)).toEqual(["INV-7"]);
  });

  it.each([
    ["Siigo outage", new SiigoApiError("service_unavailable", "down")],
    ["Siigo 5xx", new SiigoApiError("default", "HTTP 503", 503)],
    ["timeout", new SiigoApiError("request_timeout", "slow")],
  ])("a transient failure (%s) is not persistent: the next pass retries the orphan", async (_name, error) => {
    fake.orphans = [ORPHAN];
    fake.repairError = error;
    await run({ trigger: "admin" });
    expect(events("history.repair")[0]).toMatchObject({ outcome: "failed", detail: { trigger: "admin" } });
    expect(events("history.repair")[0].detail).not.toHaveProperty("persistent");
    fake.repairError = null;
    expect((await run()).historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "repaired" }]);
  });

  it.each([
    ["Siigo 404", new SiigoApiError("default", "HTTP 404", 404)],
    ["unparseable document", new SiigoApiError("invalid_payload", "bad body")],
  ])("a document failure that repeats (%s) is persistent and backed off", async (_name, error) => {
    fake.orphans = [ORPHAN];
    fake.repairError = error;
    await run();
    expect(events("history.repair")[0]).toMatchObject({ outcome: "failed", detail: { trigger: "cron", persistent: true } });
    fake.repairError = null;
    expect((await run()).historyRepairs).toEqual([]);
  });

  it("claim_changed is not persistent: the next pass retries it", async () => {
    fake.orphans = [ORPHAN];
    vi.mocked(repairHistoryOrphan).mockResolvedValueOnce({ outcome: "claim_changed" });
    await run();
    expect(events("history.repair")[0].detail).toEqual({ trigger: "cron" });
    expect((await run()).historyRepairs).toEqual([{ documentId: "INV-9", kind: "invoice", outcome: "repaired" }]);
  });

  it("a database failure listing orphans never throws", async () => {
    vi.mocked(listHistoryOrphans).mockRejectedValueOnce(new Error("db down"));
    const summary = await run();
    expect(summary.historyRepairs).toEqual([]);
    expect(summary.stop).toBeNull();
  });

  it.each([1.5, -1, Infinity, Number.NaN])("maxHistoryRepairs %s is rejected before anything runs", async (max) => {
    await expect(run({ maxHistoryRepairs: max })).rejects.toThrow(RangeError);
    expect(listHistoryOrphans).not.toHaveBeenCalled();
  });

  it("maxHistoryRepairs: 0 skips the step entirely", async () => {
    fake.orphans = [ORPHAN];
    const summary = await run({ maxHistoryRepairs: 0 });
    expect(listHistoryOrphans).not.toHaveBeenCalled();
    expect(summary.historyRepairs).toEqual([]);
  });
});

describe("runClaimReconciliation — DIAN phase (11.8)", () => {
  const DIAN: DianRefreshSummary = { checked: 2, accepted: 1, rejected: 0, unresolved: 1, siigoRequests: 3, stop: null };
  const dian = vi.fn(async (_left: { maxSiigoRequests: number; getSiigo: () => Promise<unknown> }): Promise<DianRefreshSummary> => DIAN);
  beforeEach(() => {
    dian.mockClear();
    dian.mockImplementation(async () => DIAN);
  });

  it("runs last, on what the claims left of the cap; its counts join ops.reconcile_run", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    const summary = await run({ maxSiigoRequests: 12, maxHistoryRepairs: 0, dianRefresh: dian });
    expect(dian).toHaveBeenCalledTimes(1);
    expect(dian.mock.calls[0][0].maxSiigoRequests).toBe(10);
    // The claims' own counts do not absorb the DIAN requests; the DIAN summary rides next to them.
    expect(summary).toMatchObject({ siigoRequests: 2, stop: null, dian: DIAN });
    expect(events("ops.reconcile_run")).toEqual([
      expect.objectContaining({ outcome: "ok", code: null, detail: expect.objectContaining({ siigoRequests: 2, dianChecked: 2, dianSiigoRequests: 3 }) }),
    ]);
  });

  it("shares the pass's token: one getSiigo for claims and DIAN", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    dian.mockImplementation(async (left) => {
      await left.getSiigo();
      return { ...DIAN, checked: 0, siigoRequests: 0 };
    });
    await run({ maxHistoryRepairs: 0, dianRefresh: dian });
    expect(getSiigo).toHaveBeenCalledTimes(1);
  });

  it("the DIAN phase's own cut goes to detail.dianStop; code and outcome stay the claims'", async () => {
    dian.mockImplementation(async () => ({ ...DIAN, stop: "siigo_error" }));
    await run({ dianRefresh: dian });
    expect(events("ops.reconcile_run")).toEqual([
      expect.objectContaining({ outcome: "ok", code: null, detail: expect.objectContaining({ dianStop: "siigo_error" }) }),
    ]);
  });

  it("no cap left → not run, no DIAN counts in ops.reconcile_run", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    await run({ maxSiigoRequests: 2, maxHistoryRepairs: 0, dianRefresh: dian });
    expect(dian).not.toHaveBeenCalled();
    expect(events("ops.reconcile_run")[0].detail).not.toHaveProperty("dianChecked");
  });

  it("a pass cut by Siigo → not run", async () => {
    fake.candidates = [candidate("C1")];
    fake.statusFor = () => 429;
    await run({ dianRefresh: dian });
    expect(dian).not.toHaveBeenCalled();
  });

  it("a repair's Siigo failure (no stop) → not run either", async () => {
    fake.orphans = [{ kind: "invoice", documentId: "INV-9", consultationId: "C9" }];
    fake.repairError = new SiigoApiError("default", "HTTP 429", 429);
    const summary = await run({ dianRefresh: dian });
    expect(summary.stop).toBeNull();
    expect(dian).not.toHaveBeenCalled();
  });

  it("the DIAN phase throwing does not change the claims' result", async () => {
    fake.candidates = [candidate("C1")];
    fake.invoicePages = [[listed("INV-1", "KEYC1")]];
    fake.invoiceDetails.set("INV-1", invoiceBody("INV-1"));
    const before = await run({ maxHistoryRepairs: 0 });
    vi.mocked(writeAuditEvent).mockClear();
    fake.claims = new Map();
    dian.mockRejectedValue(new Error("boom"));
    const after = await run({ maxHistoryRepairs: 0, dianRefresh: dian });
    expect(after).toEqual(before);
    expect(after.dian).toBeNull();
    expect(events("ops.reconcile_run")).toEqual([expect.objectContaining({ outcome: "ok", code: null })]);
    expect(events("ops.reconcile_run")[0].detail).not.toHaveProperty("dianChecked");
  });
});
