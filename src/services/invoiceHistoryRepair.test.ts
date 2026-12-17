import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 4.7 — `invoiceHistoryRepair`. Same technique as
 * `invoiceHistoryStore.test.ts`: the fake database answers from the SQL text
 * (`DO NOTHING`, `status <> 'Annulled'`, `FOR UPDATE`) and BEGIN/ROLLBACK
 * snapshot/restore it, so dropping the claim re-check, the ROLLBACK or a
 * verification from the source changes what the assertions observe.
 */

/** Task 8.11 — `attempt_by` absent = the column's `NULL`. */
interface InvoiceClaimRow { status: string; invoice_id: string | null; resolved_at: Date | null; attempt_by?: string | null }
interface CnClaimRow {
  status: string;
  attempt_by?: string | null;
  original_consultation_id: string;
  siigo_invoice_id: string;
  siigo_credit_note_id: string | null;
  resolved_at: Date | null;
}
interface Db {
  invoiceClaims: Map<string, InvoiceClaimRow>;
  cnClaims: Map<string, CnClaimRow>;
  invoices: Map<string, Record<string, unknown>>;
  payments: unknown;
  /** P4/A2 T3 — `catalog_mapping.credit_payment_type_id` and `siigo_catalog.payment_types` (null = no row). */
  creditPaymentTypeId: unknown;
  paymentTypes: unknown;
}

