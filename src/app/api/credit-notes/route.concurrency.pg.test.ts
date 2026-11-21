import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { Pool } from "pg";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema } from "@/schemas/provetApi";
import { analyzeProvetCreditNote, toPartialCreditNotePayload } from "@/mappers/partialCreditNote";
import type { CatalogMapping } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";
import type { SiigoCreditNoteResponse } from "@/mappers/creditNote";
import { createEmissionSchema, seededRandom, untilInFlight, waitForAuditRow, warmPool } from "@/test/pgRouteHarness";

/**
 * M.10 (§16.3-E nivel 2) — N simultaneous annulments (`POST /api/credit-notes`,
 * C-10) and partial credit notes (`POST /api/partial-credit-notes`, C-19) of
 * one invoice through the REAL handlers, claim functions and history store,
 * against a real Postgres (`TEST_PG_URL=postgres://… npx vitest run
 * route.concurrency.pg`); skipped otherwise. Only Provet and Siigo are fakes —
 * Siigo's two credit-note POSTs (one log for both kinds, answered after a
 * configurable latency), the invoice read and the annulment's lookup by
 * invoice, all over one store; the lookup, like the real one, refuses more
 * than one match. Never the real Siigo.
 *
 * Pins, per scenario, the number of credit notes that reached Siigo: always 1.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tm10_credit_notes";
// `idleTimeoutMillis: 0` keeps the warmed connections open for the whole file (pg-pool closes idle ones after 10 s).
const pool = url ? new Pool({ connectionString: url, max: 30, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/services/db")>()), getPool: () => pool }));

/** The fake Siigo: one credit-note store for both kinds, a POST log and the knobs each scenario turns. */
const siigo = vi.hoisted(() => ({
  posts: [] as { kind: "annulment" | "partial"; key: string; invoice: string }[],
  notes: [] as { id: string; invoice: string }[],
  /** Never reset: credit-note ids stay unique across tests (the history table is shared). */
  created: 0,
  latencyMs: (): number => 0,
  /** Set: every POST waits for it after its latency (a POST still in flight). */
  hold: null as Promise<void> | null,
  /** The credit note is created but the answer is lost (`request_timeout`, no status). */
  loseAnswer: false,
  /** The annulment's verification lookup after an ambiguous POST fails. */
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
  fetchCreditNotes: vi.fn(),
  fetchInvoicesForConsultation: vi.fn(),
  fetchInvoiceRowsForInvoices: vi.fn(),
}));
vi.mock("@/services/provetInvoiceDetail", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/provetInvoiceDetail")>()),
  fetchInvoicesByIdOneByOne: vi.fn(),
}));
vi.mock("@/services/siigoApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/siigoApi")>();
  const fakePost = (kind: "annulment" | "partial") => async (payload: { invoice: string }, _token: string, _partner: string, key: string) => {
    siigo.posts.push({ kind, key, invoice: payload.invoice });
    await new Promise((r) => setTimeout(r, siigo.latencyMs()));
    if (siigo.hold) await siigo.hold;
    const note = { id: `NC-${++siigo.created}`, invoice: payload.invoice };
    siigo.notes.push(note);
    if (siigo.loseAnswer) throw new actual.SiigoApiError("request_timeout", "Siigo no respondió a tiempo.");
    return { id: note.id, cufe: `CUDE-${note.id}`, status: "Accepted", observations: undefined, invoice: { id: payload.invoice } };
  };
  return { ...actual, submitMirroredCreditNote: vi.fn(fakePost("annulment")), submitCreditNote: vi.fn(fakePost("partial")) };
});
vi.mock("@/services/invoiceReconciliation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/invoiceReconciliation")>()),
  fetchInvoiceSource: vi.fn(async (invoiceId: string) => sourceInvoice(invoiceId)),
}));
vi.mock("@/services/creditNoteReconciliation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/creditNoteReconciliation")>()),
  // The lookup by invoice over the fake store: what Siigo's listing would answer.
  reconcileCreditNote: vi.fn(async (invoiceId: string): Promise<SiigoCreditNoteResponse | null> => {
    if (siigo.lookupFails) {
      const { SiigoApiError } = await import("@/services/siigoApi");
      throw new SiigoApiError("service_unavailable", "simulated: el listado de Siigo no respondió");
    }
    const found = siigo.notes.filter((n) => n.invoice === invoiceId);
    if (found.length > 1) {
      const { AmbiguousReconciliationError } = await import("@/services/invoiceReconciliation");
      throw new AmbiguousReconciliationError(found.length);
    }
    const note = found[0];
    return note ? ({ id: note.id, cufe: `CUDE-${note.id}`, status: "Accepted", observations: undefined } as SiigoCreditNoteResponse) : null;
  }),
}));

