import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { creditNoteFromSiigoInvoice } from "@/mappers/creditNoteFromSiigo";

/**
 * Task 12.4 — the stamped invoice as `GET /v1/invoices/{id}` documents it
 * (`API_SIIGO_REFERENCIA_COMPLETA.md` §3.1): the route builds the credit note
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
  };
}

const NC_DOCUMENT_TYPE_ID = 2379;
const validCreditNote = creditNoteFromSiigoInvoice(sourceInvoice(), {
  invoiceId: "INV-1",
  reason: "billing_error",
  documentTypeId: NC_DOCUMENT_TYPE_ID,
});

const CONSULTATION_ID = "provet-consult-4242";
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
    query: (sql: string, params?: unknown[]) => (String(sql).includes("FROM catalog_mapping") ? catalogQueryMock(sql, params) : queryMock(sql, params)),
    connect: async () => ({ query: txQueryMock, release: vi.fn() }),
  }),
}));

const catalogConfigured = () =>
  catalogQueryMock.mockResolvedValue({ rowCount: 1, rows: [{ credit_note_document_type_id: NC_DOCUMENT_TYPE_ID }] });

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
    if (q.startsWith("SELECT status, invoice_id FROM invoice_claims")) return { rowCount: 1, rows: [{ status, invoice_id: claimInvoiceId }] };
    if (q.includes("FROM credit_note_claims")) {
      const ids = opts.activeCreditNotes ?? [];
      return { rowCount: ids.length, rows: ids.map((id) => ({ provet_credit_note_id: id, status: "resolved" })) };
    }
    if (q.startsWith("UPDATE invoice_claims")) {
      const bound = !/AND invoice_id = \$2/.test(q) || params[1] === claimInvoiceId;
      return { rowCount: status === "emitted" && bound ? 1 : 0, rows: [] };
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

import { POST } from "./route";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError, submitMirroredCreditNote } from "@/services/siigoApi";
import { reconcileCreditNote, ReconciliationBudgetExhaustedError } from "@/services/creditNoteReconciliation";
import {
  AmbiguousReconciliationError,
  fetchInvoiceSource,
  ReconciliationBudgetExhaustedError as InvoiceReadBudgetExhaustedError,
  ReconciliationTruncatedError,
} from "@/services/invoiceReconciliation";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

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
    expect(json).toEqual(siigoResponse);
    expect(submitMirroredCreditNote).toHaveBeenCalledWith(validCreditNote, mockAccessToken, mockPartnerId, "IDEM-NC-123", 120_000);
    const [, markParams] = queryMock.mock.calls[0];
    expect(queryMock.mock.calls[0][0]).toContain("status = 'annulled'");
    expect(markParams).toEqual([CONSULTATION_ID, "NC-1"]);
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
    expect(params).toEqual([CONSULTATION_ID, validCreditNote.invoice]);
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
      expect(releaseCall?.[1]).toEqual([CONSULTATION_ID]);
      expect(reconcileCreditNote).not.toHaveBeenCalled();
    });

    it("routes duplicated_document into reconciliation (not into 'provably nothing') and reports the existing credit note", async () => {
      vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("duplicated_document", "Ya existe.", 400));
      const existing = { id: "NC-DUP", cufe: "CUFE-DUP", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
      vi.mocked(reconcileCreditNote).mockResolvedValue(existing);

      const res = await POST(postCreditNote(annulRequest));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toEqual(existing);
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
      expect(json).toEqual(reconciled);
      expect(reconcileCreditNote).toHaveBeenCalledWith(validCreditNote.invoice, mockAccessToken, mockPartnerId, expect.objectContaining({ remainingMs: expect.any(Function) }));
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("status = 'annulled'"));
      expect(annulCall?.[1]).toEqual([CONSULTATION_ID, "NC-RECONCILED"]);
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
      expect(releaseCall?.[1]).toEqual([CONSULTATION_ID]);
    });

    it("leaves the claim `annulling` (does not release, does not mark annulled) when reconciliation ITSELF fails", async () => {
      vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "No se pudo verificar."));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(502);
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'annulled'"));
      expect(releaseCall).toBeUndefined();
      expect(annulCall).toBeUndefined();
    });

    it("a reconciliation TIMEOUT leaves the claim `annulling` — not released, not annulled", async () => {
      vi.mocked(submitMirroredCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió."));

      const res = await POST(postCreditNote(annulRequest));

      expect(res.status).toBe(502);
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'annulled'"));
      expect(releaseCall).toBeUndefined();
      expect(annulCall).toBeUndefined();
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

  it("still reports success when the credit note is stamped but marking the claim annulled fails — the document exists", async () => {
    vi.mocked(submitMirroredCreditNote).mockResolvedValue({ id: "NC-10", cufe: "CUDE-10", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });
    queryMock.mockRejectedValueOnce(new Error("connection terminated")); // markClaimAnnulled fails

    const res = await POST(postCreditNote(annulRequest));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.id).toBe("NC-10");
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
  const annulled = () => queryMock.mock.calls.some(([sql]) => String(sql).includes("SET status = 'annulled'"));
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