const { fake, siigo } = vi.hoisted(() => {
  const db: Db = { invoiceClaims: new Map(), cnClaims: new Map(), invoices: new Map(), payments: [], creditPaymentTypeId: null, paymentTypes: [] };
  const fake = {
    db,
    log: [] as string[],
    snapshot: null as Db | null,
    poolDown: false,
    failInsert: false,
    releases: [] as unknown[],
    /** Runs right before the claim is re-locked inside the transaction (a concurrent change). */
    beforeClaimLock: null as null | (() => void),
    orphanRows: [] as unknown[],
    orphanParams: null as unknown[] | null,
    orphanSql: "",
    /** 2026-12-17 — `credentials_config` (id 1): a mode, no row (`null`) or a read failure. */
    credentials: null as null | Error | { mode: string },
  };
  const clone = (d: Db): Db => ({
    invoiceClaims: new Map([...d.invoiceClaims].map(([k, v]) => [k, { ...v }])),
    cnClaims: new Map([...d.cnClaims].map(([k, v]) => [k, { ...v }])),
    invoices: new Map([...d.invoices].map(([k, v]) => [k, { ...v }])),
    payments: d.payments,
    creditPaymentTypeId: d.creditPaymentTypeId,
    paymentTypes: d.paymentTypes,
  });
  const restore = (from: Db) => {
    for (const key of ["invoiceClaims", "cnClaims", "invoices"] as const) {
      fake.db[key].clear();
      for (const [k, v] of from[key]) (fake.db[key] as Map<string, unknown>).set(k, v);
    }
  };
  const none = { rowCount: 0, rows: [] as unknown[] };
  const many = (rows: unknown[]) => ({ rowCount: rows.length, rows });

  const run = (where: string, sql: string, params: unknown[] = []) => {
    const s = sql.trim().replace(/\s+/g, " ");
    fake.log.push(`${where}: ${s.split(" ").slice(0, 3).join(" ")}`);
    if (s === "BEGIN") {
      fake.snapshot = clone(fake.db);
      return none;
    }
    if (s === "COMMIT") {
      fake.snapshot = null;
      return none;
    }
    if (s === "ROLLBACK") {
      if (fake.snapshot) restore(fake.snapshot);
      fake.snapshot = null;
      return none;
    }
    if (s.includes("consultation_id <> $2")) {
      const [id, consultation] = params;
      const foreign =
        [...fake.db.invoiceClaims].some(([c, row]) => row.invoice_id === id && c !== consultation) ||
        [...fake.db.cnClaims.values()].some((row) => row.siigo_invoice_id === id && row.original_consultation_id !== consultation);
      return foreign ? many([{ "?column?": 1 }]) : none;
    }
    if (s.includes("UNION ALL")) {
      fake.orphanParams = params;
      fake.orphanSql = s;
      return many(fake.orphanRows);
    }
    if (s.startsWith("SELECT mode, configured, updated_at FROM credentials_config")) {
      if (fake.credentials instanceof Error) throw fake.credentials;
      if (fake.credentials === null) return none;
      return many([{ mode: fake.credentials.mode, configured: { provet: true, siigo: true }, updated_at: new Date("2026-11-01T00:00:00.000Z") }]);
    }
    if (s.startsWith("SELECT payments, credit_payment_type_id FROM catalog_mapping")) {
      return many([{ payments: fake.db.payments, credit_payment_type_id: fake.db.creditPaymentTypeId }]);
    }
    if (s.startsWith("SELECT payment_types FROM siigo_catalog")) {
      if (fake.db.paymentTypes === "missing") throw new Error('relation "siigo_catalog" does not exist');
      return fake.db.paymentTypes === null ? none : many([{ payment_types: fake.db.paymentTypes }]);
    }
    if (s.startsWith("SELECT consultation_id, status, resolved_at FROM invoice_claims WHERE invoice_id = $1")) {
      return many(
        [...fake.db.invoiceClaims]
          .filter(([, c]) => c.invoice_id === params[0])
          .map(([consultation_id, c]) => ({ consultation_id, status: c.status, resolved_at: c.resolved_at })),
      );
    }
    if (s.includes("FROM credit_note_claims WHERE siigo_credit_note_id = $1")) {
      return many(
        [...fake.db.cnClaims]
          .filter(([, c]) => c.siigo_credit_note_id === params[0])
          .map(([provet_credit_note_id, c]) => ({ provet_credit_note_id, ...c })),
      );
    }
    // The claim re-lock; `attempt_by` only when the statement selects it (task 8.11).
    const withActor = (sel: string, c: { attempt_by?: string | null }) => (/\battempt_by\b/.test(sel) ? { attempt_by: c.attempt_by ?? null } : {});
    if (/^SELECT status, invoice_id(, attempt_by)? FROM invoice_claims WHERE consultation_id = \$1 FOR UPDATE$/.test(s)) {
      fake.beforeClaimLock?.();
      const c = fake.db.invoiceClaims.get(String(params[0]));
      return c ? many([{ status: c.status, invoice_id: c.invoice_id, ...withActor(s, c) }]) : none;
    }
    if (/^SELECT status, siigo_credit_note_id(, attempt_by)? FROM credit_note_claims WHERE provet_credit_note_id = \$1 FOR UPDATE$/.test(s)) {
      fake.beforeClaimLock?.();
      const c = fake.db.cnClaims.get(String(params[0]));
      return c ? many([{ status: c.status, siigo_credit_note_id: c.siigo_credit_note_id, ...withActor(s, c) }]) : none;
    }
    if (s.startsWith("SELECT") && s.includes("FROM invoices WHERE invoice_id = $1")) {
      const row = fake.db.invoices.get(String(params[0]));
      return row ? many([row]) : none;
    }
    if (s.startsWith("INSERT INTO invoices")) {
      if (fake.failInsert) throw new Error("simulated INSERT failure");
      const id = String(params[0]);
      if (fake.db.invoices.has(id)) {
        if (/ON CONFLICT \(invoice_id\) DO NOTHING/.test(s)) return none;
        throw new Error("duplicate key");
      }
      const cols = s.match(/INSERT INTO invoices \(([^)]*)\)/)![1].split(",").map((c) => c.trim());
      const row: Record<string, unknown> = { created_at: new Date() };
      cols.forEach((c, i) => (row[c] = params[i] === undefined ? null : params[i]));
      if (typeof row.form_snapshot === "string") row.form_snapshot = JSON.parse(row.form_snapshot);
      fake.db.invoices.set(id, row);
      return { rowCount: 1, rows: [] };
    }
    if (s.startsWith("UPDATE invoices")) {
      const row = fake.db.invoices.get(String(params[0]));
      if (!row) return none;
      if (/AND status <> 'Annulled'/.test(s) && row.status === "Annulled") return none;
      row.status = "Annulled";
      row.observations = params[1];
      const annulledBy = s.match(/annulled_by = \$(\d)/);
      if (annulledBy) row.annulled_by = params[Number(annulledBy[1]) - 1];
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`SQL no simulado: ${s}`);
  };

  const siigo = {
    fetchInvoiceSource: vi.fn(),
    fetchCreditNoteDetail: vi.fn(),
    getSiigo: vi.fn(async () => ({ accessToken: "tok", partnerId: "partner" })),
  };
  return { fake: Object.assign(fake, { run }), siigo };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => {
      if (fake.poolDown) throw new Error("ECONNREFUSED");
      return fake.run("pool", sql, params);
    },
    connect: async () => {
      if (fake.poolDown) throw new Error("connect timeout");
      return {
        query: async (sql: string, params?: unknown[]) => fake.run("client", sql, params),
        release: (err?: unknown) => fake.releases.push(err),
      };
    },
  }),
}));
vi.mock("@/services/invoiceReconciliation", () => ({ fetchInvoiceSource: siigo.fetchInvoiceSource }));
vi.mock("@/services/creditNoteReconciliation", () => ({ fetchCreditNoteDetail: siigo.fetchCreditNoteDetail }));

