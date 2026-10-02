import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { siigoCreditNoteSchema, toCreditNotePayload } from "@/mappers/creditNote";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

const validCreditNote = toCreditNotePayload(
  mockSiigoInvoicePayloads[0],
  { id: "INV-1" },
  "billing_error",
  { documentTypeId: 162 },
);
siigoCreditNoteSchema.parse(validCreditNote); // sanity: fixture itself must be contract-valid

const CONSULTATION_ID = "provet-consult-4242";

const mockAccessToken = "tok-live-123";
const mockPartnerId = "PARTNER-LIVE";

const { queryMock, txQueryMock } = vi.hoisted(() => ({ queryMock: vi.fn(), txQueryMock: vi.fn() }));
// C-19 — acquireAnnulmentClaim now runs in a transaction on a dedicated
// client (shared row lock with the partial credit-note flow). Its statements
// go through `txQueryMock`; everything else still goes through `queryMock`.
vi.mock("@/services/db", () => ({
  getPool: () => ({ query: queryMock, connect: async () => ({ query: txQueryMock, release: vi.fn() }) }),
}));

/** Default transaction behavior: lock finds the emitted row, no partial NC, UPDATE succeeds. */
function txDefault(opts: { updated?: boolean; activeCreditNotes?: string[] } = {}) {
  txQueryMock.mockImplementation(async (sql: string) => {
    const q = sql.trim();
    if (q.startsWith("SELECT status, invoice_id FROM invoice_claims")) return { rowCount: 1, rows: [{ status: "emitted", invoice_id: "INV-1" }] };
    if (q.includes("FROM credit_note_claims")) {
      const ids = opts.activeCreditNotes ?? [];
      return { rowCount: ids.length, rows: ids.map((id) => ({ provet_credit_note_id: id, status: "resolved" })) };
    }
    if (q.startsWith("UPDATE invoice_claims")) return { rowCount: opts.updated === false ? 0 : 1, rows: [] };
    return { rowCount: 0, rows: [] };
  });
}

vi.mock("@/services/siigoAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoAuth")>("@/services/siigoAuth");
  return { ...actual, getSiigoAccessToken: vi.fn() };
});

vi.mock("@/services/siigoApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoApi")>("@/services/siigoApi");
  return { ...actual, submitCreditNote: vi.fn() };
});

vi.mock("@/services/creditNoteReconciliation", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteReconciliation")>("@/services/creditNoteReconciliation");
  return { ...actual, reconcileCreditNote: vi.fn() };
});

