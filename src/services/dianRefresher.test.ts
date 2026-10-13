import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Deadline } from "@/services/httpTimeout";
import type { DianLease } from "@/services/dianStatusStore";
import type { DianStampRead } from "@/mappers/dianStatus";

/**
 * Task 11.8 — the DIAN refresh pass. Siigo is the real reader (11.5) behind a
 * fake `fetch`, so the cut on the first non-2xx ≠ 404 and the request count are
 * the real ones; the decision is the real 11.4 one; the store (11.7) is a fake
 * that records leases given back and writes made.
 */

const { fake } = vi.hoisted(() => ({
  fake: {
    leases: [] as DianLease[],
    leaseError: null as Error | null,
    applyError: null as Error | null,
    recordError: null as Error | null,
    rowChanged: new Set<string>(),
    /** 11.9 — what the credit-note store answers, by document id; missing = 11.4's decision, no anomaly. */
    noteResults: new Map<string, { code: string; write: "accepted" | "rejected" | null; anomaly: boolean }>(),
    noteReads: [] as { id: string; kind: string; target: string | null }[],
    released: [] as string[],
    writes: [] as { id: string; write: string | null }[],
    errorsStored: [] as { id: string; text: string }[],
    remaining: 280_000,
    /** Path → [status, body]; missing = 200 + `{}` (no stamp). */
    routes: new Map<string, [number, unknown]>(),
  },
}));

vi.mock("@/services/dianStatusStore", async () => {
  const { decideDianTransition } = await import("@/mappers/dianStatus");
  const actual = await vi.importActual<typeof import("@/services/dianStatusStore")>("@/services/dianStatusStore");
  return {
    MAX_DIAN_LEASE: actual.MAX_DIAN_LEASE,
    statusRawForStore: actual.statusRawForStore,
    leaseDianCandidates: vi.fn(async (limit: number) => {
      if (fake.leaseError) throw fake.leaseError;
      return fake.leases.slice(0, limit);
    }),
    releaseDianLease: vi.fn(async (lease: DianLease) => {
      fake.released.push(lease.invoiceId);
      return "released";
    }),
    applyInvoiceStampRead: vi.fn(async (target: { invoiceId: string; previous: "Draft" | "Rejected" }, stamp: DianStampRead) => {
      if (fake.applyError) throw fake.applyError;
      const decision = decideDianTransition({ current: target.previous, kind: "invoice", stamp });
      if (fake.rowChanged.has(target.invoiceId)) return { decision, outcome: "row_changed" };
      fake.writes.push({ id: target.invoiceId, write: decision.write });
      return { decision, outcome: decision.write ?? "recorded" };
    }),
    recordInvoiceStampErrors: vi.fn(async (id: string, text: string) => {
      if (fake.recordError) throw fake.recordError;
      fake.errorsStored.push({ id, text });
      return "ok";
    }),
  };
});

vi.mock("@/services/dianCreditNoteStore", async () => {
  const { decideDianTransition } = await import("@/mappers/dianStatus");
  return {
    applyCreditNoteStampRead: vi.fn(async (l: DianLease, stamp: DianStampRead) => {
      fake.noteReads.push({ id: l.invoiceId, kind: l.kind, target: l.targetInvoiceId });
      const decision = decideDianTransition({ current: l.status, kind: l.kind, stamp });
      return fake.noteResults.get(l.invoiceId) ?? { code: decision.code, write: decision.write, anomaly: "anomaly" in decision };
    }),
  };
});

vi.mock("@/services/auditLog", () => ({ writeAuditEvent: vi.fn(async () => undefined) }));

import { runDianRefresh, MIN_DOC_BUDGET_MS } from "./dianRefresher";
import { leaseDianCandidates } from "@/services/dianStatusStore";
import { writeAuditEvent } from "@/services/auditLog";
import { sanitizeAuditEvent, type ReconcileTrigger } from "@/mappers/auditEvent";

const fetchMock = vi.fn(async (url: string) => {
  const path = new URL(url).pathname;
  const [status, body] = fake.routes.get(path) ?? [200, {}];
  return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
});
vi.stubGlobal("fetch", fetchMock);

