import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { Pool } from "pg";
import { siigoInvoicePayloadSchema, type SiigoInvoiceResponse } from "@/schemas/siigo";
import { mockSiigoInvoicePayloads } from "@/mocks/siigo";
import { createEmissionSchema, directEmissionScript, seededRandom, untilInFlight, waitForAuditRow, warmPool } from "@/test/pgRouteHarness";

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
  /** Set: the POST answer carries one tax line of this value (`items[].taxes[].value`), as the real Siigo does. */
  taxValue: null as number | null,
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
      return {
        id: doc.id, number: siigo.docs.length, cufe: `CUFE-${doc.id}`, status: "Accepted", observations: undefined,
        ...(siigo.taxValue === null ? {} : { items: [{ taxes: [{ id: 1, percentage: 19, value: siigo.taxValue }] }] }),
      };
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
const { POST: dismissRoute } = await import("@/app/api/queue-dismissals/route");
const { claimConflictMessage } = await import("@/services/invoiceClaims");
const { fetchInvoicesForConsultation, fetchInvoiceRowsForInvoices } = await import("@/services/provetApi");
const { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, sessionRequest } = await import("@/test/sessionRequest");

/** The line production sends (`taxed_price`, VAT-inclusive), as in `route.test.ts`. */
const payload = siigoInvoicePayloadSchema.parse({
  ...mockSiigoInvoicePayloads[0],
  items: [{ code: "SERV-CG-01", description: "Consulta General Veterinaria", quantity: 1, taxed_price: 80000 }],
});
const ORDINARY_INVOICE_ID = "PROVET-INV-1";

/**
 * One "PC": its own session (receptionist or admin) and its own Idempotency-Key, like the drawer.
 * E.4 — `extra` adds what the queue's «Facturar» sends on top (`origin`, `netConfirmed`); without
 * it the body is the pre-E.2 one (no `origin` = drawer).
 */
