import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "@/schemas/provetApi";
import { analyzeProvetCreditNote, toPartialCreditNotePayload } from "@/mappers/partialCreditNote";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});
vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchCreditNotes: vi.fn(), fetchInvoicesForConsultation: vi.fn(), fetchInvoiceRowsForInvoices: vi.fn() };
});
vi.mock("@/services/provetInvoiceDetail", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetInvoiceDetail")>("@/services/provetInvoiceDetail");
  return { ...actual, fetchInvoicesByIdOneByOne: vi.fn() };
});
vi.mock("@/services/siigoAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoAuth")>("@/services/siigoAuth");
  return { ...actual, getSiigoAccessToken: vi.fn() };
});
vi.mock("@/services/siigoApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoApi")>("@/services/siigoApi");
  return { ...actual, submitCreditNote: vi.fn() };
});
vi.mock("@/services/creditNoteClaims", async () => {
  const actual = await vi.importActual<typeof import("@/services/creditNoteClaims")>("@/services/creditNoteClaims");
  return {
    ...actual,
    acquireCreditNoteClaim: vi.fn(),
    closeCreditNoteClaim: vi.fn(),
    markCreditNoteUnknown: vi.fn(),
    releaseCreditNoteClaim: vi.fn(),
  };
});
/**
 * Task 4.4 — in-memory `invoices` table (UNIQUE invoice_id) for the history
 * transaction (`recordPartialCreditNote`). The claim transition itself is the
 * mocked `closeCreditNoteClaim`. ROLLBACK restores the BEGIN snapshot;
 * `failOn` makes a matching statement throw.
 */
const { invoicesTable, dbState, dbQuery } = vi.hoisted(() => {
  const invoicesTable = new Map<string, Record<string, unknown>>();
  // Task 10.23 — `catalog_mapping.items` as the item guard reads it (`null` = no row).
  // Task 8.10 — `staff`: the `staff_users` row behind a person session (`null` = none).
  const dbState = { failOn: [] as string[], snapshot: null as Map<string, Record<string, unknown>> | null, mappingItems: null as unknown, staff: null as null | Record<string, unknown> };
  const dbQuery = vi.fn(async (sql: string | { text: string }, params: unknown[] = []) => {
    // `staffUserStore` passes a config object (`query_timeout`).
    if (typeof sql !== "string") {
      if (sql.text.includes("FROM staff_users")) return dbState.staff ? { rowCount: 1, rows: [dbState.staff] } : { rowCount: 0, rows: [] };
      throw new Error(`Unexpected SQL in test: ${sql.text}`);
    }
    const q = sql.trim();
    if (dbState.failOn.some((f) => q.includes(f))) throw new Error(`simulated DB failure on: ${q.slice(0, 40)}`);
    if (q === "BEGIN") dbState.snapshot = new Map(invoicesTable);
    if (q === "COMMIT") dbState.snapshot = null;
    if (q === "ROLLBACK" && dbState.snapshot) {
      invoicesTable.clear();
      for (const [k, v] of dbState.snapshot) invoicesTable.set(k, v);
      dbState.snapshot = null;
    }
    if (q.includes("FROM catalog_mapping")) {
      return dbState.mappingItems === null ? { rowCount: 0, rows: [] } : { rowCount: 1, rows: [{ items: dbState.mappingItems }] };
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
    return { rowCount: 0, rows: [] };
  });
  return { invoicesTable, dbState, dbQuery };
});
vi.mock("@/services/db", () => ({
  getPool: () => ({ query: dbQuery, connect: async () => ({ query: dbQuery, release: () => {} }) }),
}));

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
    audit.events.push({ event, inTransaction: dbState.snapshot !== null });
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

import { POST } from "./route";
import { CreditModeInvoiceError } from "@/services/creditModeBlock";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotes, fetchInvoicesForConsultation, fetchInvoiceRowsForInvoices, ProvetApiError } from "@/services/provetApi";
import { fetchInvoicesByIdOneByOne } from "@/services/provetInvoiceDetail";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { SiigoApiError, SiigoResponseUnreadableError, submitCreditNote } from "@/services/siigoApi";
import {
  acquireCreditNoteClaim,
  closeCreditNoteClaim,
  markCreditNoteUnknown,
  releaseCreditNoteClaim,
  CreditNotePreconditionError,
  CreditNoteClaimConflictError,
  CreditNoteExceedsInvoiceError,
} from "@/services/creditNoteClaims";
import { TEST_JWT_SECRET, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";
import { STAFF_ID, staffRow, staffSessionToken } from "@/test/staffSession";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

const B = "https://provet.example/api/0.1";
/** V8.4 — the original's invoice number: the key of its `invoice_claims` row (D-1) and of the NC claim. */
const KEY = "11200000050";
const ORIGINAL = provetInvoiceRawSchema.parse({ id: 50, url: `${B}/invoice/50/`, status: 3, consultation: `${B}/consultation/7/`, invoice_number: KEY, total_with_vat: 300, credit_note: false, countersale: false });
const NC = (total: number) => provetInvoiceRawSchema.parse({ id: 60, url: `${B}/invoice/60/`, status: 3, consultation: null, original_consultation: `${B}/consultation/7/`, total_with_vat: total, credit_note: true, credit_note_original_invoice: `${B}/invoice/50/`, countersale: false });
const r = (o: Record<string, unknown>) => provetInvoiceRowRawSchema.parse({ name: "Consulta", quantity: 1, ...o });
const ROWS = [
  r({ url: `${B}/invoicerow/501/`, invoice: `${B}/invoice/50/`, item: `${B}/item/11/`, sum_total: 100 }),
  r({ url: `${B}/invoicerow/502/`, invoice: `${B}/invoice/50/`, item: `${B}/item/12/`, quantity: 2, sum_total: 200 }),
];
const PARTIAL_ROWS = [...ROWS, r({ url: `${B}/invoicerow/601/`, invoice: `${B}/invoice/60/`, quantity: -1, sum_total: -100, credited_invoicerow: `${B}/invoicerow/501/` })];
const FULL_ROWS = [...PARTIAL_ROWS, r({ url: `${B}/invoicerow/602/`, invoice: `${B}/invoice/60/`, quantity: -2, sum_total: -200, credited_invoicerow: `${B}/invoicerow/502/` })];

const mapping = { items: [{ provetCode: "11", siigoProductId: "P-11" }], payments: [], version: 1, updatedAt: "x", documentTypeId: 1, creditNoteDocumentTypeId: 162, sellerId: 3 } as unknown as CatalogMapping;
const products = [{ id: "P-11", code: "CONS-01", name: "Consulta", taxes: [{ id: 7 }] }] as unknown as SiigoProduct[];
/** Task 10.23 — the same mapping as saved since 10.11: code and tax snapshot, plus the fallback entry. */
const SAVED_ITEMS = [
  { provetCode: "11", siigoProductId: "P-11", siigoProductCode: "CONS-01", siigoTaxIds: [7] },
  { provetCode: "__fallback__", siigoProductId: null },
];

function validPayload(reason = 1) {
  const a = analyzeProvetCreditNote({ creditNote: NC(-100), creditNoteRows: PARTIAL_ROWS, originalInvoice: ORIGINAL, originalRows: ROWS });
  if (a.kind !== "partial") throw new Error(a.kind);
  return toPartialCreditNotePayload(a, { siigoInvoiceId: "GUID-50", reason, documentTypeId: 162, paymentTypeId: 5, mapping, siigoProducts: products });
}

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

function post(body: unknown, key = "IDEMNC123") {
  return requestWithCookie("http://localhost/api/partial-credit-notes", cookie, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Idempotency-Key": key },
    body: JSON.stringify(body),
  });
}
const body = (payload: unknown = validPayload()) => ({ provetCreditNoteId: "60", payload });
/** M.2b — the attempt `acquireCreditNoteClaim` returns; every later claim write is fenced on it. */
const CN_ATTEMPT = { provetCreditNoteId: "60", idempotencyKey: "IDEMNC123", claimedUs: "1700000000000060" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getProvetAccessToken).mockResolvedValue("prov-tok");
  vi.mocked(fetchCreditNotes).mockResolvedValue([NC(-100)]);
  vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([ORIGINAL]);
  vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(PARTIAL_ROWS);
  vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: "siigo-tok", partnerId: "P" });
  vi.mocked(acquireCreditNoteClaim).mockResolvedValue(CN_ATTEMPT);
  vi.mocked(markCreditNoteUnknown).mockResolvedValue(true);
  vi.mocked(releaseCreditNoteClaim).mockResolvedValue(true);
  vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-S-1", cufe: "", status: "Draft", observations: undefined });
  vi.mocked(closeCreditNoteClaim).mockResolvedValue(true);
  invoicesTable.clear();
  // The original invoice's row, as the emission (task 4.3) stored it.
  invoicesTable.set("GUID-50", {
    invoice_id: "GUID-50", invoice_number: "FV-2-50", cufe: "CUFE-50", status: "Accepted", consultation_id: KEY,
    payment_method: "Tarjeta débito", observations: null, emitted_at: new Date("2026-10-01T15:00:00Z"), patient_name: "Toby",
    form_snapshot: null, created_at: new Date("2026-10-01T15:00:00Z"),
  });
  dbState.failOn = [];
  dbState.snapshot = null;
  dbState.mappingItems = SAVED_ITEMS;
  dbState.staff = null;
});

