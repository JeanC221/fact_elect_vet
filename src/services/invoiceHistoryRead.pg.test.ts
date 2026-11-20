import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Pool } from "pg";

/**
 * Task 13.10 — against a real Postgres (`TEST_PG_URL=postgres://… npx vitest run invoiceHistoryRead.pg`);
 * skipped otherwise. Creates and drops its own `invoices`/`staff_users` in a throwaway schema.
 */
const url = process.env.TEST_PG_URL;
const pool = url ? new Pool({ connectionString: url, max: 2, options: "-c search_path=t1310" }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { listInvoiceHistory, listDianView, getInvoiceHistoryEntry } = await import("./invoiceHistoryRead");
const q = { page: 1, pageSize: 15 as const, status: "All" as const, q: "", sort: undefined, dir: "desc" as const };

describe.skipIf(!url)("invoiceHistoryRead on Postgres", () => {
  beforeAll(async () => {
    await pool!.query(`DROP SCHEMA IF EXISTS t1310 CASCADE; CREATE SCHEMA t1310`);
    await pool!.query(`
      CREATE TABLE t1310.staff_users (id uuid PRIMARY KEY, display_name text);
      CREATE TABLE t1310.invoices (
        invoice_id text PRIMARY KEY, invoice_number text, cufe text NOT NULL DEFAULT '', status text NOT NULL,
        consultation_id text NOT NULL, payment_method text NOT NULL DEFAULT '', observations text,
        emitted_at timestamptz NOT NULL, patient_name text, form_snapshot jsonb,
        created_at timestamptz NOT NULL DEFAULT now(), stamp_requested boolean, document_kind text,
        target_invoice_id text, dian_status_raw text, dian_checked_at timestamptz, dian_errors text,
        dian_status_changed_at timestamptz, emitted_by uuid, annulled_by uuid,
        payment_mode text CHECK (payment_mode IS NULL OR payment_mode IN ('contado', 'credito')),
        receipt_confirmed_at timestamptz, receipt_confirmed_by uuid)`);
    // 40 rows; created_at repeats in groups of 4 (ties), .
    await pool!.query(`
      INSERT INTO t1310.invoices (invoice_id, status, consultation_id, emitted_at, created_at, form_snapshot)
      SELECT 'inv_' || lpad(i::text, 2, '0'),
             CASE WHEN i % 10 = 0 THEN 'Rejected' WHEN i % 3 = 0 THEN 'Accepted' ELSE 'Draft' END,
             i::text, now(), timestamptz '2026-09-01' + ((i / 4) || ' hours')::interval,
             jsonb_build_object('name', 'Cliente ' || i, 'identificationType', 'CC', 'identificationNumber', '9' || i,
                                'email', 'a@b.co', 'phone', '', 'paymentMethod', 'Efectivo', 'paidAmount', i * 1000)
      FROM generate_series(1, 40) i`);
    await pool!.query(`UPDATE t1310.invoices SET form_snapshot = form_snapshot || '{"name":"50%_off"}' WHERE invoice_id = 'inv_05'`);
  });
  afterAll(async () => {
    await pool?.query("DROP SCHEMA IF EXISTS t1310 CASCADE");
    await pool?.end();
  });

  it("two pages of 15 without overlap, stable with created_at ties; page 3 has the rest", async () => {
    const p1 = await listInvoiceHistory(q);
    const p2 = await listInvoiceHistory({ ...q, page: 2 });
    const p3 = await listInvoiceHistory({ ...q, page: 3 });
    expect(p1.total).toBe(40);
    expect([p1.entries.length, p2.entries.length, p3.entries.length]).toEqual([15, 15, 10]);
    const ids = [...p1.entries, ...p2.entries, ...p3.entries].map((e) => e.invoiceId);
    expect(new Set(ids).size).toBe(40);
    expect(ids[0]).toBe("inv_40");
    expect(ids).toEqual([...ids].sort().reverse());
    expect(p1.counts.rejected).toBe(4);
    expect(p1.skipped).toBe(0);
  });

  it("every sort runs (including the hand-edited paidAmount) and keeps pages disjoint", async () => {
    for (const sort of ["invoiceId", "clientName", "patientName", "total", "paymentMethod", "emittedAt", "status"] as const) {
      const a = await listInvoiceHistory({ ...q, sort, dir: "asc" });
      const b = await listInvoiceHistory({ ...q, sort, dir: "asc", page: 2 });
      const ids = [...a.entries, ...b.entries].map((e) => e.invoiceId);
      expect(new Set(ids).size).toBe(30);
    }
    const byTotal = await listInvoiceHistory({ ...q, pageSize: 50, sort: "total", dir: "desc" });
    expect(byTotal.entries[0].invoiceId).toBe("inv_40");
    expect(byTotal.entries.at(-1)!.invoiceId).toBe("inv_01");
    // A hand-edited non-numeric paidAmount sorts last instead of failing the query (the row itself is then skipped).
    await pool!.query(`UPDATE t1310.invoices SET form_snapshot = jsonb_set(form_snapshot, '{paidAmount}', '"abc"') WHERE invoice_id = 'inv_09'`);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const edited = await listInvoiceHistory({ ...q, pageSize: 50, sort: "total", dir: "asc" });
    expect(edited.skipped).toBe(1);
    expect(edited.entries).toHaveLength(39);
    await pool!.query(`UPDATE t1310.invoices SET form_snapshot = jsonb_set(form_snapshot, '{paidAmount}', '9000') WHERE invoice_id = 'inv_09'`);
  });

  it("filters: status and a literal %/_ search", async () => {
    expect((await listInvoiceHistory({ ...q, status: "Rejected" })).total).toBe(4);
    const lit = await listInvoiceHistory({ ...q, q: "50%_off" });
    expect(lit.entries.map((e) => e.invoiceId)).toEqual(["inv_05"]);
    expect((await listInvoiceHistory({ ...q, q: "%" })).total).toBe(1); // only inv_05 contains a literal %
    expect((await listInvoiceHistory({ ...q, q: "inv%0" })).total).toBe(0); // `%` is not a wildcard
    expect((await listInvoiceHistory({ ...q, q: "inv_0" })).total).toBe(9); // literal `_` (ILIKE is case-insensitive)
    expect((await listInvoiceHistory({ ...q, q: "inv0" })).total).toBe(0);
  });

  it("V2.5: el número de factura de Provet (consultation_id) también se busca", async () => {
    await pool!.query(`UPDATE t1310.invoices SET consultation_id = '11260004512' WHERE invoice_id = 'inv_07'`);
    expect((await listInvoiceHistory({ ...q, q: "11260004512" })).entries.map((e) => e.invoiceId)).toEqual(["inv_07"]);
    expect((await listInvoiceHistory({ ...q, q: "4512" })).total).toBe(1);
    await pool!.query(`UPDATE t1310.invoices SET consultation_id = '7' WHERE invoice_id = 'inv_07'`);
  });

  it("an invalid row is skipped, the rest comes out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await pool!.query(`UPDATE t1310.invoices SET status = 'Weird' WHERE invoice_id = 'inv_01'`);
    const res = await listInvoiceHistory({ ...q, pageSize: 50 });
    expect(res.skipped).toBe(1);
    expect(res.entries).toHaveLength(39);
    expect(await getInvoiceHistoryEntry("inv_01")).toEqual({ found: false, reason: "invalid" });
    expect(await getInvoiceHistoryEntry("nope")).toEqual({ found: false, reason: "not_found" });
    expect(await getInvoiceHistoryEntry("inv_02")).toMatchObject({ found: true });
    await pool!.query(`UPDATE t1310.invoices SET status = 'Draft' WHERE invoice_id = 'inv_01'`);
  });

  it("DIAN view returns Rejected and stamped Drafts only", async () => {
    await pool!.query(`UPDATE t1310.invoices SET stamp_requested = true WHERE invoice_id IN ('inv_01', 'inv_10')`);
    const v = await listDianView();
    expect(v.entries.map((e) => e.invoiceId).sort()).toEqual(["inv_01", "inv_10", "inv_20", "inv_30", "inv_40"]);
    expect(v.truncated).toBe(false);
  });
});
