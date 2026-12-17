import { describe, it, expect, vi, beforeEach, beforeAll, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { siigoInvoicePayloadSchema } from "@/schemas/siigo";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";

import {
  TEST_JWT_SECRET,
  ADMIN_SESSION,
  FIXTURE_STAFF_IDS,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";
import { STAFF_ID, staffRow, staffSessionToken } from "@/test/staffSession";
import { SESSION_COOKIE_NAME } from "@/services/sessionCookies";

/**
 * D0 added a session guard to every route handler, so these tests now send a
 * genuinely signed cookie. An admin session is used because it satisfies both
 * `requireSession` and `requireAdmin`; the role boundary itself is covered by
 * `proxy.test.ts` and, for the emission-mode asymmetry, by the dedicated
 * employee cases in `src/app/api/emission-mode/route.test.ts`.
 */
let sessionCookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  sessionCookie = await issueSessionCookie(ADMIN_SESSION);
});

/**
 * The mock fixture's line carries `price` (VAT-exclusive). The mapper never
 * emits that — `provetToSiigo.ts` always sends `taxed_price`, because Provet's
 * `sum_total` is already VAT-inclusive — and the C-11/D check in the route
 * refuses a `price`-based payload rather than comparing a VAT-exclusive sum
 * against a VAT-inclusive Provet header. So the line is overridden here to
 * match what production actually sends. The mock itself is left alone: it is
 * shared with the credit-note tests, which are session 3 territory.
 */
const validPayload = siigoInvoicePayloadSchema.parse({
  ...mockSiigoInvoicePayloads[0],
  items: [{ code: "SERV-CG-01", description: "Consulta General Veterinaria", quantity: 1, taxed_price: 80000 }],
});
/** Provet's `total_with_vat` for the consultation behind `validPayload`. */
const EXPECTED_TOTAL = 80000;
const CONSULTATION_ID = "provet-consult-9911";
/** V2.3 — the row key: Provet's `invoice_number` of the consultation's Finalized invoice. Claims, history and audit use it. */
const DOCUMENT_KEY = "11260009911";

const mockAccessToken = "tok-live-123";
const mockPartnerId = "PARTNER-LIVE";

/**
 * In-memory stand-in for the `invoice_claims` table that reproduces the one
 * property under test: the UNIQUE index on consultation_id. The INSERT branch
 * checks and writes without an intervening await, exactly like a single
 * Postgres statement, so two interleaved requests race the same way they would
 * against the real database. (Port 6543 is unreachable from the test sandbox,
 * so pg is always mocked in this project.)
 */
const { queryMock, claims, db } = vi.hoisted(() => {
  const claims = new Map<
    string,
    { status: string; invoice_id: string | null; claimed_at: Date; last_error: string | null; idempotency_key?: string; attempt_us?: string }
  >();
  // M.2a — each claim gets its own `attempt_started_at` µs, as its own `now()` would.
  let clock = 1_700_000_000_000_000;
  /** M.2a — the emission fence (pending + key + µs), read from the SQL text. */
  const fenced = (sql: string, params: unknown[], row: { status: string; invoice_id: string | null; idempotency_key?: string; attempt_us?: string }) =>
    (!/AND status = 'pending'/.test(sql) || row.status === "pending") &&
    (!/AND \(status = 'pending' OR \(status = 'emitted' AND invoice_id = \$4\)\)/.test(sql) ||
      row.status === "pending" || (row.status === "emitted" && row.invoice_id === params[3])) &&
    (!/idempotency_key = \$2/.test(sql) || row.idempotency_key === params[1]) &&
    (!/= \$3::bigint/.test(sql) || row.attempt_us === params[2]);
  /**
   * Task 4.3 — the rest of the database the route now touches: the
   * `invoices` table (UNIQUE invoice_id), `catalog_mapping.payments`, and a
   * one-at-a-time transaction (BEGIN snapshots claims + rows, ROLLBACK
   * restores them). `failOn` makes any statement containing that text throw.
   */
  const db = {
    invoices: new Map<string, unknown[]>(),
    payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }] as unknown,
    items: null as unknown,
    /** P4/A2 T6 — `catalog_mapping.invoice_payment_mode` / `credit_payment_type_id` (`undefined` = column absent). */
    paymentMode: "contado" as unknown,
    creditPaymentTypeId: null as unknown,
    /** Plan D · D3b — `catalog_mapping.direct_emission_enabled`; `true` (Ajustes on) so E.2's cases test the Vercel variable alone. */
    directEmission: true as unknown,
    /** Plan PC · PC2 — `catalog_mapping.document_type_id` / `seller_id` (`undefined` = column absent); the fixture payload's 2372 / 62. */
    documentTypeId: 2372 as unknown,
    sellerId: 62 as unknown,
    /** Plan PC · PC2 — `false` = `catalog_mapping` has no row. */
    mappingRow: true,
    /** Task 10.14 — `credentials_config` row; `null` = no row (sandbox). The fixtures send `stamp.send: false`. */
    config: { mode: "sandbox", configured: {}, updated_at: new Date("2026-01-01T00:00:00.000Z") } as null | Record<string, unknown>,
    /** F.3 — the `app_settings` row (F.1); `null` = no row (script not run). Default: row, no cutoff. */
    settings: { billing_start_at: null, updated_at: new Date("2026-01-01T00:00:00.000Z"), updated_by_name: null } as null | Record<string, unknown>,
    failOn: [] as string[],
    connectFails: false,
    snapshot: null as null | { claims: Map<string, unknown>; invoices: Map<string, unknown[]> },
    log: [] as string[],
    /** Task 8.10 — the `staff_users` row behind a person session; `null` = no such user. */
    staff: null as null | Record<string, unknown>,
    /** Plan V · V3.3 — the active `queue_dismissals` row of the key; `null` = not dismissed. */
    dismissal: null as null | { dismissed_at: Date; dismissed_name: string | null },
    /** V3.3 — the dismissal only becomes visible once the claim exists (another PC dismissed in between). */
    dismissAfterClaim: false,
  };
  const queryMock = vi.fn(async (sqlOrConfig: string | { text: string; values?: unknown[] }, params: unknown[] = []) => {
    // Task 8.10 — `staffUserStore` passes a config object (`query_timeout`).
    if (typeof sqlOrConfig !== "string") {
      if (sqlOrConfig.text.includes("FROM staff_users")) return db.staff ? { rowCount: 1, rows: [db.staff] } : { rowCount: 0, rows: [] };
      throw new Error(`Unexpected SQL in test: ${sqlOrConfig.text}`);
    }
    const sql = sqlOrConfig;
    const id = String(params[0] ?? "");
    const head = sql.trim().split(/\s+/).slice(0, 3).join(" ");
    db.log.push(head);
    if (db.failOn.some((f) => sql.includes(f))) throw new Error(`simulated DB failure on: ${head}`);
    if (sql === "BEGIN") {
      db.snapshot = { claims: new Map(claims), invoices: new Map(db.invoices) };
      return { rowCount: 0, rows: [] };
    }
    if (sql === "COMMIT") {
      db.snapshot = null;
      return { rowCount: 0, rows: [] };
    }
    if (sql === "ROLLBACK") {
      if (db.snapshot) {
        claims.clear();
        for (const [k, v] of db.snapshot.claims) claims.set(k, v as never);
        db.invoices = db.snapshot.invoices;
      }
      db.snapshot = null;
      return { rowCount: 0, rows: [] };
    }
    // V3.3 — the per-invoice lock and the dismissal read (`queueDismissals.ts`).
    if (sql.startsWith("SET LOCAL statement_timeout") || sql.includes("pg_advisory_xact_lock")) return { rowCount: 0, rows: [] };
    if (sql.includes("FROM queue_dismissals")) {
      const visible = db.dismissal && (!db.dismissAfterClaim || claims.has(id));
      return visible ? { rowCount: 1, rows: [db.dismissal] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes("FROM credentials_config")) {
      return db.config ? { rowCount: 1, rows: [db.config] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes("FROM app_settings")) {
      return db.settings ? { rowCount: 1, rows: [db.settings] } : { rowCount: 0, rows: [] };
    }
    if (sql.includes("FROM catalog_mapping")) {
      if (!db.mappingRow) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [{ payments: db.payments, items: db.items, invoice_payment_mode: db.paymentMode, credit_payment_type_id: db.creditPaymentTypeId, direct_emission_enabled: db.directEmission, document_type_id: db.documentTypeId, seller_id: db.sellerId }] };
    }
    if (sql.includes("INSERT INTO invoices")) {
      if (db.invoices.has(id)) return { rowCount: 0, rows: [] };
      db.invoices.set(id, params);
      return { rowCount: 1, rows: [] };
    }
    if (sql.includes("INSERT INTO invoice_claims")) {
      // Mirrors the conditional DO UPDATE: an `annulled` claim is taken over,
      // anything else wins the conflict and blocks the caller.
      const current = claims.get(id);
      if (current && current.status !== "annulled") return { rowCount: 0, rows: [] };
      const us = String((clock += 1));
      claims.set(id, { status: "pending", invoice_id: null, claimed_at: new Date(), last_error: null, idempotency_key: String(params[1]), attempt_us: us });
      return { rowCount: 1, rows: [{ attempt_us: us }] };
    }
    if (sql.includes("SELECT consultation_id, status")) {
      const row = claims.get(id);
      if (!row) return { rowCount: 0, rows: [] };
      return { rowCount: 1, rows: [{ consultation_id: id, ...row }] };
    }
    if (sql.includes("status = 'emitted'")) {
      const row = claims.get(id);
      const hit = Boolean(row && fenced(sql, params, row));
      if (row && hit) claims.set(id, { ...row, status: "emitted", invoice_id: String(params[3] ?? "") });
      return { rowCount: hit ? 1 : 0, rows: [] };
    }
    if (sql.includes("status = 'unknown'")) {
      const row = claims.get(id);
      const hit = Boolean(row && fenced(sql, params, row));
      if (row && hit) claims.set(id, { ...row, status: "unknown", last_error: String(params[3] ?? "") });
      return { rowCount: hit ? 1 : 0, rows: [] };
    }
    if (sql.includes("DELETE FROM invoice_claims")) {
      const row = claims.get(id);
      const hit = Boolean(row && fenced(sql, params, row));
      if (hit) claims.delete(id);
      return { rowCount: hit ? 1 : 0, rows: [] };
    }
    throw new Error(`Unexpected SQL in test: ${sql}`);
  });
  return { queryMock, claims, db };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: queryMock,
    connect: async () => {
      if (db.connectFails) throw new Error("simulated: no connection");
      return { query: queryMock, release: () => {} };
    },
  }),
}));

/**
 * Task 3.3 — the audit side of the route. `after()` (which throws outside a
 * request scope) is replaced by "start the task now and keep it", so a test can
 * wait for the event and `afterEach` drains it. The writer is a fake whose
 * failure mode each suite picks (`records`, `throws`, `hangs`); it notes
 * whether a transaction was open and what SQL had run when it was called.
 */
const audit = vi.hoisted(() => {
  const state = {
    mode: "records" as "records" | "throws" | "hangs",
    events: [] as { event: Record<string, unknown>; inTransaction: boolean; logAtCall: string[] }[],
    inflight: [] as Promise<unknown>[],
    /** `deferred`: `after()` only queues the task in `scheduled`, as Next does until the response is sent. */
    deferred: false,
    scheduled: [] as (() => Promise<unknown>)[],
    hang: Promise.resolve(),
    release: () => {},
    reset() {
      state.mode = "records";
      state.events = [];
      state.deferred = false;
      state.scheduled = [];
      state.hang = new Promise<void>((resolve) => { state.release = resolve; });
    },
  };
  return state;
});

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    if (audit.deferred) audit.scheduled.push(task);
    else audit.inflight.push(task());
  },
}));

vi.mock("@/services/auditLog", () => ({
  writeAuditEvent: vi.fn(async (event: Record<string, unknown>) => {
    audit.events.push({ event, inTransaction: db.snapshot !== null, logAtCall: [...db.log] });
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
  // `invoice.vat_check` (non-blocking VAT alert) has its own describe; the suites below count the others.
  return audit.events.map((e) => e.event).filter((e) => (e as { event?: string }).event !== "invoice.vat_check");
}

vi.mock("@/services/siigoAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoAuth")>("@/services/siigoAuth");
  return { ...actual, getSiigoAccessToken: vi.fn() };
});

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchInvoicesForConsultation: vi.fn(), fetchCreditNotesForConsultation: vi.fn(), fetchInvoiceRowsForInvoices: vi.fn(), fetchCreditNotes: vi.fn() };
});
// Plan V · V1.5 — a counter sale is read by its invoice id (`GET /invoice/{id}/`).
vi.mock("@/services/provetInvoiceDetail", () => ({ fetchInvoicesByIdOneByOne: vi.fn() }));

vi.mock("@/services/httpTimeout", async () => {
  const actual = await vi.importActual<typeof import("@/services/httpTimeout")>("@/services/httpTimeout");
  return { ...actual, fetchWithTimeout: vi.fn(actual.fetchWithTimeout) };
});

vi.mock("@/services/invoiceReconciliation", async () => {
  const actual = await vi.importActual<typeof import("@/services/invoiceReconciliation")>("@/services/invoiceReconciliation");
  return { ...actual, reconcileInvoice: vi.fn() };
});

// F.8 — the live Siigo search reads a fake Siigo: an empty listing unless a test says otherwise.
vi.mock("@/services/siigoLiveMatch", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoLiveMatch")>("@/services/siigoLiveMatch");
  return { ...actual, siigoGet: vi.fn(() => async () => ({ results: [] })) };
});

vi.mock("@/services/siigoApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoApi")>("@/services/siigoApi");
  return { ...actual, submitInvoice: vi.fn() };
});

import { POST } from "./route";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchInvoicesForConsultation, fetchCreditNotesForConsultation, fetchInvoiceRowsForInvoices, fetchCreditNotes, ProvetApiError } from "@/services/provetApi";
import { fetchInvoicesByIdOneByOne } from "@/services/provetInvoiceDetail";
import { extractId } from "@/mappers/provetToQueue";
import type { ProvetInvoiceRaw } from "@/schemas/provetApi";
import { SiigoApiError, SiigoResponseUnreadableError, submitInvoice } from "@/services/siigoApi";
import { siigoGet } from "@/services/siigoLiveMatch";
import { fetchWithTimeout, HttpTimeoutError } from "@/services/httpTimeout";
import {
  reconcileInvoice,
  RateLimitWait,
  AmbiguousReconciliationError,
  InvoiceDetailUnreadableError,
  ReconciliationBudgetExhaustedError,
  ReconciliationTruncatedError,
} from "@/services/invoiceReconciliation";


/**
 * Task 10.12 — a saved 10.11 mapping whose snapshot covers every code the
 * payloads of this file send, all without taxes (none of them sends `taxes`).
 */
const snapshotItems = (): unknown[] => [
  ...["SERV-CG-01", "SERV-AMX-01", "A", "B"].map((code, i) => ({
    provetCode: String(100 + i),
    siigoProductId: `prod-${code}`,
    siigoProductCode: code,
    siigoTaxIds: [],
  })),
  { provetCode: "__fallback__", siigoProductId: null },
];

function resetDb() {
  db.invoices.clear();
  db.payments = [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }];
  db.items = snapshotItems();
  db.paymentMode = "contado";
  db.creditPaymentTypeId = null;
  db.directEmission = true;
  db.documentTypeId = 2372;
  db.sellerId = 62;
  db.mappingRow = true;
  db.config = { mode: "sandbox", configured: {}, updated_at: new Date("2026-01-01T00:00:00.000Z") };
  db.settings = { billing_start_at: null, updated_at: new Date("2026-01-01T00:00:00.000Z"), updated_by_name: null };
  db.failOn = [];
  db.connectFails = false;
  db.snapshot = null;
  db.log = [];
  db.staff = null;
  db.dismissal = null;
  db.dismissAfterClaim = false;
}

/** Task 10.25 — the id of `provetInvoice`'s ordinary invoice. */
const ORDINARY_INVOICE_ID = "PROVET-INV-1";
/** Task 10.25 — the payload of the last `makeRequest`, for `drawerRows`. */
let sentItems: { code: string; taxed_price?: number }[] = [];

/**
 * Task 10.25 — the `/invoicerow/` rows the drawer would have built the last
 * request's payload from: one row per line, its item the Provet code mapped
 * to the line's Siigo code in `db.items`, its `sum_total` the line's amount
 * (0 for a gift). The rows belong to `provetInvoice`'s ordinary invoice and
 * are served only when it is asked for (never for a credit note's read). A
 * suite that cares about the rows (C-19, 10.25) serves its own.
 */
async function drawerRows(ids: ReadonlyArray<string | null | undefined>) {
  if (!ids.includes(ORDINARY_INVOICE_ID)) return [];
  const mapping = (Array.isArray(db.items) ? db.items : []) as { provetCode: string; siigoProductId: string | null; siigoProductCode?: string }[];
  return sentItems.map((line, i) => ({
    url: `https://provet.test/invoicerow/${900 + i}/`,
    invoice: ORDINARY_INVOICE_ID,
    item: mapping.find((m) => m.siigoProductId !== null && m.siigoProductCode === line.code)?.provetCode ?? `unmapped-${line.code}`,
    name: `fila ${i}`,
    quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0,
    sum_total: line.taxed_price ?? 0, sum: 0, sum_vat: 0, credited_invoicerow: null,
  }));
}

function makeRequest(body: unknown, idempotencyKey?: string, cookie = sessionCookie): NextRequest {
  sentItems = (body as { payload?: { items?: typeof sentItems } } | null)?.payload?.items ?? [];
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (idempotencyKey) headers["X-Idempotency-Key"] = idempotencyKey;
  return requestWithCookie("http://localhost/api/invoices", cookie, { method: "POST", headers, body: JSON.stringify(body) });
}

/** Task 2.5 — every pre-claim call receives the request deadline. */
const anyDeadline = expect.objectContaining({ remainingMs: expect.any(Function) });

const validBody = { documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID, expectedTotal: EXPECTED_TOTAL, payload: validPayload };

/**
 * C-12 — minimal fake ProvetInvoiceRaw, standing in for what
 * `fetchInvoicesForConsultation` returns. `total_with_vat` here is what the
 * route now actually checks the payload against — NOT `expectedTotal` in the
 * request body, which C-12 makes irrelevant to the outcome.
 */
function provetInvoice(consultationId: string, totalWithVat: number) {
  return {
    id: ORDINARY_INVOICE_ID, url: null, status: "3", total: totalWithVat, total_vat: 0,
    total_with_vat: totalWithVat, consultation: consultationId, credit_note: false, countersale: false,
    original_consultation: null, client: null, invoice_number: DOCUMENT_KEY,
  };
}

/**
 * Task 2.8 — what `fetchCreditNotesForConsultation` returns when Provet's
 * `credit_note__is=true` page holds `served`: its client-side join (credit
 * note AND `original_consultation` → the consultation), so a fixture that
 * would never survive the real fetcher cannot reach the route either.
 */
function serveCreditNotes(served: ProvetInvoiceRaw[]) {
  vi.mocked(fetchCreditNotesForConsultation).mockImplementation(async (consultationId) =>
    served.filter((i) => i.credit_note === true && extractId(i.original_consultation) === consultationId),
  );
}

/**
 * Task 10.7 — runs every timer at once and reports its delay to `onWait` (a
 * fake clock), so a Siigo 429 wait costs no real time. Restore after use.
 */
function instantTimers(onWait: (ms: number) => void = () => {}) {
  return vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
    onWait(ms ?? 0);
    fn();
    return 0 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout);
}

/**
 * Task 3.3 (§7.2-A7) — every suite below runs twice: with an audit writer that
 * THROWS and with one that never answers. Their assertions are unchanged, so
 * the status, the body and the claim state cannot depend on the audit.
 */
