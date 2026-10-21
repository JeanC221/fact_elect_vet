import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { Pool } from "pg";
import { siigoInvoicePayloadSchema, type SiigoInvoiceResponse } from "@/schemas/siigo";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";
import { createEmissionSchema, seededRandom, untilInFlight, waitForAuditRow, warmPool } from "@/test/pgRouteHarness";

/**
 * M.10 (§16.3-E nivel 2) — N simultaneous `POST /api/invoices` for one
 * consultation through the REAL handler, claim functions and history store,
 * against a real Postgres (`TEST_PG_URL=postgres://… npx vitest run
 * route.concurrency.pg`); skipped otherwise. Only Provet and Siigo are fakes —
 * Siigo's POST and its marker lookup (`reconcileInvoice`), both over one
 * document store: every POST is counted and answered after a configurable
 * latency; the lookup matches whole `FEV:` tokens and, like the real one,
 * refuses more than one match. Never the real Siigo.
 *
 * Pins, per scenario, the number of POSTs that reached Siigo: always 1.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tm10_invoices";
// `idleTimeoutMillis: 0` keeps the warmed connections open for the whole file (pg-pool closes idle ones after 10 s).
const pool = url ? new Pool({ connectionString: url, max: 30, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/services/db")>()), getPool: () => pool }));

/** The fake Siigo: one shared document store, a POST log and the knobs each scenario turns. */
const siigo = vi.hoisted(() => ({
  posts: [] as string[],
  docs: [] as { id: string; observations: string }[],
  /** Never reset: document ids stay unique across tests (the history table is shared). */
  created: 0,
  latencyMs: (): number => 0,
  /** Set: every POST waits for it after its latency (a POST still in flight). */
  hold: null as Promise<void> | null,
  /** The document is created but the answer is lost (`request_timeout`, no status). */
  loseAnswer: false,
  /** The verification lookup after an ambiguous POST fails (→ `emission_unverified`). */
  lookupFails: false,
}));

vi.mock("@/services/siigoAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/siigoAuth")>()),
  getSiigoAccessToken: vi.fn(async () => ({ accessToken: "siigo-tok", partnerId: "PARTNER" })),
}));
vi.mock("@/services/provetAuth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/provetAuth")>()),
  getProvetAccessToken: vi.fn(async () => "provet-tok"),
}));
vi.mock("@/services/provetApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/provetApi")>()),
  fetchInvoicesForConsultation: vi.fn(),
  fetchCreditNotesForConsultation: vi.fn(async () => []),
  fetchInvoiceRowsForInvoices: vi.fn(),
}));
// F.8 — the live Siigo search reads a fake Siigo: an empty listing unless a test says otherwise.
vi.mock("@/services/siigoLiveMatch", async () => {
  const actual = await vi.importActual<typeof import("@/services/siigoLiveMatch")>("@/services/siigoLiveMatch");
  return { ...actual, siigoGet: vi.fn(() => async () => ({ results: [] })) };
});

vi.mock("@/services/siigoApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/siigoApi")>();
  return {
    ...actual,
    submitInvoice: vi.fn(async (payload: { observations?: string }, _token: string, _partner: string, key: string) => {
      siigo.posts.push(key);
      await new Promise((r) => setTimeout(r, siigo.latencyMs()));
      if (siigo.hold) await siigo.hold;
      const doc = { id: `INV-${++siigo.created}`, observations: payload.observations ?? "" };
      siigo.docs.push(doc);
      if (siigo.loseAnswer) throw new actual.SiigoApiError("request_timeout", "Siigo no respondió a tiempo.");
      return { id: doc.id, number: siigo.docs.length, cufe: `CUFE-${doc.id}`, status: "Accepted", observations: undefined };
    }),
  };
});
vi.mock("@/services/invoiceReconciliation", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/invoiceReconciliation")>();
  return {
    ...actual,
    // The marker lookup over the fake store: what Siigo's listing would answer.
    reconcileInvoice: vi.fn(async (marker: string): Promise<SiigoInvoiceResponse | null> => {
      if (siigo.lookupFails) throw new Error("simulated: el listado de Siigo no respondió");
      const found = siigo.docs.filter((d) => (d.observations.match(/FEV:[A-Za-z0-9]+/g) ?? ([] as string[])).includes(marker));
      if (found.length > 1) throw new actual.AmbiguousReconciliationError(found.length);
      const doc = found[0];
      return doc ? { id: doc.id, number: 1, cufe: `CUFE-${doc.id}`, status: "Accepted", observations: undefined } : null;
    }),
  };
});