const { POST: annul } = await import("./route");
const { POST: emitPartial } = await import("@/app/api/partial-credit-notes/route");
const { DELETE: adminReleaseCreditNote } = await import("@/app/api/credit-note-claims/route");
const { annulmentConflictMessage } = await import("@/services/invoiceClaims");
const { fetchCreditNotes, fetchInvoicesForConsultation, fetchInvoiceRowsForInvoices } = await import("@/services/provetApi");
const { fetchInvoicesByIdOneByOne } = await import("@/services/provetInvoiceDetail");
const { TEST_JWT_SECRET, ADMIN_SESSION, EMPLOYEE_SESSION, FIXTURE_STAFF_IDS, sessionRequest } = await import("@/test/sessionRequest");

/**
 * Task 12.4 — the stamped invoice as `GET /v1/invoices/{id}` documents it
 * (`credit-notes/route.test.ts`); the route mirrors it into the credit note.
 */
function sourceInvoice(invoiceId: string): Record<string, unknown> {
  return {
    id: invoiceId,
    name: "FV-2-22",
    total: 300,
    items: [{ code: "CONS-01", description: "Consulta", quantity: 3, price: 100, discount: { percentage: 0, value: 0 }, taxes: [], total: 300 }],
    payments: [{ id: 5636, value: 300 }],
    stamp: { status: "Accepted", cufe: `CUFE-${invoiceId}` },
  };
}
const NC_DOCUMENT_TYPE_ID = 2379;

/**
 * One consultation as Provet and Siigo see it (shapes of `partial-credit-notes/route.test.ts`, ids per
 * consultation): a Finalized invoice of 300 with two rows, and a Provet credit note that reverses the
 * first row (100). The partial payload is built by the real mappers, as the drawer does.
 */
const B = "https://provet.example/api/0.1";
const mapping = { items: [{ provetCode: "11", siigoProductId: "P-11" }], payments: [], version: 1, updatedAt: "x", documentTypeId: 1, creditNoteDocumentTypeId: 162, sellerId: 3 } as unknown as CatalogMapping;
const products = [{ id: "P-11", code: "CONS-01", name: "Consulta", taxes: [{ id: 7 }] }] as unknown as SiigoProduct[];
/**
 * V8.4 — `consultationId` is the claim key since V2.3: the original's 11-digit invoice number (D-1),
 * not the Provet consultation id (`provetConsultationId`). `counterSale`: a counter sale (H-14: no
 * consultation, and its NC carries no `original_consultation`), joined only by the NC's link.
 */
function world(provetConsultationId: string, counterSale = false) {
  const consultationId = `112000${provetConsultationId}`;
  const invoiceId = `${provetConsultationId}0`;
  const creditNoteId = `${provetConsultationId}1`;
  const original = provetInvoiceRawSchema.parse({
    id: Number(invoiceId), url: `${B}/invoice/${invoiceId}/`, status: 3, invoice_number: consultationId, total_with_vat: 300, credit_note: false,
    consultation: counterSale ? null : `${B}/consultation/${provetConsultationId}/`, countersale: counterSale,
  });
  const creditNote = provetInvoiceRawSchema.parse({
    id: Number(creditNoteId), url: `${B}/invoice/${creditNoteId}/`, status: 3, consultation: null, countersale: false,
    original_consultation: counterSale ? null : `${B}/consultation/${provetConsultationId}/`, total_with_vat: -100, credit_note: true,
    credit_note_original_invoice: `${B}/invoice/${invoiceId}/`,
  });
  const row = (o: Record<string, unknown>) => provetInvoiceRowRawSchema.parse({ name: "Consulta", quantity: 1, ...o });
  const originalRows = [
    row({ url: `${B}/invoicerow/${invoiceId}1/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/11/`, sum_total: 100 }),
    row({ url: `${B}/invoicerow/${invoiceId}2/`, invoice: `${B}/invoice/${invoiceId}/`, item: `${B}/item/12/`, quantity: 2, sum_total: 200 }),
  ];
  const rows = [
    ...originalRows,
    row({ url: `${B}/invoicerow/${creditNoteId}1/`, invoice: `${B}/invoice/${creditNoteId}/`, quantity: -1, sum_total: -100, credited_invoicerow: `${B}/invoicerow/${invoiceId}1/` }),
  ];
  const siigoInvoiceId = `GUID-${provetConsultationId}`;
  const analysis = analyzeProvetCreditNote({ creditNote, creditNoteRows: rows, originalInvoice: original, originalRows });
  if (analysis.kind !== "partial") throw new Error(analysis.kind);
  const partialPayload = toPartialCreditNotePayload(analysis, { siigoInvoiceId, reason: 1, documentTypeId: 162, paymentTypeId: 5, mapping, siigoProducts: products });
  return { consultationId, invoiceId, siigoInvoiceId, creditNoteId, original, creditNote, rows, partialPayload };
}
type World = ReturnType<typeof world>;
const worlds = new Map<string, World>();