describe.each(["throws", "hangs"] as const)("audit writer %s", (mode) => {
  beforeEach(() => {
    audit.mode = mode;
  });

  describe("POST /api/invoices", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      // C-18. The credit-note fetch (task 2.8: `fetchCreditNotesForConsultation`,
      // formerly the unfiltered `fetchInvoices`) is called on EVERY request, not
      // only when `netConfirmed` is true — default to "no credit note anywhere"
      // so tests unrelated to C-18/C-15 don't need to know about it. Tests that
      // DO care override this explicitly.
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });

    it("returns the Siigo response on success and pins the claim to the emitted invoice", async () => {
      const siigoResponse = { id: "INV-1", number: 123, cufe: "CUFE-123", status: "Accepted" as const, observations: undefined };
      vi.mocked(submitInvoice).mockResolvedValue(siigoResponse);

      const res = await POST(makeRequest(validBody, "IDEMKEY123"));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toEqual({ ...siigoResponse, history: expect.objectContaining({ persisted: true }) });
      expect(submitInvoice).toHaveBeenCalledWith(
        expect.objectContaining({ ...validPayload, observations: expect.stringContaining(`Consulta Provet #${DOCUMENT_KEY} · `) }),
        mockAccessToken, mockPartnerId, "IDEMKEY123", 120_000,
      );
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-1" });
    });

    // Plan V · V2.3 (D-1/D-3) — the key the request names is checked against the invoice Provet returns now.
    it("V2.3: claim, history row and Siigo marker take the document key; Provet is read by consultation", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-K", number: 7, cufe: "C", status: "Accepted" as const, observations: undefined });
      expect((await POST(makeRequest(validBody, "IDEMKEYK"))).status).toBe(200);
      expect(fetchInvoicesForConsultation).toHaveBeenCalledWith(CONSULTATION_ID, expect.anything(), anyDeadline);
      expect(claims.has(CONSULTATION_ID)).toBe(false);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-K" });
      expect([...db.invoices.values()].flat()).toContain(DOCUMENT_KEY);
      expect([...db.invoices.values()].flat()).not.toContain(CONSULTATION_ID);
    });

    it.each([
      ["another invoice id", { invoiceId: "PROVET-INV-2" }],
      ["another number", { documentKey: "11260009912" }],
    ])("V2.3: a request naming %s than Provet's → 409, no claim, no Siigo", async (_l, over) => {
      const res = await POST(makeRequest({ ...validBody, ...over }));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("provet_document_mismatch");
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it.each([
      ["the old request (consultation id only)", { documentKey: undefined, invoiceId: undefined }],
      ["a draft key", { documentKey: "borrador-18" }],
      ["a consultation-without-invoice key", { documentKey: `consulta-9911` }],
    ])("V2.3: %s → 400 before Provet, Siigo or any claim", async (_l, over) => {
      const res = await POST(makeRequest({ ...validBody, ...over }));
      expect(res.status).toBe(400);
      expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    // Plan V · V1.5 (D-3) — a counter sale: no consultation, read by its invoice id; NC by invoice (V8.5).
    describe("V1.5: counter sale (venta de mostrador)", () => {
      /** Provet invoice ids are numeric: `fetchInvoicesByIdOneByOne` and the sale path refuse anything else. */
      const SALE_ID = "4400";
      const saleBody = { ...validBody, invoiceId: SALE_ID, consultationId: null };
      const sale = (over: Record<string, unknown> = {}) =>
        ({ ...provetInvoice("", EXPECTED_TOTAL), id: SALE_ID, consultation: null, countersale: true, invoice_date: "2026-11-20T10:00:00-05:00", ...over }) as ProvetInvoiceRaw;
      const saleNc = (id: string, over: Record<string, unknown> = {}) =>
        ({ ...sale(), id, url: `https://provet.test/invoice/${id}/`, credit_note: true, total_with_vat: -EXPECTED_TOTAL, invoice_number: "11260000555",
          credit_note_original_invoice: `https://provet.test/invoice/${SALE_ID}/`, ...over }) as ProvetInvoiceRaw;
      beforeEach(() => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale()]);
        vi.mocked(fetchCreditNotes).mockResolvedValue([]);
        // The drawer's rows, under the sale's id (plus one of another invoice the route must drop).
        vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(async (ids) =>
          ids.includes(SALE_ID)
            ? [...(await drawerRows([ORDINARY_INVOICE_ID])).map((r) => ({ ...r, invoice: SALE_ID })), { ...(await drawerRows([ORDINARY_INVOICE_ID]))[0], invoice: "77" }]
            : [],
        );
      });
      async function refused(body: unknown, status: number, code: string): Promise<string> {
        const res = await POST(makeRequest(body));
        const json = await res.json();
        expect(res.status).toBe(status);
        expect(json.error.code).toBe(code);
        expect(claims.size).toBe(0);
        expect(getSiigoAccessToken).not.toHaveBeenCalled();
        expect(submitInvoice).not.toHaveBeenCalled();
        expect(db.invoices.size).toBe(0);
        return json.error.message as string;
      }

      it("emits: read by invoice id (never by consultation), claim, history and marker take the number", async () => {
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-S", number: 9, cufe: "C", status: "Accepted" as const, observations: undefined });
        const res = await POST(makeRequest(saleBody, "IDEMKEYS"));
        expect(res.status).toBe(200);
        expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
        expect(fetchCreditNotesForConsultation).not.toHaveBeenCalled();
        expect(fetchInvoicesByIdOneByOne).toHaveBeenCalledWith([SALE_ID], expect.anything(), anyDeadline);
        expect(fetchCreditNotes).toHaveBeenCalledTimes(1);
        expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith([SALE_ID], expect.anything(), anyDeadline);
        expect(submitInvoice).toHaveBeenCalledWith(
          expect.objectContaining({ ...validPayload, observations: expect.stringContaining(`Provet #${DOCUMENT_KEY} · `) }),
          mockAccessToken, mockPartnerId, "IDEMKEYS", 120_000,
        );
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-S" });
        expect([...db.invoices.values()].flat()).toContain(DOCUMENT_KEY);
      });

      it("a Provet NC of the sale (by credit_note_original_invoice) → 409, even with netConfirmed", async () => {
        vi.mocked(fetchCreditNotes).mockResolvedValue([saleNc("4401")]);
        for (const netConfirmed of [false, true]) {
          const message = await refused({ ...saleBody, netConfirmed }, 409, "counter_sale_has_credit_note");
          expect(message).toContain(DOCUMENT_KEY);
          expect(message).toContain("#4401");
        }
      });

      it("an NC of another invoice does not block the sale", async () => {
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-S2", number: 10, cufe: "C", status: "Accepted" as const, observations: undefined });
        vi.mocked(fetchCreditNotes).mockResolvedValue([saleNc("4402", { credit_note_original_invoice: "https://provet.test/invoice/77/" })]);
        expect((await POST(makeRequest(saleBody))).status).toBe(200);
      });

      it.each([
        ["a consultation's invoice sent as a sale", { countersale: false, consultation: CONSULTATION_ID }],
        ["another number", { invoice_number: "11260009912" }],
      ])("%s → 409 provet_document_mismatch, no NC read, no claim", async (_l, over) => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale(over)]);
        expect(await refused(saleBody, 409, "provet_document_mismatch")).toContain("venta de mostrador");
        expect(fetchCreditNotes).not.toHaveBeenCalled();
      });

      it("a non-numeric invoice id → 409 provet_document_mismatch before any Provet read (never a 502)", async () => {
        await refused({ ...saleBody, invoiceId: "PROVET-INV-1" }, 409, "provet_document_mismatch");
        expect(fetchInvoicesByIdOneByOne).not.toHaveBeenCalled();
      });

      it("a sale gone from Provet (404) → 409 provet_document_mismatch", async () => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([]);
        await refused(saleBody, 409, "provet_document_mismatch");
      });

      it("a sale not Finalized → 409 provet_invoice_not_finalized", async () => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale({ status: "0" })]);
        expect(await refused(saleBody, 409, "provet_invoice_not_finalized")).toContain(`venta de mostrador ${DOCUMENT_KEY}`);
      });

      it("finalized before the cutoff → 409 before_billing_start, in sale words", async () => {
        db.settings = { billing_start_at: new Date("2026-11-21T13:00:00.000Z"), updated_at: new Date("2026-10-20T00:00:00.000Z"), updated_by_name: "Jean" };
        const message = await refused(saleBody, 409, "before_billing_start");
        expect(message).toContain(`venta de mostrador ${DOCUMENT_KEY}`);
        expect(message).not.toContain("consulta");
        expect(message).toContain("la factura no quedó bloqueada");
        expect(fetchCreditNotes).not.toHaveBeenCalled();
      });

      it("a payload that does not add up to the sale's total_with_vat → 400 total_mismatch (netConfirmed skips nothing)", async () => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale({ total_with_vat: EXPECTED_TOTAL + 1 })]);
        await refused({ ...saleBody, netConfirmed: true }, 400, "total_mismatch");
      });

      it("no total_with_vat → 409 provet_total_missing", async () => {
        vi.mocked(fetchInvoicesByIdOneByOne).mockResolvedValue([sale({ total_with_vat: null })]);
        await refused(saleBody, 409, "provet_total_missing");
      });

      it("a consultation request is never read as a sale", async () => {
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-C", number: 11, cufe: "C", status: "Accepted" as const, observations: undefined });
        vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
        expect((await POST(makeRequest(validBody))).status).toBe(200);
        expect(fetchInvoicesByIdOneByOne).not.toHaveBeenCalled();
        expect(fetchCreditNotes).not.toHaveBeenCalled();
      });
    });

    it("returns 409 and never calls Siigo when the consultation was already invoiced", async () => {
      claims.set(DOCUMENT_KEY, { status: "emitted", invoice_id: "INV-EXISTING", claimed_at: new Date(), last_error: null });

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("consultation_already_claimed");
      expect(json.error.message).toContain("INV-EXISTING");
      expect(json.error.message).toContain("No se emitió una segunda factura");
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("serializes two concurrent requests for the same consultation: exactly one reaches Siigo", async () => {
      let resolveSiigo: ((v: unknown) => void) | undefined;
      const inFlight = new Promise((resolve) => { resolveSiigo = resolve; });
      vi.mocked(submitInvoice).mockImplementation(async () => {
        await inFlight;
        return { id: "INV-RACE", number: 1, cufe: "CUFE-RACE", status: "Accepted" as const, observations: undefined };
      });

      // Both devices fire before either has finished talking to Siigo.
      const first = POST(makeRequest(validBody, "IDEMKEYAAA"));
      const second = POST(makeRequest(validBody, "IDEMKEYBBB"));
      await Promise.resolve();
      resolveSiigo?.(null);

      const [resA, resB] = await Promise.all([first, second]);
      const statuses = [resA.status, resB.status].sort();

      expect(statuses).toEqual([200, 409]);
      expect(submitInvoice).toHaveBeenCalledTimes(1);

      const conflicted = resA.status === 409 ? resA : resB;
      expect((await conflicted.json()).error.code).toBe("consultation_already_claimed");
    });

    it("returns 409 for a later request once the consultation is already emitted", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-2", number: 2, cufe: "C", status: "Accepted" as const, observations: undefined });
      expect((await POST(makeRequest(validBody))).status).toBe(200);
      expect((await POST(makeRequest(validBody))).status).toBe(409);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
    });

    it("returns 400 for a Zod-invalid payload and takes no claim", async () => {
      const res = await POST(makeRequest({ documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID, expectedTotal: EXPECTED_TOTAL, payload: { ...validPayload, seller: -1 } }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    /** Task 9.5 — the server's own check of the buyer's identification (hallazgo D). */
    const company = { person_type: "Company", branch_office: 0, name: ["Veterinaria Los Andes S.A.S."], address: { address: "Calle 1 # 2-3", city: { country_code: "Co", state_code: "08", city_code: "08001" } }, fiscal_responsibilities: [{ code: "R-99-PN" }] } as const;
    it.each([
      ["an id_type outside the catalog", { ...validPayload.customer, id_type: "99" }],
      ["a NIT whose check_digit is wrong", { ...company, id_type: "31", identification: "900123456", check_digit: "1" }],
      ["a NIT without check_digit", { ...company, id_type: "31", identification: "900123456" }],
      ["a CC with letters", { ...validPayload.customer, id_type: "13", identification: "12345A678" }],
      // Task 9.10 — address/city/responsibility from the closed lists only.
      ["a customer without address", { ...validPayload.customer, address: undefined }],
      ["a city outside the list", { ...validPayload.customer, address: { address: "Calle 1", city: { country_code: "Co", state_code: "76", city_code: "76001" } } }],
      ["a fiscal responsibility outside the list", { ...validPayload.customer, fiscal_responsibilities: [{ code: "R-99-XX" }] }],
    ])("returns 400 for %s, before the claim and before Provet or Siigo", async (_label, customer) => {
      const res = await POST(makeRequest({ ...validBody, payload: { ...validPayload, customer } }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(claims.size).toBe(0);
      expect(getProvetAccessToken).not.toHaveBeenCalled();
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    /** Task 10.13 — `mail.send` only for a stamped document with a contact (§12.2-E). */
    it.each([
      ["mail.send true with stamp.send false", { ...validPayload, stamp: { send: false }, mail: { send: true } }],
      ["mail.send true without a customer contact", { ...validPayload, stamp: { send: true }, mail: { send: true }, customer: { ...validPayload.customer, contacts: undefined } }],
    ])("returns 400 for %s, before the claim and before Provet or Siigo", async (_label, payload) => {
      const res = await POST(makeRequest({ ...validBody, payload }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(claims.size).toBe(0);
      expect(getProvetAccessToken).not.toHaveBeenCalled();
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("emits a NIT with its correct check_digit exactly as before", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-NIT", number: 9, cufe: "C", status: "Accepted" as const, observations: undefined });
      const customer = { ...company, id_type: "31", identification: "900123456", check_digit: "8" };

      const res = await POST(makeRequest({ ...validBody, payload: { ...validPayload, customer } }));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledWith(expect.objectContaining({ customer }), mockAccessToken, mockPartnerId, expect.any(String), 120_000);
    });

    it("returns 400 total_mismatch when the payload lines do not add up to Provet's header total", async () => {
      // Invoice 12 of the live tenant, in the shape it reaches the route:
      // Provet's header says 158.28, the lines built from the filtered rows say
      // 187.50. Neither may be stamped. Provet's total is now independently
      // fetched (C-12) — expectedTotal in the body is no longer what's compared.
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 158.28)]);
      const res = await POST(makeRequest({
        documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID,
        expectedTotal: 158.28,
        payload: siigoInvoicePayloadSchema.parse({
          ...validPayload,
          items: [
            { code: "SERV-CG-01", description: "Consulta general", quantity: 1, taxed_price: 100 },
            { code: "SERV-AMX-01", description: "Amoxicillin 250mg", quantity: 1, taxed_price: 87.5 },
          ],
          payments: [{ id: 5636, value: 187.5 }],
        }),
      }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("total_mismatch");
      expect(json.error.message).toContain("158.28");
      expect(json.error.message).toContain("187.50");
      // The check runs BEFORE the claim is taken and before Siigo is touched:
      // a refused request must not wedge the consultation in `unknown`.
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("catches the mismatch across several lines, not just a single wrong one", async () => {
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 300)]);
      const res = await POST(makeRequest({
        documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID,
        expectedTotal: 300,
        payload: siigoInvoicePayloadSchema.parse({
          ...validPayload,
          items: [
            { code: "A", description: "A", quantity: 2, taxed_price: 100 },
            { code: "B", description: "B", quantity: 3, taxed_price: 33.34 },
          ],
          payments: [{ id: 5636, value: 300.02 }],
        }),
      }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("total_mismatch");
    });

    it("accepts cent-level float drift, because both sides are compared as whole cents", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-DRIFT", number: 1, cufe: "CUFE-DRIFT", status: "Accepted" as const, observations: undefined });
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 0.3)]);
      const res = await POST(makeRequest({
        documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID,
        expectedTotal: 0.3,
        payload: siigoInvoicePayloadSchema.parse({
          ...validPayload,
          items: [
            { code: "A", description: "A", quantity: 1, taxed_price: 0.1 },
            { code: "B", description: "B", quantity: 1, taxed_price: 0.2 },
          ],
          payments: [{ id: 5636, value: 0.3 }],
        }),
      }));
      expect(res.status).toBe(200);
    });

    it("refuses a VAT-exclusive `price` payload rather than comparing it wrongly", async () => {
      const res = await POST(makeRequest({
        documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID,
        expectedTotal: 80000,
        payload: siigoInvoicePayloadSchema.parse(mockSiigoInvoicePayloads[0]),
      }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("total_mismatch");
      expect(json.error.message).toContain("taxed_price");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    describe("task 10.22 — a gift line (H-18) counts as 0 in the Provet total check", () => {
      const paid = { code: "SERV-CG-01", description: "Consulta General Veterinaria", quantity: 1, taxed_price: 80000 };
      const gift = { code: "B", description: "Obsequio", quantity: 1, price: 0, tax_base: 50000, taxpayer: "Company" };
      const withItems = (items: unknown[]) => ({ ...validBody, payload: { ...validPayload, items } });

      it("a paid line plus a gift line passes the check and reaches Siigo", async () => {
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-GIFT", number: 2, cufe: "CUFE-GIFT", status: "Accepted" as const, observations: undefined });
        const res = await POST(makeRequest(withItems([paid, gift])));

        expect(res.status).toBe(200);
        expect(vi.mocked(submitInvoice).mock.calls[0][0].items).toEqual([paid, gift]);
      });

      it("a gift line does not excuse a header mismatch: Provet's total ≠ the paid lines ⇒ still refused", async () => {
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 130000)]);
        const res = await POST(makeRequest({ ...withItems([paid, gift]), expectedTotal: 130000 }));
        const json = await res.json();

        expect(res.status).toBe(400);
        expect(json.error.code).toBe("total_mismatch");
        expect(json.error.message).toContain("130000.00");
        expect(json.error.message).toContain("80000.00");
        expect(claims.size).toBe(0);
        expect(submitInvoice).not.toHaveBeenCalled();
      });

      it("a line with price > 0 and no taxed_price is still refused, gift or not beside it", async () => {
        const exclusive = { code: "A", description: "A", quantity: 1, price: 80000 };
        const res = await POST(makeRequest(withItems([exclusive, gift])));
        const json = await res.json();

        expect(res.status).toBe(400);
        expect(json.error.code).toBe("total_mismatch");
        expect(json.error.message).toContain("taxed_price");
        expect(claims.size).toBe(0);
        expect(submitInvoice).not.toHaveBeenCalled();
      });

      it("a gift whose IVA falls on the customer (taxpayer: Customer) is not counted as 0: refused", async () => {
        const res = await POST(makeRequest(withItems([paid, { ...gift, taxpayer: "Customer" }])));
        const json = await res.json();

        expect(res.status).toBe(400);
        expect(json.error.code).toBe("total_mismatch");
        expect(json.error.message).toContain("taxed_price");
        expect(claims.size).toBe(0);
        expect(submitInvoice).not.toHaveBeenCalled();
      });

      it("price: 0 together with taxed_price is refused as today (schema: exactly one of the two)", async () => {
        const res = await POST(makeRequest(withItems([{ ...paid, price: 0, tax_base: 50000, taxpayer: "Company" }])));

        expect(res.status).toBe(400);
        expect((await res.json()).error.code).toBe("invalid_payload");
        expect(claims.size).toBe(0);
        expect(submitInvoice).not.toHaveBeenCalled();
      });
    });

    it("returns 400 when expectedTotal is missing: the check cannot be skipped by omission", async () => {
      const res = await POST(makeRequest({ documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID, payload: validPayload }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(json.error.message).toContain("expectedTotal");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("returns 400 when consultationId is missing, so an unlinked invoice can never be stamped", async () => {
      // `expectedTotal` is supplied so the only thing wrong with this request is
      // the missing consultationId — otherwise the test would pass for the wrong
      // reason once the C-11/D field became mandatory.
      const res = await POST(makeRequest({ expectedTotal: EXPECTED_TOTAL, payload: validPayload }));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_payload");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("returns 502 with a Spanish message when SiigoAuthError is thrown, and takes no claim", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValue(new SiigoAuthError("missing_credentials", "SIIGO_USERNAME no configurada."));

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("missing_credentials");
      expect(json.error.message).toContain("Error de autenticación");
      expect(json.error.message).not.toContain("SIIGO_USERNAME");
      expect(claims.size).toBe(0);
    });

    it("releases the claim on a Siigo 4xx rejection, so staff can correct the data and retry", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("invalid_identification", "NIT invalido", 400));

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("invalid_identification");
      expect(json.error.message).toBe("NIT invalido");
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("releases the claim on a Siigo rate-limit error (429 creates no document)", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("requests_limit", "Límite excedido.", 429));
      const timers = instantTimers();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

      let res: Response;
      try {
        res = await POST(makeRequest(validBody));
      } finally {
        timers.mockRestore();
        warn.mockRestore();
      }

      // Task 10.7 — the server waited twice before giving up.
      expect(submitInvoice).toHaveBeenCalledTimes(3);
      expect(res.status).toBe(429);
      expect((await res.json()).error.code).toBe("requests_limit");
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("KEEPS the claim as `unknown` on a status-less network failure — a dropped connection is not proof the invoice was not created", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure while reaching the Siigo API."));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("service_unavailable");
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    it("KEEPS the claim as `unknown` on a Siigo timeout, and blocks a blind retry with 409", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió en 120s."));

      expect((await POST(makeRequest(validBody))).status).toBe(502);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });

      const retry = await POST(makeRequest(validBody));
      expect(retry.status).toBe(409);
      expect((await retry.json()).error.message).toContain("no se pudo confirmar");
    });

    it("KEEPS the claim as `unknown` when Siigo returns 5xx", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("default", "Siigo request failed with HTTP 500.", 500));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(500);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    it("KEEPS the claim as `unknown` when the Siigo response body fails validation after a successful POST", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new Error("Invalid response shape"));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(500);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      // F-02 — an unclassified error's own text stays in the server log (and the claim's last_error).
      expect((await res.json()).error.message).not.toContain("Invalid response shape");
      expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("Invalid response shape");
    });

    it("F-02 — a body that is not JSON is a 400 invalid_payload before anything is read or claimed", async () => {
      const res = await POST(requestWithCookie("http://localhost/api/invoices", sessionCookie, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{no-json",
      }));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_payload");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    /**
     * Audit 2026-11-04 (F-03). Siigo answered 2xx — it CREATED the invoice — but
     * the body failed the response schema (the first real `stamp` with CUFE, P-1,
     * has never been seen). The listing may not show the invoice 2 s later; before
     * the fix a `null` reconciliation sent a SECOND POST with a fresh key: a
     * second DIAN-stamped invoice for the same consultation. The test above never
     * counted the POSTs, so it passed with two.
     */
    it("F-03 — a 2xx with an unreadable body is NEVER re-sent, even when the listing does not show the invoice yet", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(
        new SiigoResponseUnreadableError("response_unreadable", "/v1/invoices", "INV-CREATED"),
      );
      vi.mocked(reconcileInvoice).mockResolvedValue(null);

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(502);
      expect(json.error.code).toBe("emission_created_unreadable");
      expect(json.error.message).toMatch(/SÍ existe/);
      expect(json.error.message).toContain("INV-CREATED");
      const claim = claims.get(DOCUMENT_KEY);
      expect(claim).toMatchObject({ status: "unknown" });
      // The reconciler's document-seen guard (`DOCUMENT_SEEN`) must read it: never released as absent.
      expect(claim?.last_error).toMatch(/SÍ existe/);
      expect(claim?.last_error).toMatch(/NO la reemita/);
    });

    it("F-03 — a 2xx with an unreadable body that the reconciliation DOES find is reported as the emission", async () => {
      const found = { id: "INV-CREATED", number: 77, cufe: "CUFE-77", status: "Accepted" as const, observations: undefined };
      vi.mocked(submitInvoice).mockRejectedValue(
        new SiigoResponseUnreadableError("response_unreadable", "/v1/invoices", "INV-CREATED"),
      );
      vi.mocked(reconcileInvoice).mockResolvedValue(found);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-CREATED" });
    });

    it("lets an ANNULLED consultation be invoiced again — voiding an invoice so a corrected one can be issued is the point of a credit note", async () => {
      claims.set(DOCUMENT_KEY, { status: "annulled", invoice_id: "NC-5", claimed_at: new Date(), last_error: null });
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-REBILL", number: 9, cufe: "CUFE-9", status: "Accepted" as const, observations: undefined });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-REBILL" });
    });

    it("still blocks a second device while the re-billing of an annulled consultation is in flight", async () => {
      claims.set(DOCUMENT_KEY, { status: "annulled", invoice_id: "NC-6", claimed_at: new Date(), last_error: null });
      let resolveSiigo: ((v: unknown) => void) | undefined;
      const inFlight = new Promise((resolve) => { resolveSiigo = resolve; });
      vi.mocked(submitInvoice).mockImplementation(async () => {
        await inFlight;
        return { id: "INV-REBILL-RACE", number: 10, cufe: "C", status: "Accepted" as const, observations: undefined };
      });

      const first = POST(makeRequest(validBody, "IDEMKEYCCC"));
      const second = POST(makeRequest(validBody, "IDEMKEYDDD"));
      await Promise.resolve();
      resolveSiigo?.(null);

      const [resA, resB] = await Promise.all([first, second]);
      expect([resA.status, resB.status].sort()).toEqual([200, 409]);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
    });

    it("reports SUCCESS when Siigo 500s but the document turns out to exist — only the response was lost", async () => {
      // Measured on the Siigo sandbox: ~1 POST in 10 returns HTTP 500 with an
      // identical payload. Without this, 10% of emissions wedge a consultation.
      const stamped = { id: "INV-RECON", number: 42, cufe: "CUFE-R", status: "Accepted" as const, observations: undefined };
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockResolvedValue(stamped);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ...stamped, history: expect.objectContaining({ persisted: true }) });
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-RECON" });
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      // Task 10.8 — the lookup may wait once on a 429, keeping one read's worth of the deadline.
      const wait = vi.mocked(reconcileInvoice).mock.calls[0][5];
      expect(wait).toBeInstanceOf(RateLimitWait);
      expect(wait?.reserveMs).toBe(10_000);
    });

    it("retries with a FRESH idempotency key once Siigo confirms nothing was created", async () => {
      // Siigo records an idempotency key even on a failed request and rejects
      // its reuse with 400 documents_service, so the retry must not reuse it.
      vi.mocked(submitInvoice)
        .mockRejectedValueOnce(new SiigoApiError("unhandled_error", "Unhandled error", 500))
        .mockResolvedValueOnce({ id: "INV-2ND", number: 43, cufe: "C", status: "Accepted" as const, observations: undefined });
      vi.mocked(reconcileInvoice).mockResolvedValue(null);

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      const firstKey = vi.mocked(submitInvoice).mock.calls[0][3];
      const secondKey = vi.mocked(submitInvoice).mock.calls[1][3];
      expect(firstKey).toBe("IDEMKEYFIRST");
      expect(secondKey).not.toBe(firstKey);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-2ND" });
    });

    it("keeps the SAME marker on the retry, so the second reconciliation can still find it", async () => {
      vi.mocked(submitInvoice)
        .mockRejectedValueOnce(new SiigoApiError("unhandled_error", "Unhandled error", 500))
        .mockResolvedValueOnce({ id: "INV-2ND", number: 43, cufe: "C", status: "Accepted" as const, observations: undefined });

      await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      const obsA = (vi.mocked(submitInvoice).mock.calls[0][0] as { observations?: string }).observations;
      const obsB = (vi.mocked(submitInvoice).mock.calls[1][0] as { observations?: string }).observations;
      expect(obsA).toBe(obsB);
      expect(obsA).toContain("FEV:IDEMKEYFIRST");
    });

    it("falls back to `unknown` when the retry also fails and the document still cannot be found", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockResolvedValue(null);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(500);
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    it("does NOT retry when the reconciliation lookup itself fails — a failed check is not evidence of absence", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockRejectedValue(new SiigoApiError("service_unavailable", "No se pudo verificar."));

      const res = await POST(makeRequest(validBody));

      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(502);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    it("a reconciliation TIMEOUT is unresolved: no retry, claim stays `unknown`, never released", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió."));

      const res = await POST(makeRequest(validBody));

      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(502);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    describe("task 6.3: a failed verification lookup never releases the claim (§8.1-D)", () => {
      let errSpy: ReturnType<typeof vi.spyOn>;
      beforeEach(() => { errSpy = vi.spyOn(console, "error").mockImplementation(() => {}); });
      afterEach(() => errSpy.mockRestore());

      // What `fetchListPage`/`getInvoiceBody` throw on a non-2xx: code `default`, the GET's status.
      const getFailures = [429, 401, 404] as const;

      it.each(getFailures)("GET %i after an ambiguous POST #1 → claim `unknown`, 0 DELETE, no retry", async (status) => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
        vi.mocked(reconcileInvoice).mockRejectedValue(new SiigoApiError("default", `La verificación en Siigo falló (HTTP ${status}).`, status));

        const res = await POST(makeRequest(validBody));
        const json = await res.json();

        expect(res.status).toBe(502);
        expect(json.error.code).toBe("emission_unverified");
        expect(json.error.message).toContain(`HTTP ${status}`);
        expect(json.error.message).toContain("Siigo falló al emitir (Unhandled error)");
        expect(submitInvoice).toHaveBeenCalledTimes(1);
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
        expect(claims.get(DOCUMENT_KEY)?.last_error).toContain(`HTTP ${status}`);
        expect(db.log).not.toContain("DELETE FROM invoice_claims");
      });

      it.each(getFailures)("GET %i after an ambiguous POST #2 → claim `unknown`, 0 DELETE, no third POST", async (status) => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
        vi.mocked(reconcileInvoice)
          .mockResolvedValueOnce(null)
          .mockRejectedValueOnce(new SiigoApiError("default", `La verificación en Siigo falló (HTTP ${status}).`, status));

        const res = await POST(makeRequest(validBody));

        expect(res.status).toBe(502);
        expect((await res.json()).error.code).toBe("emission_unverified");
        expect(submitInvoice).toHaveBeenCalledTimes(2);
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
        expect(db.log).not.toContain("DELETE FROM invoice_claims");
      });

      it("C-5 + GET 404: `duplicated_document` followed by a failed lookup keeps the claim `unknown`", async () => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("duplicated_document", "El documento ya existe.", 400));
        vi.mocked(reconcileInvoice).mockRejectedValue(new SiigoApiError("default", "La verificación en Siigo falló (HTTP 404).", 404));

        const res = await POST(makeRequest(validBody));

        expect(res.status).toBe(502);
        expect((await res.json()).error.code).toBe("emission_unverified");
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
        expect(db.log).not.toContain("DELETE FROM invoice_claims");
      });

      it("the marker was FOUND but the detail GET 404s: claim `unknown`, last_error names the id and says NOT to re-emit", async () => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
        vi.mocked(reconcileInvoice).mockRejectedValue(
          new InvoiceDetailUnreadableError({ id: "INV-9", number: 77 }, new SiigoApiError("default", "No se pudo leer la factura verificada (HTTP 404).", 404)),
        );

        const res = await POST(makeRequest(validBody));
        const json = await res.json();

        expect(res.status).toBe(502);
        expect(json.error.code).toBe("emission_unverified");
        expect(json.error.message).toContain("SÍ existe en Siigo (id INV-9, número 77)");
        expect(json.error.message).toContain("NO la reemita");
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
        expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("id INV-9");
        expect(db.log).not.toContain("DELETE FROM invoice_claims");
      });

      it("found marker with long POST and lookup errors: last_error keeps 'SÍ existe' and 'NO la reemita' after the 500-char cut", async () => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", `Siigo 500: ${"x".repeat(900)}`, 500));
        vi.mocked(reconcileInvoice).mockRejectedValue(
          new InvoiceDetailUnreadableError({ id: "INV-9", number: 77 }, new SiigoApiError("default", `detalle: ${"y".repeat(900)}`, 500)),
        );

        await POST(makeRequest(validBody));

        const lastError = claims.get(DOCUMENT_KEY)?.last_error ?? "";
        expect(lastError).toContain("SÍ existe en Siigo (id INV-9");
        expect(lastError).toContain("NO la reemita");
      });

      it("a long POST error reaches last_error shortened (100 chars) so the advice survives the 500-char cut", async () => {
        const longPost = `Siigo 500: ${"x".repeat(300)}`;
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", longPost, 500));
        vi.mocked(reconcileInvoice).mockRejectedValue(new SiigoApiError("default", "La verificación en Siigo falló (HTTP 429).", 429));

        await POST(makeRequest(validBody));

        const lastError = claims.get(DOCUMENT_KEY)?.last_error ?? "";
        expect(lastError).toContain(longPost.slice(0, 100));
        expect(lastError).not.toContain(longPost);
        expect(lastError).toContain("revise en Siigo Nube");
      });

      it("a non-Siigo failure of the lookup (unreadable answer) is unverified too, not a 400 invalid_payload", async () => {
        vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
        vi.mocked(reconcileInvoice).mockRejectedValue(new TypeError("boom"));

        const res = await POST(makeRequest(validBody));

        expect(res.status).toBe(502);
        expect((await res.json()).error.code).toBe("emission_unverified");
        expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      });
    });

    it("returns 409 and blocks when the marker matches more than one document", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockRejectedValue(new AmbiguousReconciliationError(2));

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("ambiguous_reconciliation");
      expect(json.error.message).toContain("nota crédito");
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });

    it("C-7: returns 409 (not a silent retry) when the reconciliation search is truncated — absence is unconfirmed, not proven", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("unhandled_error", "Unhandled error", 500));
      vi.mocked(reconcileInvoice).mockRejectedValue(new ReconciliationTruncatedError(5));

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("reconciliation_truncated");
      // Must NOT read like "the invoice does not exist" — that reading is
      // exactly what caused the double-emission this guard exists to prevent.
      expect(json.error.message).not.toContain("no existe");
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(submitInvoice).toHaveBeenCalledTimes(1);
    });

    it("never reconciles on a 4xx — Siigo already proved nothing was created", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("invalid_identification", "NIT invalido", 400));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(400);
      expect(reconcileInvoice).not.toHaveBeenCalled();
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("C-5: RECONCILES instead of failing immediately on `duplicated_document` — that 400 means the OPPOSITE of 'nothing was created'", async () => {
      const existing = { id: "INV-DUP", number: 99, cufe: "CUFE-DUP", status: "Accepted" as const, observations: undefined };
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("duplicated_document", "El documento ya existe.", 400));
      vi.mocked(reconcileInvoice).mockResolvedValue(existing);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ...existing, history: expect.objectContaining({ persisted: true }) });
      expect(reconcileInvoice).toHaveBeenCalled();
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-DUP" });
    });

    it("C-5: parks the claim as `unknown`, NOT released, when `duplicated_document` persists and reconciliation can't find the marker — releasing it would let a receptionist retry and genuinely double-stamp", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("duplicated_document", "El documento ya existe.", 400));
      vi.mocked(reconcileInvoice).mockResolvedValue(null);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(400);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(claims.has(DOCUMENT_KEY)).toBe(true);
    });

    it("C-5: same treatment for `already_exists` — also a 4xx that proves creation, not absence", async () => {
      const existing = { id: "INV-AE", number: 100, cufe: "CUFE-AE", status: "Accepted" as const, observations: undefined };
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("already_exists", "Ya existe.", 400));
      vi.mocked(reconcileInvoice).mockResolvedValue(existing);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-AE" });
    });

    it("C-6: a malformed Idempotency-Key is rejected BEFORE the claim is taken — no consultation is left wedged in `unknown` for a request that never touched Siigo", async () => {
      const res = await POST(makeRequest(validBody, "clave-con-guiones"));

      expect(res.status).toBe(400);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
      expect(submitInvoice).not.toHaveBeenCalled();
    });
  });

  /**
   * Task 1.5 — the internal retry is gated on the request budget (280 s). The
   * route's deadline reads `Date.now`, so a fake clock is advanced from inside
   * the mocked Siigo/Provet calls to simulate where the time went. The clock
   * starts at the real time so the session cookie still verifies.
   */
  describe("POST /api/invoices — task 1.5: retry gated on the remaining request budget", () => {
    let clock = 0;
    const advance = (ms: number) => { clock += ms; };
    const siigo500 = () => new SiigoApiError("unhandled_error", "Unhandled error", 500);

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      clock = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });
    afterEach(() => vi.mocked(Date.now).mockRestore());

    it("(a) retries when a full POST + reconciliation still fits in the remaining budget", async () => {
      // 50 s spent → 230 s left ≥ 120 s POST + 60 s reconciliation estimate (delay 0).
      vi.mocked(submitInvoice)
        .mockImplementationOnce(async () => { advance(50_000); throw siigo500(); })
        .mockResolvedValueOnce({ id: "INV-2ND", number: 43, cufe: "C", status: "Accepted" as const, observations: undefined });

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      expect(vi.mocked(submitInvoice).mock.calls[0][4]).toBe(120_000);
      expect(vi.mocked(submitInvoice).mock.calls[1][4]).toBe(120_000);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-2ND" });
    });

    it("(b) does NOT retry when it no longer fits: claim stays `unknown`, never released, with an honest Spanish message", async () => {
      // 101 s spent → 179 s left < 120 s POST + 60 s reconciliation estimate (delay 0).
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(101_000); throw siigo500(); });

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));
      const json = await res.json();

      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(reconcileInvoice).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(504);
      expect(json.error.code).toBe("emission_time_budget_exhausted");
      expect(json.error.message).toContain("no se reintentó por tiempo");
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("no se reintentó por tiempo");
    });

    it("(c) a 4xx still releases the claim, even with the budget almost spent", async () => {
      vi.mocked(submitInvoice).mockImplementationOnce(async () => {
        advance(270_000);
        throw new SiigoApiError("invalid_reference", "Cliente inexistente.", 400);
      });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(400);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(reconcileInvoice).not.toHaveBeenCalled();
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("clamps the first POST's timeout so a reconciliation still fits after it", async () => {
      // Provet ate 150 s → 130 s left − 60 s reconciliation reserve − 5 s V3.3 dismissal re-check = 65 s POST.
      vi.mocked(fetchCreditNotesForConsultation).mockImplementationOnce(async () => { advance(150_000); return []; });
      vi.mocked(submitInvoice).mockResolvedValueOnce({ id: "INV-1", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(vi.mocked(submitInvoice).mock.calls[0][4]).toBe(65_000);
    });

    it("refuses BEFORE the claim when not even a short first POST fits — nothing sent, consultation not wedged", async () => {
      // Provet ate 200 s → 80 s left − 60 s reserve = 20 s < 30 s minimum POST.
      vi.mocked(fetchCreditNotesForConsultation).mockImplementationOnce(async () => { advance(200_000); return []; });

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(503);
      expect(json.error.code).toBe("emission_not_started_time_budget");
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    /** Task 1.10 — stands in for reconcileInvoice running out of the deadline it was handed. */
    const reconcileUntilDeadline = async (_m: string, _c: string, _t: string, _p: string, deadline?: { remainingMs(): number }) => {
      advance(deadline?.remainingMs() ?? 0);
      throw new ReconciliationBudgetExhaustedError("verificar el estado de la factura");
    };

    it("passes the request deadline to the reconciliation", async () => {
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(10_000); throw siigo500(); });
      vi.mocked(reconcileInvoice).mockResolvedValueOnce({ id: "INV-R", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      const deadline = vi.mocked(reconcileInvoice).mock.calls[0][4];
      expect(deadline?.remainingMs()).toBe(270_000);
    });

    it("(1.10) budget runs out during the reconciliation after POST #1: claim `unknown`, never released, no extra POST", async () => {
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(120_000); throw siigo500(); });
      vi.mocked(reconcileInvoice).mockImplementationOnce(reconcileUntilDeadline);
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(504);
      expect(json.error.code).toBe("emission_time_budget_exhausted");
      expect(json.error.message).toContain("no quedó tiempo en la petición para verificar");
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(reconcileInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("error original del POST"), DOCUMENT_KEY, expect.any(SiigoApiError));
      errSpy.mockRestore();
    });

    it("(1.10) budget runs out during the reconciliation after POST #2: claim `unknown`, never released, no third POST", async () => {
      vi.mocked(submitInvoice)
        .mockImplementationOnce(async () => { advance(10_000); throw siigo500(); })
        .mockImplementationOnce(async () => { advance(120_000); throw siigo500(); });
      vi.mocked(reconcileInvoice)
        .mockResolvedValueOnce(null)
        .mockImplementationOnce(reconcileUntilDeadline);
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(504);
      expect(json.error.code).toBe("emission_time_budget_exhausted");
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      expect(reconcileInvoice).toHaveBeenCalledTimes(2);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("no quedó tiempo");
      errSpy.mockRestore();
    });

    it("(1.10) the invoice was FOUND but its CUFE could not be read in time: claim `unknown` whose last_error names the id and the POST error", async () => {
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(120_000); throw siigo500(); });
      vi.mocked(reconcileInvoice).mockImplementationOnce(async () => {
        throw new ReconciliationBudgetExhaustedError("leer la factura verificada", { id: "INV-9", number: 77 });
      });
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(504);
      expect(json.error.code).toBe("emission_time_budget_exhausted");
      expect(json.error.message).toContain("SÍ existe en Siigo (id INV-9, número 77)");
      expect(json.error.message).toContain("NO la reemita");
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("INV-9");
      expect(claims.get(DOCUMENT_KEY)?.last_error).toContain("Error original de Siigo: Unhandled error");
      errSpy.mockRestore();
    });

    it("a plain reconciliation timeout (own 30 s, not the deadline) keeps its previous 502 and `unknown` claim", async () => {
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(10_000); throw siigo500(); });
      vi.mocked(reconcileInvoice).mockRejectedValueOnce(new SiigoApiError("request_timeout", "Siigo no respondió."));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(502);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    });
  });

  /**
   * Task 10.7 (§12.2-C) — a Siigo 429 on the invoice POST is waited out inside
   * the request budget. Same fake clock as task 1.5; timers run at once and
   * move the clock by their delay.
   */
  describe("POST /api/invoices — task 10.7: bounded wait on a Siigo 429", () => {
    let clock = 0;
    let start = 0;
    const advance = (ms: number) => { clock += ms; };
    const siigo429 = (retryAfter?: string) => new SiigoApiError("requests_limit", "Límite excedido.", 429, retryAfter);
    const siigo500 = () => new SiigoApiError("unhandled_error", "Unhandled error", 500);
    const ok = (id: string) => ({ id, number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });
    let timers: ReturnType<typeof instantTimers>;

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      clock = Date.now();
      start = clock;
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      timers = instantTimers(advance);
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });
    afterEach(() => {
      // A persistent 429 must not leak into suites that never set `submitInvoice`.
      vi.mocked(submitInvoice).mockReset();
      timers.mockRestore();
      vi.mocked(Date.now).mockRestore();
      vi.mocked(console.warn).mockRestore();
    });

    it("429 → waits Retry-After → 200: new Idempotency-Key, same marker, claim emitted", async () => {
      vi.mocked(submitInvoice)
        .mockRejectedValueOnce(siigo429("2"))
        .mockResolvedValueOnce(ok("INV-AFTER-429"));

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      const [first, second] = vi.mocked(submitInvoice).mock.calls;
      expect(first[3]).toBe("IDEMKEYFIRST");
      expect(second[3]).not.toBe("IDEMKEYFIRST");
      expect(second[0].observations).toBe(first[0].observations);
      expect(second[0].observations).toContain("FEV:IDEMKEYFIRST");
      expect(clock - start).toBe(2_000);
      expect(reconcileInvoice).not.toHaveBeenCalled();
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-AFTER-429" });
    });

    it("429 ×3 → two waits, three POSTs, then the claim is released and the 429 returned", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(siigo429());

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(429);
      expect((await res.json()).error.code).toBe("requests_limit");
      expect(submitInvoice).toHaveBeenCalledTimes(3);
      expect(new Set(vi.mocked(submitInvoice).mock.calls.map((c) => c[3])).size).toBe(3);
      expect(reconcileInvoice).not.toHaveBeenCalled();
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("429 with no time left for a wait + short POST + reconciliation → same as before: one POST, claim released, 429", async () => {
      // 200 s gone → 80 s left < 1 s wait + 30 s POST + 60 s reconciliation.
      vi.mocked(submitInvoice).mockImplementationOnce(async () => { advance(200_000); throw siigo429(); });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(429);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(200_000);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("worst case stays inside the deadline: each retry's timeout leaves the reconciliation reserve", async () => {
      // Every POST burns its whole timeout before the 429; Retry-After at the 10 s cap.
      const remainingAtCall: number[] = [];
      vi.mocked(submitInvoice).mockImplementation(async (_p, _t, _pid, _k, timeoutMs) => {
        remainingAtCall.push(280_000 - (clock - start));
        advance(timeoutMs ?? 0);
        throw siigo429("10");
      });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(429);
      // 120 s POST → 160 s left → 10 s wait → min(120, 150 − 60) = 90 s POST → 60 s left: no third.
      expect(vi.mocked(submitInvoice).mock.calls.map((c) => c[4])).toEqual([120_000, 90_000]);
      vi.mocked(submitInvoice).mock.calls.forEach((c, i) => expect(c[4]).toBeLessThanOrEqual(remainingAtCall[i] - 60_000));
      expect(clock - start).toBeLessThanOrEqual(280_000);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("a 500 after a 429 follows the usual reconciliation by the original marker", async () => {
      vi.mocked(submitInvoice)
        .mockRejectedValueOnce(siigo429())
        .mockRejectedValueOnce(siigo500());
      vi.mocked(reconcileInvoice).mockResolvedValueOnce(ok("INV-FOUND"));

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(2);
      expect(vi.mocked(reconcileInvoice).mock.calls[0][0]).toBe("FEV:IDEMKEYFIRST");
      // F-14 — the lookup is bound to this consultation, not only to the client-chosen key.
      expect(vi.mocked(reconcileInvoice).mock.calls[0][1]).toBe(DOCUMENT_KEY);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-FOUND" });
    });

    it("a 500 after a 429 at the edge of the budget: the reconciliation still gets its reserve, claim `unknown`", async () => {
      vi.mocked(submitInvoice)
        .mockImplementationOnce(async (_p, _t, _pid, _k, timeoutMs) => { advance(timeoutMs ?? 0); throw siigo429("10"); })
        .mockImplementationOnce(async (_p, _t, _pid, _k, timeoutMs) => { advance(timeoutMs ?? 0); throw siigo500(); });
      vi.mocked(reconcileInvoice).mockImplementationOnce(async (_m, _c, _t, _p, deadline) => {
        expect(deadline?.remainingMs()).toBe(60_000);
        advance(deadline?.remainingMs() ?? 0);
        throw new ReconciliationBudgetExhaustedError("verificar el estado de la factura");
      });
      const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(504);
      expect((await res.json()).error.code).toBe("emission_time_budget_exhausted");
      expect(clock - start).toBe(280_000);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
      errSpy.mockRestore();
    });

    it("a 429 on the retry after an ambiguous 500 is waited out too (shared wait budget)", async () => {
      vi.mocked(submitInvoice)
        .mockRejectedValueOnce(siigo500())
        .mockRejectedValueOnce(siigo429())
        .mockResolvedValueOnce(ok("INV-3RD"));

      const res = await POST(makeRequest(validBody, "IDEMKEYFIRST"));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(3);
      expect(reconcileInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-3RD" });
    });

    it("a 4xx other than 429 is not waited on", async () => {
      vi.mocked(submitInvoice).mockRejectedValueOnce(new SiigoApiError("invalid_reference", "Cliente inexistente.", 400));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(400);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(clock - start).toBe(0);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });
  });

  describe("POST /api/invoices — C-12: server-side re-fetch closes the client-controlled total gap", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      // C-18. See the identical comment in the top-level `beforeEach` above.
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });

    it("the check can no longer be evaded by a client whose expectedTotal and payload merely agree with EACH OTHER — this is exactly the C-11/D gap C-12 closes", async () => {
      // Client sends payload + expectedTotal that are internally consistent
      // (both say 80000), same as C-11/D would accept. But Provet's actual
      // header for this consultation is 1 — a stale/tampered client. The
      // old check (comparing payload against the client's own expectedTotal)
      // would have passed this; the new one, comparing against a fetched
      // value, must not.
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 1)]);
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("total_mismatch");
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
    });

    it("fetches Provet's total BEFORE acquiring the claim and BEFORE touching Siigo", async () => {
      await POST(makeRequest(validBody));
      expect(fetchInvoicesForConsultation).toHaveBeenCalledWith(CONSULTATION_ID, "provet-tok-live", anyDeadline);
      expect(getSiigoAccessToken).toHaveBeenCalled();
      // Call order: Provet fetch resolves before Siigo auth is even requested.
      const provetCallOrder = vi.mocked(fetchInvoicesForConsultation).mock.invocationCallOrder[0];
      const siigoCallOrder = vi.mocked(getSiigoAccessToken).mock.invocationCallOrder[0];
      expect(provetCallOrder).toBeLessThan(siigoCallOrder);
    });

    it("returns 409 no_provet_invoice when Provet reports nothing for the consultation, and takes no claim", async () => {
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([]);
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("no_provet_invoice");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("corte C: returns 409 provet_invoice_not_finalized for a Draft Provet invoice — no rows read, no claim, no Siigo", async () => {
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([{ ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), status: "0" }]);
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("provet_invoice_not_finalized");
      expect(json.error.message).toContain("no está finalizada");
      expect(fetchInvoiceRowsForInvoices).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("F-05 — a Provet invoice without total_with_vat is refused by name (409 provet_total_missing): no claim, no Siigo, never compared against 0 or the VAT-exclusive `total`", async () => {
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([{ ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), total_with_vat: null }]);
      const res = await POST(makeRequest(validBody));
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("provet_total_missing");
      expect(json.error.message).toContain(CONSULTATION_ID);
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("returns 409 ambiguous_consultation_invoice when Provet reports more than one non-credit-note invoice — fails loud rather than guessing which is authoritative", async () => {
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
        provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL),
        provetInvoice(CONSULTATION_ID, 200),
      ]);
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(409);
      expect(json.error.code).toBe("ambiguous_consultation_invoice");
      expect(json.error.message).toContain("Provet Cloud");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("returns 502 when Provet auth fails during this check, without touching Siigo or the claims table", async () => {
      const { ProvetAuthError } = await import("@/services/provetAuth");
      vi.mocked(getProvetAccessToken).mockRejectedValue(new ProvetAuthError("missing_credentials", "PROVET_CLIENT_ID no configurada."));
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("missing_credentials");
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("returns 502 when the Provet invoice fetch itself fails, without touching Siigo or the claims table", async () => {
      const { ProvetApiError } = await import("@/services/provetApi");
      vi.mocked(fetchInvoicesForConsultation).mockRejectedValue(new ProvetApiError("service_unavailable", "No se pudo contactar la API de Provet (/invoice)."));
      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(502);
      expect(json.error.code).toBe("service_unavailable");
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/invoices — C-15: netConfirmed bypass requires a REAL credit note, verified server-side", () => {
    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, 158.28)]);
      // C-18. See the identical comment in the top-level `beforeEach` above.
      // Individual tests below override this to supply a real/fake credit note.
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });

    /** Same mismatch fixture as the C-11/D test above (158.28 header vs 187.50 lines). */
    const mismatchedBody = (netConfirmed?: boolean) => ({
      documentKey: DOCUMENT_KEY, invoiceId: ORDINARY_INVOICE_ID, consultationId: CONSULTATION_ID,
      expectedTotal: 158.28,
      payload: siigoInvoicePayloadSchema.parse({
        ...validPayload,
        items: [
          { code: "SERV-CG-01", description: "Consulta general", quantity: 1, taxed_price: 100 },
          { code: "SERV-AMX-01", description: "Amoxicillin 250mg", quantity: 1, taxed_price: 87.5 },
        ],
        payments: [{ id: 5636, value: 187.5 }],
      }),
      ...(netConfirmed !== undefined ? { netConfirmed } : {}),
    });

    function creditNoteInvoice(originalConsultationId: string) {
      return {
        id: "PROVET-NC-1", url: null, status: "3", total: -29.22, total_vat: 0,
        total_with_vat: -29.22, consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", countersale: false,
        original_consultation: originalConsultationId, client: null, invoice_number: null,
      };
    }

    it("bypasses the mismatch when netConfirmed is true AND a real credit note backs this consultation", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-NC", number: 1, cufe: "CUFE-NC", status: "Accepted" as const, observations: undefined });
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([creditNoteInvoice(CONSULTATION_ID)]);

      const res = await POST(makeRequest(mismatchedBody(true)));

      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalled();
    });

    it("still returns 400 total_mismatch when netConfirmed is true but NO invoice at all backs this consultation — a client (or a frontend bug) cannot self-certify", async () => {
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      const res = await POST(makeRequest(mismatchedBody(true)));
      const json = await res.json();

      expect(res.status).toBe(400);
      expect(json.error.code).toBe("total_mismatch");
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("still returns 400 total_mismatch when netConfirmed is true but the only invoices found are NOT credit notes", async () => {
      serveCreditNotes([provetInvoice(CONSULTATION_ID, 158.28)]);
      const res = await POST(makeRequest(mismatchedBody(true)));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("total_mismatch");
    });

    it("still returns 400 total_mismatch when netConfirmed is true but the only credit note found belongs to a DIFFERENT consultation", async () => {
      serveCreditNotes([creditNoteInvoice("some-other-consultation")]);
      const res = await POST(makeRequest(mismatchedBody(true)));
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("total_mismatch");
    });

    it("returns 409 credit_note_confirmation_required when netConfirmed is omitted (defaults false) and a real credit note exists — the human must explicitly check the box", async () => {
      // C-18. Before C-18(a), this fell through to `total_mismatch` because the
      // mixed payload never agreed with `provetTotal` either. After C-18(a), a
      // payload built from the ordinaria's rows alone WOULD agree — so this
      // check is now what blocks it, with an honest reason instead of a
      // mismatch that no longer exists.
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([creditNoteInvoice(CONSULTATION_ID)]);
      const res = await POST(makeRequest(mismatchedBody())); // no netConfirmed field at all
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_confirmation_required");
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("closes the C-18(a) gap: a hand-crafted, ordinaria-only payload that WOULD pass assertPayloadMatchesProvetTotal is still blocked when a real credit note exists and netConfirmed is false", async () => {
      // This is the exact scenario C-18(a) made newly possible: a payload built
      // from the ordinaria's rows alone (like `validBody`/`EXPECTED_TOTAL`)
      // agrees with `resolveConsultationInvoiceTotal` (both exclude credit
      // notes), so `assertPayloadMatchesProvetTotal` alone would let this
      // through. The client-side `ConsultationHasCreditNoteError`
      // (consultationQueue.ts) never runs here — this simulates a direct POST
      // that skips the drawer entirely.
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([creditNoteInvoice(CONSULTATION_ID)]);
      const res = await POST(makeRequest(validBody)); // no netConfirmed field at all
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("credit_note_confirmation_required");
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    // §8.2 — decided 2026-09-22. A native Provet credit note reversing the
    // whole consultation BEFORE its invoice exists means there was no sale:
    // nothing is emitted, and the confirmation checkbox does not change that.
    describe("full reversal before invoicing (§8.2)", () => {
      const B = "https://p.test/api/0.1";
      const ordinary = { id: "18", url: `${B}/invoice/18/`, status: "3", total: 80000, total_vat: 0, total_with_vat: EXPECTED_TOTAL, consultation: CONSULTATION_ID, credit_note: false, countersale: false, original_consultation: null, client: null, invoice_number: DOCUMENT_KEY };
      const nc = (total: number) => ({ id: "19", url: `${B}/invoice/19/`, status: "3", total, total_vat: 0, total_with_vat: total, consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", countersale: false, original_consultation: CONSULTATION_ID, client: null, invoice_number: null });
      const rows = (ncSum: number) => [
        { url: `${B}/invoicerow/48/`, invoice: `${B}/invoice/18/`, item: `${B}/item/100/`, name: "Consulta", quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: EXPECTED_TOTAL, sum: 0, sum_vat: 0, credited_invoicerow: null },
        { url: `${B}/invoicerow/49/`, invoice: `${B}/invoice/19/`, item: `${B}/item/100/`, name: "Consulta", quantity: -1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: ncSum, sum: 0, sum_vat: 0, credited_invoicerow: `${B}/invoicerow/48/` },
      ];

      it("returns 409 consultation_fully_reversed even with netConfirmed: true — Siigo is never called, no claim is taken", async () => {
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([ordinary]);
        serveCreditNotes([ordinary, nc(-EXPECTED_TOTAL)]);
        vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(rows(-EXPECTED_TOTAL));
        const res = await POST(makeRequest({ ...validBody, invoiceId: "18", netConfirmed: true }));
        const json = await res.json();
        expect(res.status).toBe(409);
        expect(json.error.code).toBe("consultation_fully_reversed");
        expect(json.error.message).toMatch(/#19/);
        expect(submitInvoice).not.toHaveBeenCalled();
        expect(claims.has(DOCUMENT_KEY)).toBe(false);
      });

      it("a PARTIAL native credit note does not block: with netConfirmed the gross invoice is emitted and the credit note follows on its own", async () => {
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([ordinary]);
        serveCreditNotes([ordinary, nc(-30000)]);
        vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue(rows(-30000));
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-P", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });
        const res = await POST(makeRequest({ ...validBody, invoiceId: "18", netConfirmed: true }));
        expect(res.status).toBe(200);
        // Task 10.25 — the ordinary invoice's rows on every request; the credit note's only now.
        expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["18"], "provet-tok-live", anyDeadline);
        expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["19"], "provet-tok-live", anyDeadline);
      });

      // Task 10.25 — was "no extra row fetch": the line binding needs the
      // ordinary invoice's rows on every request, and only those.
      it("no credit note → one row fetch, of the ordinary invoice alone", async () => {
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
        vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-O", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });
        const res = await POST(makeRequest(validBody));
        expect(res.status).toBe(200);
        expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledTimes(1);
        expect(fetchInvoiceRowsForInvoices).toHaveBeenCalledWith(["PROVET-INV-1"], "provet-tok-live", anyDeadline);
      });
    });

    it("still checks for a credit note on the ordinary (non-mismatched) path — C-18 closed the round-trip skip that made this evadable", async () => {
      // Superseded test: this used to assert the credit-note fetch was NEVER called
      // for an ordinary emission, as an explicit performance optimization
      // ("no extra Provet round-trip when there is nothing to confirm"). C-18
      // removed that optimization on purpose — see the `beforeEach` comment —
      // because it was also the security gap: after C-18(a), an ordinaria-only
      // payload for a consultation WITH a real credit note passes
      // `assertPayloadMatchesProvetTotal` too, so skipping this fetch would
      // have let a direct POST bypass the guard entirely.
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-ORD", number: 1, cufe: "CUFE-ORD", status: "Accepted" as const, observations: undefined });
      const res = await POST(makeRequest(validBody));
      expect(res.status).toBe(200);
      expect(fetchCreditNotesForConsultation).toHaveBeenCalledWith(CONSULTATION_ID, "provet-tok-live", anyDeadline);
    });
  });

  /**
   * Task 2.5 — the pre-claim phase (Provet reads + Siigo auth) consumes the
   * request deadline. Running out there is a 503 with no claim and no Siigo
   * call, never a function killed by the platform (§H 1.9). Same fake clock as
   * task 1.5.
   */
  describe("POST /api/invoices — task 2.5: pre-claim phase under the request deadline", () => {
    let clock = 0;
    const advance = (ms: number) => { clock += ms; };
    const PROVET_BASE = "https://provet.example/api/0.1";
    const claimInserts = () => queryMock.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO invoice_claims")).length;

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      clock = Date.now();
      vi.spyOn(Date, "now").mockImplementation(() => clock);
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });
    const savedBaseUrl = process.env.PROVET_BASE_URL;
    beforeEach(() => { process.env.PROVET_BASE_URL = PROVET_BASE; });
    afterEach(async () => {
      vi.mocked(Date.now).mockRestore();
      const actual = await vi.importActual<typeof import("@/services/httpTimeout")>("@/services/httpTimeout");
      vi.mocked(fetchWithTimeout).mockImplementation(actual.fetchWithTimeout);
      if (savedBaseUrl === undefined) delete process.env.PROVET_BASE_URL;
      else process.env.PROVET_BASE_URL = savedBaseUrl;
    });

    /**
     * The REAL `fetchCreditNotesForConsultation` against a Provet whose every page takes 30 s and
     * always has a `next`: only the route's deadline can stop it. The transport
     * is faked on the fake clock and honours the timeout it is handed, so a page
     * clamped to the time left times out exactly as `AbortSignal.timeout` would.
     */
    const slowProvet = (pageMs: number) => {
      let page = 0;
      return async (url: string | URL, _init: RequestInit | undefined, timeoutMs: number) => {
        if (pageMs > timeoutMs) {
          advance(timeoutMs);
          throw new HttpTimeoutError(String(url), timeoutMs);
        }
        advance(pageMs);
        page++;
        return new Response(
          JSON.stringify({ count: 999_999, next: `${PROVET_BASE}/invoice/?page=${page + 1}`, previous: null, results: [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      };
    };

    it("Provet pages eat the whole budget → 503 emission_not_started_time_budget, 0 claims, 0 Siigo calls", async () => {
      const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
      vi.mocked(fetchCreditNotesForConsultation).mockImplementationOnce(actual.fetchCreditNotesForConsultation);
      vi.mocked(fetchWithTimeout).mockImplementation(slowProvet(30_000));

      const res = await POST(makeRequest(validBody));
      const json = await res.json();

      expect(res.status).toBe(503);
      expect(json.error.code).toBe("emission_not_started_time_budget");
      // 280 s / 30 s per page: 9 pages answer; the 10th gets the 10 s left and times out at the deadline.
      expect(fetchWithTimeout).toHaveBeenCalledTimes(10);
      expect(vi.mocked(fetchWithTimeout).mock.calls[9][2]).toBe(10_000);
      expect(claimInserts()).toBe(0);
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("budget spent exactly between two pages → the next page is never requested, same 503", async () => {
      const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
      vi.mocked(fetchCreditNotesForConsultation).mockImplementationOnce(actual.fetchCreditNotesForConsultation);
      vi.mocked(fetchWithTimeout).mockImplementation(slowProvet(28_000));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("emission_not_started_time_budget");
      // 10 × 28 s = 280 s: the 11th page finds 0 s left and is refused without a request.
      expect(fetchWithTimeout).toHaveBeenCalledTimes(10);
      expect(claimInserts()).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
    });

    it("Siigo auth cut by the deadline (its clamped timeout fires with no time left) → 503, no claim", async () => {
      vi.mocked(getSiigoAccessToken).mockImplementationOnce(async (_c, deadline) => {
        advance(deadline?.remainingMs() ?? 0);
        throw new SiigoAuthError("request_timeout", "Siigo no respondió.");
      });

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("emission_not_started_time_budget");
      expect(claimInserts()).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("hands the same request deadline to every Provet read and to the Siigo auth", async () => {
      vi.mocked(fetchCreditNotesForConsultation).mockImplementationOnce(async () => { advance(100_000); return []; });
      vi.mocked(submitInvoice).mockResolvedValueOnce({ id: "INV-1", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });

      await POST(makeRequest(validBody));

      // One deadline object, created at t0: 100 s spent → 180 s left for all of them.
      const deadline = vi.mocked(getProvetAccessToken).mock.calls[0][0];
      expect(deadline?.remainingMs()).toBe(180_000);
      expect(vi.mocked(fetchInvoicesForConsultation).mock.calls[0][2]).toBe(deadline);
      expect(vi.mocked(fetchCreditNotesForConsultation).mock.calls[0][2]).toBe(deadline);
      expect(vi.mocked(getSiigoAccessToken).mock.calls[0][0]).toBeUndefined();
      expect(vi.mocked(getSiigoAccessToken).mock.calls[0][1]).toBe(deadline);
    });

    it("the rows read for a related credit note also receives the deadline", async () => {
      serveCreditNotes([
        provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL),
        { ...provetInvoice("", -10), id: "NC-1", consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID },
      ]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockRejectedValueOnce(new ProvetApiError("request_budget_exhausted", "sin tiempo"));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(503);
      expect(vi.mocked(fetchInvoiceRowsForInvoices).mock.calls[0][2]).toBe(vi.mocked(fetchCreditNotesForConsultation).mock.calls[0][2]);
      expect(claimInserts()).toBe(0);
    });

    it("Provet auth with no budget left → 503, no claim, no Siigo call", async () => {
      vi.mocked(getProvetAccessToken).mockRejectedValueOnce(new ProvetAuthError("request_budget_exhausted", "sin tiempo"));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("emission_not_started_time_budget");
      expect(claimInserts()).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
    });

    it("Siigo auth with no budget left → 503, no claim, no POST", async () => {
      vi.mocked(getSiigoAccessToken).mockRejectedValueOnce(new SiigoAuthError("request_budget_exhausted", "sin tiempo"));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("emission_not_started_time_budget");
      expect(claimInserts()).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("a Provet request_timeout with time still left stays a 502, as before", async () => {
      vi.mocked(fetchCreditNotesForConsultation).mockRejectedValueOnce(new ProvetApiError("request_timeout", "Provet no respondió."));

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(502);
      expect((await res.json()).error.code).toBe("request_timeout");
      expect(claimInserts()).toBe(0);
    });
  });

  /**
   * Task 2.8 — the emission no longer downloads `/invoice/` whole. The REAL
   * Provet fetchers run against a fake tenant behind `fetchWithTimeout`, so what
   * is counted is what would go over the wire.
   */
  describe("POST /api/invoices — task 2.8: Provet load does not grow with the tenant's invoice history", () => {
    const PROVET_BASE = "https://provet.example/api/0.1";
    const savedBaseUrl = process.env.PROVET_BASE_URL;
    const inv = (id: string, over: Partial<ProvetInvoiceRaw>): ProvetInvoiceRaw => ({
      id, url: `${PROVET_BASE}/invoice/${id}/`, status: "3", total: 0, total_vat: 0, total_with_vat: 0,
      consultation: null, credit_note: false, countersale: false, original_consultation: null, client: null, invoice_number: null, ...over,
    });
    const row = (id: string, invoiceId: string, sum: number, credited: string | null) => ({
      url: `${PROVET_BASE}/invoicerow/${id}/`, invoice: `${PROVET_BASE}/invoice/${invoiceId}/`, item: `${PROVET_BASE}/item/100/`,
      name: "Consulta", quantity: credited ? -1 : 1, price: 0, price_with_vat: 0, vat_percentage: 0,
      sum_total: sum, sum: 0, sum_vat: 0, credited_invoicerow: credited ? `${PROVET_BASE}/invoicerow/${credited}/` : null,
    });

    /**
     * `history` ordinaries of other consultations, with a 1-in-200 credit
     * note, plus this consultation's ordinary and the credit note that fully
     * reverses it. `honorFilters: false` = a Provet that accepts and ignores
     * every filter (§2.14 shows it does that for undeclared ones).
     */
    function fakeTenant(history: number, honorFilters = true, creditNoteTotal = -EXPECTED_TOTAL) {
      const invoices: ProvetInvoiceRaw[] = [];
      for (let i = 0; i < history; i++) {
        invoices.push(inv(`H${i}`, { consultation: `${PROVET_BASE}/consultation/old-${i}/`, total_with_vat: 50 }));
        if (i % 200 === 0) invoices.push(inv(`HNC${i}`, { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: `${PROVET_BASE}/consultation/old-${i}/`, total_with_vat: -50 }));
      }
      invoices.push(inv("18", { consultation: CONSULTATION_ID, total_with_vat: EXPECTED_TOTAL, invoice_number: DOCUMENT_KEY }));
      invoices.push(inv("19", { credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID, total_with_vat: creditNoteTotal }));
      const rows = [row("48", "18", EXPECTED_TOTAL, null), row("49", "19", creditNoteTotal, "48")];

      const calls: URL[] = [];
      vi.mocked(fetchWithTimeout).mockImplementation(async (input) => {
        const url = new URL(String(input));
        calls.push(url);
        const q = url.searchParams;
        let results: unknown[];
        if (url.pathname.endsWith("/invoicerow/")) {
          const ids = (q.get("invoice__in") ?? "").split(",");
          results = honorFilters ? rows.filter((r) => ids.includes(extractId(r.invoice) ?? "")) : rows;
        } else {
          results = invoices.filter((i) =>
            !honorFilters ||
            ((!q.has("consultation__is") || extractId(i.consultation) === q.get("consultation__is")) &&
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
    /** Provet's documented weight: ceil(page_size / 50) per request (docs/apis/EVIDENCIA_APIS.md §2.4). */
    const invoiceWeight = (calls: URL[]) => invoiceCalls(calls).reduce((w, u) => w + Math.ceil(Number(u.searchParams.get("page_size") ?? "50") / 50), 0);

    async function emit(history: number, honorFilters = true, creditNoteTotal = -EXPECTED_TOTAL) {
      const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
      vi.mocked(fetchInvoicesForConsultation).mockImplementation(actual.fetchInvoicesForConsultation);
      vi.mocked(fetchCreditNotesForConsultation).mockImplementation(actual.fetchCreditNotesForConsultation);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(actual.fetchInvoiceRowsForInvoices);
      const calls = fakeTenant(history, honorFilters, creditNoteTotal);
      const res = await POST(makeRequest({ ...validBody, invoiceId: "18", netConfirmed: true }));
      return { calls, status: res.status, code: (await res.json()).error?.code };
    }

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      process.env.PROVET_BASE_URL = PROVET_BASE;
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });
    afterEach(async () => {
      const actualTimeout = await vi.importActual<typeof import("@/services/httpTimeout")>("@/services/httpTimeout");
      vi.mocked(fetchWithTimeout).mockImplementation(actualTimeout.fetchWithTimeout);
      vi.mocked(fetchInvoicesForConsultation).mockReset();
      vi.mocked(fetchCreditNotesForConsultation).mockReset();
      vi.mocked(fetchInvoiceRowsForInvoices).mockReset();
      if (savedBaseUrl === undefined) delete process.env.PROVET_BASE_URL;
      else process.env.PROVET_BASE_URL = savedBaseUrl;
    });

    it("never sends an unfiltered /invoice/ request", async () => {
      const { calls, status, code } = await emit(50);
      expect(status).toBe(409);
      expect(code).toBe("consultation_fully_reversed");
      expect(invoiceCalls(calls)).toHaveLength(2);
      for (const u of invoiceCalls(calls)) {
        expect(u.searchParams.has("consultation__is") || u.searchParams.get("credit_note__is") === "true").toBe(true);
      }
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("N = 50 and N = 5,000 historical invoices → same /invoice/ calls, same weight, same outcome", async () => {
      const small = await emit(50);
      const smallCalls = invoiceCalls(small.calls).length;
      const smallWeight = invoiceWeight(small.calls);
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      const large = await emit(5_000);

      expect(invoiceCalls(large.calls)).toHaveLength(smallCalls);
      expect(invoiceWeight(large.calls)).toBe(smallWeight);
      expect(large.calls).toHaveLength(small.calls.length);
      expect([large.status, large.code]).toEqual([small.status, small.code]);
    });

    it("a Provet that ignores every filter costs more requests but reaches the same verdict (client-side filters, deduped union)", async () => {
      const honored = await emit(50);
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      const ignored = await emit(50, false);

      expect([ignored.status, ignored.code]).toEqual([honored.status, honored.code]);
      expect(ignored.code).toBe("consultation_fully_reversed");
      expect(claims.has(DOCUMENT_KEY)).toBe(false);
    });

    it("…and a partial credit note seen by BOTH reads is counted once: half the invoice is not a full reversal", async () => {
      // If Provet ignores `consultation__is`, the consultation's own read already
      // holds credit note #19; counted twice, −40,000 × 2 would reach the 80,000
      // invoice and `findFullReversal` would block a legitimate emission.
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-P", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      const honored = await emit(50, true, -40_000);
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(submitInvoice).mockResolvedValue({ id: "INV-P", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined });
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      const ignored = await emit(50, false, -40_000);

      expect(honored.status).toBe(200);
      expect(ignored.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
    });
  });

  describe("POST /api/invoices — task 4.3: the server writes the history row with the emission claim", () => {
    /** What the drawer confirmed; `paidAmount`/`identificationNumber` deliberately disagree with the payload. */
    const formSnapshot = {
      name: "María García López",
      identificationType: "CC" as const,
      identificationNumber: "999999999",
      email: "maria.garcia@email.com",
      phone: "3105550101",
      paymentMethod: "Efectivo",
      paidAmount: 1,
      netConfirmed: false,
    };
    const withHistory = { ...validBody, history: { formSnapshot, patientName: "Luna" } };
    const stamped = { id: "INV-H1", number: 501, cufe: "CUFE-H1", status: "Accepted" as const, observations: undefined };

    /** `invoices` row as inserted: [invoice_id, invoice_number, cufe, status, consultation_id, payment_method, observations, emitted_at, patient_name, form_snapshot]. */
    function storedRow(invoiceId: string) {
      const p = db.invoices.get(invoiceId);
      if (!p) return undefined;
      return {
        invoiceId: p[0], invoiceNumber: p[1], cufe: p[2], status: p[3], consultationId: p[4],
        paymentMethod: p[5], patientName: p[8], formSnapshot: p[9] === null ? null : JSON.parse(String(p[9])),
      };
    }

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(reconcileInvoice).mockResolvedValue(null);
      process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    });

    it("Siigo OK → one transaction (claim, then row) with Siigo's cufe/status and paidAmount/identification from the payload", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);

      const res = await POST(makeRequest(withHistory));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toMatchObject({ id: "INV-H1", number: 501, cufe: "CUFE-H1", status: "Accepted", history: { persisted: true } });
      expect(json.history.entry).toMatchObject({ invoiceId: "INV-H1", cufe: "CUFE-H1", status: "Accepted", paymentMethod: "Efectivo", patientName: "Luna" });
      expect(storedRow("INV-H1")).toEqual({
        invoiceId: "INV-H1", invoiceNumber: "501", cufe: "CUFE-H1", status: "Accepted", consultationId: DOCUMENT_KEY,
        paymentMethod: "Efectivo", patientName: "Luna",
        formSnapshot: { ...formSnapshot, paidAmount: 80000, identificationNumber: "1234567890" },
      });
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-H1" });
      // V3.3 — the dismissal re-check runs its own short transaction after the claim; the history one is the last.
      const tx = db.log.slice(db.log.lastIndexOf("BEGIN"));
      expect(tx).toEqual(["BEGIN", "UPDATE invoice_claims SET", "INSERT INTO invoices", "COMMIT"]);
    });

    it("the INSERT fails → 200 with the document, persisted: false, claim still `emitted` (fallback), no row", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
      db.failOn = ["INSERT INTO invoices"];

      const res = await POST(makeRequest(withHistory));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toMatchObject({ id: "INV-H1", cufe: "CUFE-H1", history: { persisted: false } });
      expect(json.history.entry).toMatchObject({ invoiceId: "INV-H1", paymentMethod: "Efectivo" });
      expect(db.log).toContain("ROLLBACK");
      expect(db.invoices.size).toBe(0);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-H1" });
    });

    it("the database is gone after Siigo OK → 200 with the document, persisted: false, claim stays `pending` (never `unknown`)", async () => {
      vi.mocked(submitInvoice).mockImplementation(async () => {
        db.connectFails = true;
        db.failOn = ["UPDATE invoice_claims"];
        return stamped;
      });

      const res = await POST(makeRequest(withHistory));
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json).toMatchObject({ id: "INV-H1", history: { persisted: false } });
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "pending" });
      expect(db.invoices.size).toBe(0);
    });

    it("a reconciled emission (response lost) writes its row too", async () => {
      vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("server_error", "boom", 500));
      vi.mocked(reconcileInvoice).mockResolvedValue({ ...stamped, id: "INV-REC" });

      const res = await POST(makeRequest(withHistory));

      expect(res.status).toBe(200);
      expect((await res.json()).history.persisted).toBe(true);
      expect(storedRow("INV-REC")).toMatchObject({ cufe: "CUFE-H1", patientName: "Luna" });
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-REC" });
    });

    it("an old client without `history` → row with no snapshot/patient, payment label from the catalog", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);

      const res = await POST(makeRequest(validBody));

      expect(res.status).toBe(200);
      expect(storedRow("INV-H1")).toMatchObject({ paymentMethod: "Efectivo", patientName: null, formSnapshot: null });
    });

    it("a declared payment label that maps to another Siigo payment is replaced by the first label of the real one", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
      db.payments = [
        { provetMethod: "Tarjeta", siigoPaymentTypeId: 77 },
        { provetMethod: "Contado", siigoPaymentTypeId: 5636 },
        { provetMethod: "Efectivo", siigoPaymentTypeId: 5636 },
      ];
      const tarjeta = { ...withHistory, history: { formSnapshot: { ...formSnapshot, paymentMethod: "Tarjeta" } } };

      await POST(makeRequest(tarjeta));
      expect(storedRow("INV-H1")?.paymentMethod).toBe("Contado");

      claims.clear();
      resetDb();
      db.payments = [{ provetMethod: "Contado", siigoPaymentTypeId: 5636 }, { provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }];
      await POST(makeRequest(withHistory));
      expect(storedRow("INV-H1")?.paymentMethod).toBe("Efectivo");
    });

    it("no label maps to the payment → the row is still written, with an empty payment method", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
      db.payments = [{ provetMethod: "Efectivo", siigoPaymentTypeId: null }];

      const res = await POST(makeRequest(withHistory));

      expect(res.status).toBe(200);
      expect(storedRow("INV-H1")?.paymentMethod).toBe("");
    });

    it("a malformed `history` → 400 before Provet, the claim and Siigo", async () => {
      const bad = { ...validBody, history: { formSnapshot: { ...formSnapshot, email: "no-es-correo" }, patientName: "" } };

      const res = await POST(makeRequest(bad));

      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("invalid_payload");
      expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("a blank or over-long patientName never blocks the emission: dropped, stored as NULL", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
      for (const patientName of ["   ", "x".repeat(201)]) {
        claims.clear();
        resetDb();
        const res = await POST(makeRequest({ ...validBody, history: { formSnapshot, patientName } }));
        expect(res.status).toBe(200);
        expect(storedRow("INV-H1")).toMatchObject({ patientName: null, formSnapshot: expect.objectContaining({ name: formSnapshot.name }) });
      }
    });

    it("the stored snapshot carries the request's netConfirmed, not the one the client declared in it", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);

      await POST(makeRequest({ ...validBody, netConfirmed: false, history: { formSnapshot: { ...formSnapshot, netConfirmed: true } } }));

      expect(storedRow("INV-H1")?.formSnapshot).toMatchObject({ netConfirmed: false });
    });

    it("catalog_mapping cannot be read → 503 with no claim and nothing sent to Siigo", async () => {
      db.failOn = ["FROM catalog_mapping"];

      const res = await POST(makeRequest(withHistory));

      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("database_unavailable");
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("an invalid stored mapping does not block the emission (row without payment label)", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
      db.payments = "corrupto";

      const res = await POST(makeRequest(withHistory));

      expect(res.status).toBe(200);
      expect(storedRow("INV-H1")?.paymentMethod).toBe("");
    });
  });

  describe("POST /api/invoices — task 10.12: item codes and taxes against the saved mapping", () => {
    const stamped = { id: "INV-G1", number: 601, cufe: "CUFE-G1", status: "Accepted" as const, observations: undefined };
    const withItems = (items: unknown[]) => ({ ...validBody, payload: { ...validPayload, items } });
    const cg = (extra: Record<string, unknown> = {}) => ({ ...validPayload.items[0], ...extra });

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
    });

    /** Refused before the claim, Siigo's auth and the POST. */
    async function expectRefused(body: unknown, code: string) {
      const res = await POST(makeRequest(body));
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.error.code).toBe(code);
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      return json.error.message as string;
    }

    it("payments and items come from one catalog_mapping query", async () => {
      const res = await POST(makeRequest(validBody));
      expect(res.status).toBe(200);
      expect(db.log.filter((h) => h.startsWith("SELECT payments, items"))).toHaveLength(1);
      expect(queryMock.mock.calls.filter(([sql]) => String(sql).includes("FROM catalog_mapping"))).toHaveLength(1);
    });

    it("a code outside the snapshot (a direct POST with Provet's code) → 400 unmapped_item, no claim", async () => {
      const message = await expectRefused(withItems([cg({ code: "PROVET-5" })]), "unmapped_item");
      expect(message).toContain("PROVET-5");
    });

    it("taxes other than the snapshot's → 400 item_taxes_mismatch, no claim", async () => {
      await expectRefused(withItems([cg({ taxes: [{ id: 13156 }] })]), "item_taxes_mismatch");
      db.items = snapshotItems().map((m) => ((m as { siigoProductCode?: string }).siigoProductCode === "SERV-CG-01" ? { ...(m as object), siigoTaxIds: [13156] } : m));
      await expectRefused(validBody, "item_taxes_mismatch");
    });

    it("the matching taxes pass", async () => {
      db.items = snapshotItems().map((m) => ((m as { siigoProductCode?: string }).siigoProductCode === "SERV-CG-01" ? { ...(m as object), siigoTaxIds: [13156] } : m));
      const res = await POST(makeRequest(withItems([cg({ taxes: [{ id: 13156 }] })])));
      expect(res.status).toBe(200);
      expect(vi.mocked(submitInvoice).mock.calls[0][0].items[0].taxes).toEqual([{ id: 13156 }]);
    });

    it("a mapping saved before 10.11 (no snapshot) → 400 with the instruction to save it again", async () => {
      db.items = [{ provetCode: "100", siigoProductId: "prod-SERV-CG-01" }];
      expect(await expectRefused(validBody, "unmapped_item")).toContain("Guardar");
    });

    it("unreadable stored items (corrupt or NULL) → blocks (never read as 'anything goes')", async () => {
      db.items = "corrupto";
      expect(await expectRefused(validBody, "unmapped_item")).toContain("Guardar");
      db.items = null;
      await expectRefused(validBody, "unmapped_item");
    });
  });

  describe("POST /api/invoices — task 10.25: each line tied to its Provet invoice row", () => {
    const stamped = { id: "INV-L1", number: 801, cufe: "CUFE-L1", status: "Accepted" as const, observations: undefined };
    const TAXED = 13156;
    const withItems = (items: unknown[]) => ({ ...validBody, payload: { ...validPayload, items } });
    /** Provet item 100 → SERV-CG-01 (IVA 19 %), 101 → SERV-AMX-01 (exento): both pairs are in the snapshot. */
    const taxedSnapshot = () =>
      snapshotItems().map((m) => ((m as { provetCode: string }).provetCode === "100" ? { ...(m as object), siigoTaxIds: [TAXED] } : m));
    const provetRow = (id: number, item: string, sum: number) => ({
      url: `https://p.test/invoicerow/${id}/`, invoice: "PROVET-INV-1", item: `https://p.test/item/${item}/`, name: `Fila ${id}`,
      quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: sum, sum: 0, sum_vat: 0, credited_invoicerow: null,
    });

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      db.items = taxedSnapshot();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
    });

    async function expectRefused(body: unknown, code: string) {
      const res = await POST(makeRequest(body));
      const json = await res.json();
      expect(res.status).toBe(400);
      expect(json.error.code).toBe(code);
      expect(claims.size).toBe(0);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      return json.error.message as string;
    }

    it("a taxed product billed under the code and taxes of a mapped exempt one → 400 item_taxes_mismatch, no claim", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([provetRow(1, "100", EXPECTED_TOTAL)]);
      const swapped = withItems([{ code: "SERV-AMX-01", description: "Consulta", quantity: 1, taxed_price: EXPECTED_TOTAL }]);
      const message = await expectRefused(swapped, "item_taxes_mismatch");
      expect(message).toContain("SERV-AMX-01");
      expect(message).toContain("SERV-CG-01");
    });

    it("the drawer's payload for the same row → emits", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([provetRow(1, "100", EXPECTED_TOTAL)]);
      const res = await POST(makeRequest(withItems([{ code: "SERV-CG-01", description: "Consulta", quantity: 1, taxes: [{ id: TAXED }], taxed_price: EXPECTED_TOTAL }])));
      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
    });

    it("value moved from the taxed line to the exempt one, codes intact → 400, though the total agrees", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([provetRow(1, "100", 50000), provetRow(2, "101", 30000)]);
      await expectRefused(withItems([
        { code: "SERV-CG-01", description: "A", quantity: 1, taxes: [{ id: TAXED }], taxed_price: 30000 },
        { code: "SERV-AMX-01", description: "B", quantity: 1, taxed_price: 50000 },
      ]), "item_taxes_mismatch");
    });

    it("several lines of the same product, in another order than Provet's rows → emits", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([provetRow(1, "100", 30000), provetRow(2, "101", 20000), provetRow(3, "100", 30000)]);
      const res = await POST(makeRequest(withItems([
        { code: "SERV-AMX-01", description: "B", quantity: 1, taxed_price: 20000 },
        { code: "SERV-CG-01", description: "A", quantity: 1, taxes: [{ id: TAXED }], taxed_price: 30000 },
        { code: "SERV-CG-01", description: "A", quantity: 1, taxes: [{ id: TAXED }], taxed_price: 30000 },
      ])));
      expect(res.status).toBe(200);
    });

    it("a row whose Provet item is not mapped → 400 unmapped_item, no claim", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([provetRow(1, "999", EXPECTED_TOTAL)]);
      const message = await expectRefused(withItems([{ code: "SERV-AMX-01", description: "X", quantity: 1, taxed_price: EXPECTED_TOTAL }]), "unmapped_item");
      expect(message).toContain("999");
    });

    it("rows of a credit note never count as the ordinary invoice's lines", async () => {
      vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([{ ...provetRow(1, "100", EXPECTED_TOTAL), invoice: "OTRA-FACTURA" }]);
      // No ordinary row left ⇒ the server expects the fallback line, unmapped here.
      await expectRefused(withItems([{ code: "SERV-CG-01", description: "A", quantity: 1, taxes: [{ id: TAXED }], taxed_price: EXPECTED_TOTAL }]), "unmapped_item");
    });
  });

  describe("POST /api/invoices — task 10.14: stamp.send must equal the stored emission mode", () => {
    const stamped = { id: "INV-M1", number: 701, cufe: "CUFE-M1", status: "Accepted" as const, observations: undefined };
    const withStamp = (send: boolean, mail = false) => ({ ...validBody, payload: { ...validPayload, stamp: { send }, mail: { send: mail } } });
    const storeMode = (mode: string) => {
      db.config = { mode, configured: {}, updated_at: new Date("2026-01-01T00:00:00.000Z") };
    };

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
    });

    /** Refused before Provet, the claim, Siigo's auth and the POST. */
    async function expectRefused(body: unknown, status: number, code: string) {
      const res = await POST(makeRequest(body));
      const json = await res.json();
      expect(res.status).toBe(status);
      expect(json.error.code).toBe(code);
      expect(claims.size).toBe(0);
      expect(getProvetAccessToken).not.toHaveBeenCalled();
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(db.invoices.size).toBe(0);
      return json.error.message as string;
    }

    it("production stored, stamp.send false (a tab still on sandbox) → 400 emission_mode_mismatch", async () => {
      storeMode("production");
      const message = await expectRefused(withStamp(false), 400, "emission_mode_mismatch");
      expect(message).toContain("Producción");
      expect(message).toContain("Recargue");
    });

    it("sandbox stored, stamp.send true (with or without mail) → 400 emission_mode_mismatch", async () => {
      expect(await expectRefused(withStamp(true), 400, "emission_mode_mismatch")).toContain("Sandbox");
      await expectRefused(withStamp(true, true), 400, "emission_mode_mismatch");
    });

    it("no credentials_config row = sandbox: stamp.send true is refused, false is emitted", async () => {
      db.config = null;
      await expectRefused(withStamp(true), 400, "emission_mode_mismatch");
      const res = await POST(makeRequest(withStamp(false)));
      expect(res.status).toBe(200);
      expect(vi.mocked(submitInvoice).mock.calls[0][0].stamp).toEqual({ send: false });
    });

    it("production stored, stamp.send true → emitted as sent, and the history records the stamp request", async () => {
      storeMode("production");
      // F.3 — Producción needs a saved cutoff, and this sale finalized after it.
      db.settings = { ...db.settings, billing_start_at: new Date("2026-10-21T13:00:00.000Z") };
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
        { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), invoice_date: "2026-10-21T09:30:00-05:00" },
      ]);
      const res = await POST(makeRequest(withStamp(true, true)));
      expect(res.status).toBe(200);
      expect(vi.mocked(submitInvoice).mock.calls[0][0].stamp).toEqual({ send: true });
      expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
      // `INSERT INTO invoices` parameter $11 = stamp_requested.
      expect(db.invoices.get("INV-M1")?.[10]).toBe(true);
    });

    it("the mode is read once, before Provet", async () => {
      await POST(makeRequest(withStamp(false)));
      const modeReads = queryMock.mock.invocationCallOrder.filter((_, i) => String(queryMock.mock.calls[i][0]).includes("FROM credentials_config"));
      expect(modeReads).toHaveLength(1);
      expect(modeReads[0]).toBeLessThan(vi.mocked(getProvetAccessToken).mock.invocationCallOrder[0]);
    });

    it("credentials_config unreadable → 503 database_unavailable, never read as sandbox", async () => {
      db.failOn = ["FROM credentials_config"];
      await expectRefused(withStamp(false), 503, "database_unavailable");
    });

    it("a corrupt stored row → 503 config_corrupt, never read as sandbox", async () => {
      storeMode("prod");
      await expectRefused(withStamp(false), 503, "config_corrupt");
      db.config = { mode: "sandbox", configured: "x", updated_at: new Date("2026-01-01T00:00:00.000Z") };
      await expectRefused(withStamp(false), 503, "config_corrupt");
    });
  });

  describe("POST /api/invoices — F.3: the billing cutoff, before the claim", () => {
    const stamped = { id: "INV-F3", number: 801, cufe: "CUFE-F3", status: "Accepted" as const, observations: undefined };
    const withStamp = (send: boolean) => ({ ...validBody, payload: { ...validPayload, stamp: { send } } });
    /** 2026-10-21 08:00 COT. */
    const CUTOFF = "2026-10-21T13:00:00.000Z";
    const setCutoff = (iso: string | null) => {
      db.settings = { billing_start_at: iso === null ? null : new Date(iso), updated_at: new Date("2026-10-20T00:00:00.000Z"), updated_by_name: "Jean" };
    };
    const finalizedAt = (invoiceDate: unknown) =>
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
        { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), invoice_date: invoiceDate as string },
      ]);
    const production = () => {
      db.config = { mode: "production", configured: {}, updated_at: new Date("2026-01-01T00:00:00.000Z") };
    };

    beforeEach(() => {
      vi.clearAllMocks();
      claims.clear();
      resetDb();
      vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
      vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
      vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
      vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
      vi.mocked(submitInvoice).mockResolvedValue(stamped);
    });

    /** Nothing claimed, nothing sent to Siigo (not even its auth), no history row. */
    async function expectRefused(body: unknown, status: number, code: string) {
      const res = await POST(makeRequest(body));
      const json = await res.json();
      expect(res.status).toBe(status);
      expect(json.error.code).toBe(code);
      expect(claims.size).toBe(0);
      expect(db.log.some((sql) => sql.startsWith("INSERT INTO invoice_claims"))).toBe(false);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(db.invoices.size).toBe(0);
      return json.error.message as string;
    }

    it("Producción without a saved cutoff → 409 billing_start_missing, before Provet", async () => {
      production();
      const message = await expectRefused(withStamp(true), 409, "billing_start_missing");
      expect(message).toContain("Ajustes");
      expect(getProvetAccessToken).not.toHaveBeenCalled();
      expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
    });

    it("Pruebas without a saved cutoff → emits as before, whatever invoice_date says", async () => {
      finalizedAt(undefined);
      const res = await POST(makeRequest(withStamp(false)));
      expect(res.status).toBe(200);
      expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
    });

    it.each([
      ["Pruebas", false],
      ["Producción", true],
    ])("%s, finalized one second before the cutoff → 409 before_billing_start", async (_m, prod) => {
      if (prod) production();
      setCutoff(CUTOFF);
      finalizedAt("2026-10-21T07:59:59-05:00");
      const message = await expectRefused(withStamp(prod), 409, "before_billing_start");
      expect(message).toContain("Siigo Nube");
      expect(message).toContain(CONSULTATION_ID);
    });

    it.each([
      ["absent", undefined],
      ["null", null],
      ["date only", "2026-10-21"],
      ["no offset", "2026-10-21T09:00:00"],
      ["impossible", "2026-02-30T09:00:00-05:00"],
      ["not a date", "ayer"],
    ])("invoice_date %s → unknown → 409 before_billing_start (fail closed)", async (_l, raw) => {
      production();
      setCutoff(CUTOFF);
      finalizedAt(raw);
      expect(await expectRefused(withStamp(true), 409, "before_billing_start")).toContain("fecha de finalización");
    });

    it("refused before the credit-note and row reads", async () => {
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T15:43:38-05:00");
      await expectRefused(withStamp(false), 409, "before_billing_start");
      expect(fetchCreditNotesForConsultation).not.toHaveBeenCalled();
      expect(fetchInvoiceRowsForInvoices).not.toHaveBeenCalled();
    });

    it.each([
      ["exactly at the cutoff (inclusive)", "2026-10-21T08:00:00-05:00"],
      ["the same instant written in UTC", "2026-10-21T13:00:00Z"],
      ["later the same day", "2026-10-21T15:43:38-05:00"],
    ])("Producción, finalized %s → emits", async (_l, invoiceDate) => {
      production();
      setCutoff(CUTOFF);
      finalizedAt(invoiceDate);
      const res = await POST(makeRequest(withStamp(true)));
      expect(res.status).toBe(200);
      expect(submitInvoice).toHaveBeenCalledTimes(1);
      expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
    });

    it("COT evening = next UTC day: 2026-10-20 20:00 COT is before a 2026-10-21 08:00 COT cutoff", async () => {
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T20:00:00-05:00");
      await expectRefused(withStamp(false), 409, "before_billing_start");
    });

    it.each([
      ["emitted", "ya fue facturada (factura INV-OLD)"],
      ["unknown", "no se pudo confirmar"],
      ["pending", "Otro dispositivo"],
    ])("a claim already held (%s) answers before the cutoff: 409 consultation_already_claimed, never «Siigo Nube»", async (status, text) => {
      // E.g. the app emitted it, then an admin moved the cutoff later.
      claims.set(DOCUMENT_KEY, { status, invoice_id: status === "emitted" ? "INV-OLD" : null, claimed_at: new Date(), last_error: null });
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T15:43:38-05:00");
      const res = await POST(makeRequest(withStamp(false)));
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("consultation_already_claimed");
      expect(json.error.message).toContain(text);
      expect(json.error.message).not.toContain("Siigo Nube, no aquí");
      expect(claims.get(DOCUMENT_KEY)?.status).toBe(status);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("an annulled claim does not count: 409 before_billing_start, the claim untouched", async () => {
      claims.set(DOCUMENT_KEY, { status: "annulled", invoice_id: "INV-OLD", claimed_at: new Date(), last_error: null });
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T15:43:38-05:00");
      const res = await POST(makeRequest(withStamp(false)));
      expect(res.status).toBe(409);
      expect((await res.json()).error.code).toBe("before_billing_start");
      expect(claims.get(DOCUMENT_KEY)?.status).toBe("annulled");
      expect(submitInvoice).not.toHaveBeenCalled();
    });

    it("the claim read of a refused row fails → 503 database_unavailable, nothing claimed", async () => {
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T15:43:38-05:00");
      db.failOn = ["SELECT consultation_id, status"];
      await expectRefused(withStamp(false), 503, "database_unavailable");
    });

    it("a Draft invoice keeps its own 409 (not Finalized), never reaches the cutoff", async () => {
      setCutoff(CUTOFF);
      vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
        { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), status: "1", invoice_date: "2020-01-01T00:00:00-05:00" },
      ]);
      await expectRefused(withStamp(false), 409, "provet_invoice_not_finalized");
    });

    it("the cutoff is read once, after the mode and before Provet", async () => {
      await POST(makeRequest(withStamp(false)));
      const order = (text: string) =>
        queryMock.mock.invocationCallOrder.filter((_, i) => String(queryMock.mock.calls[i][0]).includes(text));
      expect(order("FROM app_settings")).toHaveLength(1);
      expect(order("FROM app_settings")[0]).toBeGreaterThan(order("FROM credentials_config")[0]);
      expect(order("FROM app_settings")[0]).toBeLessThan(vi.mocked(getProvetAccessToken).mock.invocationCallOrder[0]);
    });

    it.each([
      ["Pruebas", false],
      ["Producción", true],
    ])("%s: app_settings without its row → 503 settings_missing, never read as «no cutoff»", async (_m, prod) => {
      if (prod) production();
      db.settings = null;
      await expectRefused(withStamp(prod), 503, "settings_missing");
      expect(getProvetAccessToken).not.toHaveBeenCalled();
    });

    it("app_settings unreadable → 503 database_unavailable, nothing claimed", async () => {
      db.failOn = ["FROM app_settings"];
      await expectRefused(withStamp(false), 503, "database_unavailable");
      expect(getProvetAccessToken).not.toHaveBeenCalled();
    });

    it("the mode mismatch is still answered first (no cutoff read)", async () => {
      production();
      await expectRefused(withStamp(false), 400, "emission_mode_mismatch");
      expect(db.log.some((sql) => sql.includes("app_settings"))).toBe(false);
    });

    it("the refusals are audited as blocked", async () => {
      production();
      await POST(makeRequest(withStamp(true)));
      setCutoff(CUTOFF);
      finalizedAt("2026-10-20T15:43:38-05:00");
      await POST(makeRequest(withStamp(true)));
      db.settings = null;
      await POST(makeRequest(withStamp(true)));
      // Read as written: under «hangs» the writer never settles.
      await vi.waitFor(() => expect(audit.events).toHaveLength(3));
      expect(audit.events.map(({ event: e }) => [e.code, e.http_status, e.outcome])).toEqual([
        ["billing_start_missing", 409, "blocked"],
        ["before_billing_start", 409, "blocked"],
        ["settings_missing", 503, "blocked"],
      ]);
    });
  });
});