import { listHistoryOrphans, repairHistoryOrphan } from "@/services/invoiceHistoryRepair";
import { SiigoApiError } from "@/services/siigoApi";
import { CREDIT_PAYMENT_LABEL } from "@/mappers/paymentMode";

const RESOLVED = new Date("2026-10-02T14:00:00.000Z");
const deps = { getSiigo: siigo.getSiigo };

/** `GET /v1/invoices/{id}` body, documented shape (§3.1). */
function invoiceBody(id = "INV-1", paymentId = 5636) {
  return { id, number: 1234, name: "FV-1-1234", payments: [{ id: paymentId, value: 50000 }], stamp: { status: "Accepted", cufe: "CUFE-1", observations: "Factura marcada" } };
}

function creditNote(id: string, invoiceId: string | undefined, status = "Accepted") {
  return { id, invoice: invoiceId ? { id: invoiceId } : undefined, stamp: { status, cufe: `CUDE-${id}` }, cufe: `CUDE-${id}`, status };
}

function originalRow(invoiceId: string, consultationId: string, status = "Accepted") {
  return {
    invoice_id: invoiceId,
    invoice_number: "FV-1-1234",
    cufe: "CUFE-1",
    status,
    consultation_id: consultationId,
    payment_method: "Efectivo",
    observations: null,
    emitted_at: new Date("2026-10-01T10:00:00.000Z"),
    patient_name: "Firulais",
    form_snapshot: null,
    emitted_by: "u-emitter",
    annulled_by: null,
    created_at: new Date(),
  };
}

beforeEach(() => {
  fake.db.invoiceClaims.clear();
  fake.db.cnClaims.clear();
  fake.db.invoices.clear();
  fake.db.payments = [
    { provetMethod: "Efectivo", siigoPaymentTypeId: 5636 },
    { provetMethod: "Tarjeta", siigoPaymentTypeId: 7000 },
  ];
  fake.db.creditPaymentTypeId = null;
  fake.db.paymentTypes = [
    { id: 5636, name: "Efectivo", type: "Cartera", active: true, due_date: false },
    { id: 7000, name: "Tarjeta", type: "Cartera", active: true, due_date: false },
    { id: 7001, name: "Crédito", type: "Cartera", active: true, due_date: true },
  ];
  fake.log.length = 0;
  fake.releases.length = 0;
  fake.snapshot = null;
  fake.poolDown = false;
  fake.failInsert = false;
  fake.beforeClaimLock = null;
  fake.orphanRows = [];
  fake.orphanParams = null;
  fake.orphanSql = "";
  fake.credentials = null;
  siigo.fetchInvoiceSource.mockReset();
  siigo.fetchCreditNoteDetail.mockReset();
  siigo.getSiigo.mockClear();
});