/**
 * Task 3.4 (§7.2-A7) — every suite below runs twice: with an audit writer that
 * THROWS and with one that never answers. Their assertions are unchanged, so
 * the status, the body and the claim state cannot depend on the audit.
 */
describe.each(["throws", "hangs"] as const)("audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  describe("POST /api/partial-credit-notes — happy path", () => {
    it("re-derives the credit note from Provet, claims it, emits it, and resolves the claim", async () => {
      const res = await POST(post(body()));
      expect(res.status).toBe(200);
      expect((await res.json()).id).toBe("NC-S-1");
      expect(acquireCreditNoteClaim).toHaveBeenCalledWith({
        provetCreditNoteId: "60", consultationId: KEY, siigoInvoiceId: "GUID-50", dianReason: 1,
        idempotencyKey: "IDEMNC123", amountCents: 10000, invoiceTotalCents: 30000, actorUserId: FIXTURE_STAFF_IDS.employee,
      });
      expect(vi.mocked(acquireCreditNoteClaim).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(submitCreditNote).mock.invocationCallOrder[0]);
      expect(closeCreditNoteClaim).toHaveBeenCalledWith(
        CN_ATTEMPT,
        { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: "Draft" },
        expect.objectContaining({ query: expect.any(Function) }),
      );
    });

    it("forces stamp.send = true and the Provet marker in observations, whatever the client sent", async () => {
      const p = { ...validPayload(), stamp: { send: false }, observations: "nota del staff" };
      await POST(post(body(p)));
      const sent = vi.mocked(submitCreditNote).mock.calls[0][0];
      expect(sent.stamp).toEqual({ send: true });
      expect(sent.observations).toBe("NC Provet #60 · nota del staff");
    });

    it("fetches rows for the credit note AND the consultation's ordinary invoice", async () => {
      await POST(post(body()));
      expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(expect.arrayContaining(["50", "60"]), "prov-tok", expect.objectContaining({ remainingMs: expect.any(Function) }));
    });

    /**
     * V8.4 — the original is the invoice the NC's `credit_note_original_invoice`
     * names (read by id), and the claim is keyed by ITS number (D-1), the key of
     * its `invoice_claims` row since V2.3 — never by a consultation id.
     */
    it("V8.4 — reads the original by the NC's link and claims by its invoice number, not by consultation", async () => {
      await POST(post(body()));
      expect(fetchInvoicesByIdOneByOne).toHaveBeenCalledWith(["50"], "prov-tok", expect.objectContaining({ remainingMs: expect.any(Function) }));
      expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
      expect(acquireCreditNoteClaim).toHaveBeenCalledWith(expect.objectContaining({ consultationId: KEY }));
    });

    it("V8.4 — a counter-sale NC (no original_consultation, H-14) emits: claim and history carry the sale's number", async () => {
      const SALE_KEY = "11200000051";
      const sale = provetInvoiceRawSchema.parse({ ...ORIGINAL, consultation: null, countersale: true, invoice_number: SALE_KEY });
      vi.mocked(fetchCreditNotes).mockResolvedValue([provetInvoiceRawSchema.parse({ ...NC(-100), original_consultation: null })]);
      vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale]);
      const res = await POST(post(body()));
      expect(res.status).toBe(200);
      expect(acquireCreditNoteClaim).toHaveBeenCalledWith(expect.objectContaining({ consultationId: SALE_KEY, amountCents: 10000, invoiceTotalCents: 30000 }));
      // The audit's consultation_id is this history entry's (`describePartialCreditNoteEmit`).
      expect((await res.json()).history.entry.consultationId).toBe(SALE_KEY);
    });

    it("V8.4 — a link with a non-numeric id → 409 credit_note_invalid (the NC's defect, not a Provet outage)", async () => {
      vi.mocked(fetchInvoicesByIdOneByOne).mockRejectedValue(new ProvetApiError("invalid_invoice_id", "El id de factura de Provet «X» no es numérico; no se consultó."));
      const res = await POST(post(body()));
      expect(res.status).toBe(409);
      expect((await res.json()).error).toMatchObject({ code: "credit_note_invalid", message: expect.stringMatching(/^NC Provet #60: .*Revísela en Provet\.$/) });
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("V8.4 — an NC whose original is another NC (Q7) or was not found → 409 credit_note_invalid, nothing claimed", async () => {
      for (const originals of [[provetInvoiceRawSchema.parse({ ...NC(-100), id: 50, url: `${B}/invoice/50/` })], []]) {
        vi.clearAllMocks();
        vi.mocked(getProvetAccessToken).mockResolvedValue("prov-tok");
        vi.mocked(fetchCreditNotes).mockResolvedValue([NC(-100)]);
        vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(PARTIAL_ROWS);
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue(originals);
        const res = await POST(post(body()));
        expect(res.status).toBe(409);
        expect((await res.json()).error.code).toBe("credit_note_invalid");
        expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
        expect(submitCreditNote).not.toHaveBeenCalled();
      }
    });
  });

  describe("POST /api/partial-credit-notes — refused before any claim or Siigo call", () => {
    const refusedCleanly = () => {
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).not.toHaveBeenCalled();
    };

    it("unknown Provet credit note → 404", async () => {
      vi.mocked(fetchCreditNotes).mockResolvedValue([]);
      const res = await POST(post(body()));
      expect(res.status).toBe(404);
      refusedCleanly();
    });

    it("a FULL reversal is never emitted here → 409 full_reversal_use_annulment", async () => {
      vi.mocked(fetchCreditNotes).mockResolvedValue([NC(-300)]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(FULL_ROWS);
      const res = await POST(post(body()));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("full_reversal_use_annulment");
      refusedCleanly();
    });

    it("an invalid credit note (guard) → 409 credit_note_invalid with the guard's message", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([...ROWS, r({ url: `${B}/invoicerow/601/`, invoice: `${B}/invoice/60/`, quantity: -1, sum_total: -100 })]);
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("credit_note_invalid");
      expect(json.error.message).toMatch(/credited_invoicerow/);
      refusedCleanly();
    });

    it("the client payload disagrees with what Provet says (amount) → 409 payload_mismatch — the client cannot pick the number", async () => {
      const p = validPayload();
      const tampered = { ...p, items: [{ ...p.items[0], taxed_price: 150 }], payments: [{ ...p.payments[0], value: 150 }] };
      const res = await POST(post(body(tampered)));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("payload_mismatch");
      refusedCleanly();
    });

    it("wrong number of lines → 409 payload_mismatch", async () => {
      const p = validPayload();
      const tampered = { ...p, items: [{ ...p.items[0], quantity: 0.5, taxed_price: 100 }, { ...p.items[0], quantity: 0.5, taxed_price: 100 }] };
      const res = await POST(post(body(tampered)));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("payload_mismatch");
      refusedCleanly();
    });

    it("an EXTRA line appended after the real ones → 409 payload_mismatch (not a crash)", async () => {
      const p = validPayload();
      const extra = { ...p.items[0], taxed_price: 1 };
      const tampered = { ...p, items: [...p.items, extra], payments: [{ ...p.payments[0], value: p.payments[0].value + 1 }] };
      const res = await POST(post(body(tampered)));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("payload_mismatch");
      refusedCleanly();
    });

    it("reason 2 on a partial → 400 reason_not_allowed", async () => {
      const res = await POST(post(body({ ...validPayload(), reason: 2 })));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("reason_not_allowed");
      refusedCleanly();
    });

    it("malformed idempotency key → 400 before anything else", async () => {
      const res = await POST(post(body(), "bad-key-with-dashes"));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_idempotency_key");
      expect(fetchCreditNotes).not.toHaveBeenCalled();
      refusedCleanly();
    });

    it("zod-invalid body → 400 invalid_payload", async () => {
      const res = await POST(post({ provetCreditNoteId: "60" }));
      expect(res.status).toBe(400);
      refusedCleanly();
    });
  });

  describe("POST /api/partial-credit-notes — task 10.23: items against the saved mapping", () => {
    const refusedBeforeAnything = () => {
      expect(fetchCreditNotes).not.toHaveBeenCalled();
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).not.toHaveBeenCalled();
    };
    const withItem = (patch: Record<string, unknown>) => {
      const p = validPayload();
      return { ...p, items: [{ ...p.items[0], ...patch }] };
    };

    it("a code outside the snapshot → 400 unmapped_item, no Provet, claim or Siigo", async () => {
      const res = await POST(post(body(withItem({ code: "OTRO-99" }))));
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.error.code).toBe("unmapped_item");
      expect(json.error.message).toMatch(/OTRO-99/);
      refusedBeforeAnything();
    });

    it("an unmapped Provet line (Provet code, no taxes — the browser's fallback) → 400 unmapped_item", async () => {
      const p = validPayload();
      const { taxes: _taxes, ...line } = p.items[0];
      const res = await POST(post(body({ ...p, items: [{ ...line, code: "11" }] })));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("unmapped_item");
      refusedBeforeAnything();
    });

    it("taxes other than the snapshot's → 400 item_taxes_mismatch", async () => {
      const res = await POST(post(body(withItem({ taxes: [{ id: 8 }] }))));
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.error.code).toBe("item_taxes_mismatch");
      expect(json.error.message).toMatch(/enviados \[8\], mapeo \[7\]/);
      refusedBeforeAnything();
    });

    it("no taxes on a line whose snapshot has them → 400 item_taxes_mismatch", async () => {
      const p = validPayload();
      const { taxes: _taxes, ...line } = p.items[0];
      const res = await POST(post(body({ ...p, items: [line] })));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("item_taxes_mismatch");
      refusedBeforeAnything();
    });

    it("a mapping saved before 10.11 (no snapshot) → 400 unmapped_item telling to Sincronizar and Guardar", async () => {
      dbState.mappingItems = [{ provetCode: "11", siigoProductId: "P-11" }];
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.error.code).toBe("unmapped_item");
      expect(json.error.message).toMatch(/Sincronizar.*Guardar/);
      refusedBeforeAnything();
    });

    it("unreadable stored items → 400 unmapped_item (blocks, never \"anything goes\")", async () => {
      dbState.mappingItems = "no es un arreglo";
      const res = await POST(post(body()));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("unmapped_item");
      refusedBeforeAnything();
    });

    it("no catalog_mapping row → 400 unmapped_item", async () => {
      dbState.mappingItems = null;
      const res = await POST(post(body()));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("unmapped_item");
      refusedBeforeAnything();
    });

    it("catalog_mapping cannot be read → 503 database_unavailable, nothing claimed or sent", async () => {
      dbState.failOn = ["FROM catalog_mapping"];
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(503);
      expect(json.error.code).toBe("database_unavailable");
      refusedBeforeAnything();
    });

    it("valid items → emitted as before, mapping read once", async () => {
      const res = await POST(post(body()));
      expect(res.status).toBe(200);
      expect(submitCreditNote).toHaveBeenCalledTimes(1);
      expect(dbQuery.mock.calls.filter(([sql]) => String(sql).includes("FROM catalog_mapping"))).toHaveLength(1);
    });
  });

  describe("POST /api/partial-credit-notes — claim outcomes", () => {
    it("precondition (no invoice yet) → 409 credit_note_precondition with 'Emita primero la factura'", async () => {
      vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditNotePreconditionError("no_invoice", "7"));
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("credit_note_precondition");
      expect(json.error.message).toMatch(/Emita primero la factura/);
      expect(submitCreditNote).not.toHaveBeenCalled();
    });

    it("already claimed → 409 credit_note_already_claimed", async () => {
      vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditNoteClaimConflictError(null, "60"));
      const res = await POST(post(body()));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_already_claimed");
      expect(submitCreditNote).not.toHaveBeenCalled();
    });

    it("cumulative cap → 409 credit_note_exceeds_invoice", async () => {
      vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditNoteExceedsInvoiceError(25000, 10000, 30000));
      const res = await POST(post(body()));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_exceeds_invoice");
      expect(submitCreditNote).not.toHaveBeenCalled();
    });

    // P4/A2 T4 (plan §5) — the block runs inside `acquireCreditNoteClaim` (signal 2; pinned on
    // Postgres by `creditModeBlock.pg.test.ts`). The route answers it typed, before any POST.
    it.each([
      ["credit", "credit_mode_invoice"],
      ["unknown", "credit_mode_unknown"],
    ] as const)("credit-mode block (%s) → 409 %s, zero POSTs, audited `blocked`", async (reason, code) => {
      vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditModeInvoiceError(reason));
      const res = await POST(post(body()));
      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.error.code).toBe(code);
      expect(json.error.message).toMatch(/Anúlela en Siigo Nube con el área que corresponde/);
      expect(submitCreditNote).not.toHaveBeenCalled();
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/partial-credit-notes — Siigo outcomes", () => {
    it("a 4xx that proves nothing was created releases the claim", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("invalid_amount", "monto inválido", 400));
      const res = await POST(post(body()));
      expect(res.status).toBe(400);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });

    it.each([
      ["duplicated_document 400", new SiigoApiError("duplicated_document", "dup", 400)],
      ["500", new SiigoApiError("server_error", "boom", 500)],
      ["network", new Error("socket hang up")],
    ])("an ambiguous failure (%s) leaves the claim UNKNOWN, never released — a timeout is not proof of failure", async (_l, err) => {
      vi.mocked(submitCreditNote).mockRejectedValue(err);
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(502);
      expect(json.error.code).toBe("credit_note_unknown");
      expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.any(String));
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("F-03 — a 2xx with an unreadable body: claim UNKNOWN, never released, and the answer says it EXISTS (not «no se pudo confirmar»)", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(new SiigoResponseUnreadableError("response_unreadable", "/v1/credit-notes", "NC-CREATED"));
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(502);
      expect(json.error.code).toBe("credit_note_created_unreadable");
      expect(json.error.message).toMatch(/SÍ existe/);
      expect(json.error.message).not.toMatch(/No se pudo confirmar si Siigo creó/);
      expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.stringMatching(/SÍ existe/));
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).toHaveBeenCalledTimes(1);
    });

    it("stamped but the claim could not be resolved → still 200: the document exists", async () => {
      vi.mocked(closeCreditNoteClaim).mockRejectedValue(new Error("db down"));
      const res = await POST(post(body()));
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.id).toBe("NC-S-1");
      expect(json.history.persisted).toBe(false);
      expect(invoicesTable.has("NC-S-1")).toBe(false);
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });

    it("Siigo auth failure happens BEFORE the claim — nothing is left behind", async () => {
      const { SiigoAuthError } = await import("@/services/siigoAuth");
      vi.mocked(getSiigoAccessToken).mockRejectedValue(new SiigoAuthError("auth_failed", "x"));
      const res = await POST(post(body()));
      expect(res.status).toBe(502);
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
    });
  });

  /** Task 4.4 — the partial credit note writes its history row server-side (§6.2-A/D). */
  describe("POST /api/partial-credit-notes — task 4.4: history row written with the claim", () => {
    it("claim resolved + NC row in ONE transaction; paymentMethod and display fields from the original's row in the DB", async () => {
      const res = await POST(post(body()));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.provetCreditNoteId).toBe("60");
      expect(json.history.persisted).toBe(true);
      expect(json.history.entry).toMatchObject({
        invoiceId: "NC-S-1", status: "Draft", consultationId: KEY, paymentMethod: "Tarjeta débito", patientName: "Toby",
        observations: "Nota crédito parcial (NC Provet #60) sobre GUID-50",
      });
      expect(invoicesTable.get("NC-S-1")).toMatchObject({ consultation_id: KEY, payment_method: "Tarjeta débito", status: "Draft" });
      // The original row is never modified by a partial credit note.
      expect(invoicesTable.get("GUID-50")?.status).toBe("Accepted");
      // The claim moves on the transaction's client, between BEGIN and COMMIT.
      const [, , client] = vi.mocked(closeCreditNoteClaim).mock.calls[0];
      expect(client).toBeDefined();
      const sql = dbQuery.mock.calls.map(([q]) => String(q).trim().split(/\s+/).slice(0, 2).join(" "));
      // Task 10.23 — the item mapping is read first, before the claim and outside the transaction.
      expect(sql).toEqual(["SELECT items", "BEGIN", "SELECT invoice_id,", "INSERT INTO", "COMMIT"]);
      expect(vi.mocked(closeCreditNoteClaim).mock.invocationCallOrder[0]).toBeGreaterThan(dbQuery.mock.invocationCallOrder[1]);
      expect(vi.mocked(closeCreditNoteClaim).mock.invocationCallOrder[0]).toBeLessThan(dbQuery.mock.invocationCallOrder[2]);
    });

    it("consultationId comes from Provet's analysis, never from the original's row; siigoInvoiceId from payload.invoice", async () => {
      invoicesTable.set("GUID-50", { ...invoicesTable.get("GUID-50")!, consultation_id: "999" });
      const json = await (await POST(post(body()))).json();
      expect(json.history.entry.consultationId).toBe(KEY);
      expect(json.history.entry.paymentMethod).toBe("Tarjeta débito"); // the row WAS read
      expect(json.history.entry.observations).toBe("Nota crédito parcial (NC Provet #60) sobre GUID-50");
    });

    it("original without a row → NC row with empty paymentMethod, no error", async () => {
      invoicesTable.delete("GUID-50");
      const json = await (await POST(post(body()))).json();
      expect(json.history.persisted).toBe(true);
      expect(invoicesTable.get("NC-S-1")).toMatchObject({ payment_method: "", patient_name: null });
    });

    it("INSERT fails → ROLLBACK, claim closed by the fallback (no client), 200 + persisted: false", async () => {
      dbState.failOn = ["INSERT INTO invoices"];
      const res = await POST(post(body()));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.history).toMatchObject({ persisted: false, entry: { invoiceId: "NC-S-1", paymentMethod: "Tarjeta débito" } });
      expect(dbQuery.mock.calls.map(([q]) => String(q).trim())).toContain("ROLLBACK");
      expect(vi.mocked(closeCreditNoteClaim).mock.calls).toHaveLength(2);
      // The fallback runs on the pool: no client.
      expect(vi.mocked(closeCreditNoteClaim).mock.calls[1]).toEqual([CN_ATTEMPT, { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: "Draft" }, undefined]);
      expect(invoicesTable.has("NC-S-1")).toBe(false);
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });
  });

  /**
   * Task 4.10 — the claim transition follows the DIAN status of the returned
   * credit note (`closeCreditNoteClaim`, tested against the SQL in
   * `creditNoteClaims.test.ts`). The route passes it through and answers 200
   * either way: the document exists in Siigo.
   */
  describe("POST /api/partial-credit-notes — task 4.10: DIAN status of the credit note", () => {
    it.each(["Accepted", "Rejected"] as const)("%s → closeCreditNoteClaim gets that status; 200 with the document and its history row", async (status) => {
      vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-S-1", cufe: "CUDE-1", status, observations: undefined });
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(200);
      expect(json).toMatchObject({ id: "NC-S-1", status, provetCreditNoteId: "60", history: { persisted: true } });
      expect(closeCreditNoteClaim).toHaveBeenCalledTimes(1);
      expect(vi.mocked(closeCreditNoteClaim).mock.calls[0].slice(0, 2)).toEqual([
        CN_ATTEMPT,
        { siigoCreditNoteId: "NC-S-1", siigoInvoiceId: "GUID-50", creditNoteStatus: status },
      ]);
      // History rule of 12.5 untouched: the row carries the DIAN status as returned.
      expect(invoicesTable.get("NC-S-1")).toMatchObject({ status });
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });
  });

  /**
   * Task 1.6 — same request budget (280 s) as the other emission routes. A fake
   * `Date.now` is advanced from inside the mocked Provet/Siigo calls; it starts
   * at the real time so the session cookie still verifies.
   */
  describe("POST /api/partial-credit-notes — task 1.6: request deadline", () => {
    let clock = 0;
    const advance = (ms: number) => { clock += ms; };

    beforeEach(() => {
      clock = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => clock);
    });
    afterEach(() => vi.mocked(Date.now).mockRestore());

    it("unhurried request → the POST keeps its own 120 s", async () => {
      await POST(post(body()));
      expect(vi.mocked(submitCreditNote).mock.calls[0][4]).toBe(120_000);
    });

    it("clamps the POST timeout to the time left (no reconciliation reserve: an ambiguous failure goes straight to `unknown`)", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(200_000); return [NC(-100)]; });
      await POST(post(body()));
      expect(vi.mocked(submitCreditNote).mock.calls[0][4]).toBe(80_000);
    });

    it("time spent waiting on the claim's row lock comes out of the POST", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(150_000); return [NC(-100)]; });
      vi.mocked(acquireCreditNoteClaim).mockImplementationOnce(async () => { advance(25_000); return CN_ATTEMPT; });
      await POST(post(body()));
      expect(vi.mocked(submitCreditNote).mock.calls[0][4]).toBe(105_000);
    });

    it("refuses BEFORE the claim when not even a short POST fits — nothing sent, nothing claimed", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(260_000); return [NC(-100)]; });
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(503);
      expect(json.error.code).toBe("credit_note_not_started_time_budget");
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).not.toHaveBeenCalled();
    });

    it("a POST cut by the request deadline leaves the claim UNKNOWN, never released, with a budget code in Spanish", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(200_000); return [NC(-100)]; });
      vi.mocked(submitCreditNote).mockImplementationOnce(async () => {
        advance(80_000);
        throw new SiigoApiError("request_timeout", "Siigo no respondió en 80s.");
      });
      const res = await POST(post(body()));
      const json = await res.json();
      expect(res.status).toBe(504);
      expect(json.error.code).toBe("credit_note_time_budget_exhausted");
      expect(json.error.message).toContain("Se agotó el tiempo de la petición");
      expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.any(String));
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("a timeout at Siigo's own 120 s ceiling keeps the existing credit_note_unknown answer", async () => {
      vi.mocked(submitCreditNote).mockRejectedValueOnce(new SiigoApiError("request_timeout", "Siigo no respondió en 120s."));
      const res = await POST(post(body()));
      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("credit_note_unknown");
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("a 4xx still releases the claim, even with the budget almost spent", async () => {
      vi.mocked(submitCreditNote).mockImplementationOnce(async () => {
        advance(250_000);
        throw new SiigoApiError("invalid_amount", "monto inválido", 400);
      });
      const res = await POST(post(body()));
      expect(res.status).toBe(400);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });
  });

  /**
   * Task 10.24 — a Siigo 429 on the partial credit note POST is waited out
   * inside the request budget (same helper as the invoice, 10.7). No
   * reconciliation follows here, so the reserve after a wait is a short POST.
   * Timers run at once and move the fake clock by their delay.
   */
  describe("POST /api/partial-credit-notes — task 10.24: bounded wait on a Siigo 429", () => {
    let clock = 0;
    let start = 0;
    const advance = (ms: number) => { clock += ms; };
    const siigo429 = (retryAfter?: string) => new SiigoApiError("requests_limit", "Límite excedido.", 429, retryAfter);
    const keys = () => vi.mocked(submitCreditNote).mock.calls.map((c) => c[3]);
    let timers: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      clock = Date.now();
      start = clock;
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      timers = vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
        advance(ms ?? 0);
        fn();
        return 0 as unknown as ReturnType<typeof setTimeout>;
      }) as unknown as typeof setTimeout);
      vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
      // Unconsumed `Once` rejections must not leak into the next case (the top-level beforeEach re-arms the POST).
      vi.mocked(submitCreditNote).mockReset();
      timers.mockRestore();
      vi.mocked(Date.now).mockRestore();
      vi.mocked(console.warn).mockRestore();
    });

    it("429 → waits Retry-After → 200 with a new Idempotency-Key, claim closed, never released", async () => {
      vi.mocked(submitCreditNote)
        .mockRejectedValueOnce(siigo429("2"))
        .mockResolvedValueOnce({ id: "NC-AFTER-429", cufe: "", status: "Draft", observations: undefined });

      const res = await POST(post(body(), "IDEMNCFIRST"));

      expect(res.status).toBe(200);
      expect((await res.json()).id).toBe("NC-AFTER-429");
      expect(keys()).toHaveLength(2);
      expect(keys()[0]).toBe("IDEMNCFIRST");
      expect(keys()[1]).not.toBe("IDEMNCFIRST");
      expect(vi.mocked(submitCreditNote).mock.calls[1][0]).toEqual(vi.mocked(submitCreditNote).mock.calls[0][0]);
      expect(clock - start).toBe(2_000);
      expect(closeCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT, expect.objectContaining({ siigoCreditNoteId: "NC-AFTER-429" }), expect.anything());
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });

    it("429 ×3 → two waits, three POSTs with distinct keys, then the claim is released and the 429 returned", async () => {
      vi.mocked(submitCreditNote).mockRejectedValue(siigo429());

      const res = await POST(post(body()));

      expect(res.status).toBe(429);
      expect((await res.json()).error.code).toBe("requests_limit");
      expect(new Set(keys()).size).toBe(3);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
      expect(markCreditNoteUnknown).not.toHaveBeenCalled();
    });

    it("429 with no time left for a wait + short POST → as before: one POST, claim released, 429", async () => {
      // 250 s gone → 30 s left < 1 s wait + 30 s POST.
      vi.mocked(submitCreditNote).mockImplementationOnce(async () => { advance(250_000); throw siigo429(); });

      const res = await POST(post(body()));

      expect(res.status).toBe(429);
      expect(submitCreditNote).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(250_000);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
    });

    it("worst case stays inside the deadline: every retry's timeout fits in the time left", async () => {
      // Every POST burns its whole timeout before the 429; Retry-After at the 10 s cap.
      const remainingAtCall: number[] = [];
      vi.mocked(submitCreditNote).mockImplementation(async (_p, _t, _pid, _k, timeoutMs) => {
        remainingAtCall.push(280_000 - (clock - start));
        advance(timeoutMs ?? 0);
        throw siigo429("10");
      });

      const res = await POST(post(body()));

      expect(res.status).toBe(429);
      // 120 s POST → 160 s left → 10 s wait → min(120, 150) = 120 s POST → 30 s left < 10 s + 30 s: no third.
      expect(vi.mocked(submitCreditNote).mock.calls.map((c) => c[4])).toEqual([120_000, 120_000]);
      vi.mocked(submitCreditNote).mock.calls.forEach((c, i) => expect(c[4]).toBeLessThanOrEqual(remainingAtCall[i]));
      expect(clock - start).toBeLessThanOrEqual(280_000);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
    });

    it("a 500 after a 429 is ambiguous as always: claim `unknown`, never released", async () => {
      vi.mocked(submitCreditNote)
        .mockRejectedValueOnce(siigo429())
        .mockRejectedValueOnce(new SiigoApiError("server_error", "boom", 500));

      const res = await POST(post(body()));

      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("credit_note_unknown");
      expect(submitCreditNote).toHaveBeenCalledTimes(2);
      expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.any(String));
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("a retry clamped by the deadline that times out keeps the budget 504 (claim `unknown`)", async () => {
      // 200 s gone before the POST → 80 s POST → 429 → 1 s wait → 79 s retry that times out.
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(200_000); return [NC(-100)]; });
      vi.mocked(submitCreditNote)
        .mockImplementationOnce(async () => { throw siigo429("1"); })
        .mockImplementationOnce(async (_p, _t, _pid, _k, timeoutMs) => {
          advance(timeoutMs ?? 0);
          throw new SiigoApiError("request_timeout", "Siigo no respondió.");
        });

      const res = await POST(post(body()));

      expect(vi.mocked(submitCreditNote).mock.calls.map((c) => c[4])).toEqual([80_000, 79_000]);
      expect(res.status).toBe(504);
      expect((await res.json()).error.code).toBe("credit_note_time_budget_exhausted");
      expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.any(String));
      expect(releaseCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("a 4xx other than 429 is not waited on", async () => {
      vi.mocked(submitCreditNote).mockRejectedValueOnce(new SiigoApiError("invalid_amount", "monto inválido", 400));

      const res = await POST(post(body()));

      expect(res.status).toBe(400);
      expect(submitCreditNote).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(0);
      expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
    });
  });

  /**
   * Task 2.5 — the Provet re-derivation and the Siigo auth consume the request
   * deadline; running out there is a 503 with no claim and no Siigo POST.
   */
  describe("POST /api/partial-credit-notes — task 2.5: pre-claim phase under the request deadline", () => {
    let clock = 0;
    const advance = (ms: number) => { clock += ms; };

    beforeEach(() => {
      clock = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => clock);
    });
    afterEach(() => vi.mocked(Date.now).mockRestore());

    const refusedForTime = async (res: Response) => {
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("credit_note_not_started_time_budget");
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).not.toHaveBeenCalled();
    };

    it("hands the same request deadline to every Provet read and to the Siigo auth", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(100_000); return [NC(-100)]; });

      await POST(post(body()));

      const deadline = vi.mocked(getProvetAccessToken).mock.calls[0][0];
      expect(deadline?.remainingMs()).toBe(180_000);
      expect(vi.mocked(fetchCreditNotes).mock.calls[0][1]).toBe(deadline);
      expect(vi.mocked(fetchInvoicesByIdOneByOne).mock.calls[0][2]).toBe(deadline);
      expect(vi.mocked(fetchInvoiceRowsForInvoices).mock.calls[0][2]).toBe(deadline);
      expect(vi.mocked(getSiigoAccessToken).mock.calls[0][1]).toBe(deadline);
    });

    it("Provet read cut by the deadline (its clamped timeout fires with no time left) → 503, no claim, no Siigo call", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async (_t, deadline) => {
        advance(deadline?.remainingMs() ?? 0);
        throw new ProvetApiError("request_timeout", "Provet no respondió.");
      });
      await refusedForTime(await POST(post(body())));
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
    });

    it("budget already spent before the rows read → 503, no claim, no Siigo call", async () => {
      vi.mocked(fetchCreditNotes).mockImplementationOnce(async () => { advance(280_000); return [NC(-100)]; });
      vi.mocked(fetchInvoiceRowsForInvoices).mockRejectedValueOnce(new ProvetApiError("request_budget_exhausted", "sin tiempo"));
      await refusedForTime(await POST(post(body())));
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
    });

    it("Siigo auth cut by the deadline → 503", async () => {
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async (_c, deadline) => {
        advance(deadline?.remainingMs() ?? 0);
        throw new SiigoAuthError("request_timeout", "Siigo no respondió.");
      });
      await refusedForTime(await POST(post(body())));
    });

    it("Provet auth with no budget left → 503", async () => {
      vi.mocked(getProvetAccessToken).mockRejectedValueOnce(new ProvetAuthError("request_budget_exhausted", "sin tiempo"));
      await refusedForTime(await POST(post(body())));
    });

    it("Siigo auth with no budget left → 503", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValueOnce(new SiigoAuthError("request_budget_exhausted", "sin tiempo"));
      await refusedForTime(await POST(post(body())));
    });

    it("a Provet request_timeout with time still left stays a 502, as before", async () => {
      vi.mocked(fetchCreditNotes).mockRejectedValueOnce(new ProvetApiError("request_timeout", "Provet no respondió."));
      const res = await POST(post(body()));
      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("request_timeout");
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
    });
  });

  /**
   * Task 2.9 — the re-derivation no longer downloads `/invoice/` whole. The REAL
   * Provet fetchers run against a fake tenant behind the global `fetch`, so what
   * is counted is what would go over the wire.
   */
  describe("POST /api/partial-credit-notes — task 2.9: Provet load does not grow with the invoice history", () => {
    const savedBaseUrl = process.env.PROVET_BASE_URL;
    const inv = (id: string, over: Record<string, unknown>) =>
      provetInvoiceRawSchema.parse({ id, url: `${B}/invoice/${id}/`, status: 3, consultation: null, credit_note: false, countersale: false, ...over });

    /**
     * `history` ordinaries of other consultations (1 in 10 with its own credit
     * note), plus consultation 7's ordinary #50 and its partial credit note #60.
     * `honorFilters: false` = a Provet that accepts and ignores every filter.
     * `status` ≠ 200 = Provet failing on every request.
     */
    function fakeTenant(history: number, { honorFilters = true, withCreditNote = true, status = 200 } = {}) {
      const invoices: ReturnType<typeof inv>[] = [];
      for (let i = 0; i < history; i++) {
        invoices.push(inv(`H${i}`, { consultation: `${B}/consultation/old-${i}/`, total_with_vat: 50 }));
        if (i % 200 === 0) invoices.push(inv(`HNC${i}`, { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${B}/consultation/old-${i}/`, total_with_vat: -50 }));
      }
      invoices.push(ORIGINAL);
      if (withCreditNote) invoices.push(NC(-100));

      const calls: URL[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = new URL(String(input));
        calls.push(url);
        if (status !== 200) return new Response("{}", { status });
        const q = url.searchParams;
        let results: unknown[];
        const detail = /\/invoice\/([^/]+)\/$/.exec(url.pathname);
        if (detail) {
          const found = invoices.find((i) => i.id === detail[1]);
          return new Response(found ? JSON.stringify(found) : "{}", { status: found ? 200 : 404, headers: { "Content-Type": "application/json" } });
        }
        if (url.pathname.endsWith("/invoicerow/")) {
          const ids = (q.get("invoice__in") ?? "").split(",");
          results = honorFilters ? PARTIAL_ROWS.filter((row) => ids.includes(row.invoice?.split("/").filter(Boolean).pop() ?? "")) : PARTIAL_ROWS;
        } else {
          const consultationOf = (rel: string | null | undefined) => rel?.split("/").filter(Boolean).pop() ?? null;
          results = invoices.filter((i) =>
            !honorFilters ||
            ((!q.has("consultation__is") || consultationOf(i.consultation) === q.get("consultation__is")) &&
              (!q.has("credit_note__is") || i.credit_note === (q.get("credit_note__is") === "true"))));
        }
        const pageNo = Number(q.get("page") ?? "1");
        const size = Number(q.get("page_size") ?? "50");
        const slice = results.slice((pageNo - 1) * size, pageNo * size);
        const next = pageNo * size < results.length ? (() => { const n = new URL(url); n.searchParams.set("page", String(pageNo + 1)); return n.toString(); })() : null;
        return new Response(JSON.stringify({ count: results.length, next, previous: null, results: slice }), {
          status: 200, headers: { "Content-Type": "application/json" },
        });
      });
      return calls;
    }

    const invoiceCalls = (calls: URL[]) => calls.filter((u) => u.pathname.endsWith("/invoice/"));

    async function emit(history: number, opts: Parameters<typeof fakeTenant>[1] = {}) {
      const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
      vi.mocked(fetchCreditNotes).mockImplementation(actual.fetchCreditNotes);
      const detail = await vi.importActual<typeof import("@/services/provetInvoiceDetail")>("@/services/provetInvoiceDetail");
      vi.mocked(fetchInvoicesByIdOneByOne).mockImplementation(detail.fetchInvoicesByIdOneByOne);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(actual.fetchInvoiceRowsForInvoices);
      const calls = fakeTenant(history, opts);
      const res = await POST(post(body()));
      return { calls, status: res.status, code: (await res.json()).error?.code as string | undefined };
    }

    beforeEach(() => {
      process.env.PROVET_BASE_URL = B;
    });
    afterEach(() => {
      vi.mocked(globalThis.fetch).mockRestore();
      if (savedBaseUrl === undefined) delete process.env.PROVET_BASE_URL;
      else process.env.PROVET_BASE_URL = savedBaseUrl;
    });

    it("never sends an unfiltered /invoice/ request, and still emits", async () => {
      const { calls, status } = await emit(50);
      expect(status).toBe(200);
      // V8.4 — the credit-note list + ONE detail read of the original named by the NC's link.
      expect(invoiceCalls(calls)).toHaveLength(1);
      for (const u of invoiceCalls(calls)) {
        expect(u.searchParams.has("modified__gte")).toBe(false);
        expect(u.searchParams.get("credit_note__is")).toBe("true");
      }
      expect(calls.filter((u) => u.pathname.endsWith("/invoice/50/"))).toHaveLength(1);
      expect(acquireCreditNoteClaim).toHaveBeenCalledWith(expect.objectContaining({ consultationId: KEY, amountCents: 10000, invoiceTotalCents: 30000 }));
    });

    it("N = 50 and N = 5,000 historical invoices → same /invoice/ calls, same claim", async () => {
      const small = await emit(50);
      const smallClaim = vi.mocked(acquireCreditNoteClaim).mock.calls[0][0];
      vi.clearAllMocks();
      vi.mocked(globalThis.fetch).mockRestore();
      const large = await emit(5_000);
      expect(invoiceCalls(large.calls)).toHaveLength(invoiceCalls(small.calls).length);
      expect(large.status).toBe(small.status);
      expect(vi.mocked(acquireCreditNoteClaim).mock.calls[0][0]).toEqual(smallClaim);
    });

    it("a Provet that ignores every filter → same claim (the fetchers filter client-side)", async () => {
      await emit(50);
      const honored = vi.mocked(acquireCreditNoteClaim).mock.calls[0][0];
      vi.clearAllMocks();
      vi.mocked(globalThis.fetch).mockRestore();
      const { status } = await emit(50, { honorFilters: false });
      expect(status).toBe(200);
      expect(vi.mocked(acquireCreditNoteClaim).mock.calls[0][0]).toEqual(honored);
    });

    it("a credit note that is not in Provet → 404, as before", async () => {
      const { status, code } = await emit(50, { withCreditNote: false });
      expect(status).toBe(404);
      expect(code).toBe("credit_note_not_found");
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
    });

    it("Provet down → 502, never 404", async () => {
      const { status, code } = await emit(50, { status: 503 });
      expect(status).toBe(502);
      expect(code).toBe("request_failed");
      expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
      expect(submitCreditNote).not.toHaveBeenCalled();
    });
  });
});

/**
 * Task 3.4 (§7.2-A1/A7/A8) — `partial_credit_note.emit`: one event per request,
 * written after the response from copies, outside the history transaction.
 */
describe("POST /api/partial-credit-notes — task 3.4: audit event after the response", () => {
  it.each(["credit", "unknown"] as const)("P4/A2 T4 — credit-mode block (%s) → one `blocked` event", async (reason) => {
    vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditModeInvoiceError(reason));
    const res = await POST(post(body()));
    expect(res.status).toBe(409);
    const code = reason === "credit" ? "credit_mode_invoice" : "credit_mode_unknown";
    expect(await auditedEvents()).toEqual([expect.objectContaining({ event: "partial_credit_note.emit", outcome: "blocked", code, http_status: 409 })]);
  });

  it("200 → one `ok` event (credit note, Provet credit note, consultation re-derived from Provet, amount), outside the transaction", async () => {
    const res = await POST(post(body()));

    expect(res.status).toBe(200);
    expect(await auditedEvents()).toEqual([{
      event: "partial_credit_note.emit", outcome: "ok", actor_role: "employee", http_status: 200, code: "Draft",
      consultation_id: KEY, related_id: "60", document_id: "NC-S-1", amount_cents: 10000,
      detail: { persisted: true }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.employee,
    }]);
    expect(audit.events[0].inTransaction).toBe(false);
  });

  it("4.10: a `Rejected` credit note is still `ok`, its verdict in `code`", async () => {
    vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-S-1", cufe: "", status: "Rejected", observations: "Rechazo DIAN" });

    await POST(post(body()));

    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "ok", code: "Rejected", document_id: "NC-S-1" })]);
  });

  it("D4 — Siigo 4xx → `failed` (claim released), whatever Siigo's code", async () => {
    vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("invalid_amount", "monto inválido", 400));

    const res = await POST(post(body()));

    expect(res.status).toBe(400);
    expect(releaseCreditNoteClaim).toHaveBeenCalledWith(CN_ATTEMPT);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "failed", http_status: 400, code: "invalid_amount", related_id: "60", consultation_id: null }),
    ]);
  });

  it("ambiguous failure → `uncertain` credit_note_unknown (claim `unknown`)", async () => {
    vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("duplicated_document", "dup", 400));

    const res = await POST(post(body()));

    expect(res.status).toBe(502);
    expect(markCreditNoteUnknown).toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "uncertain", http_status: 502, code: "credit_note_unknown" })]);
  });

  it("409 from the claim → `blocked`, Siigo untouched", async () => {
    vi.mocked(acquireCreditNoteClaim).mockRejectedValue(new CreditNoteClaimConflictError(null, "60"));

    await POST(post(body()));

    expect(submitCreditNote).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 409, code: "credit_note_already_claimed" })]);
  });

  it("a Provet read that failed → `blocked` (before the claim)", async () => {
    vi.mocked(fetchCreditNotes).mockRejectedValueOnce(new ProvetApiError("request_failed", "Provet caído."));

    const res = await POST(post(body()));

    expect(res.status).toBe(502);
    expect(acquireCreditNoteClaim).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 502, code: "request_failed" })]);
  });

  it("10.23: an item refused by the mapping guard → `blocked` 400, amount not recorded", async () => {
    const p = validPayload();
    const res = await POST(post(body({ ...p, items: [{ ...p.items[0], code: "OTRO-99" }] })));

    expect(res.status).toBe(400);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "unmapped_item", amount_cents: null })]);
  });

  it("10.23: taxes refused by the mapping guard → `blocked` 400", async () => {
    const p = validPayload();
    await POST(post(body({ ...p, items: [{ ...p.items[0], taxes: [{ id: 8 }] }] })));

    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "item_taxes_mismatch" })]);
  });

  it("10.23: catalog_mapping unreadable → `blocked` 503 database_unavailable", async () => {
    dbState.failOn = ["FROM catalog_mapping"];
    await POST(post(body()));

    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 503, code: "database_unavailable" })]);
  });

  it("no patient, payment method, CUFE or observations reaches the event", async () => {
    vi.mocked(submitCreditNote).mockResolvedValue({ id: "NC-S-1", cufe: "CUFE-S-1", status: "Accepted", observations: "nota" });

    await POST(post(body({ ...validPayload(), observations: "nota del staff" })));

    expect(JSON.stringify(await auditedEvents())).not.toMatch(/Toby|Tarjeta|CUFE|nota/);
  });
});

/**
 * Task 8.10 — the actor of a partial credit note is the SESSION's staff
 * member: the claim's `attempt_by` and the row's `emitted_by`. A body naming
 * one is ignored.
 */
describe("POST /api/partial-credit-notes — task 8.10: the session's staff member on the claim and the row", () => {
  const FORGED = "11111111-2222-4333-8444-555555555555";
  const rowEmittedBy = () => dbQuery.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO invoices")).map(([, params]) => (params as unknown[])[13]);

  async function asPerson(requestBody: unknown) {
    dbState.staff = staffRow();
    const personCookie = `${SESSION_COOKIE_NAME}=${await staffSessionToken()}`;
    return POST(requestWithCookie("http://localhost/api/partial-credit-notes", personCookie, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Idempotency-Key": "IDEMNC123" }, body: JSON.stringify(requestBody),
    }));
  }

  it("a person session → `attempt_by` and `emitted_by` = the session's id; a forged `emittedBy` in the body is ignored", async () => {
    const res = await asPerson({ ...body(), emittedBy: FORGED, actorUserId: FORGED });

    expect(res.status).toBe(200);
    expect(acquireCreditNoteClaim).toHaveBeenCalledWith(expect.objectContaining({ actorUserId: STAFF_ID }));
    expect(rowEmittedBy()).toEqual([STAFF_ID]);
    expect(JSON.stringify([vi.mocked(acquireCreditNoteClaim).mock.calls, dbQuery.mock.calls])).not.toContain(FORGED);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "ok", actor_user_id: STAFF_ID })]);
  });
});

/**
 * M.2b (§16.3-A, E8) — an admin «Desbloquear» while this partial credit note
 * was talking to Siigo, and another request took the same Provet credit note.
 * Every later claim write is fenced on this attempt (`creditNoteClaims.ts`,
 * tested against the SQL there and against Postgres in `claimsConcurrency.pg`):
 * here, a write that matched no row is still a 200 when the document exists,
 * and is recorded as `credit_note_claim.fence_miss`.
 */
describe("POST /api/partial-credit-notes — M.2b: post-Siigo claim writes fenced on the attempt", () => {
  const fenceMisses = async () => (await auditedEvents()).filter((e) => e.event === "credit_note_claim.fence_miss");
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => errorSpy.mockRestore());

  it("the claim is still this attempt's → no fence miss", async () => {
    const res = await POST(post(body()));
    expect(res.status).toBe(200);
    expect((await res.json()).history).not.toHaveProperty("fenceMiss");
    expect(await fenceMisses()).toEqual([]);
  });

  it("Siigo returned the credit note after the takeover → 200 with the document, row written, fence miss recorded", async () => {
    vi.mocked(closeCreditNoteClaim).mockResolvedValue(false);
    const res = await POST(post(body()));
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ id: "NC-S-1", provetCreditNoteId: "60" });
    expect(json.history).not.toHaveProperty("fenceMiss");
    expect(invoicesTable.has("NC-S-1")).toBe(true);
    expect(await fenceMisses()).toEqual([
      expect.objectContaining({
        event: "credit_note_claim.fence_miss", outcome: "uncertain", actor_role: "employee", code: "closed",
        consultation_id: KEY, document_id: "NC-S-1", related_id: "60", actor_user_id: FIXTURE_STAFF_IDS.employee,
      }),
    ]);
  });

  it("an ambiguous failure after the takeover → the other claim is not marked unknown; fence miss `unknown`", async () => {
    vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("server_error", "boom", 500));
    vi.mocked(markCreditNoteUnknown).mockResolvedValue(false);
    const res = await POST(post(body()));
    expect(res.status).toBe(502);
    expect(markCreditNoteUnknown).toHaveBeenCalledWith(CN_ATTEMPT, expect.any(String));
    expect(await fenceMisses()).toEqual([expect.objectContaining({ code: "unknown", document_id: null, related_id: "60" })]);
  });

  it("a proven 4xx after the takeover → the other claim is not deleted; logged only (nothing was created)", async () => {
    vi.mocked(submitCreditNote).mockRejectedValue(new SiigoApiError("invalid_amount", "monto inválido", 400));
    vi.mocked(releaseCreditNoteClaim).mockResolvedValue(false);
    const res = await POST(post(body()));
    expect(res.status).toBe(400);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("ya no es de este intento"));
    expect(await fenceMisses()).toEqual([]);
  });
});