/**
 * Task 3.3 (§7.2-A1/A7/A8) — `invoice.emit`: one event per request, written
 * after the response from copies, outside the claim/history transaction, with
 * ids, codes and amounts only.
 */
describe("POST /api/invoices — task 3.3: audit event after the response", () => {
  const formSnapshot = {
    name: "María García López", identificationType: "CC" as const, identificationNumber: "1234567890",
    email: "maria.garcia@email.com", phone: "3105550101", paymentMethod: "Efectivo", paidAmount: 80000,
  };
  const withHistory = { ...validBody, history: { formSnapshot, patientName: "Luna" } };
  const stamped = { id: "INV-A1", number: 777, cufe: "CUFE-A1", status: "Accepted" as const, observations: undefined };
  const paidCents = validPayload.payments.reduce((sum, p) => sum + Math.round(p.value * 100), 0);

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  });

  it("200 → one `ok` event (stamp status, document, number, persisted, Σ payments), written after the COMMIT and outside it", async () => {
    vi.mocked(submitInvoice).mockResolvedValue(stamped);

    const res = await POST(makeRequest(withHistory));

    expect(res.status).toBe(200);
    expect(await auditedEvents()).toEqual([{
      event: "invoice.emit", outcome: "ok", actor_role: "admin", http_status: 200, code: "Accepted",
      consultation_id: DOCUMENT_KEY, document_id: "INV-A1", amount_cents: paidCents,
      detail: { number: "777", persisted: true, origin: "drawer" }, vercel_id: null, actor_user_id: FIXTURE_STAFF_IDS.admin,
    }]);
    expect(paidCents).toBeGreaterThan(0);
    const emit = audit.events.find((e) => (e.event as { event?: string }).event === "invoice.emit");
    expect(emit?.inTransaction).toBe(false);
    expect(emit?.logAtCall.slice(-1)).toEqual(["COMMIT"]);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-A1" });
  });

  it("no customer data reaches the event (identification, names, email, phone, patient)", async () => {
    vi.mocked(submitInvoice).mockResolvedValue(stamped);

    await POST(makeRequest(withHistory));

    const written = JSON.stringify(await auditedEvents());
    for (const secret of ["1234567890", "María", "García", "maria.garcia@email.com", "3105550101", "Luna", "CUFE-A1"]) {
      expect(written).not.toContain(secret);
    }
  });

  it("Siigo 4xx → `failed` (the claim was released: nothing was created)", async () => {
    vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("invalid_identification", "NIT invalido", 400));

    const res = await POST(makeRequest(validBody));

    expect(res.status).toBe(400);
    expect(claims.has(DOCUMENT_KEY)).toBe(false);
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "failed", http_status: 400, code: "invalid_identification" }),
    ]);
  });

  it("Siigo POST timeout → `uncertain` (claim `unknown`)", async () => {
    vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió en 120s."));

    const res = await POST(makeRequest(validBody));

    expect(res.status).toBe(502);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "unknown" });
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "uncertain", http_status: 502, code: "request_timeout", consultation_id: DOCUMENT_KEY }),
    ]);
  });

  it("409 from the claim → `blocked`, Siigo untouched", async () => {
    claims.set(DOCUMENT_KEY, { status: "emitted", invoice_id: "INV-OLD", claimed_at: new Date(), last_error: null });

    const res = await POST(makeRequest(validBody));

    expect(res.status).toBe(409);
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 409, code: "consultation_already_claimed" }),
    ]);
  });

  it("a request that fails the route's schema → `blocked` invalid_payload, without an amount; its valid key and the refused field paths are kept (2026-12-17)", async () => {
    const res = await POST(makeRequest({ ...validBody, expectedTotal: "x" }));

    expect(res.status).toBe(400);
    const events = await auditedEvents();
    expect(events).toEqual([
      expect.objectContaining({ outcome: "blocked", code: "invalid_payload", consultation_id: "11260009911", amount_cents: null }),
    ]);
    expect((events[0] as { detail?: unknown }).detail).toMatchObject({ fields: ["expectedTotal"] });
    expect(JSON.stringify(events[0])).not.toContain('"x"');
  });

  it("with the real after() ordering, nothing is written before the response is returned", async () => {
    audit.deferred = true;
    vi.mocked(submitInvoice).mockResolvedValue(stamped);

    const res = await POST(makeRequest(validBody));

    expect(res.status).toBe(200);
    expect(audit.events).toEqual([]);
    expect(audit.scheduled).toHaveLength(2); // invoice.emit + invoice.vat_check
    audit.inflight.push(...audit.scheduled.splice(0).map((task) => task()));
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "ok", document_id: "INV-A1" })]);
  });

  it("no session → 401 and nothing is recorded (the guard refused it; anyone could flood the table)", async () => {
    const res = await POST(new NextRequest("http://localhost/api/invoices", { method: "POST", body: JSON.stringify(validBody) }));

    expect(res.status).toBe(401);
    expect(await auditedEvents()).toEqual([]);
  });

  describe("IVA de Siigo contra el de Provet (invoice.vat_check, no bloquea)", () => {
    const base = { id: "INV-VAT", number: 5, cufe: "C", status: "Accepted" as const, observations: undefined };
    const vatEvent = async () => {
      await Promise.allSettled(audit.inflight.splice(0));
      return audit.events.map((e) => e.event as Record<string, unknown>).find((e) => e.event === "invoice.vat_check");
    };

    it("coincide → 200 y evento ok con los dos montos en centavos", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ ...base, items: [{ taxes: [{ id: 1, percentage: 0, value: 0 }] }] } as never);
      expect((await POST(makeRequest(validBody, "IDEMVAT1"))).status).toBe(200);
      expect(await vatEvent()).toMatchObject({ outcome: "ok", code: "match", document_id: "INV-VAT", detail: { provetVatCents: 0, siigoVatCents: 0 } });
    });

    it("Siigo declaró IVA y Provet cobró 0 → sigue siendo 200 (la factura existe) y deja alerta uncertain", async () => {
      vi.mocked(submitInvoice).mockResolvedValue({ ...base, items: [{ taxes: [{ id: 1, percentage: 19, value: 12780.67 }] }] } as never);
      const res = await POST(makeRequest(validBody, "IDEMVAT2"));
      expect(res.status).toBe(200);
      expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-VAT" });
      expect(await vatEvent()).toMatchObject({ outcome: "uncertain", code: "mismatch", detail: { provetVatCents: 0, siigoVatCents: 1278067 } });
    });

    it("la respuesta de Siigo sin impuestos → alerta siigo_taxes_missing, sin inventar montos", async () => {
      vi.mocked(submitInvoice).mockResolvedValue(base);
      expect((await POST(makeRequest(validBody, "IDEMVAT3"))).status).toBe(200);
      expect(await vatEvent()).toMatchObject({ outcome: "uncertain", code: "siigo_taxes_missing", detail: null });
    });
  });

  it("the response is returned while the writer is still pending", async () => {
    audit.mode = "hangs";
    vi.mocked(submitInvoice).mockResolvedValue(stamped);

    const res = await POST(makeRequest(validBody));

    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("INV-A1");
    await vi.waitFor(() => expect(audit.events.length).toBeGreaterThan(0));
    audit.release();
    await auditedEvents();
  });
});