describe("listHistoryOrphans — queries 3a–3c", () => {
  it("covers the three orphan kinds and maps the rows", async () => {
    fake.orphanRows = [
      { kind: "invoice", document_id: "INV-1", consultation_id: "c-1", resolved_at: RESOLVED, provet_credit_note_id: null },
      { kind: "partial_credit_note", document_id: "NC-9", consultation_id: "c-2", resolved_at: "2026-10-01T00:00:00.000Z", provet_credit_note_id: "77" },
    ];
    const orphans = await listHistoryOrphans();
    expect(orphans).toEqual([
      { kind: "invoice", documentId: "INV-1", consultationId: "c-1", resolvedAt: RESOLVED },
      { kind: "partial_credit_note", documentId: "NC-9", consultationId: "c-2", resolvedAt: new Date("2026-10-01T00:00:00.000Z"), provetCreditNoteId: "77" },
    ]);
  });

  it("no options → every orphan, no backoff; options → backoff hours and LIMIT passed to the query", async () => {
    await listHistoryOrphans();
    expect(fake.orphanParams).toEqual([null, null]);
    await listHistoryOrphans({ limit: 2, skipPersistentFailuresWithinHours: 24 });
    expect(fake.orphanParams).toEqual([24, 2]);
    // The backoff's contract with the pass (6.12): only its `persistent` mark counts, never who wrote the row.
    expect(fake.orphanSql).toContain("(a.detail->>'persistent')::boolean");
    expect(fake.orphanSql).not.toContain("actor_role");
  });

  it("throws on a database failure (never an empty list)", async () => {
    fake.poolDown = true;
    await expect(listHistoryOrphans()).rejects.toThrow();
  });
});

