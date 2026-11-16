import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import { createEmissionSchema, siigoCatalogScript } from "@/test/pgRouteHarness";
import { TEST_JWT_SECRET, ADMIN_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

/**
 * P4/A2 T7 — the REAL `PUT /api/catalog-mapping` statement (self-joined
 * `UPDATE … FROM`, `COALESCE`/`CASE` on the two payment-mode columns) against a
 * real Postgres (`TEST_PG_URL=postgres://… npx vitest run catalog-mapping/route.pg`);
 * skipped otherwise. The columns and their CHECKs come from the REAL
 * `SQL_P4_modo_pago.sql` and `siigo_catalog` from `SQL_C12_catalogo_siigo.sql`.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tp4_t7_catalog_mapping";
const pool = url ? new Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));
vi.mock("@/services/auditLog", () => ({ writeAuditEvent: vi.fn(async () => {}) }));

const { PUT } = await import("./route");

const CREDIT_ID = 7001;
const base = {
  items: [],
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 10948 }],
  updatedAt: "2026-11-16T00:00:00.000Z",
  documentTypeId: 2372,
  creditNoteDocumentTypeId: 2379,
  sellerId: 62,
  defaultCity: null,
  defaultFiscalResponsibility: null,
};

let cookie: string;
const put = (body: unknown) =>
  PUT(requestWithCookie("http://localhost/api/catalog-mapping", cookie, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }));
const stored = async () =>
  (await pool!.query<{ version: number; invoice_payment_mode: string; credit_payment_type_id: number | null }>(
    "SELECT version, invoice_payment_mode, credit_payment_type_id FROM catalog_mapping WHERE id = 1",
  )).rows[0];

describe.skipIf(!url)("PUT /api/catalog-mapping — payment mode on a real Postgres (P4/A2 T7)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    cookie = await issueSessionCookie(ADMIN_SESSION);
    await createEmissionSchema(pool!, SCHEMA, []);
    await pool!.query(`
      ALTER TABLE catalog_mapping
        ADD COLUMN version int NOT NULL DEFAULT 0, ADD COLUMN document_type_id int, ADD COLUMN seller_id int,
        ADD COLUMN default_city text, ADD COLUMN default_fiscal_responsibility text,
        ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now()`);
    await pool!.query(siigoCatalogScript(SCHEMA));
    await pool!.query("UPDATE siigo_catalog SET version = 1, payment_types = $1::jsonb WHERE id = 1", [JSON.stringify([
      { id: 10948, name: "Efectivo", type: "Efectivo", active: true, due_date: false },
      { id: CREDIT_ID, name: "Crédito", type: "Cartera", active: true, due_date: true },
    ])]);
  });
  beforeEach(async () => {
    await pool!.query("DELETE FROM catalog_mapping");
    await pool!.query("INSERT INTO catalog_mapping (id, payments, items, version) VALUES (1, '[]', '[]', 1)");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("saves 'credito' with a catalog credit form and echoes the pre-image", async () => {
    const res = await put({ ...base, version: 1, invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      version: 2, invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID,
      previousInvoicePaymentMode: "contado", previousCreditPaymentTypeId: null,
    });
    expect(await stored()).toEqual({ version: 2, invoice_payment_mode: "credito", credit_payment_type_id: CREDIT_ID });
  });

  it("back to 'contado' always saves and never writes the id (a stray one is ignored)", async () => {
    await pool!.query("UPDATE catalog_mapping SET invoice_payment_mode = 'credito', credit_payment_type_id = $1", [CREDIT_ID]);
    const res = await put({ ...base, version: 1, invoicePaymentMode: "contado", creditPaymentTypeId: 9999 });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ previousInvoicePaymentMode: "credito", previousCreditPaymentTypeId: CREDIT_ID });
    expect(await stored()).toEqual({ version: 2, invoice_payment_mode: "contado", credit_payment_type_id: CREDIT_ID });
  });

  it("a mapping without the two fields keeps the saved mode and id", async () => {
    await pool!.query("UPDATE catalog_mapping SET invoice_payment_mode = 'credito', credit_payment_type_id = $1", [CREDIT_ID]);
    const res = await put({ ...base, version: 1 });
    expect(res.status).toBe(200);
    expect(await stored()).toEqual({ version: 2, invoice_payment_mode: "credito", credit_payment_type_id: CREDIT_ID });
  });

  it("a stale version writes nothing and answers 409 with the current mapping", async () => {
    const res = await put({ ...base, version: 0, invoicePaymentMode: "credito", creditPaymentTypeId: CREDIT_ID });
    expect(res.status).toBe(409);
    expect((await res.json()).current).toMatchObject({ version: 1, invoicePaymentMode: "contado", creditPaymentTypeId: null });
    expect(await stored()).toEqual({ version: 1, invoice_payment_mode: "contado", credit_payment_type_id: null });
  });

  it("an id the catalog lacks never reaches the table", async () => {
    const res = await put({ ...base, version: 1, invoicePaymentMode: "credito", creditPaymentTypeId: 10948 });
    expect(res.status).toBe(400);
    expect(await stored()).toEqual({ version: 1, invoice_payment_mode: "contado", credit_payment_type_id: null });
  });

  it("D3b: the «Facturar directo» switch is saved, echoed with its pre-image, and kept when the PUT omits it", async () => {
    await pool!.query("UPDATE catalog_mapping SET direct_emission_enabled = false");
    const on = await put({ ...base, version: 1, directEmissionEnabled: true });
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ version: 2, directEmissionEnabled: true, previousDirectEmissionEnabled: false });
    const kept = await put({ ...base, version: 2 });
    expect(kept.status).toBe(200);
    expect(await kept.json()).toMatchObject({ version: 3, directEmissionEnabled: true, previousDirectEmissionEnabled: true });
    const off = await put({ ...base, version: 3, directEmissionEnabled: false });
    expect(await off.json()).toMatchObject({ version: 4, directEmissionEnabled: false, previousDirectEmissionEnabled: true });
    expect((await pool!.query("SELECT direct_emission_enabled FROM catalog_mapping WHERE id = 1")).rows).toEqual([{ direct_emission_enabled: false }]);
  });
});