/**
 * M.2a (§16.3-A, E8) — an admin «Desbloquear» while this request was talking to
 * Siigo, and another request (B) took the consultation. Every later claim write
 * of this request is fenced on its own attempt: B's claim is never pinned,
 * marked or deleted, and the miss is recorded as `claim.fence_miss`.
 */
describe("POST /api/invoices — M.2a: post-Siigo claim writes fenced on the attempt", () => {
  const stamped = { id: "INV-A", number: 9, cufe: "CUFE-A", status: "Accepted" as const, observations: undefined };
  const B_CLAIM = { status: "pending", invoice_id: null, claimed_at: new Date(), last_error: null, attempt_us: "1" };
  /** Admin released A's claim and B took it, while A's POST was in flight; `sameKey` = B is A's own retry (§H M.1-1). */
  const takeOverDuringPost = (sameKey: boolean) => {
    claims.set(DOCUMENT_KEY, { ...B_CLAIM, idempotency_key: sameKey ? "IDEMKEYAAA" : "IDEMKEYBBB" });
  };
  const fenceMisses = async () => (await auditedEvents()).filter((e) => e.event === "claim.fence_miss");
  let errorSpy: ReturnType<typeof vi.spyOn>;
  afterEach(() => errorSpy.mockRestore());

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("the claim writes carry the attempt's key and µs, as acquired", async () => {
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    await POST(makeRequest(validBody, "IDEMKEYAAA"));
    const [, acquired] = queryMock.mock.calls.find(([sql]) => String(sql).includes("INSERT INTO invoice_claims"))!;
    const [, pinned] = queryMock.mock.calls.find(([sql]) => String(sql).includes("SET status = 'emitted'"))!;
    expect((pinned as unknown[]).slice(0, 3)).toEqual([DOCUMENT_KEY, "IDEMKEYAAA", claims.get(DOCUMENT_KEY)?.attempt_us]);
    expect((acquired as unknown[])[1]).toBe("IDEMKEYAAA");
    expect(await fenceMisses()).toEqual([]);
  });

  it.each([false, true])("Siigo OK after the takeover (same key: %s) → 200 with the document, row written, B's claim untouched, fence miss recorded", async (sameKey) => {
    vi.mocked(submitInvoice).mockImplementation(async () => {
      takeOverDuringPost(sameKey);
      return stamped;
    });

    const res = await POST(makeRequest(validBody, "IDEMKEYAAA"));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ ...stamped, history: { persisted: true, entry: expect.objectContaining({ invoiceId: "INV-A" }) } });
    expect(json.history).not.toHaveProperty("fenceMiss");
    expect(db.invoices.has("INV-A")).toBe(true);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "pending", invoice_id: null, attempt_us: "1" });
    expect(await fenceMisses()).toEqual([
      expect.objectContaining({
        event: "claim.fence_miss", outcome: "uncertain", actor_role: "admin", code: "emitted",
        consultation_id: DOCUMENT_KEY, document_id: "INV-A", actor_user_id: FIXTURE_STAFF_IDS.admin,
      }),
    ]);
  });

  it("a reconciled success (response lost) after the takeover is fenced too", async () => {
    vi.mocked(submitInvoice).mockImplementation(async () => {
      takeOverDuringPost(false);
      throw new SiigoApiError("default", "Siigo request failed with HTTP 500.", 500);
    });
    vi.mocked(reconcileInvoice).mockResolvedValue(stamped as never);

    const res = await POST(makeRequest(validBody, "IDEMKEYAAA"));

    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "pending", invoice_id: null });
    expect(await fenceMisses()).toEqual([expect.objectContaining({ code: "emitted", document_id: "INV-A" })]);
  });

  it("A times out after the takeover → B's claim is not marked unknown; fence miss `unknown`", async () => {
    vi.mocked(submitInvoice).mockImplementation(async () => {
      takeOverDuringPost(true);
      throw new SiigoApiError("request_timeout", "Siigo no respondió en 120s.");
    });

    const res = await POST(makeRequest(validBody, "IDEMKEYAAA"));

    expect(res.status).toBe(502);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "pending", last_error: null });
    expect(await fenceMisses()).toEqual([expect.objectContaining({ outcome: "uncertain", code: "unknown", document_id: null })]);
  });

  it("A's proven 4xx after the takeover → B's live claim is not deleted; nothing was created, so no incident is recorded", async () => {
    vi.mocked(submitInvoice).mockImplementation(async () => {
      takeOverDuringPost(false);
      throw new SiigoApiError("invalid_identification", "NIT invalido", 400);
    });

    const res = await POST(makeRequest(validBody, "IDEMKEYAAA"));

    expect(res.status).toBe(400);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "pending", idempotency_key: "IDEMKEYBBB" });
    expect(await fenceMisses()).toEqual([]);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("ya no es de este intento"));
  });

  it("no takeover: timeout → this attempt's claim `unknown`, no fence miss", async () => {
    vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("request_timeout", "Siigo no respondió en 120s."));
    await POST(makeRequest(validBody, "IDEMKEYAAA"));
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("unknown");
    expect(await fenceMisses()).toEqual([]);
  });

  it("no takeover: proven 4xx → this attempt's claim released, no fence miss", async () => {
    vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("invalid_identification", "NIT invalido", 400));
    await POST(makeRequest(validBody, "IDEMKEYAAA"));
    expect(claims.has(DOCUMENT_KEY)).toBe(false);
    expect(await fenceMisses()).toEqual([]);
  });

  it("a fence miss whose audit write fails still answers 200 with the document", async () => {
    audit.mode = "throws";
    vi.mocked(submitInvoice).mockImplementation(async () => {
      takeOverDuringPost(false);
      return stamped;
    });
    const res = await POST(makeRequest(validBody, "IDEMKEYAAA"));
    expect(res.status).toBe(200);
    expect((await res.json()).id).toBe("INV-A");
    await auditedEvents().catch(() => undefined);
  });
});

