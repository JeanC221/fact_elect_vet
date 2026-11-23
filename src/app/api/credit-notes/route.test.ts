import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { creditNoteFromSiigoInvoice } from "@/mappers/creditNoteFromSiigo";

/**
 * Task 12.4 — the stamped invoice as `GET /v1/invoices/{id}` documents it
 * (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` §3.1): the route builds the credit note
 * from this, never from a client payload.
 */
function sourceInvoice(): Record<string, unknown> {
  return {
    id: "INV-1",
    name: "FV-2-22",
    total: 125000,
    items: [
      {
        code: "SRV-001", description: "Consulta general", quantity: 1, price: 100000,
        discount: { percentage: 0, value: 0 },
        taxes: [{ id: 13156, percentage: 19, value: 19000, base_value: 100000 }],
        total: 119000,
      },
      { code: "VAC-002", description: "Vacuna", quantity: 2, price: 3000, discount: { percentage: 0, value: 0 }, taxes: [], total: 6000 },
    ],
    payments: [{ id: 5636, value: 125000 }],
    // Task 11.10 — only an invoice the DIAN accepted is annulled.
    stamp: { status: "Accepted", cufe: "CUFE-INV-1" },
  };
}

const NC_DOCUMENT_TYPE_ID = 2379;
const validCreditNote = creditNoteFromSiigoInvoice(sourceInvoice(), {
  invoiceId: "INV-1",
  reason: "billing_error",
  documentTypeId: NC_DOCUMENT_TYPE_ID,
});

const CONSULTATION_ID = "provet-consult-4242";
/** M.2b — the µs `acquireAnnulmentClaim` returns; every later claim write is fenced on it. */
const ATTEMPT_US = "1700000000000042";
const annulRequest = { consultationId: CONSULTATION_ID, invoiceId: "INV-1", reason: "billing_error" };

const mockAccessToken = "tok-live-123";
const mockPartnerId = "PARTNER-LIVE";

const { queryMock, txQueryMock, catalogQueryMock } = vi.hoisted(() => ({ queryMock: vi.fn(), txQueryMock: vi.fn(), catalogQueryMock: vi.fn() }));
// C-19 — acquireAnnulmentClaim now runs in a transaction on a dedicated
// client (shared row lock with the partial credit-note flow). Its statements
// go through `txQueryMock`; everything else still goes through `queryMock`.
// Task 12.4 — the server-side NC document type read goes to `catalogQueryMock`,
// so `queryMock` keeps seeing only the claim statements.
vi.mock("@/services/db", () => ({
  getPool: () => ({
    // P4/A2 T4 — `siigo_catalog` (the Siigo signal's catalog) is a settings read too.
    query: (sql: string, params?: unknown[]) =>
      /FROM (catalog_mapping|siigo_catalog)/.test(String(sql)) ? catalogQueryMock(sql, params) : queryMock(sql, params),
    connect: async () => ({ query: txQueryMock, release: vi.fn() }),
  }),
}));

const catalogConfigured = () =>
  catalogQueryMock.mockResolvedValue({ rowCount: 1, rows: [{ credit_note_document_type_id: NC_DOCUMENT_TYPE_ID }] });

/**
 * Task 4.4 — in-memory `invoices` table (UNIQUE invoice_id) for the history
 * transaction (`recordAnnulment`), which runs on the same mocked client.
 * Rows use the column names of `INVOICE_COLUMNS`. ROLLBACK restores the
 * snapshot taken at BEGIN; `txState.failOn` makes a matching statement throw.
 */
const { invoicesTable, txState } = vi.hoisted(() => ({
  invoicesTable: new Map<string, Record<string, unknown>>(),
  txState: { failOn: [] as string[], snapshot: null as Map<string, Record<string, unknown>> | null },
}));

function originalRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    invoice_id: "INV-1", invoice_number: "FV-2-22", cufe: "CUFE-INV-1", status: "Accepted", consultation_id: CONSULTATION_ID,
    payment_method: "Efectivo", observations: null, emitted_at: new Date("2026-10-01T15:00:00Z"), patient_name: "Luna",
    // P4/A2 T4 — since T3 every invoice row carries its mode; only `contado` can be annulled from the app.
    form_snapshot: null, created_at: new Date("2026-10-01T15:00:00Z"), payment_mode: "contado", ...overrides,
  };
}

function invoicesStatement(q: string, params: unknown[]): { rowCount: number; rows: unknown[] } | undefined {
  if (q === "BEGIN") txState.snapshot = new Map([...invoicesTable].map(([k, v]) => [k, { ...v }]));
  if (q === "COMMIT") txState.snapshot = null;
  if (q === "ROLLBACK" && txState.snapshot) {
    invoicesTable.clear();
    for (const [k, v] of txState.snapshot) invoicesTable.set(k, v);
    txState.snapshot = null;
  }
  const id = String(params[0] ?? "");
  if (q.includes("FROM invoices WHERE invoice_id = $1")) {
    const row = invoicesTable.get(id);
    return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
  }
  if (q.startsWith("INSERT INTO invoices")) {
    if (invoicesTable.has(id)) return { rowCount: 0, rows: [] };
    const [invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name, form_snapshot] = params;
    invoicesTable.set(id, {
      invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name,
      form_snapshot: typeof form_snapshot === "string" ? JSON.parse(form_snapshot) : form_snapshot, created_at: new Date(),
    });
    return { rowCount: 1, rows: [] };
  }
  if (q.startsWith("UPDATE invoices SET status = 'Annulled'")) {
    const row = invoicesTable.get(id);
    if (!row || row.status === "Annulled") return { rowCount: 0, rows: [] };
    invoicesTable.set(id, { ...row, status: "Annulled", observations: params[1] });
    return { rowCount: 1, rows: [] };
  }
  return undefined;
}

/**
 * Default transaction behavior: lock finds the emitted row of INV-1, no
 * partial NC, UPDATE succeeds. Task 12.2 — the UPDATE honours its
 * `AND invoice_id = $2` guard against the locked row's invoice.
 */
function txDefault(opts: { lockedStatus?: string; claimInvoiceId?: string; activeCreditNotes?: string[] } = {}) {
  const status = opts.lockedStatus ?? "emitted";
  const claimInvoiceId = opts.claimInvoiceId ?? "INV-1";
  txQueryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
    const q = sql.trim();
    if (txState.failOn.some((f) => q.includes(f))) throw new Error(`simulated DB failure on: ${q.slice(0, 40)}`);
    const onInvoices = invoicesStatement(q, params);
    if (onInvoices) return onInvoices;
    // markClaimAnnulled inside the history transaction (claim already `annulling`).
    if (q.startsWith("UPDATE invoice_claims") && q.includes("status = 'annulled'")) return { rowCount: 1, rows: [] };
    if (q.startsWith("SELECT status, invoice_id FROM invoice_claims")) return { rowCount: 1, rows: [{ status, invoice_id: claimInvoiceId }] };
    if (q.includes("FROM credit_note_claims")) {
      const ids = opts.activeCreditNotes ?? [];
      return { rowCount: ids.length, rows: ids.map((id) => ({ provet_credit_note_id: id, status: "resolved" })) };
    }
    if (q.startsWith("UPDATE invoice_claims")) {
      const bound = !/AND invoice_id = \$2/.test(q) || params[1] === claimInvoiceId;
      // M.2b — the annulment returns its attempt's µs (`attempt_started_at`).
      return status === "emitted" && bound ? { rowCount: 1, rows: [{ attempt_us: ATTEMPT_US }] } : { rowCount: 0, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  });
}

vi.mock("@/services/siigoAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoAuth")>("@/services/siigoAuth");
  return { ...actual, getSiigoAccessToken: vi.fn() };
});

vi.mock("@/services/siigoApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoApi")>("@/services/siigoApi");
  return { ...actual, submitMirroredCreditNote: vi.fn() };
});

vi.mock("@/services/invoiceReconciliation", async () => {
  const actual = await vi.importActual<typeof import("@/services/invoiceReconciliation")>("@/services/invoiceReconciliation");
  return { ...actual, fetchInvoiceSource: vi.fn() };
});

vi.mock("@/services/creditNoteReconciliation", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteReconciliation")>("@/services/creditNoteReconciliation");
  return { ...actual, reconcileCreditNote: vi.fn() };
});