import { POST } from "./route";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError, submitCreditNote } from "@/services/siigoApi";
import { reconcileCreditNote } from "@/services/creditNoteReconciliation";
import { AmbiguousReconciliationError, ReconciliationTruncatedError } from "@/services/invoiceReconciliation";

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
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
  });

  it("acquires the annulment claim BEFORE calling Siigo", async () => {
    vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-1", cufe: "CUFE-1", status: "Accepted", observations: undefined, invoice: { id: "INV-1" } });

    const req = postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote });
    await POST(req);

    const updateCall = txQueryMock.mock.calls.find(([sql]) => String(sql).includes("UPDATE invoice_claims"));
    expect(updateCall?.[0]).toContain("status = 'annulling'");
    expect(submitCreditNote).toHaveBeenCalled();
    expect(txQueryMock.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(submitCreditNote).mock.invocationCallOrder[0]);
  });

  it("returns the Siigo response and marks the claim annulled on success", async () => {
    const siigoResponse = { id: "NC-1", cufe: "CUFE-NC-1", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
    vi.mocked(submitCreditNote).mockResolvedValue(siigoResponse);

    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual(siigoResponse);
    expect(submitCreditNote).toHaveBeenCalledWith(validCreditNote, mockAccessToken, mockPartnerId, "IDEM-NC-123");
    const [, markParams] = queryMock.mock.calls[0];
    expect(queryMock.mock.calls[0][0]).toContain("status = 'annulled'");
    expect(markParams).toEqual([CONSULTATION_ID, "NC-1"]);
  });

  it("returns 409 annulment_not_allowed when the claim cannot move to annulling (already annulling/annulled/pending/unknown)", async () => {
    txDefault({ updated: false }); // acquireAnnulmentClaim: no row updated
    queryMock.mockResolvedValueOnce({ rowCount: 1, rows: [{ consultation_id: CONSULTATION_ID, status: "annulling", invoice_id: "INV-1", claimed_at: new Date(), last_error: null }] });

    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.code).toBe("annulment_not_allowed");
    expect(submitCreditNote).not.toHaveBeenCalled();
  });

  it("C-19: returns 409 with the partial-credit-note reason when the invoice already has one — Siigo is never called", async () => {
    txDefault({ activeCreditNotes: ["60"] });

    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error.code).toBe("annulment_blocked_by_credit_note");
    expect(json.error.message).toMatch(/#60/);
    expect(json.error.message).toMatch(/acreditaría más de lo facturado/);
    expect(submitCreditNote).not.toHaveBeenCalled();
  });

  it("returns 400 when consultationId is missing, so a credit note can never orphan a blocked consultation", async () => {
    const res = await POST(postCreditNote(validCreditNote));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("invalid_payload");
    expect(submitCreditNote).not.toHaveBeenCalled();
  });

  it("returns 400 for a Zod-invalid payload (negative amounts, the old C-8 defect)", async () => {
    const bad = { ...validCreditNote, payments: [{ ...validCreditNote.payments[0], value: -1 }] };
    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: bad }));
    const json = await res.json();

    expect(res.status).toBe(400);
    expect(json.error.code).toBe("invalid_payload");
    expect(submitCreditNote).not.toHaveBeenCalled();
  });

  it("returns 502 with a Spanish message when SiigoAuthError is thrown", async () => {
    vi.mocked(getSiigoAccessToken).mockRejectedValue(new SiigoAuthError("missing_credentials", "SIIGO_USERNAME no configurada."));

    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
    const json = await res.json();

    expect(res.status).toBe(502);
    expect(json.error.code).toBe("missing_credentials");
    expect(json.error.message).not.toContain("SIIGO_USERNAME");
  });

  describe("provable 4xx failure (nothing created)", () => {
    it("releases the annulment claim back to `emitted` and returns Siigo's error", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("invalid_reference", "invoice no encontrado", 400));

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_reference");
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      expect(releaseCall).toBeDefined();
      expect(releaseCall?.[1]).toEqual([CONSULTATION_ID]);
      expect(reconcileCreditNote).not.toHaveBeenCalled();
    });

    it("routes duplicated_document into reconciliation (not into 'provably nothing') and reports the existing credit note", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("duplicated_document", "Ya existe.", 400));
      const existing = { id: "NC-DUP", cufe: "CUFE-DUP", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
      vi.mocked(reconcileCreditNote).mockResolvedValue(existing);

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toEqual(existing);
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      expect(releaseCall).toBeUndefined();
    });
  });

  describe("ambiguous failure (timeout / 5xx) — reconciliation by invoice GUID", () => {
    it("reports success when reconciliation finds the credit note Siigo actually created", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      const reconciled = { id: "NC-RECONCILED", cufe: "CUFE-R", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } };
      vi.mocked(reconcileCreditNote).mockResolvedValue(reconciled);

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toEqual(reconciled);
      expect(reconcileCreditNote).toHaveBeenCalledWith(validCreditNote.invoice, mockAccessToken, mockPartnerId);
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("status = 'annulled'"));
      expect(annulCall?.[1]).toEqual([CONSULTATION_ID, "NC-RECONCILED"]);
    });

    it("releases the claim and surfaces the original error when reconciliation confirms genuine absence", async () => {
      const original = new SiigoApiError("service_unavailable", "Network failure.");
      vi.mocked(submitCreditNote).mockRejectedValue(original);
      vi.mocked(reconcileCreditNote).mockResolvedValue(null);

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("service_unavailable");
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      expect(releaseCall?.[1]).toEqual([CONSULTATION_ID]);
    });

    it("leaves the claim `annulling` (does not release, does not mark annulled) when reconciliation ITSELF fails", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "No se pudo verificar."));

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));

      expect(res.status).toBe(502);
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'annulled'"));
      expect(releaseCall).toBeUndefined();
      expect(annulCall).toBeUndefined();
    });

    it("a reconciliation TIMEOUT leaves the claim `annulling` — not released, not annulled", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió."));

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));

      expect(res.status).toBe(502);
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      const annulCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'annulled'"));
      expect(releaseCall).toBeUndefined();
      expect(annulCall).toBeUndefined();
    });

    it("returns 409 ambiguous_reconciliation without releasing the claim when more than one credit note matches", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new AmbiguousReconciliationError(2));

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("ambiguous_reconciliation");
      const releaseCall = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"));
      expect(releaseCall).toBeUndefined();
    });

    it("returns 409 reconciliation_truncated without releasing the claim", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
      vi.mocked(reconcileCreditNote).mockRejectedValue(new ReconciliationTruncatedError(5));

      const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("reconciliation_truncated");
    });
  });

  it("still reports success when the credit note is stamped but marking the claim annulled fails — the document exists", async () => {
    vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-10", cufe: "CUDE-10", status: "Accepted" as const, observations: undefined, invoice: { id: "INV-1" } });
    queryMock.mockRejectedValueOnce(new Error("connection terminated")); // markClaimAnnulled fails

    const res = await POST(postCreditNote({ consultationId: CONSULTATION_ID, payload: validCreditNote }));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.id).toBe("NC-10");
  });
});