/**
 * Task 8.10 — the actor on the claim (`attempt_by`) and the history row
 * (`emitted_by`) is the SESSION's staff member, never a field of the body.
 */
describe("POST /api/invoices — task 8.10: the session's staff member on the claim and the row", () => {
  const stamped = { id: "INV-ACT", number: 42, cufe: "CUFE-ACT", status: "Accepted" as const, observations: undefined };
  const FORGED = "11111111-2222-4333-8444-555555555555";
  const claimParams = () => queryMock.mock.calls.filter(([sql]) => String(sql).includes("INSERT INTO invoice_claims")).map(([, params]) => params);

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  });

  async function asPerson(body: unknown) {
    db.staff = staffRow({ role: "admin" });
    return POST(makeRequest(body, undefined, `${SESSION_COOKIE_NAME}=${await staffSessionToken({ role: "admin" })}`));
  }

  it("a person session → `attempt_by` and `emitted_by` = the session's id; a forged `emittedBy` in the body is ignored", async () => {
    const res = await asPerson({ ...validBody, emittedBy: FORGED, actorUserId: FORGED });

    expect(res.status).toBe(200);
    expect(claimParams()).toEqual([[DOCUMENT_KEY, expect.any(String), STAFF_ID]]);
    expect(db.invoices.get("INV-ACT")?.[13]).toBe(STAFF_ID);
    expect(JSON.stringify(queryMock.mock.calls)).not.toContain(FORGED);
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "ok", actor_user_id: STAFF_ID })]);
  });

  it("the row reconciled after an ambiguous POST carries the session's id too", async () => {
    vi.mocked(submitInvoice).mockRejectedValue(new SiigoApiError("service_unavailable", "Network failure."));
    vi.mocked(reconcileInvoice).mockResolvedValue(stamped);

    const res = await asPerson(validBody);

    expect(res.status).toBe(200);
    expect(db.invoices.get("INV-ACT")?.[13]).toBe(STAFF_ID);
  });
});