const { POST } = await import("./route");
const { DELETE: adminRelease } = await import("@/app/api/invoice-claims/route");
const { claimConflictMessage } = await import("@/services/invoiceClaims");
const { fetchInvoicesForConsultation, fetchInvoiceRowsForInvoices } = await import("@/services/provetApi");
const { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, sessionRequest } = await import("@/test/sessionRequest");

/** The line production sends (`taxed_price`, VAT-inclusive), as in `route.test.ts`. */
const payload = siigoInvoicePayloadSchema.parse({
  ...mockSiigoInvoicePayloads[0],
  items: [{ code: "SERV-CG-01", description: "Consulta General Veterinaria", quantity: 1, taxed_price: 80000 }],
});
const ORDINARY_INVOICE_ID = "PROVET-INV-1";

/** One "PC": its own session (receptionist or admin) and its own Idempotency-Key, like the drawer. */
const emit = (consultationId: string, key: string, admin = false) =>
  sessionRequest("/api/invoices", admin ? ADMIN_SESSION : EMPLOYEE_SESSION, {
    method: "POST",
    body: { consultationId, expectedTotal: 80000, payload },
  }).then((req) => {
    req.headers.set("X-Idempotency-Key", key);
    return POST(req);
  });

const bodyOf = async (res: Response) => ({ status: res.status, json: (await res.json()) as { id?: string; error?: { code: string; message: string } } });

async function claimRow(consultationId: string) {
  const r = await pool!.query<{ status: string; idempotency_key: string; invoice_id: string | null }>(
    "SELECT status, idempotency_key, invoice_id FROM invoice_claims WHERE consultation_id = $1",
    [consultationId],
  );
  return r.rows[0] ?? null;
}

async function historyRows(consultationId: string) {
  return (await pool!.query<{ invoice_id: string }>("SELECT invoice_id FROM invoices WHERE consultation_id = $1", [consultationId])).rows;
}

let seq = 0;
/** A fresh consultation id (digits only: it goes into the Siigo marker) and its Idempotency-Keys. */
const nextConsultation = () => String(910_000 + ++seq);
const keyFor = (consultationId: string, i: number) => `KM10${consultationId}P${i}`;