describe("repairHistoryOrphan — invoice (claim emitted)", () => {
  beforeEach(() => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED });
  });

  it("orphan → exactly 1 Siigo read and the row, with the payment label from catalog_mapping", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(siigo.fetchInvoiceSource).toHaveBeenCalledTimes(1);
    expect(siigo.fetchCreditNoteDetail).not.toHaveBeenCalled();
    const row = fake.db.invoices.get("INV-1")!;
    expect(row).toMatchObject({
      invoice_id: "INV-1",
      invoice_number: "FV-1-1234",
      cufe: "CUFE-1",
      status: "Accepted",
      consultation_id: "c-1",
      payment_method: "Efectivo",
      patient_name: null,
      form_snapshot: null,
      // Task 11.6 left it unknown (NULL); 2026-12-17 — a stamp in Siigo's read proves it was asked.
      stamp_requested: true,
      document_kind: "invoice",
      target_invoice_id: null,
    });
    // The claim's confirmation time, not the repair time.
    expect(row.emitted_at).toEqual(RESOLVED);
    expect(fake.log).toContain("client: BEGIN");
    expect(fake.log).toContain("client: COMMIT");
  });

  it("second call → already_present with 0 Siigo reads and no token", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    await repairHistoryOrphan("INV-1", deps);
    siigo.fetchInvoiceSource.mockClear();
    siigo.getSiigo.mockClear();
    const again = await repairHistoryOrphan("INV-1", deps);
    expect(again.outcome).toBe("already_present");
    expect(siigo.fetchInvoiceSource).not.toHaveBeenCalled();
    expect(siigo.getSiigo).not.toHaveBeenCalled();
  });

  it("Siigo returns another document id → mismatch, nothing written", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-OTHER"));
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("mismatch");
    expect(fake.db.invoices.size).toBe(0);
  });

  it("unreadable payments (unmeasured shape) → row written with paymentMethod ''", async () => {
    const body: Record<string, unknown> = invoiceBody();
    delete body.payments;
    siigo.fetchInvoiceSource.mockResolvedValue(body);
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")!.payment_method).toBe("");
  });

  it("an unparseable invoice body → throws invalid_payload, nothing written", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue({ number: 1 });
    await expect(repairHistoryOrphan("INV-1", deps)).rejects.toMatchObject({ code: "invalid_payload" });
    expect(fake.db.invoices.size).toBe(0);
  });

  it("a Siigo error propagates and nothing is written", async () => {
    siigo.fetchInvoiceSource.mockRejectedValue(new SiigoApiError("request_timeout", "timeout"));
    await expect(repairHistoryOrphan("INV-1", deps)).rejects.toBeInstanceOf(SiigoApiError);
    expect(fake.db.invoices.size).toBe(0);
  });

  it("the claim moves between the read and the write → claim_changed, ROLLBACK, nothing written", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    fake.beforeClaimLock = () => {
      fake.db.invoiceClaims.get("c-1")!.status = "annulling";
    };
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("claim_changed");
    expect(fake.db.invoices.size).toBe(0);
    expect(fake.log).toContain("client: ROLLBACK");
  });

  it("the row appears between the check and the INSERT → already_present, the existing row untouched", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    // Committed by another transaction: it survives this one's ROLLBACK.
    fake.beforeClaimLock = () => {
      fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
      fake.snapshot?.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    };
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("already_present");
    expect(fake.db.invoices.get("INV-1")!.payment_method).toBe("Efectivo");
    expect(fake.db.invoices.get("INV-1")!.patient_name).toBe("Firulais");
  });

  it("INSERT fails → ROLLBACK, the error propagates, the client goes back to the pool", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    fake.failInsert = true;
    await expect(repairHistoryOrphan("INV-1", deps)).rejects.toThrow("simulated INSERT failure");
    expect(fake.log).toContain("client: ROLLBACK");
    expect(fake.releases).toEqual([undefined]);
  });
});

describe("repairHistoryOrphan — payment_mode (P4/A2 T3, plan §4)", () => {
  beforeEach(() => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED });
  });

  it("form without due date, found in the catalog → contado, label from catalog_mapping", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 5636));
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "contado", payment_method: "Efectivo" });
  });

  it("form with due_date: true → credito, with the credit display label (no «sin etiqueta» log)", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 7001));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "credito", payment_method: CREDIT_PAYMENT_LABEL });
    expect(errors.mock.calls.flat().join(" ")).not.toContain("sin método de pago");
    errors.mockRestore();
  });

  it("the configured credit form → credito even if the catalog has no due date for it", async () => {
    fake.db.creditPaymentTypeId = 7000;
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 7000));
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "credito" });
  });

  it("no siigo_catalog (unreadable) → NULL, never «contado» invented; the row is still written", async () => {
    fake.db.paymentTypes = null;
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 5636));
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: null, payment_method: "Efectivo" });
  });

  it("siigo_catalog table missing → NULL, the repair still writes the row", async () => {
    fake.db.paymentTypes = "missing";
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 5636));
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: null, payment_method: "Efectivo" });
    errors.mockRestore();
  });

  it("corrupt siigo_catalog.payment_types → NULL", async () => {
    fake.db.paymentTypes = [{ id: "x" }];
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 5636));
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: null });
  });

  it("a form missing from the catalog → NULL", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody("INV-1", 9999));
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: null });
  });

  it("unreadable payments → NULL", async () => {
    const body: Record<string, unknown> = invoiceBody();
    delete body.payments;
    siigo.fetchInvoiceSource.mockResolvedValue(body);
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: null });
  });

  it("the annulment's credit-note row is NULL", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "annulled", invoice_id: "NC-1", resolved_at: RESOLVED });
    fake.db.invoices.set("INV-1", { ...originalRow("INV-1", "c-1"), payment_mode: "contado" });
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    await repairHistoryOrphan("NC-1", deps);
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ payment_mode: null });
  });
});