let seq = 0;
/**
 * A fresh consultation, invoiced: claim `emitted` + its history row, as `POST /api/invoices` leaves them.
 * Digits only (they become Provet ids).
 */
async function invoicedConsultation(counterSale = false): Promise<World> {
  const w = world(String(70_000 + ++seq), counterSale);
  worlds.set(w.consultationId, w);
  await pool!.query(
    `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id, resolved_at) VALUES ($1, 'emitted', 'KSEED', $2, now())`,
    [w.consultationId, w.siigoInvoiceId],
  );
  await pool!.query(
    `INSERT INTO invoices (invoice_id, invoice_number, cufe, status, consultation_id, payment_method, emitted_at, document_kind, payment_mode)
     VALUES ($1, 'FV-2-22', $2, 'Accepted', $3, 'Efectivo', now(), 'invoice', 'contado')`,
    [w.siigoInvoiceId, `CUFE-${w.siigoInvoiceId}`, w.consultationId],
  );
  return w;
}

/** One "PC" per call: its own session and its own Idempotency-Key, like the modal / drawer. */
const asPc = async (path: string, body: unknown, key: string, admin: boolean) => {
  const req = await sessionRequest(path, admin ? ADMIN_SESSION : EMPLOYEE_SESSION, { method: "POST", body });
  req.headers.set("X-Idempotency-Key", key);
  return req;
};
const annulFrom = (w: World, key: string, admin = false) =>
  asPc("/api/credit-notes", { consultationId: w.consultationId, invoiceId: w.siigoInvoiceId, reason: "billing_error" }, key, admin).then(annul);
const partialFrom = (w: World, key: string, admin = false) =>
  asPc("/api/partial-credit-notes", { provetCreditNoteId: w.creditNoteId, payload: w.partialPayload }, key, admin).then(emitPartial);

const bodyOf = async (res: Response) => ({ status: res.status, json: (await res.json()) as { id?: string; error?: { code: string; message: string } } });
const keyFor = (w: World, kind: string, i: number) => `KM10${kind}${w.consultationId}P${i}`;