describe.skipIf(!url)("POST /api/invoices under real concurrency (Postgres, fake Provet/Siigo)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    // The two fixture people behind the sessions (`attempt_by`/`emitted_by` reference them).
    await createEmissionSchema(pool!, SCHEMA, [
      { id: FIXTURE_STAFF_IDS.admin, name: "Jean" },
      { id: FIXTURE_STAFF_IDS.employee, name: "Andrea" },
    ]);
    // Sandbox mode: the fixture payload sends `stamp.send: false` (task 10.14).
    await pool!.query(`INSERT INTO ${SCHEMA}.credentials_config VALUES (1, 'sandbox', '{}', now())`);
    // Task 10.12 — a saved mapping that covers the line's code; Provet item 100 ↔ SERV-CG-01.
    await pool!.query(`INSERT INTO ${SCHEMA}.catalog_mapping (id, payments, items) VALUES (1, $1, $2)`, [
      JSON.stringify([{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }]),
      JSON.stringify([
        { provetCode: "100", siigoProductId: "prod-SERV-CG-01", siigoProductCode: "SERV-CG-01", siigoTaxIds: [] },
        { provetCode: "__fallback__", siigoProductId: null },
      ]),
    ]);
    await warmPool(pool!, 30);
  }, 60_000);
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  // Handler logs are kept quiet, but printed if the test fails (a lost history row or claim update says why).
  let consoleErrors: unknown[][] = [];
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach((ctx) => {
    consoleErrors = [];
    errorSpy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => void consoleErrors.push(args));
    ctx.onTestFailed(() => {
      for (const args of consoleErrors) process.stderr.write(`[console.error] ${args.map(String).join(" ")}\n`);
    });
    siigo.posts = [];
    siigo.docs = [];
    siigo.latencyMs = () => 0;
    siigo.hold = null;
    siigo.loseAnswer = false;
    siigo.lookupFails = false;
    // Provet: the consultation's Finalized invoice (80.000) and the one row the payload bills.
    vi.mocked(fetchInvoicesForConsultation).mockImplementation(async (consultationId) => [
      {
        id: ORDINARY_INVOICE_ID, url: null, status: "3", total: 80000, total_vat: 0, total_with_vat: 80000,
        consultation: consultationId, credit_note: false, original_consultation: null, client: null, invoice_number: null,
      },
    ]);
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(async (ids) =>
      ids.includes(ORDINARY_INVOICE_ID)
        ? [{
            url: "https://provet.test/invoicerow/900/", invoice: ORDINARY_INVOICE_ID, item: "100", name: "Consulta",
            quantity: 1, price: 0, price_with_vat: 0, vat_percentage: 0, sum_total: 80000, sum: 0, sum_vat: 0, credited_invoicerow: null,
          }]
        : [],
    );
  });
  afterEach(() => errorSpy.mockRestore());

  /** The texts a losing PC may see: the winner still in Siigo, or already done. */
  const loserTexts = (invoiceId: string) => [
    claimConflictMessage({ consultationId: "", status: "pending", invoiceId: null, claimedAt: new Date(), lastError: null }),
    claimConflictMessage({ consultationId: "", status: "emitted", invoiceId, claimedAt: new Date(), lastError: null }),
  ];

  describe.each([2, 5, 10])("%i PCs press «Emitir Factura» on the same consultation at once", (n) => {
    it.each([
      ["0 ms", () => () => 0],
      ["2 s", () => () => 2_000],
      // Seeded per N: a failing interleaving replays.
      ["random 0–2 s", (seed: number) => {
        const random = seededRandom(seed);
        return () => Math.floor(random() * 2_000);
      }],
    ])("Siigo latency %s: exactly 1 POST reaches Siigo, 1 × 200 and N−1 × 409 with their text (3 rounds)", async (_l, latency) => {
      siigo.latencyMs = latency(1_010 + n);
      for (let round = 0; round < 3; round++) {
        const cid = nextConsultation();
        const postsBefore = siigo.posts.length;
        const results = await Promise.all(Array.from({ length: n }, (_, i) => emit(cid, keyFor(cid, i), i % 2 === 1).then(bodyOf)));

        expect(siigo.posts.length - postsBefore).toBe(1);
        const ok = results.filter((r) => r.status === 200);
        const lost = results.filter((r) => r.status === 409);
        expect(ok).toHaveLength(1);
        expect(lost).toHaveLength(n - 1);
        const winnerDoc = ok[0].json.id!;
        for (const r of lost) {
          expect(r.json.error?.code).toBe("consultation_already_claimed");
          expect(loserTexts(winnerDoc)).toContain(r.json.error?.message);
        }
        // The claim records the one document, under the key that reached Siigo; one history row.
        expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: siigo.posts.at(-1), invoice_id: winnerDoc });
        expect(await historyRows(cid)).toEqual([{ invoice_id: winnerDoc }]);
      }
    });
  });

  it("a PC retries while the first POST is still in Siigo: 409 «otro dispositivo», and the first one ends 200 — 1 POST", async () => {
    const cid = nextConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = emit(cid, keyFor(cid, 0));
    try {
      // Wait until A's POST is in Siigo (its claim is `pending`).
      await untilInFlight(() => siigo.posts.length, first);
      const retry = await bodyOf(await emit(cid, keyFor(cid, 1), true));
      expect(retry.status).toBe(409);
      expect(retry.json.error).toEqual({ code: "consultation_already_claimed", message: loserTexts("")[0] });
    } finally {
      release();
    }
    const a = await bodyOf(await first);
    expect(a.status).toBe(200);
    expect(siigo.posts).toHaveLength(1);
    expect(await claimRow(cid)).toMatchObject({ status: "emitted", invoice_id: a.json.id });
  });

  it("A's answer is lost after Siigo created it and the lookup fails: claim `unknown`, B's retry gets 409 — 1 POST", async () => {
    const cid = nextConsultation();
    siigo.loseAnswer = true;
    siigo.lookupFails = true;
    siigo.latencyMs = () => 300;
    const a = await bodyOf(await emit(cid, keyFor(cid, 0)));
    expect(a.status).toBe(502);
    expect(a.json.error?.code).toBe("emission_unverified");
    expect(await claimRow(cid)).toMatchObject({ status: "unknown", invoice_id: null });

    siigo.loseAnswer = false;
    siigo.lookupFails = false;
    const results = await Promise.all([1, 2, 3].map((i) => emit(cid, keyFor(cid, i), i === 2).then(bodyOf)));
    for (const b of results) {
      expect(b.status).toBe(409);
      expect(b.json.error).toEqual({
        code: "consultation_already_claimed",
        message: claimConflictMessage({ consultationId: cid, status: "unknown", invoiceId: null, claimedAt: new Date(), lastError: null }),
      });
    }
    expect(siigo.posts).toHaveLength(1);
    expect(siigo.docs).toHaveLength(1);
  });

  it("A's answer is lost but the lookup finds it: 200; A's browser lost that too and retries with the same key → 409 — 1 POST", async () => {
    const cid = nextConsultation();
    siigo.loseAnswer = true;
    siigo.latencyMs = () => 300;
    const a = await bodyOf(await emit(cid, keyFor(cid, 0)));
    expect(a.status).toBe(200);
    expect(a.json.id).toBe(siigo.docs[0].id);

    siigo.loseAnswer = false;
    const [sameKey, otherPc] = await Promise.all([emit(cid, keyFor(cid, 0)), emit(cid, keyFor(cid, 9), true)].map((p) => p.then(bodyOf)));
    for (const b of [sameKey, otherPc]) {
      expect(b.status).toBe(409);
      expect(b.json.error).toEqual({ code: "consultation_already_claimed", message: loserTexts(a.json.id!)[1] });
    }
    expect(siigo.posts).toHaveLength(1);
    expect(await historyRows(cid)).toEqual([{ invoice_id: a.json.id }]);
  });

  it("admin «Desbloquear» while A is in Siigo: 409 claim_may_be_in_flight (audited `blocked`), A ends 200, B still 409 — 1 POST", async () => {
    const cid = nextConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = emit(cid, keyFor(cid, 0));
    try {
      await untilInFlight(() => siigo.posts.length, first);
      const unblock = await adminRelease(
        await sessionRequest(`/api/invoice-claims?consultationId=${cid}`, ADMIN_SESSION, { method: "DELETE" }),
      );
      expect(unblock.status).toBe(409);
      expect(((await unblock.json()) as { error: { code: string } }).error.code).toBe("claim_may_be_in_flight");
      expect(await claimRow(cid)).toMatchObject({ status: "pending", idempotency_key: keyFor(cid, 0) });
      expect(await waitForAuditRow(pool!, "claim.admin_release", "consultation_id", cid)).toMatchObject({ outcome: "blocked", http_status: 409 });

      const b = await bodyOf(await emit(cid, keyFor(cid, 1), true));
      expect(b.status).toBe(409);
    } finally {
      release();
    }
    const a = await bodyOf(await first);
    expect(a.status).toBe(200);
    expect(siigo.posts).toHaveLength(1);
    expect(await claimRow(cid)).toMatchObject({ status: "emitted", invoice_id: a.json.id });
    // A's own write was not fenced off: no incident. Its `invoice.emit` is audited after the response, after any fence miss.
    expect(await waitForAuditRow(pool!, "invoice.emit", "consultation_id", cid, "ok")).not.toBeNull();
    const misses = await pool!.query("SELECT 1 FROM audit_events WHERE event = 'claim.fence_miss' AND consultation_id = $1", [cid]);
    expect(misses.rowCount).toBe(0);
  });

  it("F.3 — Producción without a cutoff, then a sale finalized before it: 409 with no claim row and no POST, audited `blocked`", async () => {
    const cid = nextConsultation();
    await pool!.query("UPDATE credentials_config SET mode = 'production' WHERE id = 1");
    try {
      const prodPayload = { ...payload, stamp: { send: true } };
      const emitProd = (key: string) =>
        sessionRequest("/api/invoices", EMPLOYEE_SESSION, { method: "POST", body: { consultationId: cid, expectedTotal: 80000, payload: prodPayload } })
          .then((req) => {
            req.headers.set("X-Idempotency-Key", key);
            return POST(req);
          })
          .then(bodyOf);

      const missing = await emitProd(keyFor(cid, 0));
      expect(missing.status).toBe(409);
      expect(missing.json.error?.code).toBe("billing_start_missing");
      expect(await waitForAuditRow(pool!, "invoice.emit", "consultation_id", cid, "blocked")).toMatchObject({ code: "billing_start_missing" });

      // The fixture's Provet invoice carries no invoice_date → `unknown`; one finalized a day before the cutoff → `before`.
      await pool!.query("UPDATE app_settings SET billing_start_at = now() WHERE id = 1");
      const unknown = await emitProd(keyFor(cid, 1));
      vi.mocked(fetchInvoicesForConsultation).mockImplementation(async (consultationId) => [
        {
          id: ORDINARY_INVOICE_ID, url: null, status: "3", total: 80000, total_vat: 0, total_with_vat: 80000,
          consultation: consultationId, credit_note: false, original_consultation: null, client: null, invoice_number: null,
          invoice_date: new Date(Date.now() - 86_400_000).toISOString(),
        },
      ]);
      const before = await emitProd(keyFor(cid, 2));
      for (const b of [unknown, before]) {
        expect(b.status).toBe(409);
        expect(b.json.error?.code).toBe("before_billing_start");
      }
      expect(await claimRow(cid)).toBeNull();
      expect(siigo.posts).toHaveLength(0);
      expect(await historyRows(cid)).toEqual([]);
    } finally {
      await pool!.query("UPDATE credentials_config SET mode = 'sandbox' WHERE id = 1");
      await pool!.query("UPDATE app_settings SET billing_start_at = NULL WHERE id = 1");
    }
  });
});