describe("repairHistoryOrphan — states that are not repairable", () => {
  it.each(["pending", "unknown", "annulling"])("invoice claim %s → not_repairable, 0 Siigo reads", async (status) => {
    fake.db.invoiceClaims.set("c-1", { status, invoice_id: "INV-1", resolved_at: null });
    const result = await repairHistoryOrphan("INV-1", deps);
    expect(result).toEqual({ outcome: "not_repairable", status });
    expect(siigo.getSiigo).not.toHaveBeenCalled();
  });

  it.each(["pending", "unknown"])("credit-note claim %s → not_repairable", async (status) => {
    fake.db.cnClaims.set("77", { status, original_consultation_id: "c-2", siigo_invoice_id: "INV-2", siigo_credit_note_id: "NC-9", resolved_at: null });
    expect(await repairHistoryOrphan("NC-9", deps)).toEqual({ outcome: "not_repairable", status });
  });

  it("no claim names the document → not_found", async () => {
    expect(await repairHistoryOrphan("NADA", deps)).toEqual({ outcome: "not_found" });
    expect(siigo.getSiigo).not.toHaveBeenCalled();
  });
});

describe("repairHistoryOrphan — full annulment (claim annulled, invoice_id = credit note)", () => {
  beforeEach(() => {
    fake.db.invoiceClaims.set("c-1", { status: "annulled", invoice_id: "NC-1", resolved_at: RESOLVED });
  });

  it("writes the credit note's row and annuls the original in the same transaction", async () => {
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(siigo.fetchCreditNoteDetail).toHaveBeenCalledTimes(1);
    expect(siigo.fetchInvoiceSource).not.toHaveBeenCalled();
    expect(fake.db.invoices.get("NC-1")).toMatchObject({
      consultation_id: "c-1",
      cufe: "CUDE-NC-1",
      status: "Accepted",
      payment_method: "Efectivo",
      patient_name: "Firulais",
      observations: "Nota crédito que anula INV-1",
      // Task 11.6 — a credit note of a claim was always POSTed with stamp.send true.
      stamp_requested: true,
      document_kind: "credit_note",
      target_invoice_id: "INV-1",
    });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Annulled", observations: "Anulada vía nota crédito NC-1" });
    expect(result.outcome === "repaired" && result.annulledOriginal?.status).toBe("Annulled");
  });

  it("credit note Rejected → its row, the original stays alive", async () => {
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1", "Rejected"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")!.status).toBe("Accepted");
    expect(result.outcome === "repaired" && result.annulledOriginal).toBeNull();
  });

  it("credit note Draft → its row, the original stays alive until the DIAN accepts it (11.9a)", async () => {
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1", "Draft"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("NC-1")!.status).toBe("Draft");
    expect(fake.db.invoices.get("INV-1")!.status).toBe("Accepted");
    expect(result.outcome === "repaired" && result.annulledOriginal).toBeNull();
  });

  it("original without a row → the credit note's row with empty display fields", async () => {
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ payment_method: "", patient_name: null });
  });

  it("the original row belongs to another consultation → mismatch, nothing written", async () => {
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-OTHER"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("mismatch");
    expect(fake.db.invoices.has("NC-1")).toBe(false);
    expect(fake.db.invoices.get("INV-1")!.status).toBe("Accepted");
  });

  it.each([
    ["another consultation's invoice claim", () => fake.db.invoiceClaims.set("c-OTHER", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED })],
    [
      "another consultation's partial credit-note claim",
      () => fake.db.cnClaims.set("88", { status: "resolved", original_consultation_id: "c-OTHER", siigo_invoice_id: "INV-1", siigo_credit_note_id: "NC-X", resolved_at: RESOLVED }),
    ],
  ])("original without a row but named by %s → mismatch, nothing written", async (_label, seed) => {
    seed();
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    const result = await repairHistoryOrphan("NC-1", deps);
    expect(result.outcome).toBe("mismatch");
    expect(fake.db.invoices.size).toBe(0);
  });

  it("credit note without invoice.id → mismatch (cannot be tied to an invoice)", async () => {
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", undefined));
    expect((await repairHistoryOrphan("NC-1", deps)).outcome).toBe("mismatch");
    expect(fake.db.invoices.size).toBe(0);
  });
});