const emit = (consultationId: string, key: string, admin = false, extra: { origin?: "drawer" | "direct"; netConfirmed?: boolean } = {}) =>
  sessionRequest("/api/invoices", admin ? ADMIN_SESSION : EMPLOYEE_SESSION, {
    method: "POST",
    body: { documentKey: consultationId, invoiceId: ORDINARY_INVOICE_ID, consultationId, expectedTotal: 80000, payload, ...extra },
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

/** Rows of `invoice_claims` for one consultation: the PK makes it 0 or 1; counted, not assumed. */
async function claimCount(consultationId: string) {
  return (await pool!.query("SELECT 1 FROM invoice_claims WHERE consultation_id = $1", [consultationId])).rowCount;
}

/**
 * E.4 — every `invoice.emit` row of one consultation once `n` have been written
 * (they are written detached, in any order), with the `origin` each recorded.
 * Times out to whatever is there after 2 s, so a missing row fails the count.
 */
async function emitAudits(consultationId: string, n: number) {
  const read = async () =>
    (await pool!.query<{ outcome: string; code: string | null; origin: string | null }>(
      `SELECT outcome, code, detail->>'origin' AS origin FROM audit_events
       WHERE event = 'invoice.emit' AND consultation_id = $1 ORDER BY id`,
      [consultationId],
    )).rows;
  for (let i = 0; i < 50; i++) {
    const rows = await read();
    if (rows.length >= n) return rows;
    await new Promise((r) => setTimeout(r, 40));
  }
  return read();
}

/** Siigo latency per POST; the random one is seeded (per N / per scenario) so a failing interleaving replays. */
const LATENCIES = [
  ["0 ms", () => () => 0],
  ["2 s", () => () => 2_000],
  ["random 0–2 s", (seed: number) => {
    const random = seededRandom(seed);
    return () => Math.floor(random() * 2_000);
  }],
] as const;

let seq = 0;
/** A fresh consultation id (digits only: it goes into the Siigo marker) and its Idempotency-Keys. */
// V2.3 — 11 digits: the same string is the Provet consultation id here AND the invoice number (the claim key).
const nextConsultation = () => String(11_260_910_000 + ++seq);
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
    // Plan PC · PC2 — and the fixture payload's comprobante (2372) and seller (62). The
    // harness's table lacks these two production columns (`catalog-mapping/route.pg.test.ts` adds its own).
    await pool!.query(`ALTER TABLE ${SCHEMA}.catalog_mapping ADD COLUMN document_type_id int, ADD COLUMN seller_id int`);
    await pool!.query(`INSERT INTO ${SCHEMA}.catalog_mapping (id, payments, items, document_type_id, seller_id) VALUES (1, $1, $2, 2372, 62)`, [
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
    siigo.taxValue = null;
    // Provet: the consultation's Finalized invoice (80.000) and the one row the payload bills.
    vi.mocked(fetchInvoicesForConsultation).mockImplementation(async (consultationId) => [
      {
        id: ORDINARY_INVOICE_ID, url: null, status: "3", total: 80000, total_vat: 0, total_with_vat: 80000,
        consultation: consultationId, credit_note: false, countersale: false, original_consultation: null, client: null, invoice_number: consultationId,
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
    it.each(LATENCIES)("Siigo latency %s: exactly 1 POST reaches Siigo, 1 × 200 and N−1 × 409 with their text (3 rounds)", async (_l, latency) => {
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

  it.each([
    ["sin impuestos en la respuesta de Siigo", null, "uncertain", "siigo_taxes_missing", null],
    ["Siigo declara el mismo IVA que Provet (0)", 0, "ok", "match", { provetVatCents: 0, siigoVatCents: 0 }],
    ["Siigo declara IVA y Provet cobró 0", 12780.67, "uncertain", "mismatch", { provetVatCents: 0, siigoVatCents: 1278067 }],
  ])("una emisión correcta deja su fila invoice.vat_check (escritor real): %s", async (_name, taxValue, outcome, code, detail) => {
    siigo.taxValue = taxValue;
    const cid = nextConsultation();
    const res = await bodyOf(await emit(cid, keyFor(cid, 0), true));
    expect(res.status).toBe(200);
    let rows: { outcome: string; code: string | null; detail: unknown }[] = [];
    for (let i = 0; i < 50 && rows.length === 0; i++) {
      rows = (await pool!.query<{ outcome: string; code: string | null; detail: unknown }>(
        "SELECT outcome, code, detail FROM audit_events WHERE event = 'invoice.vat_check' AND consultation_id = $1", [cid],
      )).rows;
      if (rows.length === 0) await new Promise((r) => setTimeout(r, 40));
    }
    expect(rows).toEqual([{ outcome, code, detail }]);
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
        sessionRequest("/api/invoices", EMPLOYEE_SESSION, { method: "POST", body: { documentKey: cid, invoiceId: ORDINARY_INVOICE_ID, consultationId: cid, expectedTotal: 80000, payload: prodPayload } })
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
          consultation: consultationId, credit_note: false, countersale: false, original_consultation: null, client: null, invoice_number: consultationId,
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

  /**
   * E.4 (§22.5, §22.9) — the queue's «Facturar» (`origin: "direct"`) goes
   * through the same claim as the drawer: whatever mix of buttons and PCs
   * presses at once, 1 POST reaches Siigo and `invoice_claims` holds 1 row.
   * D12: `direct` + `netConfirmed` is refused before the claim (0 rows).
   */
  describe("E.4 — «Facturar» directo y el cajón compiten por el mismo claim", () => {
    type Origin = "drawer" | "direct" | undefined;
    let switchBefore: string | undefined;
    beforeEach(() => {
      switchBefore = process.env.DIRECT_EMISSION_ENABLED;
      process.env.DIRECT_EMISSION_ENABLED = "true";
    });
    afterEach(() => {
      if (switchBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
      else process.env.DIRECT_EMISSION_ENABLED = switchBefore;
    });

    /**
     * One race: `origins[i]` is PC i's button (undefined = a pre-E.2 client, audited as `drawer`); odd PCs are admin.
     * Asserts 1 POST, 1 × 200 + N−1 × 409 `consultation_already_claimed`, 1 claim row `emitted` under the winner's
     * key, 1 history row, and one `invoice.emit` per request carrying that request's origin (the winner's on `ok`).
     */
    async function race(origins: readonly Origin[]) {
      const cid = nextConsultation();
      const postsBefore = siigo.posts.length;
      const results = await Promise.all(
        origins.map((origin, i) => emit(cid, keyFor(cid, i), i % 2 === 1, origin ? { origin } : {}).then(bodyOf)),
      );

      expect(siigo.posts.length - postsBefore).toBe(1);
      const winners = results.flatMap((r, i) => (r.status === 200 ? [i] : []));
      expect(winners).toHaveLength(1);
      const w = winners[0];
      const winnerDoc = results[w].json.id!;
      results.forEach((r, i) => {
        if (i === w) return;
        expect(r.status).toBe(409);
        expect(r.json.error?.code).toBe("consultation_already_claimed");
        expect(loserTexts(winnerDoc)).toContain(r.json.error?.message);
      });
      expect(await claimCount(cid)).toBe(1);
      expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, w), invoice_id: winnerDoc });
      expect(siigo.posts.at(-1)).toBe(keyFor(cid, w));
      expect(await historyRows(cid)).toEqual([{ invoice_id: winnerDoc }]);

      const audits = await emitAudits(cid, origins.length);
      const declared = origins.map((o) => o ?? "drawer");
      expect(audits.map((a) => a.origin).sort()).toEqual([...declared].sort());
      expect(audits.filter((a) => a.outcome === "ok").map((a) => a.origin)).toEqual([declared[w]]);
      return declared[w];
    }

    // `origin` does not change the claim path's timing and M.10 already runs the fixed 2 s: here 0 ms and random only.
    describe.each(LATENCIES.filter(([name]) => name !== "2 s"))("Siigo latency %s", (_l, latency) => {
      it("(a) two PCs press «Facturar» directo at once: 1 POST, 1 claim row (3 rounds)", async () => {
        siigo.latencyMs = latency(4_002);
        for (let round = 0; round < 3; round++) await race(["direct", "direct"]);
      });

      it("(b) «Facturar» directo on one PC and «Emitir» in the drawer on another, at once: 1 POST (4 rounds, both send orders)", async () => {
        siigo.latencyMs = latency(4_102);
        for (let round = 0; round < 4; round++) await race(round % 2 === 0 ? ["direct", "drawer"] : ["drawer", "direct"]);
      });

      it("(c) 10 PCs mixing direct, drawer and pre-E.2 clients: 1 POST (3 rounds)", async () => {
        siigo.latencyMs = latency(4_210);
        const mix: Origin[] = ["direct", "drawer", undefined, "direct", "direct", "drawer", undefined, "direct", "drawer", "direct"];
        for (let round = 0; round < 3; round++) {
          // Rotated per round: the first request to start is not always the same button.
          await race([...mix.slice(round * 3), ...mix.slice(0, round * 3)]);
        }
      });
    });

    it.each([
      ["direct", "drawer"],
      ["drawer", "direct"],
    ] as const)("(b) %s is in Siigo when %s is pressed on another PC: 409 «otro dispositivo», the first ends 200 — 1 POST", async (first, second) => {
      const cid = nextConsultation();
      let release!: () => void;
      siigo.hold = new Promise<void>((r) => { release = r; });
      const a = emit(cid, keyFor(cid, 0), false, { origin: first });
      try {
        await untilInFlight(() => siigo.posts.length, a);
        const b = await bodyOf(await emit(cid, keyFor(cid, 1), true, { origin: second }));
        expect(b.status).toBe(409);
        expect(b.json.error).toEqual({ code: "consultation_already_claimed", message: loserTexts("")[0] });
        expect(await claimRow(cid)).toMatchObject({ status: "pending", idempotency_key: keyFor(cid, 0) });
      } finally {
        release();
      }
      const done = await bodyOf(await a);
      expect(done.status).toBe(200);
      expect(siigo.posts).toEqual([keyFor(cid, 0)]);
      expect(await claimCount(cid)).toBe(1);
      expect(await claimRow(cid)).toMatchObject({ status: "emitted", invoice_id: done.json.id });
      const audits = await emitAudits(cid, 2);
      expect(audits.map((x) => [x.outcome, x.origin]).sort()).toEqual([["blocked", second], ["ok", first]].sort());
    });

    it("(d) `direct` + `netConfirmed`: 10 at once → 10 × 400 `direct_not_eligible`, 0 claim rows, 0 POSTs, audited `blocked`", async () => {
      const cid = nextConsultation();
      const results = await Promise.all(
        Array.from({ length: 10 }, (_, i) => emit(cid, keyFor(cid, i), i % 2 === 1, { origin: "direct", netConfirmed: true }).then(bodyOf)),
      );
      for (const r of results) {
        expect(r.status).toBe(400);
        expect(r.json.error?.code).toBe("direct_not_eligible");
      }
      expect(await claimCount(cid)).toBe(0);
      expect(siigo.posts).toHaveLength(0);
      expect(await historyRows(cid)).toEqual([]);
      const audits = await emitAudits(cid, 10);
      expect(audits).toHaveLength(10);
      for (const x of audits) expect(x).toEqual({ outcome: "blocked", code: "direct_not_eligible", origin: "direct" });
    });

    it("(d) `direct` + `netConfirmed` racing 1 drawer and 1 direct: the two 400s hold nothing, one of the others emits — 1 claim row, 1 POST", async () => {
      const cid = nextConsultation();
      siigo.latencyMs = () => 300;
      const requests: { origin: "drawer" | "direct"; netConfirmed?: boolean }[] = [
        { origin: "direct", netConfirmed: true },
        { origin: "drawer" },
        { origin: "direct", netConfirmed: true },
        { origin: "direct" },
      ];
      const results = await Promise.all(requests.map((extra, i) => emit(cid, keyFor(cid, i), i % 2 === 1, extra).then(bodyOf)));
      expect([results[0], results[2]].map((r) => [r.status, r.json.error?.code])).toEqual([
        [400, "direct_not_eligible"],
        [400, "direct_not_eligible"],
      ]);
      expect([results[1], results[3]].map((r) => r.status).sort()).toEqual([200, 409]);
      const w = results[1].status === 200 ? 1 : 3;
      expect(siigo.posts).toEqual([keyFor(cid, w)]);
      expect(await claimCount(cid)).toBe(1);
      expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, w), invoice_id: results[w].json.id });
      expect(await historyRows(cid)).toEqual([{ invoice_id: results[w].json.id }]);
      const audits = await emitAudits(cid, 4);
      expect(audits.filter((a) => a.code === "direct_not_eligible")).toEqual([
        { outcome: "blocked", code: "direct_not_eligible", origin: "direct" },
        { outcome: "blocked", code: "direct_not_eligible", origin: "direct" },
      ]);
      expect(audits.filter((a) => a.outcome === "ok").map((a) => a.origin)).toEqual([requests[w].origin]);
      expect(audits).toHaveLength(4);
    });

    it("switch off: 5 direct + 5 drawer at once → 5 × 409 `direct_emission_disabled` that hold nothing, the drawer emits once", async () => {
      process.env.DIRECT_EMISSION_ENABLED = "false";
      const cid = nextConsultation();
      siigo.latencyMs = () => 300;
      const origins = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? "direct" : "drawer") as "direct" | "drawer");
      const results = await Promise.all(origins.map((origin, i) => emit(cid, keyFor(cid, i), i % 3 === 0, { origin }).then(bodyOf)));
      results.forEach((r, i) => {
        if (origins[i] === "direct") expect([r.status, r.json.error?.code]).toEqual([409, "direct_emission_disabled"]);
      });
      const drawer = results.filter((_, i) => origins[i] === "drawer");
      expect(drawer.filter((r) => r.status === 200)).toHaveLength(1);
      expect(drawer.filter((r) => r.status === 409 && r.json.error?.code === "consultation_already_claimed")).toHaveLength(4);
      const w = results.findIndex((r) => r.status === 200);
      expect(origins[w]).toBe("drawer");
      expect(siigo.posts).toEqual([keyFor(cid, w)]);
      expect(await claimCount(cid)).toBe(1);
      expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, w), invoice_id: results[w].json.id });
      expect(await historyRows(cid)).toEqual([{ invoice_id: results[w].json.id }]);
      const audits = await emitAudits(cid, 10);
      expect(audits).toHaveLength(10);
      expect(audits.filter((a) => a.code === "direct_emission_disabled")).toEqual(
        Array.from({ length: 5 }, () => ({ outcome: "blocked", code: "direct_emission_disabled", origin: "direct" })),
      );
      expect(audits.filter((a) => a.outcome === "ok").map((a) => a.origin)).toEqual(["drawer"]);
    });
  });

  /**
   * P4/A2 T6 (plan §3.3, §7) — two PCs, one with the mapping cached before the
   * mode changed in Ajustes (V-1: up to 60 s): the server reads the saved mode,
   * so exactly one FV goes out, in that mode, and the stale PC gets 409
   * `payment_mode_changed` before the claim. Real `catalog_mapping` columns
   * (`SQL_P4_modo_pago.sql`, via the harness).
   */
  describe("P4/A2 T6 — two PCs, one with the old mapping", () => {
    const CREDIT_ID = 7001;
    const creditPayload = { ...payload, payments: [{ id: CREDIT_ID, value: 80000, due_date: payload.date }] };
    const emitPayload = (consultationId: string, key: string, body: typeof payload, admin: boolean) =>
      sessionRequest("/api/invoices", admin ? ADMIN_SESSION : EMPLOYEE_SESSION, {
        method: "POST",
        body: { documentKey: consultationId, invoiceId: ORDINARY_INVOICE_ID, consultationId, expectedTotal: 80000, payload: body },
      }).then((req) => {
        req.headers.set("X-Idempotency-Key", key);
        return POST(req).then(bodyOf);
      });
    const savedMode = (mode: "contado" | "credito", creditId: number | null) =>
      pool!.query("UPDATE catalog_mapping SET invoice_payment_mode = $1, credit_payment_type_id = $2 WHERE id = 1", [mode, creditId]);
    const historyMode = async (consultationId: string) =>
      (await pool!.query<{ payment_mode: string | null; payment_method: string }>(
        "SELECT payment_mode, payment_method FROM invoices WHERE consultation_id = $1",
        [consultationId],
      )).rows;
    afterEach(() => savedMode("contado", null));

    it.each([
      ["credito saved: the credit PC emits, the contado PC (old mapping) → 409", "credito", CREDIT_ID, creditPayload, payload, "Crédito"],
      ["contado saved: the contado PC emits, the credit PC (old mapping) → 409", "contado", null, payload, creditPayload, "Efectivo"],
    ] as const)("%s — 1 FV, in the saved mode (both send orders)", async (_l, mode, creditId, fresh, stale, label) => {
      await savedMode(mode, creditId);
      siigo.latencyMs = () => 300;
      for (const order of [0, 1]) {
        const cid = nextConsultation();
        const postsBefore = siigo.posts.length;
        const runs = [() => emitPayload(cid, keyFor(cid, 0), fresh, false), () => emitPayload(cid, keyFor(cid, 1), stale, true)];
        const [ok, refused] = order === 0
          ? await Promise.all([runs[0](), runs[1]()])
          : await Promise.all([runs[1](), runs[0]()]).then(([r, o]) => [o, r]);
        expect(ok.status).toBe(200);
        expect(refused).toEqual({ status: 409, json: { error: { code: "payment_mode_changed", message: expect.stringContaining("Recargue la página") } } });
        expect(siigo.posts.slice(postsBefore)).toEqual([keyFor(cid, 0)]);
        expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, 0), invoice_id: ok.json.id });
        expect(await historyMode(cid)).toEqual([{ payment_mode: mode, payment_method: label }]);
        const audits = await emitAudits(cid, 2);
        expect(audits.map((a) => a.outcome).sort()).toEqual(["blocked", "ok"]);
        expect(audits.find((a) => a.outcome === "blocked")?.code).toBe("payment_mode_changed");
      }
    });

    it("credito saved without credit_payment_type_id: both PCs → 409 missing_emission_setting, 0 claims, 0 POSTs", async () => {
      await savedMode("credito", null);
      const cid = nextConsultation();
      const results = await Promise.all([emitPayload(cid, keyFor(cid, 0), creditPayload, false), emitPayload(cid, keyFor(cid, 1), payload, true)]);
      for (const r of results) expect(r.json.error?.code).toBe("missing_emission_setting");
      expect(siigo.posts).toHaveLength(0);
      expect(await claimCount(cid)).toBe(0);
    });
  });

  /**
   * Plan D · D3b (docs/PLAN_FACTURAR_DIRECTO.md §2.2, §8) — the Ajustes switch
   * (`catalog_mapping.direct_emission_enabled`, from the REAL
   * `SQL_D_emision_directa.sql`) turned off while «Facturar» requests are in
   * flight: a request that read it on may finish (it began before the off);
   * every direct request sent after the UPDATE committed is a 409
   * `direct_emission_disabled` with no claim row and no POST to Siigo. The
   * drawer is never affected.
   */
  describe("D3b — el interruptor de Ajustes se apaga con directos en curso", () => {
    let envBefore: string | undefined;
    const setSwitch = (on: boolean) => pool!.query("UPDATE catalog_mapping SET direct_emission_enabled = $1 WHERE id = 1", [on]);
    beforeEach(async () => {
      envBefore = process.env.DIRECT_EMISSION_ENABLED;
      process.env.DIRECT_EMISSION_ENABLED = "true";
      await setSwitch(true);
    });
    afterEach(async () => {
      if (envBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
      else process.env.DIRECT_EMISSION_ENABLED = envBefore;
      await setSwitch(true);
    });

    it("off committed during 5 directs in flight → those end 200 or 409 (never anything else); the 5 sent after are 409 with 0 claim, 0 POST", async () => {
      siigo.latencyMs = () => 400;
      const before = Array.from({ length: 5 }, () => nextConsultation());
      const inFlight = before.map((cid) => emit(cid, keyFor(cid, 0), false, { origin: "direct" }).then(bodyOf));
      // At least one of them is already inside Siigo when the switch goes off.
      await untilInFlight(() => siigo.posts.length, inFlight[0].then(() => new Response(JSON.stringify({ first: "settled" }))));
      await setSwitch(false);
      const after = Array.from({ length: 5 }, () => nextConsultation());
      const late = await Promise.all(after.map((cid, i) => emit(cid, keyFor(cid, 0), i % 2 === 1, { origin: "direct" }).then(bodyOf)));
      const early = await Promise.all(inFlight);

      for (const [i, r] of late.entries()) {
        expect([r.status, r.json.error?.code]).toEqual([409, "direct_emission_disabled"]);
        expect(await claimCount(after[i])).toBe(0);
        expect(siigo.posts).not.toContain(keyFor(after[i], 0));
      }
      for (const [i, r] of early.entries()) {
        if (r.status === 200) expect(await claimRow(before[i])).toMatchObject({ status: "emitted", invoice_id: r.json.id });
        else {
          expect([r.status, r.json.error?.code]).toEqual([409, "direct_emission_disabled"]);
          expect(await claimCount(before[i])).toBe(0);
        }
      }
      expect(siigo.posts.length).toBe(early.filter((r) => r.status === 200).length);
    });

    it("off: the drawer still emits on the same consultation a direct request was refused for", async () => {
      await setSwitch(false);
      const cid = nextConsultation();
      const direct = await emit(cid, keyFor(cid, 0), false, { origin: "direct" }).then(bodyOf);
      expect([direct.status, direct.json.error?.code]).toEqual([409, "direct_emission_disabled"]);
      expect(await claimCount(cid)).toBe(0);
      const drawer = await emit(cid, keyFor(cid, 1)).then(bodyOf);
      expect(drawer.status).toBe(200);
      expect(siigo.posts).toEqual([keyFor(cid, 1)]);
      expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, 1) });
    });

    it("the REAL script: NOT NULL, default false, idempotent (a second run changes nothing)", async () => {
      const col = await pool!.query<{ is_nullable: string; column_default: string }>(
        `SELECT is_nullable, column_default FROM information_schema.columns
         WHERE table_schema = $1 AND table_name = 'catalog_mapping' AND column_name = 'direct_emission_enabled'`,
        [SCHEMA],
      );
      expect(col.rows[0].is_nullable).toBe("NO");
      await pool!.query(directEmissionScript(SCHEMA));
      expect((await pool!.query("SELECT direct_emission_enabled FROM catalog_mapping WHERE id = 1")).rows).toEqual([{ direct_emission_enabled: true }]);
      // The default, on a bare table of its own (the suite's table carries the harness's `true`, see pgRouteHarness).
      const client = await pool!.connect();
      try {
        await client.query("CREATE TEMP TABLE d3b_default (id int PRIMARY KEY)");
        await client.query(directEmissionScript(SCHEMA).replaceAll(`${SCHEMA}.catalog_mapping`, "pg_temp.d3b_default"));
        await client.query("INSERT INTO pg_temp.d3b_default (id) VALUES (1)");
        expect((await client.query("SELECT direct_emission_enabled FROM pg_temp.d3b_default")).rows).toEqual([{ direct_emission_enabled: false }]);
      } finally {
        await client.query("DROP TABLE IF EXISTS pg_temp.d3b_default");
        client.release();
      }
    });
  });

  /**
   * Plan PC · PC2 (docs/PLAN_PUESTOS_CONCURRENTES.md H-1) — an admin changes
   * the comprobante or the seller in Ajustes while two PCs emit: the PC still on
   * the old mapping (`CATALOG_POLL_MS`, ≤ 60 s) is refused with 409
   * `emission_setting_mismatch` BEFORE the claim — no claim row, no POST — and
   * the one on the saved mapping emits. Real `catalog_mapping` columns.
   */
  describe("PC2 — two PCs, one with the old comprobante or seller", () => {
    const saved = (documentTypeId: number | null, sellerId: number | null) =>
      pool!.query("UPDATE catalog_mapping SET document_type_id = $1, seller_id = $2 WHERE id = 1", [documentTypeId, sellerId]);
    const emitPayload = (consultationId: string, key: string, body: typeof payload, admin: boolean, origin?: "direct") =>
      sessionRequest("/api/invoices", admin ? ADMIN_SESSION : EMPLOYEE_SESSION, {
        method: "POST",
        body: { documentKey: consultationId, invoiceId: ORDINARY_INVOICE_ID, consultationId, expectedTotal: 80000, payload: body, ...(origin && { origin }) },
      }).then((req) => {
        req.headers.set("X-Idempotency-Key", key);
        return POST(req).then(bodyOf);
      });
    let envBefore: string | undefined;
    beforeEach(() => {
      envBefore = process.env.DIRECT_EMISSION_ENABLED;
      process.env.DIRECT_EMISSION_ENABLED = "true";
    });
    afterEach(async () => {
      if (envBefore === undefined) delete process.env.DIRECT_EMISSION_ENABLED;
      else process.env.DIRECT_EMISSION_ENABLED = envBefore;
      await saved(2372, 62);
    });

    it.each([
      ["comprobante changed (2372 → 2380), drawer", 2380, 62, undefined],
      ["seller changed (62 → 63), drawer", 2372, 63, undefined],
      ["seller changed (62 → 63), direct", 2372, 63, "direct"],
    ] as const)("%s: the fresh PC emits, the stale PC → 409 before the claim — 1 POST (both send orders)", async (_l, documentTypeId, sellerId, origin) => {
      await saved(documentTypeId, sellerId);
      const fresh = { ...payload, document: { id: documentTypeId }, seller: sellerId };
      siigo.latencyMs = () => 300;
      for (const order of [0, 1]) {
        const cid = nextConsultation();
        const postsBefore = siigo.posts.length;
        const runs = [() => emitPayload(cid, keyFor(cid, 0), fresh, false, origin), () => emitPayload(cid, keyFor(cid, 1), payload, true, origin)];
        const [ok, refused] = order === 0
          ? await Promise.all([runs[0](), runs[1]()])
          : await Promise.all([runs[1](), runs[0]()]).then(([r, o]) => [o, r]);
        expect(ok.status).toBe(200);
        expect(refused).toEqual({ status: 409, json: { error: { code: "emission_setting_mismatch", message: expect.stringContaining("Recargue la página") } } });
        expect(siigo.posts.slice(postsBefore)).toEqual([keyFor(cid, 0)]);
        expect(await claimRow(cid)).toMatchObject({ status: "emitted", idempotency_key: keyFor(cid, 0), invoice_id: ok.json.id });
        const audits = await emitAudits(cid, 2);
        expect(audits.map((a) => a.outcome).sort()).toEqual(["blocked", "ok"]);
        expect(audits.find((a) => a.outcome === "blocked")?.code).toBe("emission_setting_mismatch");
      }
    });

    it("stale PC alone → 409, 0 claim rows, 0 POSTs; the same consultation then emits from the fresh PC", async () => {
      await saved(2380, 62);
      const cid = nextConsultation();
      const stale = await emitPayload(cid, keyFor(cid, 0), payload, true);
      expect([stale.status, stale.json.error?.code]).toEqual([409, "emission_setting_mismatch"]);
      expect(await claimCount(cid)).toBe(0);
      expect(siigo.posts).toHaveLength(0);
      const fresh = await emitPayload(cid, keyFor(cid, 1), { ...payload, document: { id: 2380 } }, false);
      expect(fresh.status).toBe(200);
      expect(siigo.posts).toEqual([keyFor(cid, 1)]);
    });

    it.each([["comprobante NULL", null, 62], ["seller NULL", 2372, null]] as const)(
      "%s in Ajustes: both PCs → 503 missing_emission_setting, 0 claims, 0 POSTs",
      async (_l, documentTypeId, sellerId) => {
        await saved(documentTypeId, sellerId);
        const cid = nextConsultation();
        const results = await Promise.all([emitPayload(cid, keyFor(cid, 0), payload, false), emitPayload(cid, keyFor(cid, 1), payload, true)]);
        for (const r of results) expect([r.status, r.json.error?.code]).toEqual([503, "missing_emission_setting"]);
        expect(siigo.posts).toHaveLength(0);
        expect(await claimCount(cid)).toBe(0);
      },
    );
  });

  /**
   * Plan V · V3.3 — «Ya está en Siigo» (another PC) against «Emitir» on the same invoice, both through
   * the REAL handlers and `queue_dismissals` (V3.1's SQL, applied by `createEmissionSchema`). Exactly one
   * wins, never both: emitted ⇒ the dismissal is refused (409 queue_row_claimed); dismissed ⇒ the emission
   * is refused (409 queue_row_dismissed) with 0 POSTs and no claim row.
   */
  describe("V3.3 — a dismissal and an emission race on the same invoice", () => {
    const dismiss = (key: string) =>
      sessionRequest("/api/queue-dismissals", ADMIN_SESSION, { method: "POST", body: { documentKey: key } }).then((req) => dismissRoute(req)).then(bodyOf);
    const activeDismissals = async (key: string) =>
      (await pool!.query("SELECT 1 FROM queue_dismissals WHERE document_key = $1 AND restored_at IS NULL", [key])).rowCount;

    it("dismissed first → the emission is 409 queue_row_dismissed in Spanish: 0 POSTs, no claim row", async () => {
      const cid = nextConsultation();
      expect((await dismiss(cid)).status).toBe(200);
      const res = await emit(cid, keyFor(cid, 0)).then(bodyOf);
      expect([res.status, res.json.error?.code]).toEqual([409, "queue_row_dismissed"]);
      expect(res.json.error?.message).toContain("por Jean");
      expect(siigo.posts).toHaveLength(0);
      expect(await claimCount(cid)).toBe(0);
    });

    it("emitted first → the dismissal is 409 queue_row_claimed and writes nothing; an annulled claim can be dismissed", async () => {
      const cid = nextConsultation();
      expect((await emit(cid, keyFor(cid, 0)).then(bodyOf)).status).toBe(200);
      const refused = await dismiss(cid);
      expect([refused.status, refused.json.error?.code]).toEqual([409, "queue_row_claimed"]);
      expect(await activeDismissals(cid)).toBe(0);
      await pool!.query("UPDATE invoice_claims SET status = 'annulled' WHERE consultation_id = $1", [cid]);
      expect((await dismiss(cid)).status).toBe(200);
      expect(await activeDismissals(cid)).toBe(1);
    });

    it.each(LATENCIES)("Siigo latency %s: 12 rounds of «Emitir» and «Ya está en Siigo» at once → exactly one wins, never both", async (_l, latency) => {
      siigo.latencyMs = latency(3_303);
      const jitter = seededRandom(3_303);
      for (let round = 0; round < 12; round++) {
        const cid = nextConsultation();
        const postsBefore = siigo.posts.length;
        const delay = Math.floor(jitter() * 60);
        const [e, d] = await Promise.all([
          emit(cid, keyFor(cid, round), round % 2 === 1).then(bodyOf),
          new Promise((r) => setTimeout(r, delay)).then(() => dismiss(cid)),
        ]);
        const dismissed = await activeDismissals(cid);
        const claim = await claimRow(cid);
        if (e.status === 200) {
          expect([d.status, d.json.error?.code]).toEqual([409, "queue_row_claimed"]);
          expect(dismissed).toBe(0);
          expect(claim).toMatchObject({ status: "emitted", invoice_id: e.json.id });
          expect(siigo.posts.length - postsBefore).toBe(1);
        } else {
          expect([e.status, e.json.error?.code]).toEqual([409, "queue_row_dismissed"]);
          expect(d.status).toBe(200);
          expect(dismissed).toBe(1);
          expect(claim).toBeNull();
          expect(siigo.posts.length - postsBefore).toBe(0);
        }
      }
    });
  });
});