/**
 * Task 3.4 — the audit side of the route (same harness as `invoices/route.test.ts`).
 * `after()` (which throws outside a request scope) is replaced by "start the
 * task now and keep it", so a test can wait for the event and `afterEach`
 * drains it. The writer is a fake whose failure mode each suite picks
 * (`records`, `throws`, `hangs`); it notes whether a transaction was open.
 */
const audit = vi.hoisted(() => {
  const state = {
    mode: "records" as "records" | "throws" | "hangs",
    events: [] as { event: Record<string, unknown>; inTransaction: boolean }[],
    inflight: [] as Promise<unknown>[],
    hang: Promise.resolve(),
    release: () => {},
    reset() {
      state.mode = "records";
      state.events = [];
      state.hang = new Promise<void>((resolve) => { state.release = resolve; });
    },
  };
  return state;
});

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));

vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push({ event, inTransaction: txState.snapshot !== null });
    if (audit.mode === "throws") throw new Error("simulated audit failure");
    if (audit.mode === "hangs") await audit.hang;
  }),
}));

beforeEach(() => audit.reset());
afterEach(async () => {
  audit.release();
  await Promise.allSettled(audit.inflight.splice(0));
});

/** Wait for the scheduled audit task(s) of the request just made. */
async function auditedEvents() {
  await Promise.allSettled(audit.inflight.splice(0));
  return audit.events.map((e) => e.event);
}

import { NextRequest } from "next/server";
import { POST } from "./route";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError, SiigoResponseUnreadableError, submitMirroredCreditNote } from "@/services/siigoApi";
import { reconcileCreditNote, ReconciliationBudgetExhaustedError } from "@/services/creditNoteReconciliation";
import {
  AmbiguousReconciliationError,
  fetchInvoiceSource,
  RateLimitWait,
  ReconciliationBudgetExhaustedError as InvoiceReadBudgetExhaustedError,
  ReconciliationTruncatedError,
} from "@/services/invoiceReconciliation";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";
import { STAFF_ID, staffRowResult, staffSessionToken } from "@/test/staffSession";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

beforeEach(() => {
  invoicesTable.clear();
  invoicesTable.set("INV-1", originalRow());
  txState.failOn = [];
  txState.snapshot = null;
});

/** Any `SET status = 'annulled'` on the claim — in the history transaction or in its pool fallback. */
const annulCalls = () =>
  [...txQueryMock.mock.calls, ...queryMock.mock.calls].filter(([sql]) => String(sql).includes("status = 'annulled'"));

function authed(url: string, init: RequestInit = {}) {
  return requestWithCookie(url, sessionCookie, init);
}

function postCreditNote(body: unknown, idemKey = "IDEM-NC-123") {
  return authed("http://localhost/api/credit-notes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Idempotency-Key": idemKey },
    body: JSON.stringify(body),
  });
}

/**
 * Task 3.4 (§7.2-A7) — every suite below runs twice: with an audit writer that
 * THROWS and with one that never answers. Their assertions are unchanged, so
 * the status, the body and the claim state cannot depend on the audit.
 */