const deadline: Deadline = { remainingMs: () => fake.remaining, expired: () => fake.remaining <= 0 };
const getSiigo = vi.fn(async () => ({ accessToken: "tok", partnerId: "P1" }));
const EMITTED = new Date("2026-10-06T10:00:00Z");

function noteLease(id: string, kind: "credit_note" | "partial_credit_note", status: "Draft" | "Rejected" = "Draft"): DianLease {
  return { ...lease(id, status), kind, targetInvoiceId: "F1" };
}
function lease(id: string, status: "Draft" | "Rejected" = "Draft", hasErrors = false): DianLease {
  return { invoiceId: id, kind: "invoice", targetInvoiceId: null, status, emittedAt: EMITTED, statusChangedAt: null, hasErrors, token: { checkedUs: "1", previousUs: null } };
}
const stamp = (id: string, s: Record<string, unknown> | null, status = 200) => fake.routes.set(`/v1/invoices/${id}`, [status, s === null ? {} : { stamp: s }]);
const errors = (id: string, body: unknown, status = 200) => fake.routes.set(`/v1/invoices/${id}/stamp/errors`, [status, body]);
const paths = () => fetchMock.mock.calls.map(([u]) => new URL(u).pathname);
const audits = () => vi.mocked(writeAuditEvent).mock.calls.map(([e]) => e);

function run(over: { trigger?: ReconcileTrigger; maxSiigoRequests?: number; maxDocs?: number; rateLimitWait?: boolean } = {}) {
  return runDianRefresh({ trigger: "cron", maxSiigoRequests: 12, ...over }, { getSiigo, deadline });
}

