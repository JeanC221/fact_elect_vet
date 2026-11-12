import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import { createEmissionSchema, siigoCatalogScript } from "@/test/pgRouteHarness";
import type { InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/**
 * P4/A2 T3 — `invoices.payment_mode` against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run invoiceHistoryPaymentMode.pg`);
 * skipped otherwise. Runs the REAL `SQL_P4_modo_pago.sql` and
 * `SQL_C12_catalogo_siigo.sql` (via the harness) in a throwaway schema: the
 * writer's INSERT, the column's CHECK and the repair's one-query read are
 * proven on the columns production has.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tp4_t3_payment_mode";
const pool = url ? new Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { insertHistoryRow } = await import("./invoiceHistoryStore");
const { readPaymentMappings } = await import("./invoiceHistoryRepair");
const { getInvoiceHistoryEntry } = await import("./invoiceHistoryRead");

const STAFF = "00000000-0000-4000-8000-0000000000a3";
const entry = (invoiceId: string, over: Partial<InvoiceHistoryEntry> = {}): InvoiceHistoryEntry => ({
  invoiceId,
  cufe: "",
  status: "Accepted",
  consultationId: `c-${invoiceId}`,
  paymentMethod: "Efectivo",
  emittedAt: new Date("2026-11-12T15:00:00.000Z"),
  documentKind: "invoice",
  ...over,
});
const modeOf = async (id: string) =>
  (await pool!.query<{ payment_mode: string | null }>("SELECT payment_mode FROM invoices WHERE invoice_id = $1", [id])).rows[0]?.payment_mode;

describe.skipIf(!url)("invoices.payment_mode on Postgres (P4/A2 T3)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}`);
    await createEmissionSchema(pool!, SCHEMA, [{ id: STAFF, name: "Jean" }]);
    await pool!.query(siigoCatalogScript(SCHEMA));
    await pool!.query(`INSERT INTO ${SCHEMA}.catalog_mapping (id, payments, items) VALUES (1, '[{"provetMethod":"Efectivo","siigoPaymentTypeId":7010}]', '[]')`);
  });
  beforeEach(async () => {
    await pool!.query("DELETE FROM invoices");
    await pool!.query("UPDATE catalog_mapping SET credit_payment_type_id = NULL WHERE id = 1");
    await pool!.query(`UPDATE siigo_catalog SET payment_types = '[]' WHERE id = 1`);
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("an invoice row stores the mode it carries and reads it back", async () => {
    await insertHistoryRow(pool!, entry("INV-C", { paymentMode: "contado" }), STAFF);
    await insertHistoryRow(pool!, entry("INV-K", { paymentMode: "credito" }), STAFF);
    expect(await modeOf("INV-C")).toBe("contado");
    expect(await modeOf("INV-K")).toBe("credito");
    expect(await getInvoiceHistoryEntry("INV-K")).toMatchObject({ found: true, entry: { paymentMode: "credito" } });
  });

  it("a credit note (no mode) is NULL — the column has no default", async () => {
    await insertHistoryRow(pool!, entry("NC-1", { documentKind: "credit_note", targetInvoiceId: "INV-C" }), STAFF);
    expect(await modeOf("NC-1")).toBeNull();
    const read = await getInvoiceHistoryEntry("NC-1");
    expect(read.found && read.entry.paymentMode).toBeUndefined();
  });

  it("the CHECK refuses a value outside the enum", async () => {
    await expect(
      pool!.query(
        "INSERT INTO invoices (invoice_id, status, consultation_id, emitted_at, payment_mode) VALUES ('X', 'Accepted', 'c', now(), 'Credito')",
      ),
    ).rejects.toThrow(/invoices_payment_mode_check/);
  });

  it("readPaymentMappings: one query over catalog_mapping + siigo_catalog", async () => {
    await pool!.query("UPDATE catalog_mapping SET credit_payment_type_id = 7001 WHERE id = 1");
    await pool!.query(
      `UPDATE siigo_catalog SET payment_types = '[{"id":7010,"name":"Efectivo","type":"Cartera","active":true,"due_date":false},{"id":7001,"name":"Crédito","type":"Cartera","active":true,"due_date":true}]' WHERE id = 1`,
    );
    expect(await readPaymentMappings()).toEqual({
      payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 7010 }],
      paymentTypes: [
        { id: 7010, name: "Efectivo", type: "Cartera", active: true, due_date: false },
        { id: 7001, name: "Crédito", type: "Cartera", active: true, due_date: true },
      ],
      creditPaymentTypeId: 7001,
    });
  });

  it("readPaymentMappings: no siigo_catalog row → paymentTypes null (unknown), never an empty «all contado» list", async () => {
    await pool!.query("DELETE FROM siigo_catalog");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect((await readPaymentMappings()).paymentTypes).toBeNull();
    } finally {
      errors.mockRestore();
      await pool!.query("INSERT INTO siigo_catalog (id) VALUES (1)");
    }
  });

  it("readPaymentMappings: siigo_catalog missing altogether → paymentTypes null, the repair is not blocked", async () => {
    await pool!.query("ALTER TABLE siigo_catalog RENAME TO siigo_catalog_off");
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await readPaymentMappings()).toMatchObject({ payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 7010 }], paymentTypes: null });
    } finally {
      errors.mockRestore();
      await pool!.query("ALTER TABLE siigo_catalog_off RENAME TO siigo_catalog");
    }
  });
});