describe.each(["throws", "hangs"] as const)("audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  describe("POST /api/credit-notes", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      queryMock.mockReset();
      txQueryMock.mockReset();
      // Default: acquireAnnulmentClaim succeeds (row was `emitted`).
      txDefault();
      queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
      catalogQueryMock.mockReset();
      catalogConfigured();
      vi.mocked(fetchInvoiceSource).mockReset();
      vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    });

    it("F-02 — a body that is not JSON is a 400 invalid_payload: nothing read, nothing claimed", async () => {
      const res = await POST(authed("http://localhost/api/credit-notes", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{no-json",
      }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_payload");
      expect(fetchInvoiceSource).not.toHaveBeenCalled();
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("F-02 — an unclassified error answers a Spanish 500, never its own text", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValue(new TypeError("Cannot read properties of undefined (reading 'x')"));
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();
      log.mockRestore();
      expect(res.status).toBe(500);
      expect(json.error.code).toBe("default");
      expect(json.error.message).not.toContain("Cannot read properties");
    });

    it("acquires the annulment claim BEFORE calling Siigo", async () => {
      vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-1", status: "Accepted", observations: undefined, invoice: { id: "INV-1" } });

      const req = postCreditNote(annulRequest);
      await POST(req);

      const updateCall = txQueryMock.mock.calls.find(([sql]) => String(sql).includes("UPDATE invoice_claims"));
      expect(updateCall?.[0]).toContain("status = 'annulling'");
      expect(submitMirroredCreditNote).toHaveBeenCalled();
      expect(txQueryMock.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(submitMirroredCreditNote).mock.invocationCallOrder[0]);
    });

    it("returns the Siigo response and marks the claim annulled on success", async () => {
      const siigoResponse = { id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
      vi.mocked(submitMirroredCreditNote).mockResolvedValue(siigoResponse);

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect({ ...json, history: undefined }).toEqual(siigoResponse);
      expect(json.history.persisted).toBe(true);
      // Task 10.8 — a wait on the source read keeps a read, a short POST and its reconciliation.
      const wait = vi.mocked(fetchInvoiceSource).mock.calls[0][4];
      expect(wait).toBeInstanceOf(RateLimitWait);
      expect(wait?.reserveMs).toBeGreaterThanOrEqual(10_000 + 30_000 + 60_000);
      expect(submitMirroredCreditNote).toHaveBeenCalledWith(validCreditNote, mockAccessToken, mockPartnerId, "IDEM-NC-123", 120_000);
      // Task 4.4 — the claim moves inside the history transaction, not on the pool.
      expect(annulCalls().map(([, params]) => params)).toEqual([[CONSULTATION_ID, "NC-1", ATTEMPT_US]]);
      expect(queryMock).not.toHaveBeenCalled();
    });

    it("returns 409 annulment_not_allowed when the claim cannot move to annulling (already annulling/annulled/pending/unknown)", async () => {
      txDefault({ lockedStatus: "annulling" }); // acquireAnnulmentClaim: no row updated
      queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ consultation_id: CONSULTATION_ID, status: "annulling", invoice_id: "INV-1", claimed_at: new Date(), last_error: null }] });

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("annulment_not_allowed");
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    // Task 12.2 (D1) — claim of consultation A + payload.invoice of B.
    it("binds the claim to payload.invoice: the UPDATE carries it as $2", async () => {
      vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-1", status: "Accepted", observations: undefined, invoice: { id: "INV-1" } });

      await POST(postCreditNote(annulRequest));

      const [sql, params] = txQueryMock.mock.calls.find(([q]) => String(q).includes("UPDATE invoice_claims"))!;
      expect(sql).toContain("AND invoice_id = $2");
      expect(params).toEqual([CONSULTATION_ID, validCreditNote.invoice, FIXTURE_STAFF_IDS.admin]);
    });

    it("returns 409 annulment_invoice_mismatch when payload.invoice is not the consultation's invoice — Siigo is never called and the claim is untouched", async () => {
      txDefault({ claimInvoiceId: "INV-A" }); // consultation A emitted INV-A; payload credits INV-1

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("annulment_invoice_mismatch");
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
      expect(reconcileCreditNote).not.toHaveBeenCalled();
      // No release / mark-annulled / re-read: claim A stays `emitted`.
      expect(queryMock).not.toHaveBeenCalled();
      expect(txQueryMock.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
    });

    it("C-19: returns 409 with the partial-credit-note reason when the invoice already has one — Siigo is never called", async () => {
      txDefault({ activeCreditNotes: ["60"] });

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("annulment_blocked_by_credit_note");
      expect(json.error.message).toMatch(/#60/);
      expect(json.error.message).toMatch(/acreditaría más de lo facturado/);
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("returns 400 when consultationId is missing, so a credit note can never orphan a blocked consultation", async () => {
      const res = await POST(postCreditNote({ invoiceId: "INV-1", reason: "billing_error" }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("returns 400 for a reason outside the annulment list", async () => {
      const res = await POST(postCreditNote({ ...annulRequest, reason: "lo que sea" }));

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_payload");
      expect(fetchInvoiceSource).not.toHaveBeenCalled();
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("returns 502 with a Spanish message when SiigoAuthError is thrown", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValue(new SiigoAuthError("missing_credentials", "SIIGO_USERNAME no configurada."));

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("missing_credentials");
      expect(json.error.message).not.toContain("SIIGO_USERNAME");
    });

    describe("provable 4xx failure (nothing created)", () => {
      it("releases the annulment claim back to `emitted` and returns Siigo's error", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("invalid_reference", "invoice no encontrado", 400));

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(400);
        expect(json.error.code).toBe("invalid_reference");
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeDefined();
        expect(releaseCall?.[1]).toEqual([CONSULTATION_ID, ATTEMPT_US]);
        expect(reconcileCreditNote).not.toHaveBeenCalled();
      });

      it("routes duplicated_document into reconciliation (not into 'provably nothing') and reports the existing credit note", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("duplicated_document", "Ya existe.", 400));
        const existing = { id: "NC-DUP", cufe: "CUFE-DUP", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
        vi.mocked(reconcileCreditNote).mockResolvedValue(existing);

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect({ ...json, history: undefined }).toEqual(existing);
        expect(json.history.entry.invoiceId).toBe("NC-DUP");
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeUndefined();
      });
    });

    describe("ambiguous failure (timeout / 5xx) — reconciliation by invoice GUID", () => {
      it("reports success when reconciliation finds the credit note Siigo actually created", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
        const reconciled = { id: "NC-RECONCILED", cufe: "CUFE-R", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
        vi.mocked(reconcileCreditNote).mockResolvedValue(reconciled);

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect({ ...json, history: undefined }).toEqual(reconciled);
        expect(reconcileCreditNote).toHaveBeenCalledWith(
          validCreditNote.invoice,
          mockAccessToken,
          mockPartnerId,
          expect.objectContaining({ remainingMs: expect.any(Function) }),
          expect.any(RateLimitWait),
        );
        expect(annulCalls().map(([, params]) => params)).toEqual([[CONSULTATION_ID, "NC-RECONCILED", ATTEMPT_US]]);
        // Task 4.4 (D3) — the reconciled path writes its rows too, in the same transaction.
        expect(json.history.persisted).toBe(true);
        expect(invoicesTable.get("NC-RECONCILED")?.status).toBe("Accepted");
        expect(invoicesTable.get("INV-1")?.status).toBe("Annulled");
      });

      it("releases the claim and surfaces the original error when reconciliation confirms genuine absence", async () => {
        const original = new SiigoApiError("service_unavailable", "Network failure.");
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(original);
        vi.mocked(reconcileCreditNote).mockResolvedValue(null);

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(502);
        expect(json.error.code).toBe("service_unavailable");
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall?.[1]).toEqual([CONSULTATION_ID, ATTEMPT_US]);
      });

      /**
       * Audit 2026-11-04 (F-03). A 2xx means Siigo created the credit note; a
       * listing that does not show it yet is lag, not absence. Before the fix the
       * claim was released and the answer was a 400 «Petición de anulación
       * inválida», so the next click emitted a SECOND credit note.
       */
      it("F-03 — a 2xx with an unreadable body is never released, even when the reconciliation finds nothing yet", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(
          new SiigoResponseUnreadableError("response_unreadable", "/v1/credit-notes", "NC-CREATED"),
        );
        vi.mocked(reconcileCreditNote).mockResolvedValue(null);

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(502);
        expect(json.error.code).toBe("annulment_created_unreadable");
        expect(json.error.message).toMatch(/SÍ existe/);
        // UX5 (G-05): el id de Siigo no llega a la pantalla.
        expect(json.error.message).not.toContain("NC-CREATED");
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeUndefined();
        expect(annulCalls()).toEqual([]);
        expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
      });

      it("leaves the claim `annulling` (does not release, does not mark annulled) when reconciliation ITSELF fails", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
        vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "No se pudo verificar."));

        const res = await POST(postCreditNote(annulRequest));

        expect(res.status).toBe(502);
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeUndefined();
        expect(annulCalls()).toEqual([]);
        expect(invoicesTable.get("INV-1")?.status).toBe("Accepted");
      });

      it("a reconciliation TIMEOUT leaves the claim `annulling` — not released, not annulled", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
        vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió."));

        const res = await POST(postCreditNote(annulRequest));

        expect(res.status).toBe(502);
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeUndefined();
        expect(annulCalls()).toEqual([]);
        expect(invoicesTable.get("INV-1")?.status).toBe("Accepted");
      });

      it("returns 409 ambiguous_reconciliation without releasing the claim when more than one credit note matches", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
        vi.mocked(reconcileCreditNote).mockRejectedValue(new AmbiguousReconciliationError(2));

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(409);
        expect(json.error.code).toBe("ambiguous_reconciliation");
        const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
        expect(releaseCall).toBeUndefined();
      });

      it("returns 409 reconciliation_truncated without releasing the claim", async () => {
        vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
        vi.mocked(reconcileCreditNote).mockRejectedValue(new ReconciliationTruncatedError(5));

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(409);
        expect(json.error.code).toBe("reconciliation_truncated");
      });
    });

    it("still reports success when the credit note is stamped but the claim and the rows cannot be written — the document exists", async () => {
      vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-10", cufe: "CUDE-10", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });
      txState.failOn = ["status = 'annulled'"]; // the transaction fails on the claim…
      queryMock.mockRejectedValueOnce(new Error("connection terminated")); // …and so does the fallback

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.id).toBe("NC-10");
      expect(json.history.persisted).toBe(false);
      // Claim left `annulling` (blocks), never released, never unknown.
      expect(queryMock.mock.calls.some(([sql]) => String(sql).includes("SET status = 'emitted'"))).toBe(false);
      expect(invoicesTable.has("NC-10")).toBe(false);
      expect(invoicesTable.get("INV-1")?.status).toBe("Accepted");
    });

    /** Task 4.4 — the annulment writes its history rows server-side (§6.2-A/D). */
    describe("task 4.4: history rows written with the claim", () => {
      const stamped = (status: "Accepted" | "Rejected" | "Draft", id = "NC-1") =>
        vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id, cufe: `CUDE-${id}`, status, observations: undefined, invoice: { id: "INV-1" } });

      it("NC Accepted → NC row + original Annulled in ONE transaction, display fields copied from the original row", async () => {
        stamped("Accepted");

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.history.persisted).toBe(true);
        expect(json.history.entry).toMatchObject({ invoiceId: "NC-1", cufe: "CUDE-NC-1", status: "Accepted", consultationId: CONSULTATION_ID, paymentMethod: "Efectivo", patientName: "Luna" });
        expect(json.history.annulledOriginal).toMatchObject({ invoiceId: "INV-1", status: "Annulled" });
        expect(invoicesTable.get("NC-1")).toMatchObject({ status: "Accepted", cufe: "CUDE-NC-1", payment_method: "Efectivo", observations: "Nota crédito que anula INV-1" });
        expect(invoicesTable.get("INV-1")?.status).toBe("Annulled");
        // One transaction after the claim's: BEGIN → claim → original FOR UPDATE → INSERT → UPDATE original → COMMIT.
        const history = txQueryMock.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/).slice(0, 2).join(" "));
        const begin = history.lastIndexOf("BEGIN");
        expect(history.slice(begin)).toEqual(["BEGIN", "UPDATE invoice_claims", "SELECT invoice_id,", "INSERT INTO", "UPDATE invoices", "COMMIT"]);
        // P4/A2 T4 — the claim's own `SELECT payment_mode` (no lock) is not the history read.
        const historyRead = txQueryMock.mock.calls.find(([sql]) => String(sql).includes("FROM invoices WHERE") && !String(sql).trim().startsWith("SELECT payment_mode FROM"));
        expect(historyRead?.[0]).toContain("FOR UPDATE");
      });

      it("NC Rejected → NC row written, original left intact, claim NOT annulled (task 4.9)", async () => {
        stamped("Rejected");

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.history.persisted).toBe(true);
        expect(json.history.annulledOriginal).toBeNull();
        expect(invoicesTable.get("NC-1")?.status).toBe("Rejected");
        expect(invoicesTable.get("INV-1")).toMatchObject({ status: "Accepted", observations: null });
        expect(txQueryMock.mock.calls.some(([sql]) => String(sql).includes("UPDATE invoices"))).toBe(false);
        // Task 4.9 — the claim keeps `annulling` (+ reason in last_error): the consultation is not re-billable.
        expect(annulCalls()).toHaveLength(0);
        const kept = txQueryMock.mock.calls.filter(([sql]) => String(sql).includes("last_error = $2"));
        expect(kept).toHaveLength(1);
        expect(kept[0][0]).toContain("AND status = 'annulling'");
        expect(kept[0][1]?.[0]).toBe(CONSULTATION_ID);
        expect(String(kept[0][1]?.[1])).toContain("La DIAN rechazó la nota crédito NC-1");
      });

      it("NC Draft → NC row written, original left intact (only Accepted annuls, 11.9a), claim NOT annulled", async () => {
        stamped("Draft");

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.history.persisted).toBe(true);
        expect(json.history.annulledOriginal).toBeNull();
        expect(invoicesTable.get("NC-1")?.status).toBe("Draft");
        expect(invoicesTable.get("INV-1")).toMatchObject({ status: "Accepted", observations: null });
        expect(txQueryMock.mock.calls.some(([sql]) => String(sql).includes("UPDATE invoices"))).toBe(false);
        expect(annulCalls()).toHaveLength(0);
      });

      it.each(["Draft", "Rejected"] as const)("NC %s → the client still gets 200 with the document (it exists in Siigo)", async (status) => {
        stamped(status);
        const res = await POST(postCreditNote(annulRequest));
        expect(res.status).toBe(200);
        expect((await res.json()).id).toBe("NC-1");
        expect(annulCalls()).toHaveLength(0);
      });

      it("a second annulment after a Rejected credit note → 409 with the stored reason; Siigo is never called", async () => {
        const reason = "La DIAN rechazó la nota crédito NC-1: la factura INV-1 sigue vigente. Corríjala y reenvíela en Siigo Nube.";
        txDefault({ lockedStatus: "annulling" });
        queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ consultation_id: CONSULTATION_ID, status: "annulling", invoice_id: "INV-1", claimed_at: new Date(), last_error: reason }] });

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(409);
        expect(json.error).toEqual({ code: "annulment_not_allowed", message: reason });
        expect(submitMirroredCreditNote).not.toHaveBeenCalled();
      });

      // P4/A2 T4 — an orphan BEFORE the claim is now refused (`credit_mode_unknown`, see the T4 suite);
      // this pins the history writer when the row vanishes after the claim's mode check.
      it("original invoice without a row → NC row with empty display fields, no error", async () => {
        const claimTx = txQueryMock.getMockImplementation()!;
        txQueryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
          const result = await claimTx(sql, params);
          if (String(sql).trim().startsWith("SELECT payment_mode FROM invoices")) invoicesTable.delete("INV-1");
          return result;
        });
        stamped("Accepted");

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.history.persisted).toBe(true);
        expect(json.history.annulledOriginal).toBeNull();
        expect(invoicesTable.get("NC-1")).toMatchObject({ payment_method: "", patient_name: null, form_snapshot: null });
        expect(invoicesTable.has("INV-1")).toBe(false);
      });

      it("INSERT fails → ROLLBACK (original untouched), claim annulled by the fallback, 200 + persisted: false", async () => {
        stamped("Accepted");
        txState.failOn = ["INSERT INTO invoices"];

        const res = await POST(postCreditNote(annulRequest));
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.id).toBe("NC-1");
        expect(json.history).toMatchObject({ persisted: false, annulledOriginal: null, entry: { invoiceId: "NC-1" } });
        expect(txQueryMock.mock.calls.map(([sql]) => String(sql).trim())).toContain("ROLLBACK");
        const fallback = queryMock.mock.calls.filter(([sql]) => String(sql).includes("status = 'annulled'"));
        expect(fallback.map(([, params]) => params)).toEqual([[CONSULTATION_ID, "NC-1", ATTEMPT_US]]);
        expect(invoicesTable.has("NC-1")).toBe(false);
        expect(invoicesTable.get("INV-1")?.status).toBe("Accepted");
      });

      it("a row already present for the credit note is left untouched (DO NOTHING) and is what comes back", async () => {
        invoicesTable.set("NC-1", originalRow({ invoice_id: "NC-1", status: "Accepted", cufe: "CUDE-EXISTING", observations: "previa" }));
        stamped("Accepted");

        const json = await (await POST(postCreditNote(annulRequest))).json();

        expect(json.history.persisted).toBe(true);
        expect(json.history.entry).toMatchObject({ invoiceId: "NC-1", cufe: "CUDE-EXISTING" });
        expect(invoicesTable.get("NC-1")?.cufe).toBe("CUDE-EXISTING");
      });
    });
  });

  /**
   * Task 1.6 — the annulment runs under the request budget (280 s). The route's
   * deadline reads `Date.now`, so a fake clock is advanced from inside the
   * mocked Siigo calls to simulate where the time went. It starts at the real
   * time so the session cookie still verifies. Reconcile delay is 0 (beforeAll).
   */
  describe("POST /api/credit-notes — task 1.6: request deadline", () => {
    let clock = 0;
    const advance = (ms: number) => { clock += ms; };
    const siigo500 = () => new SiigoApiError("unhandled_error", "Unhandled error", 500);
    const released = () => queryMock.mock.calls.some(([sql]) => String(sql).includes("SET status = 'emitted'"));
    const annulled = () => annulCalls().length > 0;
    const claimed = () => txQueryMock.mock.calls.some(([sql]) => String(sql).includes("UPDATE invoice_claims"));

    beforeEach(() => {
      vi.clearAllMocks();
      queryMock.mockReset();
      txQueryMock.mockReset();
      txDefault();
      queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
      catalogQueryMock.mockReset();
      catalogConfigured();
      vi.mocked(fetchInvoiceSource).mockReset();
      vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
      clock = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    });
    afterEach(() => vi.mocked(Date.now).mockRestore());

    it("budget spent during reconciliation after an ambiguous failure → claim stays `annulling`, never released, 504 in Spanish", async () => {
      vi.mocked(submitMirroredCreditNote).mockImplementationOnce(async () => { advance(200_000); throw siigo500(); });
      vi.mocked(reconcileCreditNote).mockImplementationOnce(async () => {
        advance(80_000);
        throw new ReconciliationBudgetExhaustedError("verificar el estado de la nota crédito");
      });

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(504);
      expect(json.error.code).toBe("annulment_time_budget_exhausted");
      expect(json.error.message).toContain("no quedó tiempo");
      expect(released()).toBe(false);
      expect(annulled()).toBe(false);
    });

    it("hands the request deadline to the reconciliation (its lookups get min(30 s, time left))", async () => {
      vi.mocked(submitMirroredCreditNote).mockImplementationOnce(async () => { advance(200_000); throw siigo500(); });
      vi.mocked(reconcileCreditNote).mockResolvedValueOnce(null);

      await POST(postCreditNote(annulRequest));

      const deadline = vi.mocked(reconcileCreditNote).mock.calls[0][3];
      expect(deadline?.remainingMs()).toBe(80_000);
    });

    it("a 4xx still releases the claim, even with the budget almost spent", async () => {
      vi.mocked(submitMirroredCreditNote).mockImplementationOnce(async () => {
        advance(270_000);
        throw new SiigoApiError("invalid_reference", "Factura inexistente.", 400);
      });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(400);
      expect(reconcileCreditNote).not.toHaveBeenCalled();
      expect(released()).toBe(true);
    });

    it("clamps the POST timeout so a reconciliation still fits after it", async () => {
      // Token ate 150 s → 130 s left − 60 s reconciliation reserve = 70 s POST.
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async () => {
        advance(150_000);
        return { accessToken: mockAccessToken, partnerId: mockPartnerId };
      });
      vi.mocked(submitMirroredCreditNote).mockResolvedValueOnce({ id: "NC-1", cufe: "C", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(200);
      expect(vi.mocked(submitMirroredCreditNote).mock.calls[0][4]).toBe(70_000);
    });

    it("time spent waiting on the claim's row lock comes out of the POST, not out of the reconciliation reserve", async () => {
      // 182 s left before the claim; the lock wait eats 40 s → 142 − 60 = 82 s POST.
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async () => {
        advance(98_000);
        return { accessToken: mockAccessToken, partnerId: mockPartnerId };
      });
      const txDefaultImpl = txQueryMock.getMockImplementation()!;
      txQueryMock.mockImplementation(async (sql: string, params?: unknown[]) => {
        if (sql.trim().startsWith("SELECT status, invoice_id FROM invoice_claims")) advance(40_000);
        return txDefaultImpl(sql, params);
      });
      vi.mocked(submitMirroredCreditNote).mockResolvedValueOnce({ id: "NC-1", cufe: "C", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });

      await POST(postCreditNote(annulRequest));

      expect(vi.mocked(submitMirroredCreditNote).mock.calls[0][4]).toBe(82_000);
    });

    it("refuses BEFORE the claim when not even a short POST fits — nothing sent, invoice not wedged", async () => {
      // 200 s gone → 80 s left − 60 s reserve = 20 s < 30 s minimum POST.
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async () => {
        advance(200_000);
        return { accessToken: mockAccessToken, partnerId: mockPartnerId };
      });

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(503);
      expect(json.error.code).toBe("credit_note_not_started_time_budget");
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
      expect(claimed()).toBe(false);
    });
  });

  /**
   * Task 10.24 — a Siigo 429 on the annulment POST is waited out inside the
   * request budget (same helper as the invoice, 10.7). Timers run at once and
   * move the fake clock by their delay.
   */
  describe("POST /api/credit-notes — task 10.24: bounded wait on a Siigo 429", () => {
    let clock = 0;
    let start = 0;
    const advance = (ms: number) => { clock += ms; };
    const siigo429 = (retryAfter?: string) => new SiigoApiError("requests_limit", "Límite excedido.", 429, retryAfter);
    const siigo500 = () => new SiigoApiError("unhandled_error", "Unhandled error", 500);
    const ok = (id: string) => ({ id, cufe: "C", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });
    const released = () => queryMock.mock.calls.some(([sql]) => String(sql).includes("SET status = 'emitted'"));
    const keys = () => vi.mocked(submitMirroredCreditNote).mock.calls.map((c) => c[3]);
    let timers: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      vi.clearAllMocks();
      queryMock.mockReset();
      txQueryMock.mockReset();
      txDefault();
      queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
      catalogQueryMock.mockReset();
      catalogConfigured();
      vi.mocked(fetchInvoiceSource).mockReset();
      vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
      vi.mocked(reconcileCreditNote).mockResolvedValue(null);
      clock = Date.now();
      start = clock;
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      timers = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
        advance(ms ?? 0);
        fn();
        return 0 as unknown as ReturnType<typeof setTimeout>;
      }) as unknown as typeof setTimeout);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    });
    afterEach(() => {
      // A persistent 429 must not leak into suites that never set the POST.
      vi.mocked(submitMirroredCreditNote).mockReset();
      timers.mockRestore();
      vi.mocked(Date.now).mockRestore();
      vi.mocked(console.warn).mockRestore();
    });

    it("429 → waits Retry-After → 200 with a new Idempotency-Key, no reconciliation, claim annulled", async () => {
      vi.mocked(submitMirroredCreditNote)
        .mockRejectedValueOnce(siigo429("2"))
        .mockResolvedValueOnce(ok("NC-AFTER-429"));

      const res = await POST(postCreditNote(annulRequest, "IDEMNCFIRST"));

      expect(res.status).toBe(200);
      expect((await res.json()).id).toBe("NC-AFTER-429");
      expect(keys()).toHaveLength(2);
      expect(keys()[0]).toBe("IDEMNCFIRST");
      expect(keys()[1]).not.toBe("IDEMNCFIRST");
      expect(clock - start).toBe(2_000);
      expect(reconcileCreditNote).not.toHaveBeenCalled();
      expect(annulCalls().length).toBeGreaterThan(0);
      expect(released()).toBe(false);
    });

    it("429 ×3 → two waits, three POSTs with distinct keys, then the claim is released and the 429 returned", async () => {
      vi.mocked(submitMirroredCreditNote).mockRejectedValue(siigo429());

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(429);
      expect((await res.json()).error.code).toBe("requests_limit");
      expect(new Set(keys()).size).toBe(3);
      expect(reconcileCreditNote).not.toHaveBeenCalled();
      expect(released()).toBe(true);
      expect(annulCalls()).toHaveLength(0);
    });

    it("429 with no time left for a wait + short POST + reconciliation → as before: one POST, claim released, 429", async () => {
      // 200 s gone → 80 s left < 1 s wait + 30 s POST + 60 s reconciliation.
      vi.mocked(submitMirroredCreditNote).mockImplementationOnce(async () => { advance(200_000); throw siigo429(); });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(429);
      expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(200_000);
      expect(released()).toBe(true);
    });

    it("worst case stays inside the deadline: each retry's timeout leaves the reconciliation reserve", async () => {
      // Every POST burns its whole timeout before the 429; Retry-After at the 10 s cap.
      const remainingAtCall: number[] = [];
      vi.mocked(submitMirroredCreditNote).mockImplementation(async (_p, _t, _pid, _k, timeoutMs) => {
        remainingAtCall.push(280_000 - (clock - start));
        advance(timeoutMs ?? 0);
        throw siigo429("10");
      });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(429);
      // 120 s POST → 160 s left → 10 s wait → min(120, 150 − 60) = 90 s POST → 60 s left: no third.
      expect(vi.mocked(submitMirroredCreditNote).mock.calls.map((c) => c[4])).toEqual([120_000, 90_000]);
      vi.mocked(submitMirroredCreditNote).mock.calls.forEach((c, i) => expect(c[4]).toBeLessThanOrEqual(remainingAtCall[i] - 60_000));
      expect(clock - start).toBeLessThanOrEqual(280_000);
      expect(released()).toBe(true);
    });

    it("a 500 after a 429 follows the usual reconciliation by invoice: found → 200, never released", async () => {
      vi.mocked(submitMirroredCreditNote)
        .mockRejectedValueOnce(siigo429())
        .mockRejectedValueOnce(siigo500());
      vi.mocked(reconcileCreditNote).mockResolvedValueOnce(ok("NC-FOUND"));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(200);
      expect((await res.json()).id).toBe("NC-FOUND");
      expect(submitMirroredCreditNote).toHaveBeenCalledTimes(2);
      expect(reconcileCreditNote).toHaveBeenCalledTimes(1);
      expect(released()).toBe(false);
    });

    it("a 500 after a 429 at the edge of the budget: the reconciliation still gets its reserve, claim stays `annulling`", async () => {
      vi.mocked(submitMirroredCreditNote)
        .mockImplementationOnce(async (_p, _t, _pid, _k, timeoutMs) => { advance(timeoutMs ?? 0); throw siigo429("10"); })
        .mockImplementationOnce(async (_p, _t, _pid, _k, timeoutMs) => { advance(timeoutMs ?? 0); throw siigo500(); });
      vi.mocked(reconcileCreditNote).mockImplementationOnce(async (_i, _t, _p, deadline) => {
        expect(deadline?.remainingMs()).toBe(60_000);
        advance(deadline?.remainingMs() ?? 0);
        throw new ReconciliationBudgetExhaustedError("verificar el estado de la nota crédito");
      });
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(504);
      expect((await res.json()).error.code).toBe("annulment_time_budget_exhausted");
      expect(clock - start).toBe(280_000);
      expect(released()).toBe(false);
      expect(annulCalls()).toHaveLength(0);
      errSpy.mockRestore();
    });

    it("a 4xx other than 429 is not waited on", async () => {
      vi.mocked(submitMirroredCreditNote).mockRejectedValueOnce(new SiigoApiError("invalid_reference", "Factura inexistente.", 400));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(400);
      expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(0);
      expect(released()).toBe(true);
    });
  });

  /** Task 2.5 — the pre-claim Siigo auth consumes the request deadline. */
  describe("POST /api/credit-notes — task 2.5: Siigo auth under the request deadline", () => {
    const claimed = () => txQueryMock.mock.calls.some(([sql]) => String(sql).includes("UPDATE invoice_claims"));

    beforeEach(() => {
      vi.clearAllMocks();
      queryMock.mockReset();
      txQueryMock.mockReset();
      txDefault();
      queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
      catalogQueryMock.mockReset();
      catalogConfigured();
      vi.mocked(fetchInvoiceSource).mockReset();
      vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    });

    it("hands the request deadline to the Siigo auth", async () => {
      vi.mocked(submitMirroredCreditNote).mockResolvedValueOnce({ id: "NC-1", cufe: "C", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });

      await POST(postCreditNote(annulRequest));

      expect(vi.mocked(getSiigoAccessToken).mock.calls[0][0]).toBeUndefined();
      expect(vi.mocked(getSiigoAccessToken).mock.calls[0][1]?.remainingMs()).toBeGreaterThan(0);
    });

    it("auth with no budget left → 503 credit_note_not_started_time_budget, no claim, no POST", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValueOnce(new SiigoAuthError("request_budget_exhausted", "sin tiempo"));

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(503);
      expect(json.error.code).toBe("credit_note_not_started_time_budget");
      expect(txQueryMock).not.toHaveBeenCalled();
      expect(claimed()).toBe(false);
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("auth cut by the deadline (its clamped timeout fires with no time left) → same 503", async () => {
      let clock = Date.now();
      const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => clock);
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async (_c, deadline) => {
        clock += deadline?.remainingMs() ?? 0;
        throw new SiigoAuthError("request_timeout", "Siigo no respondió.");
      });

      const res = await POST(postCreditNote(annulRequest));
      nowSpy.mockRestore();

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_not_started_time_budget");
      expect(claimed()).toBe(false);
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    });

    it("an auth timeout with time still left keeps its 502", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValueOnce(new SiigoAuthError("request_timeout", "Siigo no respondió."));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("request_timeout");
    });
  });

  /**
   * Task 12.4 (D2, D3) — the credit note is built on the server from the
   * stamped invoice. Every refusal happens BEFORE the claim: nothing locked,
   * nothing sent.
   */
  describe("POST /api/credit-notes — task 12.4: server-built credit note", () => {
    const claimed = () => txQueryMock.mock.calls.some(([sql]) => String(sql).includes("UPDATE invoice_claims"));
    const nothingHappened = () => {
      expect(claimed()).toBe(false);
      expect(submitMirroredCreditNote).not.toHaveBeenCalled();
      expect(queryMock).not.toHaveBeenCalled();
    };

    beforeEach(() => {
      vi.clearAllMocks();
      queryMock.mockReset();
      txQueryMock.mockReset();
      txDefault();
      queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
      catalogQueryMock.mockReset();
      catalogConfigured();
      vi.mocked(fetchInvoiceSource).mockReset();
      vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "C", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });
    });

    it("reads the requested invoice under the request deadline, BEFORE the claim", async () => {
      await POST(postCreditNote(annulRequest));

      const [invoiceId, token, partner, deadline] = vi.mocked(fetchInvoiceSource).mock.calls[0];
      expect([invoiceId, token, partner]).toEqual(["INV-1", mockAccessToken, mockPartnerId]);
      expect(deadline?.remainingMs()).toBeGreaterThan(0);
      expect(vi.mocked(fetchInvoiceSource).mock.invocationCallOrder[0]).toBeLessThan(txQueryMock.mock.invocationCallOrder[0]);
    });

    it("POSTs the mirror of the stamped invoice: its lines, net prices, tax ids and payments, stamp forced, server document type", async () => {
      await POST(postCreditNote(annulRequest));

      const sent = vi.mocked(submitMirroredCreditNote).mock.calls[0][0];
      expect(sent.invoice).toBe("INV-1");
      expect(sent.items).toEqual([
        { code: "SRV-001", description: "Consulta general", quantity: 1, price: 100000, taxes: [{ id: 13156 }] },
        { code: "VAC-002", description: "Vacuna", quantity: 2, price: 3000 },
      ]);
      expect(sent.payments).toEqual([{ id: 5636, value: 125000 }]);
      expect(sent.stamp).toEqual({ send: true });
      expect(sent.reason).toBe(2);
      expect(sent.document).toEqual({ id: NC_DOCUMENT_TYPE_ID });
    });

    /**
     * Task 11.10 — the server refuses to annul an invoice the DIAN has not
     * accepted, BEFORE the mirror and the claim. Exact raw status, fail-closed.
     */
    it.each([
      ["Draft", { status: "Draft" }, /espere a que la acepte/],
      ["Rejected", { status: "Rejected" }, /corríjala y reenvíela desde Siigo Nube/],
      ["no stamp (never sent)", undefined, /espere a que la acepte/],
      ["null stamp (never sent)", null, /espere a que la acepte/],
      ["stamp without status", { cufe: "CUFE-INV-1" }, /estado DIAN reconocible/],
      ["status not exact (' accepted ')", { status: " accepted " }, /estado DIAN reconocible/],
      ["unknown status", { status: "Sent" }, /estado DIAN reconocible/],
      ["non-object stamp", "Accepted", /estado DIAN reconocible/],
    ])("original %s → 409 source_not_accepted; no claim, no POST", async (_label, stamp, advice) => {
      const inv = sourceInvoice();
      if (stamp === undefined) delete inv.stamp;
      else inv.stamp = stamp;
      vi.mocked(fetchInvoiceSource).mockResolvedValueOnce(inv);

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("source_not_accepted");
      expect(json.error.message).toMatch(/Solo se puede anular una factura aceptada por la DIAN/);
      expect(json.error.message).toMatch(advice);
      expect(json.error.message).toMatch(/No se envió nada y la factura no quedó bloqueada/);
      expect(txQueryMock).not.toHaveBeenCalled();
      nothingHappened();
    });

    it("Siigo returned ANOTHER invoice (Draft) → credit_note_source_unverified, never blamed on the DIAN status", async () => {
      vi.mocked(fetchInvoiceSource).mockResolvedValueOnce({ ...sourceInvoice(), id: "INV-OTHER", stamp: { status: "Draft" } });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_source_unverified");
      nothingHappened();
    });

    it("original Accepted → the current flow: claimed, POSTed, 200", async () => {
      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(200);
      expect(claimed()).toBe(true);
      expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
    });

    it("a request that still carries a client `payload` → 400; nothing read, claimed or sent", async () => {
      const res = await POST(postCreditNote({ ...annulRequest, payload: validCreditNote }));

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_payload");
      expect(fetchInvoiceSource).not.toHaveBeenCalled();
      nothingHappened();
    });

    it("invoice without the documented shape → 409 credit_note_source_unverified, no claim, no POST", async () => {
      const { items: _items, ...noItems } = sourceInvoice();
      vi.mocked(fetchInvoiceSource).mockResolvedValueOnce(noItems);

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("credit_note_source_unverified");
      expect(json.error.message).toMatch(/manualmente en Siigo Nube/);
      nothingHappened();
    });

    it("line arithmetic broken (base ≠ quantity × price) → 409 credit_note_source_unverified, no claim", async () => {
      const inv = sourceInvoice() as { items: { price: number }[] };
      inv.items[0].price = 119000; // gross where the net is expected
      vi.mocked(fetchInvoiceSource).mockResolvedValueOnce(inv);

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_source_unverified");
      nothingHappened();
    });

    it("Σ items ≠ Σ payments → 409 credit_note_source_mismatch, no claim, no POST", async () => {
      vi.mocked(fetchInvoiceSource).mockResolvedValueOnce({ ...sourceInvoice(), payments: [{ id: 5636, value: 124999.99 }] });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_source_mismatch");
      nothingHappened();
    });

    it("a non-JSON invoice body (gateway page) → 502 credit_note_source_unavailable, retryable — not blamed on the invoice", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValueOnce(new SyntaxError("Unexpected token <"));

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("credit_note_source_unavailable");
      expect(json.error.message).toMatch(/puede reintentar/);
      nothingHappened();
    });

    it("invoice read answered 404 → 502 that does NOT invite a blind retry", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValueOnce(new SiigoApiError("default", "No se pudo leer la factura a anular (HTTP 404).", 404));

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("credit_note_source_unavailable");
      expect(json.error.message).toMatch(/verifique en Siigo Nube que la factura existe/);
      expect(json.error.message).not.toMatch(/puede reintentar/);
      nothingHappened();
    });

    it("a stored NC document type that is not a valid id → 503 settings, never blamed on the invoice", async () => {
      catalogQueryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ credit_note_document_type_id: "2379" }] });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_settings_unavailable");
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      nothingHappened();
    });

    it("no catalog_mapping row at all → 409 missing_credit_note_document_type", async () => {
      catalogQueryMock.mockResolvedValueOnce({ rowCount: 0, rows: [] });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("missing_credit_note_document_type");
      nothingHappened();
    });

    it("invoice read timing out (Siigo's own 30 s) → 503 credit_note_source_unavailable, no claim", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValueOnce(new SiigoApiError("request_timeout", "Siigo no respondió en 30 s."));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_source_unavailable");
      nothingHappened();
    });

    it("invoice read cut by the request deadline → 503 credit_note_not_started_time_budget, no claim", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValueOnce(new InvoiceReadBudgetExhaustedError("leer la factura a anular"));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_not_started_time_budget");
      nothingHappened();
    });

    it("invoice read answered 401 → 502, never Siigo's 401 (the user's session did not expire)", async () => {
      vi.mocked(fetchInvoiceSource).mockRejectedValueOnce(new SiigoApiError("default", "No se pudo leer la factura a anular (HTTP 401).", 401));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("credit_note_source_unavailable");
      nothingHappened();
    });

    it("NC document type not configured on the server → 409 missing_credit_note_document_type, Siigo never contacted", async () => {
      catalogQueryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ credit_note_document_type_id: null }] });

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("missing_credit_note_document_type");
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(fetchInvoiceSource).not.toHaveBeenCalled();
      nothingHappened();
    });

    it("catalog store unreadable → 503 credit_note_settings_unavailable, Siigo never contacted", async () => {
      catalogQueryMock.mockRejectedValueOnce(new Error("connection terminated"));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_settings_unavailable");
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      nothingHappened();
    });
  });
});