async function invoiceClaim(consultationId: string) {
  return (await pool!.query<{ status: string; invoice_id: string | null }>("SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1", [consultationId])).rows[0] ?? null;
}
async function creditNoteClaims(siigoInvoiceId: string) {
  return (
    await pool!.query<{ provet_credit_note_id: string; status: string; siigo_credit_note_id: string | null; idempotency_key: string }>(
      "SELECT provet_credit_note_id, status, siigo_credit_note_id, idempotency_key FROM credit_note_claims WHERE siigo_invoice_id = $1",
      [siigoInvoiceId],
    )
  ).rows;
}
/** Credit-note rows of the history for the invoice (annulment or partial). */
async function creditNoteRows(siigoInvoiceId: string) {
  return (await pool!.query<{ invoice_id: string }>("SELECT invoice_id FROM invoices WHERE target_invoice_id = $1", [siigoInvoiceId])).rows;
}
describe.skipIf(!url)("annulment and partial credit note under real concurrency (Postgres, fake Provet/Siigo)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    process.env.SIIGO_RECONCILE_DELAY_MS = "0";
    // The two fixture people behind the sessions (`attempt_by`/`emitted_by`/`annulled_by` reference them).
    await createEmissionSchema(pool!, SCHEMA, [
      { id: FIXTURE_STAFF_IDS.admin, name: "Jean" },
      { id: FIXTURE_STAFF_IDS.employee, name: "Andrea" },
    ]);
    // Task 12.4 — the NC document type; task 10.23 — the partial's item snapshot (P-11 ↔ CONS-01, tax 7).
    await pool!.query(`INSERT INTO ${SCHEMA}.catalog_mapping (id, items, credit_note_document_type_id) VALUES (1, $1, $2)`, [
      JSON.stringify([
        { provetCode: "11", siigoProductId: "P-11", siigoProductCode: "CONS-01", siigoTaxIds: [7] },
        { provetCode: "__fallback__", siigoProductId: null },
      ]),
      NC_DOCUMENT_TYPE_ID,
    ]);
    await warmPool(pool!, 30);
  }, 60_000);
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  // Handler logs are kept quiet, but printed if the test fails (a lost history row or claim update says why).
  let consoleLines: unknown[][] = [];
  let spies: ReturnType<typeof vi.spyOn>[] = [];
  beforeEach((ctx) => {
    consoleLines = [];
    spies = (["error", "warn"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void consoleLines.push([`[console.${level}]`, ...args])),
    );
    ctx.onTestFailed(() => {
      for (const args of consoleLines) process.stderr.write(`${args.map(String).join(" ")}\n`);
    });
    siigo.posts = [];
    siigo.notes = [];
    siigo.latencyMs = () => 0;
    siigo.hold = null;
    siigo.loseAnswer = false;
    siigo.lookupFails = false;
    // Provet answers from the consultations this file created.
    vi.mocked(fetchCreditNotes).mockImplementation(async () => [...worlds.values()].map((w) => w.creditNote));
    vi.mocked(fetchInvoicesForConsultation).mockImplementation(async (consultationId) =>
      [...worlds.values()].filter((w) => w.original.consultation?.endsWith(`/consultation/${consultationId}/`)).map((w) => w.original),
    );
    vi.mocked(fetchInvoicesByIdOneByOne).mockImplementation(async (ids) =>
      [...worlds.values()].filter((w) => ids.includes(w.invoiceId)).map((w) => w.original),
    );
    vi.mocked(fetchInvoiceRowsForInvoices).mockImplementation(async (ids) =>
      [...worlds.values()].flatMap((w) => w.rows).filter((r) => ids.some((id) => r.invoice?.endsWith(`/invoice/${id}/`))),
    );
  });
  afterEach(() => spies.forEach((spy) => spy.mockRestore()));

  /** Latency factories; the random one is seeded (a failing interleaving replays). */
  const latencies = [
    ["0 ms", () => () => 0],
    ["2 s", () => () => 2_000],
    ["random 0–2 s", (seed: number) => {
      const random = seededRandom(seed);
      return () => Math.floor(random() * 2_000);
    }],
  ] as const;

  describe.each([2, 5, 10])("%i PCs press «Anular» on the same invoice at once", (n) => {
    it.each(latencies)("Siigo latency %s: exactly 1 credit note reaches Siigo, 1 × 200 and N−1 × 409 (3 rounds)", async (_l, latency) => {
      siigo.latencyMs = latency(2_010 + n);
      for (let round = 0; round < 3; round++) {
        const w = await invoicedConsultation();
        const postsBefore = siigo.posts.length;
        const results = await Promise.all(Array.from({ length: n }, (_, i) => annulFrom(w, keyFor(w, "A", i), i % 2 === 1).then(bodyOf)));

        expect(siigo.posts.length - postsBefore).toBe(1);
        const ok = results.filter((r) => r.status === 200);
        const lost = results.filter((r) => r.status === 409);
        expect(ok).toHaveLength(1);
        expect(lost).toHaveLength(n - 1);
        // In flight → «anulación en curso»; already done → the claim is `annulled`, not annullable again.
        const texts = [
          annulmentConflictMessage({ consultationId: w.consultationId, status: "annulling", invoiceId: w.siigoInvoiceId, claimedAt: new Date(), lastError: null }),
          annulmentConflictMessage({ consultationId: w.consultationId, status: "annulled", invoiceId: ok[0].json.id!, claimedAt: new Date(), lastError: null }),
        ];
        for (const r of lost) {
          expect(r.json.error?.code).toBe("annulment_not_allowed");
          expect(texts).toContain(r.json.error?.message);
        }
        expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "annulled", invoice_id: ok[0].json.id });
        expect(await creditNoteRows(w.siigoInvoiceId)).toEqual([{ invoice_id: ok[0].json.id }]);
      }
    });
  });

  describe.each([2, 5, 10])("%i PCs emit the same partial credit note at once", (n) => {
    it.each(latencies)("Siigo latency %s: exactly 1 credit note reaches Siigo, 1 × 200 and N−1 × 409 (3 rounds)", async (_l, latency) => {
      siigo.latencyMs = latency(3_010 + n);
      for (let round = 0; round < 3; round++) {
        const w = await invoicedConsultation();
        const postsBefore = siigo.posts.length;
        const results = await Promise.all(Array.from({ length: n }, (_, i) => partialFrom(w, keyFor(w, "P", i), i % 2 === 1).then(bodyOf)));

        expect(siigo.posts.length - postsBefore).toBe(1);
        const ok = results.filter((r) => r.status === 200);
        const lost = results.filter((r) => r.status === 409);
        expect(ok).toHaveLength(1);
        expect(lost).toHaveLength(n - 1);
        for (const r of lost) {
          expect(r.json.error?.code).toBe("credit_note_already_claimed");
          expect(r.json.error?.message).toContain(`#${w.creditNoteId}`);
        }
        expect(await creditNoteClaims(w.siigoInvoiceId)).toEqual([
          { provet_credit_note_id: w.creditNoteId, status: "resolved", siigo_credit_note_id: ok[0].json.id, idempotency_key: siigo.posts.at(-1)!.key },
        ]);
        expect(await creditNoteRows(w.siigoInvoiceId)).toEqual([{ invoice_id: ok[0].json.id }]);
        // The invoice itself stays invoiced.
        expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "emitted", invoice_id: w.siigoInvoiceId });
      }
    });
  });

  it.each(latencies)("«Anular» ∥ partial credit note ∥ «Anular» on one invoice, Siigo latency %s: never both — 1 credit note (10 rounds)", async (_l, latency) => {
    siigo.latencyMs = latency(4_010);
    for (let round = 0; round < 10; round++) {
      const w = await invoicedConsultation();
      const postsBefore = siigo.posts.length;
      const [a1, p, a2] = await Promise.all([
        annulFrom(w, keyFor(w, "A", 1)),
        partialFrom(w, keyFor(w, "P", 1), true),
        annulFrom(w, keyFor(w, "A", 2), true),
      ].map((r) => r.then(bodyOf)));

      expect(siigo.posts.length - postsBefore).toBe(1);
      // Which one wins is up to the race (measured 7–8 annulment / 2–3 partial of 10): both
      // branches are pinned deterministically below.
      if (siigo.posts.at(-1)!.kind === "annulment") {
        expect([a1.status, a2.status].sort()).toEqual([200, 409]);
        expect([a1, a2].find((r) => r.status === 409)!.json.error?.code).toBe("annulment_not_allowed");
        expect(p).toMatchObject({ status: 409, json: { error: { code: "credit_note_precondition" } } });
        expect(await creditNoteClaims(w.siigoInvoiceId)).toEqual([]);
      } else {
        expect(p.status).toBe(200);
        for (const a of [a1, a2]) expect(a).toMatchObject({ status: 409, json: { error: { code: "annulment_blocked_by_credit_note" } } });
        expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "emitted" });
      }
      expect(await creditNoteRows(w.siigoInvoiceId)).toHaveLength(1);
    }
  });

  it("the partial credit note is in Siigo first: both «Anular» get 409 annulment_blocked_by_credit_note — 1 credit note", async () => {
    const w = await invoicedConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = partialFrom(w, keyFor(w, "P", 0));
    try {
      await untilInFlight(() => siigo.posts.length, first);
      const annulments = await Promise.all([annulFrom(w, keyFor(w, "A", 1)), annulFrom(w, keyFor(w, "A", 2), true)].map((r) => r.then(bodyOf)));
      for (const a of annulments) expect(a).toMatchObject({ status: 409, json: { error: { code: "annulment_blocked_by_credit_note" } } });
    } finally {
      release();
    }
    expect((await bodyOf(await first)).status).toBe(200);
    // Resolved, it still blocks the annulment (C-10).
    expect(await bodyOf(await annulFrom(w, keyFor(w, "A", 3)))).toMatchObject({ status: 409, json: { error: { code: "annulment_blocked_by_credit_note" } } });
    expect(siigo.posts.map((p) => p.kind)).toEqual(["partial"]);
    expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "emitted", invoice_id: w.siigoInvoiceId });
  });

  it("the annulment is in Siigo first: the partial credit note gets 409 credit_note_precondition — 1 credit note", async () => {
    const w = await invoicedConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = annulFrom(w, keyFor(w, "A", 0));
    try {
      await untilInFlight(() => siigo.posts.length, first);
      expect(await bodyOf(await partialFrom(w, keyFor(w, "P", 1), true))).toMatchObject({ status: 409, json: { error: { code: "credit_note_precondition" } } });
    } finally {
      release();
    }
    expect((await bodyOf(await first)).status).toBe(200);
    // Annulled: the invoice no longer exists for a partial credit note either.
    expect(await bodyOf(await partialFrom(w, keyFor(w, "P", 2)))).toMatchObject({ status: 409, json: { error: { code: "credit_note_precondition" } } });
    expect(siigo.posts.map((p) => p.kind)).toEqual(["annulment"]);
    expect(await creditNoteClaims(w.siigoInvoiceId)).toEqual([]);
  });

  it("A's annulment answer is lost and the lookup fails: claim stays `annulling`, B's retry gets 409 — 1 credit note", async () => {
    const w = await invoicedConsultation();
    siigo.loseAnswer = true;
    siigo.lookupFails = true;
    siigo.latencyMs = () => 300;
    const a = await bodyOf(await annulFrom(w, keyFor(w, "A", 0)));
    expect(a).toMatchObject({ status: 502, json: { error: { code: "service_unavailable" } } });
    expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "annulling" });

    siigo.loseAnswer = false;
    siigo.lookupFails = false;
    const retries = await Promise.all([annulFrom(w, keyFor(w, "A", 1), true), annulFrom(w, keyFor(w, "A", 0)), partialFrom(w, keyFor(w, "P", 1))].map((r) => r.then(bodyOf)));
    expect(retries.map((r) => [r.status, r.json.error?.code])).toEqual([
      [409, "annulment_not_allowed"],
      [409, "annulment_not_allowed"],
      [409, "credit_note_precondition"],
    ]);
    expect(siigo.posts).toHaveLength(1);
  });

  it("A's partial answer is lost: claim `unknown`, B's retry (same key or another PC) gets 409 — 1 credit note", async () => {
    const w = await invoicedConsultation();
    siigo.loseAnswer = true;
    siigo.latencyMs = () => 300;
    const a = await bodyOf(await partialFrom(w, keyFor(w, "P", 0)));
    expect(a.status).toBe(502);
    expect(a.json.error?.code).toBe("credit_note_unknown");
    expect(await creditNoteClaims(w.siigoInvoiceId)).toMatchObject([{ status: "unknown", siigo_credit_note_id: null }]);

    siigo.loseAnswer = false;
    const retries = await Promise.all([partialFrom(w, keyFor(w, "P", 0)), partialFrom(w, keyFor(w, "P", 1), true), annulFrom(w, keyFor(w, "A", 1))].map((r) => r.then(bodyOf)));
    expect(retries.map((r) => [r.status, r.json.error?.code])).toEqual([
      [409, "credit_note_already_claimed"],
      [409, "credit_note_already_claimed"],
      [409, "annulment_blocked_by_credit_note"],
    ]);
    expect(siigo.posts).toHaveLength(1);
  });

  it("A's annulment is still in Siigo when B retries: 409 «en curso», and A ends 200 — 1 credit note", async () => {
    const w = await invoicedConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = annulFrom(w, keyFor(w, "A", 0));
    try {
      await untilInFlight(() => siigo.posts.length, first);
      const b = await bodyOf(await annulFrom(w, keyFor(w, "A", 1), true));
      expect(b).toMatchObject({ status: 409, json: { error: { code: "annulment_not_allowed" } } });
    } finally {
      release();
    }
    expect((await bodyOf(await first)).status).toBe(200);
    expect(siigo.posts).toHaveLength(1);
  });

  describe.each([2, 5])("V8.4 — counter sale: %i PCs emit its partial credit note (no original_consultation) at once", (n) => {
    it("1 credit note reaches Siigo; the claims are keyed by the sale's number; «Anular» afterwards is blocked", async () => {
      const w = await invoicedConsultation(true);
      const results = await Promise.all(Array.from({ length: n }, (_, i) => partialFrom(w, keyFor(w, "V", i), i % 2 === 1).then(bodyOf)));
      const ok = results.filter((r) => r.status === 200);
      expect(ok).toHaveLength(1);
      expect(results.filter((r) => r.status === 409).map((r) => r.json.error?.code)).toEqual(Array(n - 1).fill("credit_note_already_claimed"));
      expect(siigo.posts.filter((p) => p.invoice === w.siigoInvoiceId)).toHaveLength(1);
      const stored = await pool!.query<{ original_consultation_id: string; status: string }>(
        "SELECT original_consultation_id, status FROM credit_note_claims WHERE provet_credit_note_id = $1",
        [w.creditNoteId],
      );
      expect(stored.rows).toEqual([{ original_consultation_id: w.consultationId, status: "resolved" }]);
      const history = await pool!.query<{ consultation_id: string }>("SELECT consultation_id FROM invoices WHERE invoice_id = $1", [ok[0].json.id]);
      expect(history.rows).toEqual([{ consultation_id: w.consultationId }]);
      // The shared mutex with C-10 is the sale's `invoice_claims` row: «Anular» sees the credit.
      expect(await bodyOf(await annulFrom(w, keyFor(w, "A", 0)))).toMatchObject({ status: 409, json: { error: { code: "annulment_blocked_by_credit_note" } } });
      expect(await invoiceClaim(w.consultationId)).toMatchObject({ status: "emitted", invoice_id: w.siigoInvoiceId });
    });
  });

  it("V8.4 — an invoice claim under the Provet CONSULTATION id is not the NC's key: 409 credit_note_precondition, 0 POSTs", async () => {
    const w = world(String(70_000 + ++seq));
    worlds.set(w.consultationId, w);
    await pool!.query(
      `INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id, resolved_at) VALUES ($1, 'emitted', 'KSEED', $2, now())`,
      [w.consultationId.slice(6), w.siigoInvoiceId],
    );
    const before = siigo.posts.length;
    expect(await bodyOf(await partialFrom(w, keyFor(w, "K", 0)))).toMatchObject({ status: 409, json: { error: { code: "credit_note_precondition" } } });
    expect(siigo.posts.length).toBe(before);
    expect(await creditNoteClaims(w.siigoInvoiceId)).toEqual([]);
  });

  it("admin «Desbloquear» on a partial credit note still in Siigo: 409 claim_may_be_in_flight (audited `blocked`) — 1 credit note", async () => {
    const w = await invoicedConsultation();
    let release!: () => void;
    siigo.hold = new Promise<void>((r) => { release = r; });
    const first = partialFrom(w, keyFor(w, "P", 0));
    try {
      await untilInFlight(() => siigo.posts.length, first);
      const unblock = await adminReleaseCreditNote(
        await sessionRequest(`/api/credit-note-claims?provetCreditNoteId=${w.creditNoteId}`, ADMIN_SESSION, { method: "DELETE" }),
      );
      expect(unblock.status).toBe(409);
      expect(((await unblock.json()) as { error: { code: string } }).error.code).toBe("claim_may_be_in_flight");
      expect(await waitForAuditRow(pool!, "credit_note_claim.admin_release", "related_id", w.creditNoteId)).toMatchObject({
        outcome: "blocked",
        http_status: 409,
      });
      const b = await bodyOf(await partialFrom(w, keyFor(w, "P", 1), true));
      expect(b).toMatchObject({ status: 409, json: { error: { code: "credit_note_already_claimed" } } });
    } finally {
      release();
    }
    const a = await bodyOf(await first);
    expect(a.status).toBe(200);
    expect(siigo.posts).toHaveLength(1);
    expect(await creditNoteClaims(w.siigoInvoiceId)).toMatchObject([{ status: "resolved", siigo_credit_note_id: a.json.id }]);
  });
});
