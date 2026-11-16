import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import { createEmissionSchema } from "@/test/pgRouteHarness";

/**
 * P4/A2 «Recibo hecho» against a real Postgres (`TEST_PG_URL=… npx vitest run creditReceiptStore.pg`);
 * skipped otherwise. Runs the REAL `SQL_P4_recibo_abono.sql` through the harness.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tp4_receipt";
const pool = url ? new Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { confirmCreditReceipt } = await import("./creditReceiptStore");
const { buildHistoryListSql } = await import("./invoiceHistoryRead");

const STAFF = "00000000-0000-4000-8000-0000000000a4";
const OTHER = "00000000-0000-4000-8000-0000000000a5";
const insert = (id: string, mode: string | null) =>
  pool!.query("INSERT INTO invoices (invoice_id, status, consultation_id, emitted_at, payment_mode) VALUES ($1, 'Accepted', $2, now(), $3)", [id, `c-${id}`, mode]);
const marked = async (id: string) =>
  (await pool!.query<{ receipt_confirmed_at: Date | null; receipt_confirmed_by: string | null }>(
    "SELECT receipt_confirmed_at, receipt_confirmed_by FROM invoices WHERE invoice_id = $1", [id],
  )).rows[0];

describe.skipIf(!url)("confirmCreditReceipt on Postgres (P4/A2 «Recibo hecho»)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await createEmissionSchema(pool!, SCHEMA, [{ id: STAFF, name: "Dueña" }, { id: OTHER, name: "Recepción" }]);
  });
  beforeEach(async () => {
    await pool!.query("DELETE FROM invoices");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("marca una factura a crédito con quién y cuándo", async () => {
    await insert("FV-K", "credito");
    const r = await confirmCreditReceipt("FV-K", STAFF);
    expect(r).toMatchObject({ payment_mode: "credito", before: null });
    expect(r?.after).toBeInstanceOf(Date);
    expect(await marked("FV-K")).toMatchObject({ receipt_confirmed_by: STAFF });
  });

  it("la segunda marca no pisa la primera (fecha ni autor)", async () => {
    await insert("FV-K", "credito");
    await confirmCreditReceipt("FV-K", STAFF);
    const first = await marked("FV-K");
    const again = await confirmCreditReceipt("FV-K", OTHER);
    expect(again).toMatchObject({ after: null });
    expect(again?.before?.toISOString()).toBe(first.receipt_confirmed_at?.toISOString());
    expect(await marked("FV-K")).toEqual(first);
  });

  it("contado, modo desconocido (NULL) e inexistente: nada se marca", async () => {
    await insert("FV-C", "contado");
    await insert("FV-N", null);
    expect(await confirmCreditReceipt("FV-C", STAFF)).toMatchObject({ payment_mode: "contado", after: null });
    expect(await confirmCreditReceipt("FV-N", STAFF)).toMatchObject({ payment_mode: null, after: null });
    expect(await confirmCreditReceipt("FV-X", STAFF)).toBeUndefined();
    expect(await marked("FV-C")).toEqual({ receipt_confirmed_at: null, receipt_confirmed_by: null });
  });

  it("el listado del historial lee la marca", async () => {
    await insert("FV-K", "credito");
    await confirmCreditReceipt("FV-K", STAFF);
    const sql = buildHistoryListSql({ page: 1, pageSize: 25, status: "All", q: "" } as never);
    const rows = (await pool!.query(sql.pageSql, sql.pageParams)).rows;
    expect(rows[0].receipt_confirmed_at).toBeInstanceOf(Date);
  });
});