/**
 * Task 3.4 (§7.2-A1/A7/A8) — `annulment.emit`: one event per request, written
 * after the response from copies, outside the claim/history transaction, with
 * ids, codes and the DIAN status only.
 */
describe("POST /api/credit-notes — task 3.4: audit event after the response", () => {
  const releaseCalls = () => queryMock.mock.calls.filter(([sql]) => String(sql).includes("SET status = 'emitted'"));

  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReset();
    txQueryMock.mockReset();
    txDefault();
    queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
    catalogQueryMock.mockReset();
    catalogConfigured();
    vi.mocked(fetchInvoiceSource).mockReset();
    vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
    vi.mocked(reconcileCreditNote).mockReset();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
  });

  it("200 → one `ok` event (credit note, voided invoice, DIAN status, history flags), written after the COMMIT and outside it", async () => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted", observations: undefined, invoice: { id: "INV-1" } });

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(200);
    expect(await auditedEvents()).toEqual([{
      event: "annulment.emit", outcome: "ok", actor_role: "admin", http_status: 200, code: "Accepted",
      consultation_id: CONSULTATION_ID, related_id: "INV-1", document_id: "NC-1",
      detail: { persisted: true, annulledOriginal: true }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
    expect(audit.events[0].inTransaction).toBe(false);
    expect(invoicesTable.get("INV-1")?.status).toBe("Annulled");
  });

  it("4.9: a `Rejected` credit note is still `ok` (the document exists), its verdict in `code`; the original is not annulled", async () => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "", status: "Rejected", observations: "Rechazo DIAN", invoice: { id: "INV-1" } });

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(200);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "ok", code: "Rejected", document_id: "NC-1", detail: { persisted: true, annulledOriginal: false } }),
    ]);
    expect(invoicesTable.get("INV-1")?.status).toBe("Accepted");
  });

  it("D3 — Siigo 4xx → `failed` (the claim was released: nothing was created)", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("invalid_reference", "invoice no encontrado", 400));

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(400);
    expect(releaseCalls()).toHaveLength(1);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "failed", http_status: 400, code: "invalid_reference", related_id: "INV-1" }),
    ]);
  });

  it("ambiguous POST + a reconciliation that failed (4xx `default`) → `uncertain` (claim kept `annulling`)", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
    vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("default", "La verificación falló (HTTP 401).", 401));

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(401);
    expect(releaseCalls()).toEqual([]);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "uncertain", http_status: 401, code: "default" })]);
  });

  it("reconciliation out of time → `uncertain` annulment_time_budget_exhausted", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
    vi.mocked(reconcileCreditNote).mockRejectedValue(new ReconciliationBudgetExhaustedError("verificar"));

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(504);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "uncertain", http_status: 504, code: "annulment_time_budget_exhausted" }),
    ]);
  });

  it("409 from the claim → `blocked`, Siigo untouched", async () => {
    txDefault({ claimInvoiceId: "INV-A" });

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(409);
    expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 409, code: "annulment_invoice_mismatch", consultation_id: CONSULTATION_ID }),
    ]);
  });

  it("a request the route's schema refuses → `blocked` invalid_payload, without its consultation text", async () => {
    const res = await POST(postCreditNote({ ...annulRequest, consultationId: "María García 1234567890", payload: {} }));

    expect(res.status).toBe(400);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", code: "invalid_payload", consultation_id: null, related_id: null }),
    ]);
  });

  it("no CUFE, observations or reason reaches the event", async () => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-NC-1", status: "Rejected", observations: "Rechazo DIAN", invoice: { id: "INV-1" } });

    await POST(postCreditNote(annulRequest));

    expect(JSON.stringify(await auditedEvents())).not.toMatch(/CUFE-NC-1|Rechazo DIAN|billing_error/);
  });

  it("no session → 401 and nothing is recorded", async () => {
    const res = await POST(new NextRequest("http://localhost/api/credit-notes", { method: "POST", body: JSON.stringify(annulRequest) }));

    expect(res.status).toBe(401);
    expect(await auditedEvents()).toEqual([]);
  });

  it("the response is returned while the writer is still pending", async () => {
    audit.mode = "hangs";
    vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted", observations: undefined, invoice: { id: "INV-1" } });

    const res = await POST(postCreditNote(annulRequest));

    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("NC-1");
    await vi.waitFor(() => expect(audit.events).toHaveLength(1));
    audit.release();
    await auditedEvents();
  });
});