describe("repairHistoryOrphan — partial credit note (credit_note_claims resolved)", () => {
  beforeEach(() => {
    fake.db.cnClaims.set("77", {
      status: "resolved",
      original_consultation_id: "c-2",
      siigo_invoice_id: "INV-2",
      siigo_credit_note_id: "NC-9",
      resolved_at: RESOLVED,
    });
  });

  it("writes the row with the original's display fields and the Provet mark", async () => {
    fake.db.invoices.set("INV-2", originalRow("INV-2", "c-2"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-9", "INV-2"));
    const result = await repairHistoryOrphan("NC-9", deps);
    expect(result.outcome).toBe("repaired");
    expect(fake.db.invoices.get("NC-9")).toMatchObject({
      consultation_id: "c-2",
      payment_method: "Efectivo",
      observations: "Nota crédito parcial (NC Provet #77) sobre INV-2",
    });
    // A partial credit note never annuls the original.
    expect(fake.db.invoices.get("INV-2")!.status).toBe("Accepted");
  });

  it("invoice.id is not the claim's siigo_invoice_id → mismatch, nothing written", async () => {
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-9", "INV-OTHER"));
    const result = await repairHistoryOrphan("NC-9", deps);
    expect(result.outcome).toBe("mismatch");
    expect(fake.db.invoices.size).toBe(0);
  });

  it("the claim is released between the read and the write → claim_changed", async () => {
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-9", "INV-2"));
    fake.beforeClaimLock = () => {
      fake.db.cnClaims.delete("77");
    };
    expect((await repairHistoryOrphan("NC-9", deps)).outcome).toBe("claim_changed");
    expect(fake.db.invoices.size).toBe(0);
  });
});

/**
 * Task 8.11 — the repaired row carries the claim's `attempt_by` (the document
 * is the attempt owner's; the repair only confirms it), read under the
 * re-lock, in the same transaction as the row.
 */
describe("repairHistoryOrphan — attempt owner (task 8.11)", () => {
  it("invoice: claim emitted with attempt_by → the row's emitted_by is that id", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED, attempt_by: "u-1" });
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")!.emitted_by).toBe("u-1");
  });

  it("invoice: claim without attempt_by (shared login, released annulment, pre-T8) → emitted_by NULL", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED });
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")!.emitted_by).toBeNull();
  });

  it("the value is the one under the re-lock, not an earlier read", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED, attempt_by: "u-old" });
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    fake.beforeClaimLock = () => {
      fake.db.invoiceClaims.get("c-1")!.attempt_by = "u-locked";
    };
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")!.emitted_by).toBe("u-locked");
  });

  it("an existing row (already_present) keeps its own emitted_by", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED, attempt_by: "u-1" });
    siigo.fetchInvoiceSource.mockResolvedValue(invoiceBody());
    fake.beforeClaimLock = () => {
      fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
      fake.snapshot?.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    };
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("already_present");
    expect(fake.db.invoices.get("INV-1")!.emitted_by).toBe("u-emitter");
  });

  it("full annulment Accepted: the annulment's owner on the credit note (emitted_by) and the original (annulled_by)", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "annulled", invoice_id: "NC-1", resolved_at: RESOLVED, attempt_by: "u-2" });
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1"));
    expect((await repairHistoryOrphan("NC-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("NC-1")!.emitted_by).toBe("u-2");
    // The original keeps who emitted it; only who annulled it is added.
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Annulled", emitted_by: "u-emitter", annulled_by: "u-2" });
  });

  it("full annulment not Accepted: the credit note's row carries the owner, the original is not annulled by anyone", async () => {
    fake.db.invoiceClaims.set("c-1", { status: "annulled", invoice_id: "NC-1", resolved_at: RESOLVED, attempt_by: "u-2" });
    fake.db.invoices.set("INV-1", originalRow("INV-1", "c-1"));
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-1", "INV-1", "Draft"));
    await repairHistoryOrphan("NC-1", deps);
    expect(fake.db.invoices.get("NC-1")!.emitted_by).toBe("u-2");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted", annulled_by: null });
  });

  it("partial credit note: credit_note_claims.attempt_by → the row's emitted_by; without it → NULL", async () => {
    const claim = { status: "resolved", original_consultation_id: "c-2", siigo_invoice_id: "INV-2", siigo_credit_note_id: "NC-9", resolved_at: RESOLVED };
    fake.db.invoices.set("INV-2", originalRow("INV-2", "c-2"));
    fake.db.cnClaims.set("77", { ...claim, attempt_by: "u-3" });
    siigo.fetchCreditNoteDetail.mockResolvedValue(creditNote("NC-9", "INV-2"));
    await repairHistoryOrphan("NC-9", deps);
    expect(fake.db.invoices.get("NC-9")!.emitted_by).toBe("u-3");

    fake.db.invoices.delete("NC-9");
    fake.db.cnClaims.set("77", { ...claim });
    await repairHistoryOrphan("NC-9", deps);
    expect(fake.db.invoices.get("NC-9")!.emitted_by).toBeNull();
  });
});