beforeEach(() => {
  Object.assign(fake, { leases: [], leaseError: null, applyError: null, recordError: null, rowChanged: new Set(), noteResults: new Map(), noteReads: [], released: [], writes: [], errorsStored: [], remaining: 280_000, routes: new Map() });
  fetchMock.mockClear();
  getSiigo.mockReset().mockImplementation(async () => ({ accessToken: "tok", partnerId: "P1" }));
  vi.mocked(writeAuditEvent).mockClear();
  vi.mocked(leaseDianCandidates).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("runDianRefresh — budget before anything", () => {
  it("cap left 0 → no lease, no token, 0 Siigo requests", async () => {
    fake.leases = [lease("A")];
    await expect(run({ maxSiigoRequests: 0 })).resolves.toEqual({ checked: 0, accepted: 0, rejected: 0, unresolved: 0, siigoRequests: 0, stop: null });
    expect(leaseDianCandidates).not.toHaveBeenCalled();
    expect(getSiigo).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("less than the per-document budget left → no lease (it would only lose its point)", async () => {
    fake.remaining = MIN_DOC_BUDGET_MS - 1;
    await expect(run()).resolves.toMatchObject({ stop: "deadline", siigoRequests: 0 });
    expect(leaseDianCandidates).not.toHaveBeenCalled();
  });

  it("leases at most min(cap left, maxDocs, 12)", async () => {
    await run({ maxSiigoRequests: 3 });
    await run({ maxSiigoRequests: 12, maxDocs: 2 });
    await run({ maxSiigoRequests: 50 });
    expect(vi.mocked(leaseDianCandidates).mock.calls).toEqual([[3], [2], [12]]);
  });

  it("the lease failing → database_unavailable, no Siigo", async () => {
    fake.leaseError = new Error("db down");
    await expect(run()).resolves.toMatchObject({ stop: "database_unavailable", siigoRequests: 0 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("runDianRefresh — one read per document", () => {
  it("Draft → Accepted: 1 GET, the transition, an `ok` event", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Accepted", cufe: "CUFE-A" });
    await expect(run()).resolves.toEqual({ checked: 1, accepted: 1, rejected: 0, unresolved: 0, siigoRequests: 1, stop: null });
    expect(paths()).toEqual(["/v1/invoices/A"]);
    expect(fake.writes).toEqual([{ id: "A", write: "accepted" }]);
    expect(audits()).toEqual([
      expect.objectContaining({ event: "dian.refresh", outcome: "ok", actor_role: "system", code: "accepted", document_id: "A", detail: { previousStatus: "Draft", statusRaw: "Accepted", trigger: "cron", kind: "invoice" } }),
    ]);
    expect(fake.released).toEqual([]);
  });

  it("still Draft, stamp absent or an unknown status: no transition, no /stamp/errors, `uncertain`", async () => {
    fake.leases = [lease("A"), lease("B"), lease("C")];
    stamp("A", { status: "Draft" });
    stamp("B", null);
    stamp("C", { status: "Processing" });
    await expect(run()).resolves.toMatchObject({ checked: 3, unresolved: 3, siigoRequests: 3, stop: null });
    expect(paths()).toEqual(["/v1/invoices/A", "/v1/invoices/B", "/v1/invoices/C"]);
    expect(audits().map((e) => [e.outcome, e.code, e.detail?.statusRaw])).toEqual([
      ["uncertain", "still_draft", "Draft"],
      ["uncertain", "stamp_absent", "absent"],
      ["uncertain", "unknown_status", "Processing"],
    ]);
  });

  it("the token is asked once for the whole pass", async () => {
    fake.leases = [lease("A"), lease("B")];
    await run();
    expect(getSiigo).toHaveBeenCalledTimes(1);
  });

  it("404 on the stamp is an answer: not_found, no write, the pass goes on", async () => {
    fake.leases = [lease("A"), lease("B")];
    stamp("A", null, 404);
    stamp("B", { status: "Accepted", cufe: "C" });
    await expect(run()).resolves.toMatchObject({ checked: 2, accepted: 1, unresolved: 1, stop: null });
    expect(audits()[0]).toMatchObject({ code: "not_found", outcome: "uncertain", document_id: "A" });
    expect(fake.writes.map((w) => w.id)).toEqual(["B"]);
  });

  it("the row moved while Siigo was read → row_changed, `uncertain`", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Accepted", cufe: "C" });
    fake.rowChanged.add("A");
    await expect(run()).resolves.toMatchObject({ accepted: 0, unresolved: 1 });
    expect(audits()[0]).toMatchObject({ code: "row_changed", outcome: "uncertain" });
  });

  it("the admin trigger writes as admin", async () => {
    fake.leases = [lease("A")];
    await run({ trigger: "admin" });
    expect(audits()[0]).toMatchObject({ actor_role: "admin", actor_user_id: null, detail: expect.objectContaining({ trigger: "admin" }) });
  });

  it("T8 (8.12): the person behind an admin pass or a manual check is the event's actor", async () => {
    const id = "0b9f8c1e-2d3a-4b5c-8d6e-7f8091a2b3c4";
    fake.leases = [lease("A")];
    await runDianRefresh({ trigger: "admin", actorUserId: id, maxSiigoRequests: 12 }, { getSiigo, deadline });
    expect(audits()[0]).toMatchObject({ actor_role: "admin", actor_user_id: id });
    vi.mocked(writeAuditEvent).mockClear();
    fake.leases = [lease("A")];
    await runDianRefresh({ trigger: "manual", actor: "employee", actorUserId: id, maxSiigoRequests: 12 }, { getSiigo, deadline });
    expect(audits()[0]).toMatchObject({ actor_role: "employee", actor_user_id: id });
  });

  it("11.12 — the manual trigger writes as the session's role, and the dian.refresh event keeps `manual`", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Draft" });
    await runDianRefresh({ trigger: "manual", actor: "employee", maxSiigoRequests: 12 }, { getSiigo, deadline });
    const event = audits()[0];
    expect(event).toMatchObject({ actor_role: "employee", detail: expect.objectContaining({ trigger: "manual" }) });
    expect(sanitizeAuditEvent(event)?.detail).toMatchObject({ trigger: "manual" });
  });

  it("11.12 — an injected lease replaces the schedule's (the button's one row)", async () => {
    stamp("B", { status: "Accepted", cufe: "CUFE-B" });
    const own = vi.fn(async () => [lease("B")]);
    const summary = await runDianRefresh({ trigger: "manual", actor: "admin", maxSiigoRequests: 2, maxDocs: 1 }, { getSiigo, deadline, lease: own });
    expect(own).toHaveBeenCalledWith(1);
    expect(leaseDianCandidates).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ checked: 1, accepted: 1, siigoRequests: 1 });
    expect(audits()[0]).toMatchObject({ actor_role: "admin", document_id: "B" });
  });
});

describe("runDianRefresh — /stamp/errors only for a row now Rejected without them", () => {
  it("Draft → Rejected: the stamp, then /stamp/errors; the text goes to the row, never to the audit", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Rejected" });
    errors("A", [{ code: "FAK24", message: "NIT 900123456 de Cliente Pérez no existe" }]);
    await expect(run()).resolves.toMatchObject({ rejected: 1, siigoRequests: 2, stop: null });
    expect(paths()).toEqual(["/v1/invoices/A", "/v1/invoices/A/stamp/errors"]);
    expect(fake.errorsStored).toEqual([{ id: "A", text: "FAK24: NIT 900123456 de Cliente Pérez no existe" }]);
    const event = audits()[0];
    expect(event).toMatchObject({ outcome: "ok", code: "rejected" });
    const stored = JSON.stringify(sanitizeAuditEvent(event));
    for (const leak of ["900123456", "Pérez", "FAK24"]) expect(stored).not.toContain(leak);
  });

  it("a Rejected row still rejected: /stamp/errors only when it has none yet", async () => {
    fake.leases = [lease("A", "Rejected", true), lease("B", "Rejected", false)];
    stamp("A", { status: "Rejected" });
    stamp("B", { status: "Rejected" });
    errors("B", "Documento con errores");
    await expect(run()).resolves.toMatchObject({ rejected: 0, unresolved: 2, siigoRequests: 3 });
    expect(paths()).toEqual(["/v1/invoices/A", "/v1/invoices/B", "/v1/invoices/B/stamp/errors"]);
    expect(fake.errorsStored.map((e) => e.id)).toEqual(["B"]);
  });

  it("never for Draft or Accepted reads", async () => {
    fake.leases = [lease("A"), lease("B", "Rejected")];
    stamp("A", { status: "Draft" });
    stamp("B", { status: "Accepted", cufe: "C" });
    await run();
    expect(paths().some((p) => p.endsWith("/stamp/errors"))).toBe(false);
  });

  it("no cap left after the stamp → the errors wait for the next pass", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Rejected" });
    await expect(run({ maxSiigoRequests: 1 })).resolves.toMatchObject({ rejected: 1, siigoRequests: 1, stop: null });
    expect(paths()).toEqual(["/v1/invoices/A"]);
  });

  it("404 on /stamp/errors: nothing stored, the pass goes on", async () => {
    fake.leases = [lease("A"), lease("B")];
    stamp("A", { status: "Rejected" });
    errors("A", {}, 404);
    await expect(run()).resolves.toMatchObject({ rejected: 1, checked: 2, stop: null });
    expect(fake.errorsStored).toEqual([]);
    expect(paths()).toContain("/v1/invoices/B");
  });

  it("any other failure of /stamp/errors cuts the pass; the transition stays written", async () => {
    fake.leases = [lease("A"), lease("B")];
    stamp("A", { status: "Rejected" });
    errors("A", {}, 500);
    await expect(run()).resolves.toMatchObject({ rejected: 1, checked: 1, siigoRequests: 2, stop: "siigo_error" });
    expect(fake.writes).toEqual([{ id: "A", write: "rejected" }]);
    expect(audits()).toEqual([expect.objectContaining({ code: "rejected", outcome: "ok" })]);
    expect(fake.released).toEqual(["B"]);
  });

  it("the errors failing to save cuts the pass (database) but keeps the transition counted", async () => {
    fake.leases = [lease("A"), lease("B")];
    stamp("A", { status: "Rejected" });
    errors("A", "x");
    fake.recordError = new Error("db down");
    await expect(run()).resolves.toMatchObject({ rejected: 1, unresolved: 0, stop: "database_unavailable" });
    expect(audits()[0]).toMatchObject({ code: "rejected", outcome: "ok" });
    expect(fake.released).toEqual(["B"]);
  });
});

describe("runDianRefresh — cuts (§8.2-C.7) and leases given back", () => {
  it.each([429, 401, 500])("HTTP %i on the stamp cuts the pass: no further Siigo call, the rest given back", async (status) => {
    fake.leases = [lease("A"), lease("B"), lease("C")];
    stamp("A", null, status);
    await expect(run()).resolves.toMatchObject({ checked: 0, unresolved: 0, siigoRequests: 1, stop: "siigo_error" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // A (unanswered) is given back too (11.7): a Draft at its last point must not reach 72 h unread over one 429.
    expect(fake.released).toEqual(["A", "B", "C"]);
    expect(audits()).toEqual([expect.objectContaining({ code: "siigo_error", outcome: "uncertain", document_id: "A" })]);
  });

  it("the cap reached mid-pass → siigo_cap, the unread given back", async () => {
    fake.leases = [lease("A"), lease("B")];
    stamp("A", { status: "Rejected" });
    errors("A", "x");
    await expect(run({ maxSiigoRequests: 2 })).resolves.toMatchObject({ siigoRequests: 2, checked: 1, stop: "siigo_cap" });
    expect(fake.released).toEqual(["B"]);
  });

  it("time running out mid-pass → deadline, the unread given back", async () => {
    fake.leases = [lease("A"), lease("B"), lease("C")];
    fetchMock.mockImplementationOnce(async () => {
      fake.remaining = MIN_DOC_BUDGET_MS - 1;
      return { ok: true, status: 200, json: async () => ({ stamp: { status: "Draft" } }) } as Response;
    });
    await expect(run()).resolves.toMatchObject({ checked: 1, stop: "deadline" });
    expect(fake.released).toEqual(["B", "C"]);
  });

  it("a slow token eating the time → deadline before any GET, nothing counted, every lease given back", async () => {
    fake.leases = [lease("A"), lease("B")];
    getSiigo.mockImplementation(async () => {
      fake.remaining = MIN_DOC_BUDGET_MS - 1;
      return { accessToken: "tok", partnerId: "P1" };
    });
    await expect(run()).resolves.toMatchObject({ siigoRequests: 0, checked: 0, stop: "deadline" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fake.released).toEqual(["A", "B"]);
    expect(audits()).toEqual([]);
  });

  it("an invalid maxDocs is a programming error, not a database failure", async () => {
    await expect(run({ maxDocs: 0 })).rejects.toBeInstanceOf(RangeError);
    expect(leaseDianCandidates).not.toHaveBeenCalled();
  });

  it("Siigo auth failing → siigo_auth, no GET, every lease given back", async () => {
    fake.leases = [lease("A"), lease("B")];
    getSiigo.mockRejectedValue(new Error("auth"));
    await expect(run()).resolves.toMatchObject({ siigoRequests: 0, stop: "siigo_auth" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fake.released).toEqual(["A", "B"]);
    expect(audits()).toEqual([]);
  });

  it("the database failing on a write → database_unavailable, the rest given back", async () => {
    fake.leases = [lease("A"), lease("B")];
    fake.applyError = new Error("db down");
    await expect(run()).resolves.toMatchObject({ checked: 1, unresolved: 1, stop: "database_unavailable" });
    expect(audits()[0]).toMatchObject({ code: "database_unavailable", outcome: "uncertain" });
    // Nothing was written for A (one UPDATE): it is given back with the rest.
    expect(fake.released).toEqual(["A", "B"]);
  });

  it("never throws when giving a lease back fails", async () => {
    fake.leases = [lease("A"), lease("B")];
    getSiigo.mockRejectedValue(new Error("auth"));
    const { releaseDianLease } = await import("@/services/dianStatusStore");
    vi.mocked(releaseDianLease).mockRejectedValueOnce(new Error("db down"));
    await expect(run()).resolves.toMatchObject({ stop: "siigo_auth" });
  });
});

describe("runDianRefresh — credit notes (11.9)", () => {
  const noteStamp = (id: string, st: Record<string, unknown>) => fake.routes.set(`/v1/credit-notes/${id}`, [200, { stamp: st }]);

  it("reads /v1/credit-notes/{id}, writes through the credit-note store (claims), never /stamp/errors", async () => {
    fake.leases = [noteLease("NC1", "credit_note"), noteLease("PNC1", "partial_credit_note", "Rejected")];
    noteStamp("NC1", { status: "Accepted", cude: "CUDE-1" });
    noteStamp("PNC1", { status: "Rejected" });
    await expect(run()).resolves.toEqual({ checked: 2, accepted: 1, rejected: 0, unresolved: 1, siigoRequests: 2, stop: null });
    expect(paths()).toEqual(["/v1/credit-notes/NC1", "/v1/credit-notes/PNC1"]);
    expect(fake.noteReads).toEqual([{ id: "NC1", kind: "credit_note", target: "F1" }, { id: "PNC1", kind: "partial_credit_note", target: "F1" }]);
    expect(fake.writes).toEqual([]);
    expect(audits()).toEqual([
      expect.objectContaining({ code: "accepted", outcome: "ok", document_id: "NC1", detail: expect.objectContaining({ kind: "credit_note", previousStatus: "Draft" }) }),
      expect.objectContaining({ code: "already_rejected", outcome: "uncertain", detail: expect.objectContaining({ kind: "partial_credit_note" }) }),
    ]);
  });

  it("Draft → Rejected counts as rejected, still without /stamp/errors (not documented for a credit note)", async () => {
    fake.leases = [noteLease("NC1", "credit_note")];
    noteStamp("NC1", { status: "Rejected" });
    await expect(run()).resolves.toMatchObject({ rejected: 1, siigoRequests: 1 });
    expect(paths()).toEqual(["/v1/credit-notes/NC1"]);
  });

  it.each([
    ["claim_unchanged", "accepted", 1, 0],
    ["cap_exceeded", null, 0, 1],
    ["cap_unproven", null, 0, 1],
  ] as const)("%s → an `uncertain` event the allowlist keeps", async (code, write, acceptedCount, unresolved) => {
    fake.leases = [noteLease("PNC1", "partial_credit_note", "Rejected")];
    noteStamp("PNC1", { status: "Accepted", cude: "CUDE-1" });
    fake.noteResults.set("PNC1", { code, write, anomaly: true });
    await expect(run()).resolves.toMatchObject({ accepted: acceptedCount, unresolved });
    const [event] = audits();
    expect(event).toMatchObject({ code, outcome: "uncertain" });
    expect(sanitizeAuditEvent(event)?.code).toBe(code);
  });

  it("the credit-note transaction failing → database_unavailable, the row given back", async () => {
    fake.leases = [noteLease("NC1", "credit_note"), lease("B")];
    noteStamp("NC1", { status: "Accepted", cude: "CUDE-1" });
    const { applyCreditNoteStampRead } = await import("@/services/dianCreditNoteStore");
    vi.mocked(applyCreditNoteStampRead).mockRejectedValueOnce(new Error("db down"));
    await expect(run()).resolves.toMatchObject({ checked: 1, unresolved: 1, stop: "database_unavailable" });
    expect(fake.released).toEqual(["NC1", "B"]);
  });
});

describe("runDianRefresh — one wait on a 429 (task 10.8)", () => {
  const tooManyOnce = () =>
    fetchMock.mockImplementationOnce(async () =>
      ({ ok: false, status: 429, headers: new Headers({ "Retry-After": "0" }), json: async () => ({}) }) as Response,
    );
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("opted in: 429 then 200 → the document is read, the retry counted", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Accepted", cufe: "CUFE-A" });
    tooManyOnce();
    await expect(run({ rateLimitWait: true })).resolves.toMatchObject({ checked: 1, accepted: 1, siigoRequests: 2, stop: null });
    expect(paths()).toEqual(["/v1/invoices/A", "/v1/invoices/A"]);
  });

  it("opted in, at the cap: no retry, the 429 ends the pass as before", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Accepted" });
    tooManyOnce();
    await expect(run({ rateLimitWait: true, maxSiigoRequests: 1 })).resolves.toMatchObject({ checked: 0, siigoRequests: 1, stop: "siigo_error" });
    expect(fake.released).toEqual(["A"]);
  });

  it("the retried stamp read uses the cap the /stamp/errors read needed: no errors read past the cap", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Rejected" });
    errors("A", []);
    tooManyOnce();
    await expect(run({ rateLimitWait: true, maxSiigoRequests: 2 })).resolves.toMatchObject({ rejected: 1, siigoRequests: 2 });
    expect(paths()).toEqual(["/v1/invoices/A", "/v1/invoices/A"]);
  });

  it("a scheduled pass (not opted in): the 429 ends it with no wait (§8.2-C.7)", async () => {
    fake.leases = [lease("A")];
    stamp("A", { status: "Accepted" });
    tooManyOnce();
    await expect(run()).resolves.toMatchObject({ checked: 0, siigoRequests: 1, stop: "siigo_error" });
    expect(paths()).toEqual(["/v1/invoices/A"]);
  });
});