/**
 * Task 8.10 — the actor of an annulment is the SESSION's staff member: the
 * claim's `attempt_by`, the credit note's `emitted_by` and the original's
 * `annulled_by`. The body cannot name one: the schema is `.strict()`, so a
 * request carrying it is refused before anything is read or claimed.
 */
describe("POST /api/credit-notes — task 8.10: the session's staff member on the claim and the rows", () => {
  const accepted = { id: "NC-ACT", cufe: "CUFE-NC-ACT", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
  const FORGED = "11111111-2222-4333-8444-555555555555";
  const txParams = (match: string) => txQueryMock.mock.calls.filter(([sql]) => String(sql).includes(match)).map(([, params]) => params as unknown[]);

  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReset();
    txQueryMock.mockReset();
    txDefault();
    // `staffUserStore` passes a config object (`query_timeout`); everything else is the claim fallback.
    queryMock.mockImplementation(async (sql: unknown) =>
      typeof sql === "object" && sql !== null && String((sql as { text: string }).text).includes("FROM staff_users")
        ? staffRowResult({ role: "admin" })
        : { rowCount: 1, rows: [] });
    catalogQueryMock.mockReset();
    catalogConfigured();
    vi.mocked(fetchInvoiceSource).mockReset();
    vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(submitMirroredCreditNote).mockResolvedValue(accepted);
  });

  async function asPerson(body: unknown) {
    const cookie = `${SESSION_COOKIE_NAME}=${await staffSessionToken({ role: "admin" })}`;
    return POST(requestWithCookie("http://localhost/api/credit-notes", cookie, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Idempotency-Key": "IDEM-NC-ACT" }, body: JSON.stringify(body),
    }));
  }

  it("a person session → `attempt_by`, the credit note's `emitted_by` and the original's `annulled_by` = the session's id", async () => {
    const res = await asPerson(annulRequest);

    expect(res.status).toBe(200);
    expect(txParams("attempt_by = $3")).toEqual([[CONSULTATION_ID, "INV-1", STAFF_ID]]);
    expect(txParams("INSERT INTO invoices").map((p) => p[13])).toEqual([STAFF_ID]);
    expect(txParams("UPDATE invoices SET status = 'Annulled'").map((p) => p[2])).toEqual([STAFF_ID]);
    expect(invoicesTable.get("INV-1")?.status).toBe("Annulled");
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "ok", actor_user_id: STAFF_ID })]);
  });

  it("the credit note reconciled after an ambiguous POST carries the session's id too", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
    vi.mocked(reconcileCreditNote).mockResolvedValue(accepted);

    const res = await asPerson(annulRequest);

    expect(res.status).toBe(200);
    expect(txParams("INSERT INTO invoices").map((p) => p[13])).toEqual([STAFF_ID]);
    expect(txParams("UPDATE invoices SET status = 'Annulled'").map((p) => p[2])).toEqual([STAFF_ID]);
  });

  it("a body naming an actor (`emittedBy`/`actorUserId`) → 400, nothing claimed, nothing sent", async () => {
    for (const forged of [{ emittedBy: FORGED }, { actorUserId: FORGED }]) {
      const res = await asPerson({ ...annulRequest, ...forged });
      expect(res.status).toBe(400);
    }
    expect(txQueryMock).not.toHaveBeenCalled();
    expect(submitMirroredCreditNote).not.toHaveBeenCalled();
  });
});