describe("POST /api/invoices — F.8: live Siigo search before the claim", () => {
  const stamped = { id: "INV-F8", number: 901, cufe: "CUFE-F8", status: "Accepted" as const, observations: undefined };
  const doc = validPayload.customer.identification;
  const fv = (name: string, over: Record<string, unknown> = {}) => ({
    name, customer: { identification: doc }, total: EXPECTED_TOTAL, date: "2026-10-20", observations: "", ...over,
  });
  /** A fake Siigo answering every page with `pages[i]` (the last one repeats); records the paths. */
  const fakeSiigo = (...pages: unknown[][]) => {
    const paths: string[] = [];
    vi.mocked(siigoGet).mockReturnValue(async (path: string) => {
      paths.push(path);
      return { results: pages[Math.min(paths.length - 1, pages.length - 1)] };
    });
    return paths;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  });

  /** Nothing claimed, nothing posted to Siigo, no history row. */
  async function expectNotEmitted(body: unknown, status: number, code: string) {
    const res = await POST(makeRequest(body));
    const json = await res.json();
    expect(res.status).toBe(status);
    expect(json.error.code).toBe(code);
    expect(claims.size).toBe(0);
    expect(db.log.some((sql) => sql.startsWith("INSERT INTO invoice_claims"))).toBe(false);
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(db.invoices.size).toBe(0);
    return json.error;
  }

  it("no FV of this customer → emits; one GET filtered by the customer's document, before the claim", async () => {
    const paths = fakeSiigo([]);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(paths).toHaveLength(1);
    expect(paths[0]).toContain(`customer_identification=${doc}`);
    expect(paths[0]).toContain("page=1&page_size=100");
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
  });

  it("a hand-made FV of the same customer and total, unconfirmed → 409 external_invoice_match with number, day and total", async () => {
    fakeSiigo([fv("FV-3-19861")]);
    const error = await expectNotEmitted(validBody, 409, "external_invoice_match");
    expect(error.matches).toEqual([{ name: "FV-3-19861", date: "2026-10-20", total: EXPECTED_TOTAL }]);
    expect(error.message).toContain("FV-3-19861");
    expect(error.message).toContain("no quedó bloqueada");
    expect(JSON.stringify(error)).not.toContain(doc);
  });

  it("the same set confirmed → emits and records invoice.external_match_confirmed (FV numbers only)", async () => {
    fakeSiigo([fv("FV-3-19861")]);
    const res = await POST(makeRequest({ ...validBody, confirmedExternalMatches: [" FV-3-19861 "] }));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
    await Promise.allSettled(audit.inflight.splice(0));
    const confirmed = audit.events.map((e) => e.event as Record<string, unknown>).find((e) => e.event === "invoice.external_match_confirmed");
    expect(confirmed).toMatchObject({
      outcome: "ok", code: "confirmed", consultation_id: DOCUMENT_KEY, detail: { matches: ["FV-3-19861"] },
    });
    expect(JSON.stringify(confirmed)).not.toContain(doc);
  });

  it("an FV that appeared after the confirmation → 409 again, naming the whole set", async () => {
    fakeSiigo([fv("FV-3-19861"), fv("FV-3-19870")]);
    const error = await expectNotEmitted({ ...validBody, confirmedExternalMatches: ["FV-3-19861"] }, 409, "external_invoice_match");
    expect(error.matches.map((m: { name: string }) => m.name)).toEqual(["FV-3-19861", "FV-3-19870"]);
  });

  it("a confirmation with nothing found is ignored; an FV of another total or app-made (FEV:) does not match", async () => {
    fakeSiigo([fv("FV-3-1", { total: EXPECTED_TOTAL + 0.01 }), fv("FV-3-2", { observations: "FEV:abc Consulta Provet #1" })]);
    const res = await POST(makeRequest({ ...validBody, confirmedExternalMatches: ["FV-3-99"] }));
    expect(res.status).toBe(200);
    await Promise.allSettled(audit.inflight.splice(0));
    expect(audit.events.some((e) => (e.event as Record<string, unknown>).event === "invoice.external_match_confirmed")).toBe(false);
  });

  it("with a finalization day, an FV two days later does not match (±1 day rule; no date filter sent)", async () => {
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
      { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), invoice_date: "2026-10-20T10:00:00-05:00" },
    ]);
    const paths = fakeSiigo([fv("FV-3-5", { date: "2026-10-22" })]);
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(paths[0]).not.toMatch(/created_|date_/);
  });

  it("confirmed, but the claim is held by another request → no «confirmed» event (nothing was emitted)", async () => {
    fakeSiigo([fv("FV-3-19861")]);
    claims.set(DOCUMENT_KEY, { consultation_id: DOCUMENT_KEY, status: "emitted", invoice_id: "INV-OTHER" } as never);
    const res = await POST(makeRequest({ ...validBody, confirmedExternalMatches: ["FV-3-19861"] }));
    expect(res.status).toBe(409);
    await Promise.allSettled(audit.inflight.splice(0));
    expect(audit.events.some((e) => (e.event as Record<string, unknown>).event === "invoice.external_match_confirmed")).toBe(false);
  });

  it.each([
    ["the read fails", () => vi.mocked(siigoGet).mockReturnValue(async () => { throw new SiigoApiError("default", "HTTP 500", 500); })],
    ["more pages than it reads (truncated)", () => fakeSiigo(Array.from({ length: 100 }, (_, i) => fv(`FV-3-${1000 + i}`, { total: 1 })))],
    ["an FV of this customer it cannot read", () => fakeSiigo([{ name: "FV-3-7", customer: { identification: doc }, total: "80000", date: "2026-10-20" }])],
  ])("%s → 503 external_check_unavailable, nothing claimed or sent", async (_case, arrange) => {
    arrange();
    const error = await expectNotEmitted(validBody, 503, "external_check_unavailable");
    expect(error.message).toContain("No se envió nada a Siigo");
  });

  it("more FVs than one confirmation may carry → 409 external_invoice_match_too_many, never a cut list", async () => {
    fakeSiigo(Array.from({ length: 51 }, (_, i) => fv(`FV-3-${2000 + i}`)));
    const error = await expectNotEmitted(validBody, 409, "external_invoice_match_too_many");
    expect(error.message).toContain("51 facturas");
    expect(error.matches).toBeUndefined();
  });

  it("a Siigo 429 on the search → one wait (RateLimitWait), then the answer", async () => {
    const actual = await vi.importActual<typeof import("@/services/siigoLiveMatch")>("@/services/siigoLiveMatch");
    vi.mocked(siigoGet).mockImplementation(actual.siigoGet);
    const waits: number[] = [];
    const timers = instantTimers((ms) => waits.push(ms));
    vi.mocked(fetchWithTimeout)
      .mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ "Retry-After": "1" }) } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), json: async () => ({ results: [fv("FV-3-19861")] }) } as Response);
    try {
      const error = await expectNotEmitted(validBody, 409, "external_invoice_match");
      expect(error.matches).toHaveLength(1);
      expect(vi.mocked(fetchWithTimeout)).toHaveBeenCalledTimes(2);
      expect(waits.filter((ms) => ms >= 1000)).toHaveLength(1);
    } finally {
      timers.mockRestore();
    }
  });
});