describe("repairHistoryOrphan — stamp_requested of a recovered invoice (2026-12-17)", () => {
  // Observed in production: FV-3-21017/21018 (Draft) were recovered with NULL, and the DIAN pass only re-reads `stamp_requested`.
  beforeEach(() => {
    fake.db.invoiceClaims.set("c-1", { status: "emitted", invoice_id: "INV-1", resolved_at: RESOLVED });
  });
  const unstamped = () => {
    const { stamp: _stamp, ...rest } = invoiceBody();
    return rest;
  };

  it("Siigo's read carries a stamp → true, whatever the stored mode", async () => {
    fake.credentials = { mode: "sandbox" };
    siigo.fetchInvoiceSource.mockResolvedValue({ ...invoiceBody(), stamp: { status: "Draft" } });
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Draft", stamp_requested: true });
  });

  it("no stamp, account in production → true (the route refuses any other stamp.send)", async () => {
    fake.credentials = { mode: "production" };
    siigo.fetchInvoiceSource.mockResolvedValue(unstamped());
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Draft", stamp_requested: true });
  });

  it("no stamp, account in sandbox → false", async () => {
    fake.credentials = { mode: "sandbox" };
    siigo.fetchInvoiceSource.mockResolvedValue(unstamped());
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ stamp_requested: false });
  });

  it("no stamp and no credentials_config row (sandbox by definition) → false", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(unstamped());
    await repairHistoryOrphan("INV-1", deps);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ stamp_requested: false });
  });

  it("no stamp and the mode unreadable or corrupt → NULL, and the repair still writes the row", async () => {
    siigo.fetchInvoiceSource.mockResolvedValue(unstamped());
    fake.credentials = new Error("relation credentials_config does not exist");
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ stamp_requested: null });
    fake.db.invoices.clear();
    fake.credentials = { mode: "staging" };
    expect((await repairHistoryOrphan("INV-1", deps)).outcome).toBe("repaired");
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ stamp_requested: null });
  });
});