/**
 * M.2b (§16.3-A, E8) — an admin «Desbloquear» while this annulment was talking
 * to Siigo; the consultation was re-billed and another annulment holds it.
 * Every later claim write of this request is fenced on its own attempt
 * (`attempt_started_at` µs): the other claim is never closed or reverted, and
 * a miss after a credit note came back is recorded as `claim.fence_miss`.
 */
describe("POST /api/credit-notes — M.2b: post-Siigo claim writes fenced on the attempt", () => {
  const accepted = { id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
  const fenceMisses = async () => (await auditedEvents()).filter((e) => e.event === "claim.fence_miss");
  /** The claim is no longer this attempt's: every fenced write (tx and pool) matches no row. */
  const takenOver = () => {
    const base = txQueryMock.getMockImplementation()!;
    txQueryMock.mockImplementation(async (sql: string, params: unknown[] = []) =>
      String(sql).includes("status = 'annulled'") || String(sql).includes("last_error = $2") ? { rowCount: 0, rows: [] } : base(sql, params),
    );
    queryMock.mockResolvedValue({ rowCount: 0, rows: [] });
  };
  let errorSpy: ReturnType<typeof vi.spyOn>;
  afterEach(() => errorSpy.mockRestore());

  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReset();
    txQueryMock.mockReset();
    txDefault();
    queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
    catalogQueryMock.mockReset();
    catalogConfigured();
    vi.mocked(fetchInvoiceSource).mockReset();
    vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
    vi.mocked(reconcileCreditNote).mockReset();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("the close carries the attempt's µs, as acquired; no fence miss on its own claim", async () => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue(accepted);
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(200);
    const [closeSql, closeParams] = txQueryMock.mock.calls.find(([sql]) => String(sql).includes("status = 'annulled'"))!;
    expect(closeSql).toMatch(/attempt_started_at\) \* 1000000\)::bigint = \$3::bigint/);
    expect(closeParams).toEqual([CONSULTATION_ID, "NC-1", ATTEMPT_US]);
    expect((await res.json()).history).not.toHaveProperty("fenceMiss");
    expect(await fenceMisses()).toEqual([]);
  });

  it.each([
    ["Accepted", accepted],
    ["Rejected", { ...accepted, cufe: "", status: "Rejected" as const }],
  ])("%s after the takeover → 200 with the document, row written, fence miss recorded", async (_s, response) => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue(response);
    takenOver();
    const res = await POST(postCreditNote(annulRequest));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.id).toBe("NC-1");
    expect(json.history).not.toHaveProperty("fenceMiss");
    expect(invoicesTable.has("NC-1")).toBe(true);
    expect(await fenceMisses()).toEqual([
      expect.objectContaining({
        event: "claim.fence_miss", outcome: "uncertain", actor_role: "admin", code: "annulment",
        consultation_id: CONSULTATION_ID, document_id: "NC-1", actor_user_id: FIXTURE_STAFF_IDS.admin,
      }),
    ]);
  });

  it("a proven 4xx after the takeover → the other claim is not reverted (fenced release misses), logged only", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("invalid_reference", "invoice no encontrado", 400));
    takenOver();
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(400);
    const [, releaseParams] = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"))!;
    expect(releaseParams).toEqual([CONSULTATION_ID, ATTEMPT_US]);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("ya no es de este intento"));
    expect(await fenceMisses()).toEqual([]);
  });

  it("a reconciliation that proves absence after the takeover → fenced release misses, logged only", async () => {
    vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
    vi.mocked(reconcileCreditNote).mockResolvedValue(null);
    takenOver();
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("ya no es de este intento"));
    expect(await fenceMisses()).toEqual([]);
  });
});