/**
 * E.2 (§22.6, §22.9) — `origin`. Every refusal the route already makes answers
 * the SAME status and code whichever button sent the request (absent = the
 * drawer), with no claim row and no POST to Siigo: the direct button adds
 * refusals, never removes one. Its own two (`direct` + `netConfirmed`, the
 * server switch off) come before anything is read.
 */
describe("POST /api/invoices — E.2: origin, direct refusals and audit", () => {
  const stamped = { id: "INV-E2", number: 9201, cufe: "CUFE-E2", status: "Accepted" as const, observations: undefined };
  const B = "https://p.test/api/0.1";
  const ORIGINS = [["absent", undefined], ["drawer", "drawer"], ["direct", "direct"]] as const;
  const withOrigin = (body: Record<string, unknown>, origin: string | undefined) => (origin === undefined ? body : { ...body, origin });
  const withItems = (items: unknown[]) => ({ ...validBody, payload: { ...validPayload, items } });
  const switchBefore = process.env.DIRECT_EMISSION_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    process.env.DIRECT_EMISSION_ENABLED = "true";
  });
  afterEach(() => {
    if (switchBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
    else process.env.DIRECT_EMISSION_ENABLED = switchBefore;
  });

  const insertedClaim = () => db.log.some((sql) => sql.startsWith("INSERT INTO invoice_claims"));

  /**
   * One row per refusal the route made before E.2: how to provoke it, and the
   * status and code it answers. `claimHeld` = a claim row exists BEFORE the
   * request (the claim refusal), which the request must leave as it was.
   */
  const REFUSALS: ReadonlyArray<{ name: string; setup: () => void; body: () => Record<string, unknown>; status: number; code: string; claimHeld?: boolean }> = [
    {
      name: "modo (10.14)",
      setup: () => {},
      body: () => ({ ...validBody, payload: { ...validPayload, stamp: { send: true } } }),
      status: 400, code: "emission_mode_mismatch",
    },
    {
      name: "corte (F.3)",
      setup: () => {
        db.settings = { billing_start_at: new Date("2026-10-21T13:00:00.000Z"), updated_at: new Date("2026-10-20T00:00:00.000Z"), updated_by_name: "Jean" };
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([
          { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), invoice_date: "2026-10-20T15:43:38-05:00" },
        ]);
      },
      body: () => validBody,
      status: 409, code: "before_billing_start",
    },
    {
      name: "Draft (corte C)",
      setup: () => vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([{ ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), status: "1" }]),
      body: () => validBody,
      status: 409, code: "provet_invoice_not_finalized",
    },
    {
      name: "C-11 (total de Provet ≠ payload)",
      setup: () => vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL + 5000)]),
      body: () => validBody,
      status: 400, code: "total_mismatch",
    },
    {
      name: "C-16 (revertida por nota crédito)",
      setup: () => {
        const ordinary = { ...provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL), id: "18", url: `${B}/invoice/18/` };
        const nc = { ...provetInvoice("", -EXPECTED_TOTAL), id: "19", url: `${B}/invoice/19/`, consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID };
        vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([ordinary]);
        serveCreditNotes([ordinary, nc]);
        const row = (id: number, invoice: number, quantity: number, sum: number, credited: string | null) => ({
          url: `${B}/invoicerow/${id}/`, invoice: `${B}/invoice/${invoice}/`, item: `${B}/item/100/`, name: "Consulta",
          quantity, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: sum, sum: 0, sum_vat: 0, credited_invoicerow: credited,
        });
        vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([
          row(48, 18, 1, EXPECTED_TOTAL, null),
          row(49, 19, -1, -EXPECTED_TOTAL, `${B}/invoicerow/48/`),
        ]);
      },
      body: () => ({ ...validBody, invoiceId: "18" }),
      status: 409, code: "consultation_fully_reversed",
    },
    {
      name: "C-18 (nota crédito sin confirmar)",
      setup: () => serveCreditNotes([{ ...provetInvoice("", -10), id: "NC-1", consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID }]),
      body: () => validBody,
      status: 409, code: "credit_note_confirmation_required",
    },
    {
      name: "10.12 (código fuera del mapeo)",
      setup: () => {},
      body: () => withItems([{ code: "PROVET-5", description: "Consulta", quantity: 1, taxed_price: EXPECTED_TOTAL }]),
      status: 400, code: "unmapped_item",
    },
    {
      name: "10.25 (línea ≠ su fila de Provet)",
      setup: () => {
        db.items = snapshotItems().map((m) => ((m as { provetCode: string }).provetCode === "100" ? { ...(m as object), siigoTaxIds: [13156] } : m));
        vi.mocked(fetchInvoiceRowsForInvoices).mockResolvedValue([{
          url: "https://p.test/invoicerow/1/", invoice: ORDINARY_INVOICE_ID, item: "https://p.test/item/100/", name: "Fila 1",
          quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: EXPECTED_TOTAL, sum: 0, sum_vat: 0, credited_invoicerow: null,
        }]);
      },
      body: () => withItems([{ code: "SERV-AMX-01", description: "Consulta", quantity: 1, taxed_price: EXPECTED_TOTAL }]),
      status: 400, code: "item_taxes_mismatch",
    },
    {
      name: "F.8 (FV hecha a mano sin confirmar)",
      setup: () => {
        const doc = validPayload.customer.identification;
        vi.mocked(siigoGet).mockReturnValue(async () => ({
          results: [{ name: "FV-3-19861", customer: { identification: doc }, total: EXPECTED_TOTAL, date: "2026-10-20", observations: "" }],
        }));
      },
      body: () => validBody,
      status: 409, code: "external_invoice_match",
    },
    {
      name: "claim (ya emitida)",
      setup: () => {
        claims.set(DOCUMENT_KEY, { status: "emitted", invoice_id: "INV-OLD", claimed_at: new Date(), last_error: null });
      },
      body: () => validBody,
      status: 409, code: "consultation_already_claimed", claimHeld: true,
    },
  ];

  describe.each(REFUSALS)("$name", ({ setup, body, status, code, claimHeld }) => {
    it.each(ORIGINS)("origin %s → %#: the same status and code, no claim row, no POST to Siigo", async (_label, origin) => {
      setup();
      const held = claimHeld ? structuredClone(claims.get(DOCUMENT_KEY)) : undefined;
      const res = await POST(makeRequest(withOrigin(body(), origin)));
      const json = await res.json();
      expect({ status: res.status, code: json.error?.code }).toEqual({ status, code });
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(db.invoices.size).toBe(0);
      if (claimHeld) {
        expect(claims.get(DOCUMENT_KEY)).toEqual(held);
      } else {
        expect(claims.size).toBe(0);
        expect(insertedClaim()).toBe(false);
      }
      // Audited with the origin it carried (absent = drawer). The outcome is the code table's, the same for
      // every origin (`provet_invoice_not_finalized` is not in it and reads `uncertain` since before E.2: §H).
      const [event] = await auditedEvents();
      expect(event).toMatchObject({ event: "invoice.emit", http_status: status, code, detail: { origin: origin ?? "drawer" } });
      expect(event.outcome).toBe(code === "provet_invoice_not_finalized" ? "uncertain" : "blocked");
    });
  });

  it.each(ORIGINS)("origin %s with the switch on → 200 and the claim `emitted`", async (_label, origin) => {
    const res = await POST(makeRequest(withOrigin(validBody, origin)));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-E2" });
    expect(submitInvoice).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("direct + netConfirmed (credit note: %s) → 400 direct_not_eligible before anything is read; no claim", async (withCreditNote) => {
    if (withCreditNote) serveCreditNotes([{ ...provetInvoice("", -10), id: "NC-1", consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID }]);
    const res = await POST(makeRequest({ ...validBody, netConfirmed: true, origin: "direct" }));
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("direct_not_eligible");
    expect(json.error.message).toContain("Revisar");
    expect(claims.size).toBe(0);
    expect(insertedClaim()).toBe(false);
    expect(queryMock).not.toHaveBeenCalled();
    expect(getProvetAccessToken).not.toHaveBeenCalled();
    expect(getSiigoAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it("the drawer with netConfirmed on a real credit note still emits (D12 is the direct button's only)", async () => {
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    serveCreditNotes([{ ...provetInvoice("", -10), id: "NC-1", consultation: null, credit_note: true, credit_note_original_invoice: "https://provet.test/api/0.1/invoice/ORIG/", original_consultation: CONSULTATION_ID }]);
    const res = await POST(makeRequest({ ...validBody, netConfirmed: true, origin: "drawer" }));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
  });

  it.each([undefined, "", "false", "1", "TRUE", "yes"])("switch %j → direct 409 direct_emission_disabled before anything is read; no claim", async (value) => {
    if (value === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
    else process.env.DIRECT_EMISSION_ENABLED = value;
    const res = await POST(makeRequest({ ...validBody, origin: "direct" }));
    const json = await res.json();
    expect(res.status).toBe(409);
    expect(json.error.code).toBe("direct_emission_disabled");
    expect(json.error.message).toContain("Revisar");
    expect(claims.size).toBe(0);
    expect(queryMock).not.toHaveBeenCalled();
    expect(getProvetAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 409, code: "direct_emission_disabled", detail: { origin: "direct" } }),
    ]);
  });

  it.each([["absent", undefined], ["drawer", "drawer"]] as const)("switch off → origin %s is not affected: 200", async (_label, origin) => {
    delete process.env.DIRECT_EMISSION_ENABLED;
    const res = await POST(makeRequest(withOrigin(validBody, origin)));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
  });

  it("an origin outside the enum → 400 invalid_payload before any claim (the schema)", async () => {
    const res = await POST(makeRequest({ ...validBody, origin: "robot" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(claims.size).toBe(0);
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it.each(ORIGINS)("audit: origin %s on the `ok` event, detail ≤ 2 KB, no customer data", async (_label, origin) => {
    const res = await POST(makeRequest(withOrigin(validBody, origin)));
    expect(res.status).toBe(200);
    const [event] = await auditedEvents();
    expect(event).toMatchObject({ event: "invoice.emit", outcome: "ok", detail: { number: "9201", persisted: true, origin: origin ?? "drawer" } });
    expect(new TextEncoder().encode(JSON.stringify(event.detail)).length).toBeLessThanOrEqual(2048);
    expect(JSON.stringify(event)).not.toContain(validPayload.customer.identification);
  });

  it.each(ORIGINS)("audit: invoice.external_match_confirmed carries origin %s too", async (_label, origin) => {
    const doc = validPayload.customer.identification;
    vi.mocked(siigoGet).mockReturnValue(async () => ({
      results: [{ name: "FV-3-19861", customer: { identification: doc }, total: EXPECTED_TOTAL, date: "2026-10-20", observations: "" }],
    }));
    const res = await POST(makeRequest(withOrigin({ ...validBody, confirmedExternalMatches: ["FV-3-19861"] }, origin)));
    expect(res.status).toBe(200);
    const confirmed = (await auditedEvents()).find((e) => e.event === "invoice.external_match_confirmed");
    expect(confirmed).toMatchObject({ detail: { matches: ["FV-3-19861"], origin: origin ?? "drawer" } });
  });
});

/**
 * Plan CE · CE2 (§3, P-CE1) — the «solo referencia» customer is behind
 * `CUSTOMER_ID_ONLY_ENABLED`, off by default: with the switch off the route
 * answers 400 before anything is read or held; on, it emits as any body.
 */
describe("POST /api/invoices — CE2: the reference-only customer behind its switch", () => {
  const stamped = { id: "INV-CE2", number: 9301, cufe: "CUFE-CE2", status: "Accepted" as const, observations: undefined };
  const ref = { id_type: "13", identification: validPayload.customer.identification, branch_office: 0, contacts: [{ email: "carlos@example.com" }] };
  const refBody = { ...validBody, payload: { ...validPayload, customer: ref } };
  const switchBefore = process.env.CUSTOMER_ID_ONLY_ENABLED;

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  });
  afterEach(() => {
    if (switchBefore === undefined) delete process.env.CUSTOMER_ID_ONLY_ENABLED;
    else process.env.CUSTOMER_ID_ONLY_ENABLED = switchBefore;
  });

  it.each([undefined, "", "false", "1", "TRUE"])("switch %j → 400 customer_id_only_disabled before anything is read; no claim, no POST", async (value) => {
    if (value === undefined) delete process.env.CUSTOMER_ID_ONLY_ENABLED;
    else process.env.CUSTOMER_ID_ONLY_ENABLED = value;
    const res = await POST(makeRequest(refBody));
    const json = await res.json();
    expect(res.status).toBe(400);
    expect(json.error.code).toBe("customer_id_only_disabled");
    expect(json.error.message).toContain("No se envió nada a Siigo");
    expect(claims.size).toBe(0);
    expect(queryMock).not.toHaveBeenCalled();
    expect(getProvetAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(await auditedEvents()).toEqual([expect.objectContaining({ outcome: "blocked", http_status: 400, code: "customer_id_only_disabled" })]);
  });

  it("switch off → the full customer is not affected: 200, same body to Siigo", async () => {
    delete process.env.CUSTOMER_ID_ONLY_ENABLED;
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(vi.mocked(submitInvoice).mock.calls[0][0].customer).toEqual(validPayload.customer);
  });

  it("switch on → the reference body reaches Siigo as sent (no customer field added) and the claim is emitted", async () => {
    process.env.CUSTOMER_ID_ONLY_ENABLED = "true";
    const res = await POST(makeRequest(refBody));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
    expect(vi.mocked(submitInvoice).mock.calls[0][0].customer).toEqual(ref);
  });

  it("switch on → a half body (name without address) is still a 400 invalid_payload before any claim", async () => {
    process.env.CUSTOMER_ID_ONLY_ENABLED = "true";
    const res = await POST(makeRequest({ ...refBody, payload: { ...refBody.payload, customer: { ...ref, name: ["CARLOS", "CONSUEGRA"] } } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(claims.size).toBe(0);
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it("switch on → a reference without the Siigo email is a 400 invalid_payload (no variant without email, P-CE2)", async () => {
    process.env.CUSTOMER_ID_ONLY_ENABLED = "true";
    const { contacts, ...noEmail } = ref;
    void contacts;
    const res = await POST(makeRequest({ ...refBody, payload: { ...refBody.payload, customer: noEmail } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_payload");
    expect(submitInvoice).not.toHaveBeenCalled();
  });
});

/**
 * P4/A2 T6 (plan §3.3) — the server decides the payment mode: the payload,
 * built in the browser from a mapping cached up to 60 s (V-1), must match the
 * mode saved in `catalog_mapping`, before the claim and before Siigo.
 */
describe("POST /api/invoices — P4/A2 T6: payment mode verified on the server", () => {
  /** Invented id (plan §2.1). */
  const CREDIT_ID = 7001;
  const stamped = { id: "INV-P1", number: 1, cufe: "C", status: "Accepted" as const, observations: undefined };
  const creditPayload = { ...validPayload, payments: [{ id: CREDIT_ID, value: EXPECTED_TOTAL, due_date: validPayload.date }] };
  const creditBody = { ...validBody, payload: creditPayload };
  const row = (invoiceId: string) => db.invoices.get(invoiceId);
  /**
   * The body the fake Siigo received for `validBody` with key `KEYT6CONTADO01`,
   * captured from the route BEFORE T6 (2026-11-16). Never edited to pass.
   */
  const CONTADO_BODY_BEFORE_T6 =
    '{"document":{"id":2372},"date":"2026-08-15","customer":{"person_type":"Person","id_type":"13","identification":"1234567890","branch_office":0,"name":["María García","López"],"contacts":[{"first_name":"María García","last_name":"López","email":"maria.garcia@email.com","phone":{"number":"3105550101"}}],"address":{"address":"Calle 80 #45-23","city":{"country_code":"Co","state_code":"11","city_code":"11001"}},"fiscal_responsibilities":[{"code":"R-99-PN"}]},"seller":62,"items":[{"code":"SERV-CG-01","description":"Consulta General Veterinaria","quantity":1,"taxed_price":80000}],"payments":[{"id":5636,"value":80000}],"stamp":{"send":false},"mail":{"send":false},"observations":"Consulta Provet #provet-consult-9911 · FEV:KEYT6CONTADO01"}';

  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    // The suite above leaves a hand-made FV in the live search; `clearAllMocks` keeps implementations.
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
  });

  /** Refused before the claim, Siigo's auth and the POST: nothing sent, nothing held. */
  async function expectRefused(body: unknown, status: number, code: string) {
    const res = await POST(makeRequest(body));
    const json = await res.json();
    expect(res.status).toBe(status);
    expect(json.error.code).toBe(code);
    expect(claims.size).toBe(0);
    expect(db.invoices.size).toBe(0);
    expect(getSiigoAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
    return json.error.message as string;
  }

  it("contado: the body Siigo receives is byte for byte the one before T6; the row says 'contado'", async () => {
    const res = await POST(makeRequest(validBody, "KEYT6CONTADO01"));
    expect(res.status).toBe(200);
    // Plan V · V2.3 (P2: the invoice number goes wherever the old id went) — the ONE intended difference is the
    // id inside `observations`, which must name the claim's key for the reconciler (`resolveMarker`). The
    // literal above is untouched; every other byte is still T6's.
    const expected = CONTADO_BODY_BEFORE_T6.replace("Consulta Provet #provet-consult-9911 · ", `Consulta Provet #${DOCUMENT_KEY} · `);
    expect(expected).not.toBe(CONTADO_BODY_BEFORE_T6);
    expect(JSON.stringify(vi.mocked(submitInvoice).mock.calls[0][0])).toBe(expected);
    expect(row("INV-P1")?.[5]).toBe("Efectivo");
    expect(row("INV-P1")?.[14]).toBe("contado");
  });

  it("contado saved, a payload with due_date (a PC still on credito) → 409 payment_mode_changed, no claim, no POST", async () => {
    const message = await expectRefused(creditBody, 409, "payment_mode_changed");
    expect(message).toBe("La forma de pago de la factura cambió en Ajustes. Recargue la página y vuelva a emitir. No se envió nada.");
  });

  it("credito saved, a contado payload (a PC with the old mapping) → 409 payment_mode_changed, no claim, no POST", async () => {
    db.paymentMode = "credito";
    db.creditPaymentTypeId = CREDIT_ID;
    await expectRefused(validBody, 409, "payment_mode_changed");
  });

  it.each([
    ["another form", [{ id: 7002, value: EXPECTED_TOTAL, due_date: validPayload.date }]],
    ["due_date other than the invoice date", [{ id: CREDIT_ID, value: EXPECTED_TOTAL, due_date: "2026-08-16" }]],
    ["the credit form without due_date", [{ id: CREDIT_ID, value: EXPECTED_TOTAL }]],
  ])("credito saved, %s → 409 payment_mode_changed, no claim, no POST", async (_label, payments) => {
    db.paymentMode = "credito";
    db.creditPaymentTypeId = CREDIT_ID;
    await expectRefused({ ...validBody, payload: { ...validPayload, payments } }, 409, "payment_mode_changed");
  });

  it("credito saved without credit_payment_type_id → 409 missing_emission_setting, no claim, no POST", async () => {
    db.paymentMode = "credito";
    db.creditPaymentTypeId = null;
    const message = await expectRefused(creditBody, 409, "missing_emission_setting");
    expect(message).toContain("la forma de pago de crédito");
  });

  it.each([
    ["mode outside the enum", "financiado", null],
    ["mode NULL", null, null],
    ["mode column absent", undefined, null],
    ["credito with an id outside the CHECK", "credito", 0],
  ])("%s → 503 payment_mode_unavailable, never «assume contado»", async (_label, mode, creditId) => {
    db.paymentMode = mode;
    db.creditPaymentTypeId = creditId;
    const message = await expectRefused(validBody, 503, "payment_mode_unavailable");
    expect(message).toContain("No se envió la factura a Siigo");
  });

  it("credito saved, the credit payload → 200; the row carries payment_mode 'credito' and the credit label", async () => {
    db.paymentMode = "credito";
    db.creditPaymentTypeId = CREDIT_ID;
    const res = await POST(makeRequest(creditBody, "KEYT6CREDITO01"));
    expect(res.status).toBe(200);
    expect(row("INV-P1")?.[14]).toBe("credito");
    expect(row("INV-P1")?.[5]).toBe("Crédito");
    // Only `payments` differs from the contado body.
    const sent = JSON.parse(JSON.stringify(vi.mocked(submitInvoice).mock.calls[0][0]));
    const before = JSON.parse(CONTADO_BODY_BEFORE_T6);
    expect(sent.payments).toEqual([{ id: CREDIT_ID, value: 80000, due_date: "2026-08-15" }]);
    expect({ ...sent, payments: null, observations: null }).toEqual({ ...before, payments: null, observations: null });
  });

  it("the mode comes from the same catalog_mapping query as payments and items", async () => {
    await POST(makeRequest(validBody));
    const reads = queryMock.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.includes("FROM catalog_mapping"));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("invoice_payment_mode");
    expect(reads[0]).toContain("credit_payment_type_id");
  });

  it("audit: payment_mode_changed, missing_emission_setting and payment_mode_unavailable are `blocked`", async () => {
    await POST(makeRequest(creditBody));
    db.paymentMode = "credito";
    await POST(makeRequest(creditBody));
    db.paymentMode = "financiado";
    await POST(makeRequest(creditBody));
    const events = (await auditedEvents()).filter((e) => e.event === "invoice.emit");
    expect(events.map((e) => [e.code, e.outcome])).toEqual([
      ["payment_mode_changed", "blocked"],
      ["missing_emission_setting", "blocked"],
      ["payment_mode_unavailable", "blocked"],
    ]);
  });
});

/**
 * Plan D · D3b (docs/PLAN_FACTURAR_DIRECTO.md §2.2) — the Ajustes switch
 * (`catalog_mapping.direct_emission_enabled`), read in the same query as the
 * mapping, before the claim and before Siigo: `direct` is emitted only when it
 * is exactly `true` (and the Vercel variable of E.2 is on). Anything else —
 * off, NULL, absent column, a non-boolean — refuses `direct` with E.2's 409.
 * The drawer (`origin` absent or `drawer`) never reads it.
 */
describe("POST /api/invoices — D3b: Ajustes switch for «Facturar directo»", () => {
  const stamped = { id: "INV-D3B", number: 9301, cufe: "CUFE-D3B", status: "Accepted" as const, observations: undefined };
  const switchBefore = process.env.DIRECT_EMISSION_ENABLED;
  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    process.env.DIRECT_EMISSION_ENABLED = "true";
  });
  afterEach(() => {
    if (switchBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
    else process.env.DIRECT_EMISSION_ENABLED = switchBefore;
  });
  const insertedClaim = () => db.log.some((sql) => sql.startsWith("INSERT INTO invoice_claims"));

  it.each([["off", false], ["NULL", null], ["absent (column missing)", undefined], ["the string 'true'", "true"], ["1", 1]])(
    "Ajustes %s → direct 409 direct_emission_disabled: 0 claim, 0 Siigo auth, 0 POST; audited blocked",
    async (_label, value) => {
      db.directEmission = value;
      const res = await POST(makeRequest({ ...validBody, origin: "direct" }));
      const json = await res.json();
      expect(res.status).toBe(409);
      expect(json.error.code).toBe("direct_emission_disabled");
      expect(json.error.message).toContain("Revisar");
      expect(claims.size).toBe(0);
      expect(insertedClaim()).toBe(false);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(db.invoices.size).toBe(0);
      expect(await auditedEvents()).toEqual([
        expect.objectContaining({ outcome: "blocked", http_status: 409, code: "direct_emission_disabled", detail: { origin: "direct" } }),
      ]);
    },
  );

  it("Ajustes on → direct emits exactly as in E.2 (200, claim emitted, 1 POST)", async () => {
    const res = await POST(makeRequest({ ...validBody, origin: "direct" }));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-D3B" });
    expect(submitInvoice).toHaveBeenCalledTimes(1);
  });

  it.each([["absent", undefined], ["drawer", "drawer"]] as const)("Ajustes off → origin %s is not affected: 200", async (_label, origin) => {
    db.directEmission = false;
    const res = await POST(makeRequest(origin === undefined ? validBody : { ...validBody, origin }));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)?.status).toBe("emitted");
    expect(submitInvoice).toHaveBeenCalledTimes(1);
  });

  it("the switch comes from the one catalog_mapping query (no extra read)", async () => {
    await POST(makeRequest({ ...validBody, origin: "direct" }));
    const reads = queryMock.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.includes("FROM catalog_mapping"));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("direct_emission_enabled");
  });

  it("catalog_mapping unreadable → 503 for direct and drawer alike, no claim (never read as on)", async () => {
    db.failOn = ["FROM catalog_mapping"];
    for (const origin of ["direct", undefined]) {
      const res = await POST(makeRequest(origin === undefined ? validBody : { ...validBody, origin }));
      expect(res.status).toBe(503);
    }
    expect(insertedClaim()).toBe(false);
    expect(submitInvoice).not.toHaveBeenCalled();
  });
});

/**
 * Plan PC · PC2 (docs/PLAN_PUESTOS_CONCURRENTES.md H-1) — the payload's
 * `document.id` and `seller` against `catalog_mapping`, read in the same query
 * as the rest of the mapping, after it and before the claim and Siigo's auth:
 * a PC whose mapping is up to 60 s old (`CATALOG_POLL_MS`) is refused with
 * nothing held and nothing sent. Drawer and direct alike.
 */
describe("POST /api/invoices — PC2: comprobante and seller verified on the server", () => {
  const stamped = { id: "INV-PC2", number: 9401, cufe: "CUFE-PC2", status: "Accepted" as const, observations: undefined };
  const switchBefore = process.env.DIRECT_EMISSION_ENABLED;
  beforeEach(() => {
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    process.env.DIRECT_EMISSION_ENABLED = "true";
  });
  afterEach(() => {
    if (switchBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
    else process.env.DIRECT_EMISSION_ENABLED = switchBefore;
  });
  const insertedClaim = () => db.log.some((sql) => sql.startsWith("INSERT INTO invoice_claims"));

  /** Refused before the claim, Siigo's auth and the POST; audited `blocked` at that status. */
  async function expectRefused(body: unknown, status: number, code: string) {
    const res = await POST(makeRequest(body));
    const json = await res.json();
    expect(res.status).toBe(status);
    expect(json.error.code).toBe(code);
    expect(claims.size).toBe(0);
    expect(insertedClaim()).toBe(false);
    expect(db.invoices.size).toBe(0);
    expect(getSiigoAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
    expect((await auditedEvents()).filter((e) => e.event === "invoice.emit")).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: status, code }),
    ]);
    return json.error.message as string;
  }

  it.each([["drawer", undefined], ["direct", "direct"]] as const)("%s: saved = payload → 200, the flow of today (1 POST, claim emitted)", async (_label, origin) => {
    const res = await POST(makeRequest(origin === undefined ? validBody : { ...validBody, origin }));
    expect(res.status).toBe(200);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-PC2" });
    expect(submitInvoice).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["comprobante changed", 2380, 62],
    ["seller changed", 2372, 63],
    ["both changed", 2380, 63],
  ])("%s in Ajustes → 409 emission_setting_mismatch: 0 claim, 0 Siigo auth, 0 POST; audited blocked", async (_label, documentTypeId, sellerId) => {
    db.documentTypeId = documentTypeId;
    db.sellerId = sellerId;
    const message = await expectRefused(validBody, 409, "emission_setting_mismatch");
    expect(message).toBe("El comprobante o el vendedor de Ajustes cambió. Recargue la página y vuelva a emitir. No se envió nada a Siigo y la consulta no quedó bloqueada.");
  });

  it("direct with the old comprobante → the same 409, nothing held", async () => {
    db.documentTypeId = 2380;
    await expectRefused({ ...validBody, origin: "direct" }, 409, "emission_setting_mismatch");
  });

  it("the Ajustes switch off still answers first for direct (E.2's 409, never the mismatch)", async () => {
    db.directEmission = false;
    db.documentTypeId = 2380;
    await expectRefused({ ...validBody, origin: "direct" }, 409, "direct_emission_disabled");
  });

  it.each([
    ["no catalog_mapping row", { mappingRow: false }],
    ["comprobante NULL", { documentTypeId: null }],
    ["seller NULL", { sellerId: null }],
    ["comprobante column absent", { documentTypeId: undefined }],
    ["seller column absent", { sellerId: undefined }],
    ["comprobante as text '2372'", { documentTypeId: "2372" }],
    ["seller as a float", { sellerId: 62.5 }],
    ["comprobante 0", { documentTypeId: 0 }],
  ])("%s → 503 missing_emission_setting, never «not compared»", async (_label, patch) => {
    Object.assign(db, patch);
    const message = await expectRefused(validBody, 503, "missing_emission_setting");
    expect(message).toContain("Ajustes");
  });

  it("a PC stale on both the seller and the payment mode → the comprobante/seller check answers first", async () => {
    db.sellerId = 63;
    db.paymentMode = "credito";
    db.creditPaymentTypeId = 7001;
    await expectRefused(validBody, 409, "emission_setting_mismatch");
  });

  it("comprobante and seller come from the one catalog_mapping query (no extra read)", async () => {
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    const reads = queryMock.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.includes("FROM catalog_mapping"));
    expect(reads).toHaveLength(1);
    expect(reads[0]).toContain("document_type_id");
    expect(reads[0]).toContain("seller_id");
  });
});

describe("POST /api/invoices — Plan V · V3.3: a dismissed invoice is never emitted", () => {
  const stamped = { id: "INV-V33", number: 9501, cufe: "CUFE-V33", status: "Accepted" as const, observations: undefined };
  const DISMISSED_TEXT =
    `La factura N.º ${DOCUMENT_KEY} fue descartada («Ya está en Siigo») por Andrea. No se envió nada a Siigo. ` +
    "Si debe emitirse desde la app, primero use «Volver a la lista».";
  const switchBefore = process.env.DIRECT_EMISSION_ENABLED;
  afterEach(() => {
    if (switchBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
    else process.env.DIRECT_EMISSION_ENABLED = switchBefore;
  });
  beforeEach(() => {
    process.env.DIRECT_EMISSION_ENABLED = "true";
    vi.clearAllMocks();
    claims.clear();
    resetDb();
    vi.mocked(getSiigoAccessToken).mockResolvedValue({ accessToken: mockAccessToken, partnerId: mockPartnerId });
    vi.mocked(getProvetAccessToken).mockResolvedValue("provet-tok-live");
    vi.mocked(fetchInvoicesForConsultation).mockResolvedValue([provetInvoice(CONSULTATION_ID, EXPECTED_TOTAL)]);
    vi.mocked(fetchCreditNotesForConsultation).mockResolvedValue([]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(drawerRows);
    vi.mocked(reconcileInvoice).mockResolvedValue(null);
    vi.mocked(siigoGet).mockReturnValue(async () => ({ results: [] }));
    vi.mocked(submitInvoice).mockResolvedValue(stamped);
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
  });
  const dismissalReads = () => queryMock.mock.calls.map(([sql]) => String(sql)).filter((sql) => sql.includes("FROM queue_dismissals"));

  it("not dismissed → 200 as today; the dismissal is read twice (before Provet, and under the key's lock after the claim)", async () => {
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    expect(submitInvoice).toHaveBeenCalledTimes(1);
    expect(claims.get(DOCUMENT_KEY)).toMatchObject({ status: "emitted", invoice_id: "INV-V33" });
    expect(dismissalReads()).toHaveLength(2);
    const claimAt = db.log.findIndex((h) => h.startsWith("INSERT INTO invoice_claims"));
    const lockAt = db.log.findLastIndex((h) => h.includes("pg_advisory_xact_lock"));
    expect(claimAt).toBeGreaterThan(-1);
    expect(lockAt).toBeGreaterThan(claimAt);
  });

  it.each([["drawer", undefined], ["direct", "direct"]] as const)(
    "%s: dismissed → 409 queue_row_dismissed in Spanish: 0 Provet, 0 claim, 0 Siigo auth, 0 POST; audited blocked",
    async (_label, origin) => {
      db.dismissal = { dismissed_at: new Date("2026-11-20T15:30:00Z"), dismissed_name: "Andrea" };
      const res = await POST(makeRequest(origin === undefined ? validBody : { ...validBody, origin }));
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: { code: "queue_row_dismissed", message: DISMISSED_TEXT } });
      expect(fetchInvoicesForConsultation).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
      expect(db.log.some((h) => h.startsWith("INSERT INTO invoice_claims"))).toBe(false);
      expect(getSiigoAccessToken).not.toHaveBeenCalled();
      expect(submitInvoice).not.toHaveBeenCalled();
      expect((await auditedEvents()).filter((e) => e.event === "invoice.emit")).toEqual([
        expect.objectContaining({ outcome: "blocked", http_status: 409, code: "queue_row_dismissed" }),
      ]);
    },
  );

  it("dismissed by another PC after the first check (the claim is held) → 409, the claim released, 0 POST; audited blocked", async () => {
    db.dismissal = { dismissed_at: new Date("2026-11-20T15:30:00Z"), dismissed_name: "Andrea" };
    db.dismissAfterClaim = true;
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "queue_row_dismissed", message: DISMISSED_TEXT } });
    expect(submitInvoice).not.toHaveBeenCalled();
    expect(claims.size).toBe(0);
    expect(db.log.some((h) => h.startsWith("DELETE FROM invoice_claims"))).toBe(true);
    expect((await auditedEvents()).filter((e) => e.event === "invoice.emit")).toEqual([
      expect.objectContaining({ outcome: "blocked", http_status: 409, code: "queue_row_dismissed" }),
    ]);
  });

  it("the dismissal cannot be read before the claim → 503 database_unavailable in Spanish, 0 claim, 0 POST (never «not dismissed»)", async () => {
    db.failOn = ["FROM queue_dismissals"];
    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json).toEqual({ error: { code: "database_unavailable", message: expect.stringMatching(/^No se pudo verificar si la factura fue descartada/) } });
    expect(JSON.stringify(json)).not.toMatch(/simulated/);
    expect(claims.size).toBe(0);
    expect(getSiigoAccessToken).not.toHaveBeenCalled();
    expect(submitInvoice).not.toHaveBeenCalled();
  });

  it("the re-check after the claim fails → 503, the claim released (nothing was sent), 0 POST", async () => {
    let reads = 0;
    const base = queryMock.getMockImplementation()!;
    queryMock.mockImplementation(async (sql, params) => {
      if (typeof sql === "string" && sql.includes("FROM queue_dismissals") && ++reads === 2) throw new Error("simulated: statement timeout");
      return base(sql, params);
    });
    try {
      const res = await POST(makeRequest(validBody));
      expect(res.status).toBe(503);
      expect((await res.json()).error.code).toBe("database_unavailable");
      expect(submitInvoice).not.toHaveBeenCalled();
      expect(claims.size).toBe(0);
    } finally {
      queryMock.mockImplementation(base);
    }
  });
});