/**
 * P4/A2 T4 (`docs/PLAN_A2_FACTURA_CREDITO.md` §5) — the full annulment of an
 * invoice issued on credit is refused before any POST: by Siigo's own
 * `payments` (signal 1, before the claim) or by `invoices.payment_mode`
 * (signal 2, inside the claim's transaction). Fail-closed: no row or `NULL`
 * is refused too. The claim stays `emitted`.
 */
describe("P4/A2 T4 — credit-mode block", () => {
  const accepted = { id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
  const movedToAnnulling = () => txQueryMock.mock.calls.some(([sql]) => String(sql).includes("SET status = 'annulling'"));
  const catalogWith = (paymentTypes: unknown, creditPaymentTypeId: number | null = null) => {
    catalogQueryMock.mockImplementation(async (sql: string) =>
      String(sql).includes("FROM siigo_catalog")
        ? { rowCount: paymentTypes ? 1 : 0, rows: paymentTypes ? [{ payment_types: paymentTypes }] : [] }
        : { rowCount: 1, rows: [{ credit_note_document_type_id: NC_DOCUMENT_TYPE_ID, credit_payment_type_id: creditPaymentTypeId }] },
    );
  };

  beforeEach(() => {
    vi.clearAllMocks();
    queryMock.mockReset();
    txQueryMock.mockReset();
    txDefault();
    queryMock.mockResolvedValue({ rowCount: 1, rows: [] });
    catalogQueryMock.mockReset();
    catalogConfigured();
    vi.mocked(fetchInvoiceSource).mockReset();
    vi.mocked(fetchInvoiceSource).mockResolvedValue(sourceInvoice());
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(submitMirroredCreditNote).mockResolvedValue(accepted);
  });

  it.each([
    ["credito", { payment_mode: "credito" }, "credit_mode_invoice"],
    ["NULL", { payment_mode: null }, "credit_mode_unknown"],
  ])("row %s → 409, zero POSTs, claim not moved, audited `blocked`", async (_label, overrides, code) => {
    invoicesTable.set("INV-1", originalRow(overrides));
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error.code).toBe(code);
    expect(json.error.message).toMatch(/Anúlela en Siigo Nube con el área que corresponde/);
    expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    expect(movedToAnnulling()).toBe(false);
    expect(txQueryMock.mock.calls.some(([sql]) => String(sql) === "ROLLBACK")).toBe(true);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ event: "annulment.emit", outcome: "blocked", code, http_status: 409 })]);
  });

  it("no invoices row (orphan) → 409 credit_mode_unknown, zero POSTs", async () => {
    invoicesTable.delete("INV-1");
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("credit_mode_unknown");
    expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    expect(movedToAnnulling()).toBe(false);
  });

  it("Siigo signal: the invoice's payment form has a due date → 409 credit_mode_invoice although the row says contado; no claim taken", async () => {
    catalogWith([{ id: 5636, name: "Crédito", type: "Cartera", active: true, due_date: true }]);
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("credit_mode_invoice");
    expect(submitMirroredCreditNote).not.toHaveBeenCalled();
    expect(txQueryMock).not.toHaveBeenCalled();
  });

  it("Siigo signal: the configured credit form → 409 even with the catalog not synced", async () => {
    catalogWith(null, 5636);
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("credit_mode_invoice");
    expect(txQueryMock).not.toHaveBeenCalled();
  });

  it("contado row + contado form in the catalog → the credit note goes out as today", async () => {
    catalogWith([{ id: 5636, name: "Efectivo", type: "Efectivo", active: true, due_date: false }]);
    const res = await POST(postCreditNote(annulRequest));
    expect(res.status).toBe(200);
    expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
    expect(vi.mocked(submitMirroredCreditNote).mock.calls[0][0]).toEqual(validCreditNote);
    expect(movedToAnnulling()).toBe(true);
  });

  it("siigo_catalog unreadable → logged, signal 2 decides: a contado row is annulled as today", async () => {
    catalogQueryMock.mockImplementation(async (sql: string) => {
      if (String(sql).includes("FROM siigo_catalog")) throw new Error('relation "siigo_catalog" does not exist');
      return { rowCount: 1, rows: [{ credit_note_document_type_id: NC_DOCUMENT_TYPE_ID }] };
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(postCreditNote(annulRequest));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("siigo_catalog"), expect.anything());
    log.mockRestore();
    expect(res.status).toBe(200);
    expect(submitMirroredCreditNote).toHaveBeenCalledTimes(1);
  });

  it("a stored credit form that is not a valid id → 503 credit_note_settings_unavailable, nothing read from Siigo", async () => {
    catalogQueryMock.mockResolvedValue({ rowCount: 1, rows: [{ credit_note_document_type_id: NC_DOCUMENT_TYPE_ID, credit_payment_type_id: -1 }] });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(postCreditNote(annulRequest));
    log.mockRestore();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("credit_note_settings_unavailable");
    expect(fetchInvoiceSource).not.toHaveBeenCalled();
  });

  it("the settings read fails → 503 credit_note_settings_unavailable, nothing read from Siigo", async () => {
    catalogQueryMock.mockRejectedValue(new Error("relation does not exist"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(postCreditNote(annulRequest));
    log.mockRestore();
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("credit_note_settings_unavailable");
    expect(fetchInvoiceSource).not.toHaveBeenCalled();
  });
});
