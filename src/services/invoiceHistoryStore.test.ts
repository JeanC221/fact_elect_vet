import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 4.2 — `invoiceHistoryStore`. Same technique as `invoiceClaims.test.ts`:
 * the fake database derives its behavior from the SQL text (status guards,
 * `ON CONFLICT … DO NOTHING`, `status <> 'Annulled'`), and BEGIN/ROLLBACK
 * snapshot/restore its state, so removing a clause, the ROLLBACK or the
 * fallback from the source changes what the assertions observe.
 */

interface Db {
  invoiceClaims: Map<string, { status: string; invoice_id: string | null; last_error?: string }>;
  cnClaims: Map<string, { status: string; siigo_credit_note_id: string | null; last_error?: string }>;
  invoices: Map<string, Record<string, unknown>>;
}

const { fake } = vi.hoisted(() => {
  const db: Db = { invoiceClaims: new Map(), cnClaims: new Map(), invoices: new Map() };
  const fake = {
    db,
    /** Every statement, prefixed with where it ran ("client" or "pool"). */
    log: [] as string[],
    /** Client statements matching one of these throw. */
    failClient: [] as RegExp[],
    /** Every pool query and `connect()` throw (database down). */
    poolDown: false,
    connectFails: false,
    snapshot: null as Db | null,
    releases: [] as unknown[],
    lockedForUpdate: [] as string[],
    /** M.2a — each invoice claim's attempt identity (never written by these functions). */
    attempts: new Map<string, { key: string; us: string }>(),
    /** M.2b — each credit-note claim's attempt identity (never written by these functions). */
    cnAttempts: new Map<string, { key: string; us: string }>(),
  };
  const clone = (d: Db): Db => ({
    invoiceClaims: new Map([...d.invoiceClaims].map(([k, v]) => [k, { ...v }])),
    cnClaims: new Map([...d.cnClaims].map(([k, v]) => [k, { ...v }])),
    invoices: new Map([...d.invoices].map(([k, v]) => [k, { ...v }])),
  });
  const restore = (from: Db) => {
    for (const key of ["invoiceClaims", "cnClaims", "invoices"] as const) {
      fake.db[key].clear();
      for (const [k, v] of from[key]) (fake.db[key] as Map<string, unknown>).set(k, v);
    }
  };

  const run = (where: string, sql: string, params: unknown[] = []) => {
    const s = sql.trim().replace(/\s+/g, " ");
    fake.log.push(`${where}: ${s.split(" ").slice(0, 3).join(" ")}`);
    if (s === "BEGIN") {
      fake.snapshot = clone(fake.db);
      return { rowCount: 0, rows: [] };
    }
    if (s === "COMMIT") {
      fake.snapshot = null;
      return { rowCount: 0, rows: [] };
    }
    if (s === "ROLLBACK") {
      if (fake.snapshot) restore(fake.snapshot);
      fake.snapshot = null;
      return { rowCount: 0, rows: [] };
    }
    if (s.startsWith("UPDATE invoice_claims")) {
      const row = fake.db.invoiceClaims.get(String(params[0]));
      // M.2b — the fenced `markClaimAnnulled`: annulling, or already annulled with this same credit note.
      const annulledArm = /AND \(status = 'annulling' OR \(status = 'annulled' AND invoice_id = \$2\)\)/.test(s);
      const guard = s.match(/AND status = '(\w+)'/)?.[1];
      if (!row || (guard && row.status !== guard)) return { rowCount: 0, rows: [] };
      if (annulledArm && !(row.status === "annulling" || (row.status === "annulled" && row.invoice_id === params[1]))) {
        return { rowCount: 0, rows: [] };
      }
      // M.2a/M.2b — the attempt fence, read from the SQL text (the µs at whatever `$n` it names).
      const attempt = fake.attempts.get(String(params[0]));
      if (/idempotency_key = \$2/.test(s) && attempt?.key !== params[1]) return { rowCount: 0, rows: [] };
      const usSlot = s.match(/= \$(\d+)::bigint/)?.[1];
      if (usSlot && attempt?.us !== params[Number(usSlot) - 1]) return { rowCount: 0, rows: [] };
      if (
        /AND \(status = 'pending' OR \(status = 'emitted' AND invoice_id = \$4\)\)/.test(s) &&
        !(row.status === "pending" || (row.status === "emitted" && row.invoice_id === params[3]))
      ) {
        return { rowCount: 0, rows: [] };
      }
      const set = s.match(/SET status = '(\w+)'/)?.[1];
      if (set) {
        row.status = set;
        const slot = Number(s.match(/invoice_id = \$(\d)/)?.[1] ?? 2);
        row.invoice_id = String(params[slot - 1]);
      } else if (s.includes("last_error = $2")) {
        // Task 4.9 — `markAnnulmentUnconfirmed`: status and invoice_id untouched.
        row.last_error = String(params[1]);
      } else {
        throw new Error(`UPDATE de claim no simulado: ${s}`);
      }
      return { rowCount: 1, rows: [] };
    }
    if (s.startsWith("UPDATE credit_note_claims")) {
      const row = fake.db.cnClaims.get(String(params[0]));
      const guard = s.match(/AND status = '(\w+)'/)?.[1];
      if (!row || (guard && row.status !== guard)) return { rowCount: 0, rows: [] };
      // M.2b — the attempt fence and the idempotent arm, read from the SQL text.
      const attempt = fake.cnAttempts.get(String(params[0]));
      if (/idempotency_key = \$2/.test(s) && attempt?.key !== params[1]) return { rowCount: 0, rows: [] };
      if (/= \$3::bigint/.test(s) && attempt?.us !== params[2]) return { rowCount: 0, rows: [] };
      if (
        /AND \(status = 'pending' OR \(status = \$4 AND siigo_credit_note_id = \$5\)\)/.test(s) &&
        !(row.status === "pending" || (row.status === params[3] && row.siigo_credit_note_id === params[4]))
      ) {
        return { rowCount: 0, rows: [] };
      }
      // Task 4.10 / M.2b — derived from the SQL text: `markCreditNoteUnknown` sets a
      // literal status with the reason ($4); the close binds status ($4), id ($5), reason ($6).
      const literal = s.match(/SET status = '(\w+)'/)?.[1];
      if (literal) {
        row.status = literal;
        if (/last_error = \$4/.test(s)) row.last_error = String(params[3]);
      } else if (/SET status = \$4, siigo_credit_note_id = \$5, .*last_error = \$6/.test(s)) {
        row.status = String(params[3]);
        row.siigo_credit_note_id = String(params[4]);
        if (params[5] === null) delete row.last_error;
        else row.last_error = String(params[5]);
      } else {
        throw new Error(`UPDATE de credit_note_claims no simulado: ${s}`);
      }
      return { rowCount: 1, rows: [] };
    }
    if (s.startsWith("INSERT INTO invoices")) {
      const id = String(params[0]);
      if (fake.db.invoices.has(id)) {
        if (/ON CONFLICT \(invoice_id\) DO NOTHING/.test(s)) return { rowCount: 0, rows: [] };
        throw new Error('duplicate key value violates unique constraint "invoices_pkey"');
      }
      const cols = s.match(/INSERT INTO invoices \(([^)]*)\)/)![1].split(",").map((c) => c.trim());
      const row: Record<string, unknown> = { created_at: new Date() };
      cols.forEach((c, i) => (row[c] = params[i] === undefined ? null : params[i]));
      if (typeof row.form_snapshot === "string") row.form_snapshot = JSON.parse(row.form_snapshot);
      fake.db.invoices.set(id, row);
      return { rowCount: 1, rows: [] };
    }
    if (s.startsWith("SELECT") && s.includes("FROM invoices WHERE invoice_id = $1")) {
      if (s.endsWith("FOR UPDATE")) fake.lockedForUpdate.push(String(params[0]));
      const row = fake.db.invoices.get(String(params[0]));
      return row ? { rowCount: 1, rows: [row] } : { rowCount: 0, rows: [] };
    }
    if (s.startsWith("UPDATE invoices")) {
      const row = fake.db.invoices.get(String(params[0]));
      if (!row) return { rowCount: 0, rows: [] };
      if (/AND status <> 'Annulled'/.test(s) && row.status === "Annulled") return { rowCount: 0, rows: [] };
      row.status = "Annulled";
      row.observations = params[1];
      if (/annulled_by = \$3/.test(s)) row.annulled_by = params[2];
      return { rowCount: 1, rows: [] };
    }
    throw new Error(`SQL no simulado: ${s}`);
  };

  return { fake: Object.assign(fake, { run }) };
});

vi.mock("@/services/db", () => ({
  getPool: () => ({
    query: async (sql: string, params?: unknown[]) => {
      if (fake.poolDown) throw new Error("ECONNREFUSED");
      return fake.run("pool", sql, params);
    },
    connect: async () => {
      if (fake.poolDown || fake.connectFails) throw new Error("connect timeout");
      return {
        query: async (sql: string, params?: unknown[]) => {
          if (fake.failClient.some((re) => re.test(sql))) {
            fake.log.push(`client: FAIL ${sql.trim().split(/\s+/).slice(0, 3).join(" ")}`);
            throw new Error("simulated failure");
          }
          return fake.run("client", sql, params);
        },
        release: (err?: unknown) => fake.releases.push(err),
      };
    },
  }),
}));

import {
  insertHistoryRow,
  markOriginalAnnulled,
  recordAnnulment,
  recordInvoiceEmission,
  recordPartialCreditNote,
  rowToEntry,
  writeAnnulmentRows,
  InvalidHistoryEntryError,
} from "@/services/invoiceHistoryStore";
import type { SiigoInvoiceResponse } from "@/schemas/siigo";

const AT = new Date("2026-10-03T15:00:00.000Z");
const RESPONSE = { id: "INV-1", number: 1234, cufe: "CUFE-1", status: "Accepted" } as unknown as SiigoInvoiceResponse;
const PAYLOAD = {
  payments: [
    { id: 10, value: 30000.1 },
    { id: 11, value: 20000.2 },
  ],
  customer: { identification: "900123" },
} as never;
const SNAPSHOT = {
  formSnapshot: {
    name: "Ana",
    identificationType: "CC",
    identificationNumber: "111",
    email: "ana@example.com",
    phone: "3001234567",
    paymentMethod: "Efectivo",
    paidAmount: 1,
  },
  patientName: "Firulais",
} as never;

const ATTEMPT = { consultationId: "C1", idempotencyKey: "K1", attemptStartedUs: "1700000000000001" };
/** M.2b — the annulment attempt on C1 (same `attempt_started_at` as the fake's C1 identity). */
const ANN_ATTEMPT = { consultationId: "C1", attemptStartedUs: ATTEMPT.attemptStartedUs };
/** M.2b — the partial credit-note attempt on Provet credit note 77. */
const CN_ATTEMPT = { provetCreditNoteId: "77", idempotencyKey: "KP", claimedUs: "1700000000000077" };

const emission = (over: Record<string, unknown> = {}) =>
  recordInvoiceEmission({ actorUserId: null,
    attempt: ATTEMPT,
    response: RESPONSE,
    payload: PAYLOAD,
    snapshot: SNAPSHOT,
    paymentMethod: "Efectivo",
    paymentMode: "contado",
    stampRequested: false,
    emittedAt: AT,
    ...over,
  });

const originalRow = (over: Record<string, unknown> = {}) => ({
  invoice_id: "INV-1",
  invoice_number: "1234",
  cufe: "CUFE-1",
  status: "Accepted",
  consultation_id: "C1",
  payment_method: "Efectivo",
  observations: null,
  emitted_at: new Date("2026-10-01T10:00:00.000Z"),
  patient_name: "Firulais",
  form_snapshot: null,
  created_at: new Date("2026-10-01T10:00:00.000Z"),
  ...over,
});

let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fake.db.invoiceClaims.clear();
  fake.db.cnClaims.clear();
  fake.db.invoices.clear();
  fake.log.length = 0;
  fake.failClient = [];
  fake.poolDown = false;
  fake.connectFails = false;
  fake.snapshot = null;
  fake.releases.length = 0;
  fake.lockedForUpdate.length = 0;
  fake.attempts.clear();
  fake.attempts.set("C1", { key: ATTEMPT.idempotencyKey, us: ATTEMPT.attemptStartedUs });
  fake.cnAttempts.clear();
  fake.cnAttempts.set("77", { key: CN_ATTEMPT.idempotencyKey, us: CN_ATTEMPT.claimedUs });
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("recordInvoiceEmission", () => {
  beforeEach(() => fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null }));

  it("BEGIN → UPDATE claim → INSERT → COMMIT on one client; claim emitted + row stored", async () => {
    const result = await emission();
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE invoice_claims SET",
      "client: INSERT INTO invoices",
      "client: COMMIT",
    ]);
    expect(result.persisted).toBe(true);
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "emitted", invoice_id: "INV-1" });
    const row = fake.db.invoices.get("INV-1")!;
    expect(row).toMatchObject({ cufe: "CUFE-1", status: "Accepted", consultation_id: "C1", payment_method: "Efectivo", patient_name: "Firulais" });
    // paidAmount / identificationNumber derived from the payload, never the client's.
    expect(row.form_snapshot).toMatchObject({ paidAmount: 50000.3, identificationNumber: "900123" });
    expect(result.entry.formSnapshot).toMatchObject({ paidAmount: 50000.3 });
    expect(fake.releases).toEqual([undefined]);
  });

  it("INSERT fails → ROLLBACK, then markClaimEmitted alone on the pool; persisted: false, no throw", async () => {
    fake.failClient = [/INSERT INTO invoices/];
    const result = await emission();
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE invoice_claims SET",
      "client: FAIL INSERT INTO invoices",
      "client: ROLLBACK",
      "pool: UPDATE invoice_claims SET",
    ]);
    expect(result.persisted).toBe(false);
    expect(result.entry.invoiceId).toBe("INV-1");
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "emitted", invoice_id: "INV-1" });
    expect(fake.db.invoices.size).toBe(0);
  });

  it("COMMIT applied but reported as failed → the fallback re-pins the same invoice: no false fence miss", async () => {
    const original = fake.run;
    fake.run = (where, sql, params) => {
      if (sql.trim() === "COMMIT") {
        original(where, sql, params);
        throw new Error("connection lost after COMMIT");
      }
      return original(where, sql, params);
    };
    try {
      await expect(emission()).resolves.toMatchObject({ persisted: false, fenceMiss: false });
    } finally {
      fake.run = original;
    }
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "emitted", invoice_id: "INV-1" });
  });

  it("COMMIT fails → ROLLBACK + fallback; persisted: false", async () => {
    fake.failClient = [/^COMMIT$/];
    const result = await emission();
    expect(result.persisted).toBe(false);
    expect(fake.log.slice(-2)).toEqual(["client: ROLLBACK", "pool: UPDATE invoice_claims SET"]);
    expect(fake.db.invoiceClaims.get("C1")!.status).toBe("emitted");
  });

  it("connect() fails → fallback on the pool still pins the claim", async () => {
    fake.connectFails = true;
    const result = await emission();
    expect(result.persisted).toBe(false);
    expect(fake.log).toEqual(["pool: UPDATE invoice_claims SET"]);
    expect(fake.db.invoiceClaims.get("C1")!.status).toBe("emitted");
  });

  it("database down (transaction and fallback fail) → persisted: false, no exception, claim stays pending", async () => {
    fake.poolDown = true;
    await expect(emission()).resolves.toMatchObject({ persisted: false, entry: { invoiceId: "INV-1" } });
    expect(fake.db.invoiceClaims.get("C1")!.status).toBe("pending");
    expect(errorSpy).toHaveBeenCalled();
  });

  it("ROLLBACK itself fails → the client is destroyed, not returned to the pool", async () => {
    fake.failClient = [/INSERT INTO invoices/, /^ROLLBACK$/];
    await emission();
    expect(fake.releases).toEqual([true]);
  });

  it("claim with no affected row (changed by an admin) → the row is inserted anyway and it is logged", async () => {
    fake.db.invoiceClaims.clear();
    const result = await emission();
    expect(result.persisted).toBe(true);
    expect(result.fenceMiss).toBe(true);
    expect(fake.db.invoices.has("INV-1")).toBe(true);
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("no cambió"));
  });

  it("the claim was updated → fenceMiss: false", async () => {
    await expect(emission()).resolves.toMatchObject({ persisted: true, fenceMiss: false });
  });

  // M.2a (§16.3-A) — an admin released the claim mid-flight and another attempt (same key or not) took it.
  it.each([
    ["another key", { key: "K2", us: "1700000000000009" }],
    ["same key, later attempt", { key: "K1", us: "1700000000000009" }],
  ])("fence miss (%s) → the other attempt's claim is untouched, the row is still written, fenceMiss: true", async (_l, other) => {
    fake.attempts.set("C1", other);
    const result = await emission();
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "pending", invoice_id: null });
    expect(fake.db.invoices.has("INV-1")).toBe(true);
    expect(result).toMatchObject({ persisted: true, fenceMiss: true });
  });

  it("fence miss inside the transaction, then the INSERT fails → the fallback's own miss decides: fenceMiss: true", async () => {
    fake.attempts.set("C1", { key: "K2", us: "1" });
    fake.failClient = [/INSERT INTO invoices/];
    await expect(emission()).resolves.toMatchObject({ persisted: false, fenceMiss: true });
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "pending", invoice_id: null });
  });

  it("claim pinned inside the rolled-back transaction, fallback fails (database down) → fenceMiss: false (not proven)", async () => {
    fake.failClient = [/INSERT INTO invoices/];
    const original = fake.run;
    let pinned = false;
    fake.run = (where, sql, params) => {
      if (where === "pool") throw new Error("ECONNREFUSED");
      if (sql.includes("UPDATE invoice_claims")) pinned = true;
      return original(where, sql, params);
    };
    try {
      await expect(emission()).resolves.toMatchObject({ persisted: false, fenceMiss: false });
    } finally {
      fake.run = original;
    }
    expect(pinned).toBe(true);
    expect(fake.db.invoiceClaims.get("C1")!.status).toBe("pending");
  });

  it("fence miss inside the rolled-back transaction, fallback fails (database down) → fenceMiss: true (the miss is permanent)", async () => {
    fake.attempts.set("C1", { key: "K2", us: "1" });
    fake.failClient = [/INSERT INTO invoices/];
    const original = fake.run;
    fake.run = (where, sql, params) => {
      if (where === "pool") throw new Error("ECONNREFUSED");
      return original(where, sql, params);
    };
    try {
      await expect(emission()).resolves.toMatchObject({ persisted: false, fenceMiss: true });
    } finally {
      fake.run = original;
    }
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "pending", invoice_id: null });
  });

  it("database down entirely → fenceMiss: false (the write never completed)", async () => {
    fake.poolDown = true;
    await expect(emission()).resolves.toMatchObject({ persisted: false, fenceMiss: false });
  });

  it("existing row with the same invoice_id → DO NOTHING: cufe/status never rewritten, the stored row is returned", async () => {
    fake.db.invoices.set("INV-1", originalRow({ cufe: "CUFE-ORIG", status: "Annulled" }));
    const result = await emission();
    expect(result.persisted).toBe(true);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ cufe: "CUFE-ORIG", status: "Annulled" });
    expect(result.entry).toMatchObject({ cufe: "CUFE-ORIG", status: "Annulled" });
  });

  it("persisted: false still returns a sanitized entry (invalid snapshot dropped)", async () => {
    fake.poolDown = true;
    const result = await emission({ snapshot: { formSnapshot: { name: "" }, patientName: "Firulais" } as never });
    expect(result.persisted).toBe(false);
    expect(result.entry.formSnapshot).toBeUndefined();
    expect(result.entry.patientName).toBe("Firulais");
  });

  it("no snapshot (old client) → row with NULL snapshot and patient", async () => {
    await emission({ snapshot: undefined });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ form_snapshot: null, patient_name: null });
  });

  it("invalid optional display field → dropped, row still written (D4)", async () => {
    await emission({ snapshot: { formSnapshot: { name: "" }, patientName: "Firulais" } as never });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ form_snapshot: null, patient_name: "Firulais" });
  });
});

describe("recordAnnulment", () => {
  const annul = (status = "Accepted") =>
    recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "CUDE-1", status }, emittedAt: AT });

  beforeEach(() => fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" }));

  it("Accepted → claim annulled + NC row (fields from the original) + original Annulled, in one transaction", async () => {
    fake.db.invoices.set("INV-1", originalRow());
    const result = await annul();
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE invoice_claims SET",
      "client: SELECT invoice_id, invoice_number,",
      "client: INSERT INTO invoices",
      "client: UPDATE invoices SET",
      "client: COMMIT",
    ]);
    expect(fake.lockedForUpdate).toEqual(["INV-1"]);
    expect(result.persisted).toBe(true);
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "annulled", invoice_id: "NC-1" });
    expect(fake.db.invoices.get("NC-1")).toMatchObject({
      cufe: "CUDE-1",
      status: "Accepted",
      payment_method: "Efectivo",
      patient_name: "Firulais",
      observations: "Nota crédito que anula INV-1",
    });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Annulled", observations: "Anulada vía nota crédito NC-1" });
    expect(result.annulledOriginal).toMatchObject({ invoiceId: "INV-1", status: "Annulled" });
  });

  it("Rejected → NC row written, original untouched; claim stays annulling on INV-1 with the reason (task 4.9), same transaction", async () => {
    fake.db.invoices.set("INV-1", originalRow());
    const result = await annul("Rejected");
    expect(result.persisted).toBe(true);
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ status: "Rejected" });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
    expect(result.annulledOriginal).toBeNull();
    expect(fake.log).not.toContain("client: UPDATE invoices SET");
    expect(fake.log.slice(0, 2)).toEqual(["client: BEGIN", "client: UPDATE invoice_claims SET"]);
    const claim = fake.db.invoiceClaims.get("C1")!;
    expect(claim).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    expect(claim.last_error).toContain("La DIAN rechazó la nota crédito NC-1");
  });

  it.each(["Draft", undefined])("status %s → claim stays annulling (not re-billable); original untouched (11.9a)", async (status) => {
    fake.db.invoices.set("INV-1", originalRow());
    const result = await recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "", status }, emittedAt: AT });
    expect(result.persisted).toBe(true);
    const claim = fake.db.invoiceClaims.get("C1")!;
    expect(claim).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    expect(claim.last_error).toContain("no confirmó que la DIAN aceptara la nota crédito NC-1");
    // 11.9a — only an `Accepted` NC annuls the original; 11.9 does it when the DIAN accepts.
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ status: "Draft" });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
    expect(result.annulledOriginal).toBeNull();
    expect(fake.log).not.toContain("client: UPDATE invoices SET");
  });

  it("Rejected + INSERT fails → ROLLBACK; the fallback also keeps the claim annulling with the reason (never annulled)", async () => {
    fake.db.invoices.set("INV-1", originalRow());
    fake.failClient = [/INSERT INTO invoices/];
    const result = await annul("Rejected");
    expect(result.persisted).toBe(false);
    expect(fake.log.slice(-2)).toEqual(["client: ROLLBACK", "pool: UPDATE invoice_claims SET"]);
    const claim = fake.db.invoiceClaims.get("C1")!;
    expect(claim).toMatchObject({ status: "annulling", invoice_id: "INV-1" });
    expect(claim.last_error).toContain("NC-1");
  });

  it("original without a row → NC row with empty display fields, no error", async () => {
    const result = await annul();
    expect(result.persisted).toBe(true);
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ payment_method: "", patient_name: null, form_snapshot: null });
    expect(result.annulledOriginal).toBeNull();
  });

  it("original already Annulled → not rewritten (status <> 'Annulled' guard), annulledOriginal null", async () => {
    fake.db.invoices.set("INV-1", originalRow({ status: "Annulled", observations: "previa" }));
    const result = await annul();
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ observations: "previa" });
    expect(result.annulledOriginal).toBeNull();
  });

  it("failure after the NC INSERT → ROLLBACK undoes the NC row; fallback marks the claim annulled", async () => {
    fake.db.invoices.set("INV-1", originalRow());
    fake.failClient = [/UPDATE invoices/];
    const result = await annul();
    expect(result.persisted).toBe(false);
    expect(fake.db.invoices.has("NC-1")).toBe(false);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
    expect(fake.log.slice(-2)).toEqual(["client: ROLLBACK", "pool: UPDATE invoice_claims SET"]);
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "annulled", invoice_id: "NC-1" });
    expect(result.entry).toMatchObject({ invoiceId: "NC-1", paymentMethod: "Efectivo" });
    expect(result.annulledOriginal).toBeNull();
  });

  it("original with an invalid optional field → annulledOriginal comes back sanitized (D4)", async () => {
    fake.db.invoices.set("INV-1", originalRow({ form_snapshot: { name: "" } }));
    const result = await annul();
    expect(result.annulledOriginal).toMatchObject({ invoiceId: "INV-1", status: "Annulled" });
    expect(result.annulledOriginal!.formSnapshot).toBeUndefined();
  });

  it("database down → persisted: false, claim stays annulling, no exception", async () => {
    fake.poolDown = true;
    await expect(annul()).resolves.toMatchObject({ persisted: false, entry: { invoiceId: "NC-1" } });
    expect(fake.db.invoiceClaims.get("C1")!.status).toBe("annulling");
  });
});

// M.2b (§16.3-A) — the annulment's close is fenced on its attempt; a miss still writes the credit note's row.
describe("recordAnnulment — attempt fence (M.2b)", () => {
  const annul = (status = "Accepted") =>
    recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "CUDE-1", status }, emittedAt: AT });

  beforeEach(() => fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" }));

  it.each(["Accepted", "Rejected"])("%s on its own attempt → fenceMiss: false", async (status) => {
    await expect(annul(status)).resolves.toMatchObject({ persisted: true, fenceMiss: false });
  });

  it.each(["Accepted", "Rejected"])("%s after an admin released it and another annulment took it → untouched, row written, fenceMiss: true", async (status) => {
    fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-2" });
    fake.attempts.set("C1", { key: "K1", us: "1700000000000009" });
    const result = await annul(status);
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "annulling", invoice_id: "INV-2" });
    expect(fake.db.invoices.has("NC-1")).toBe(true);
    expect(result).toMatchObject({ persisted: true, fenceMiss: true });
  });

  it("closed inside a transaction whose COMMIT failed after applying → the fallback's re-close matches: fenceMiss: false", async () => {
    fake.failClient = [/^COMMIT$/];
    // The COMMIT "applied": the ROLLBACK that follows must not undo the claim close.
    const original = fake.run;
    fake.run = (where, sql, params) => {
      if (sql.trim() === "ROLLBACK") return { rowCount: 0, rows: [] };
      return original(where, sql, params);
    };
    try {
      await expect(annul()).resolves.toMatchObject({ persisted: false, fenceMiss: false });
      expect(fake.db.invoiceClaims.get("C1")).toMatchObject({ status: "annulled", invoice_id: "NC-1" });
    } finally {
      fake.run = original;
    }
  });
});

// M.2b (§16.3-A) — the partial credit note's close is fenced on its attempt.
describe("recordPartialCreditNote — attempt fence (M.2b)", () => {
  const partial = (status = "Accepted") =>
    recordPartialCreditNote({
      actorUserId: null,
      attempt: CN_ATTEMPT,
      consultationId: "C1",
      siigoInvoiceId: "INV-1",
      response: { id: "NC-P1", cufe: "CUDE-P", status },
      emittedAt: AT,
    });

  beforeEach(() => fake.db.cnClaims.set("77", { status: "pending", siigo_credit_note_id: null }));

  it.each(["Accepted", "Rejected", "Draft"])("%s on its own attempt → fenceMiss: false", async (status) => {
    await expect(partial(status)).resolves.toMatchObject({ persisted: true, fenceMiss: false });
  });

  it.each([
    ["another key", { key: "KX", us: "1700000000000099" }],
    ["same key, later attempt", { key: "KP", us: "1700000000000099" }],
  ])("fence miss (%s) → the other attempt's claim is untouched, the row is still written, fenceMiss: true", async (_l, other) => {
    fake.cnAttempts.set("77", other);
    const result = await partial();
    expect(fake.db.cnClaims.get("77")).toEqual({ status: "pending", siigo_credit_note_id: null });
    expect(fake.db.invoices.has("NC-P1")).toBe(true);
    expect(result).toMatchObject({ persisted: true, fenceMiss: true });
  });

  it("closed inside a transaction whose COMMIT failed after applying → the fallback's re-close matches: fenceMiss: false", async () => {
    fake.failClient = [/^COMMIT$/];
    const original = fake.run;
    fake.run = (where, sql, params) => {
      if (sql.trim() === "ROLLBACK") return { rowCount: 0, rows: [] };
      return original(where, sql, params);
    };
    try {
      await expect(partial("Rejected")).resolves.toMatchObject({ persisted: false, fenceMiss: false });
      expect(fake.db.cnClaims.get("77")).toMatchObject({ status: "rejected", siigo_credit_note_id: "NC-P1" });
    } finally {
      fake.run = original;
    }
  });
});

describe("recordPartialCreditNote", () => {
  const partial = (status = "Accepted") =>
    recordPartialCreditNote({ actorUserId: null,
      attempt: CN_ATTEMPT,
      consultationId: "C1",
      siigoInvoiceId: "INV-1",
      response: { id: "NC-P1", cufe: "CUDE-P", status },
      emittedAt: AT,
    });

  beforeEach(() => fake.db.cnClaims.set("77", { status: "pending", siigo_credit_note_id: null }));

  it("claim resolved + NC row with paymentMethod copied from the original row in the DB", async () => {
    fake.db.invoices.set("INV-1", originalRow({ payment_method: "Tarjeta" }));
    const result = await partial();
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE credit_note_claims SET",
      "client: SELECT invoice_id, invoice_number,",
      "client: INSERT INTO invoices",
      "client: COMMIT",
    ]);
    expect(result.persisted).toBe(true);
    expect(fake.db.cnClaims.get("77")).toEqual({ status: "resolved", siigo_credit_note_id: "NC-P1" });
    expect(fake.db.invoices.get("NC-P1")).toMatchObject({
      payment_method: "Tarjeta",
      consultation_id: "C1",
      observations: "Nota crédito parcial (NC Provet #77) sobre INV-1",
    });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
  });

  it("original without a row → NC row with empty paymentMethod, no error", async () => {
    const result = await partial();
    expect(result.persisted).toBe(true);
    expect(fake.db.invoices.get("NC-P1")).toMatchObject({ payment_method: "", patient_name: null });
  });

  it("task 4.10 — Rejected: claim `rejected` with the reason + the NC row (status Rejected), in the same transaction", async () => {
    fake.db.invoices.set("INV-1", originalRow({ payment_method: "Tarjeta" }));
    const result = await partial("Rejected");
    expect(result.persisted).toBe(true);
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE credit_note_claims SET",
      "client: SELECT invoice_id, invoice_number,",
      "client: INSERT INTO invoices",
      "client: COMMIT",
    ]);
    const claim = fake.db.cnClaims.get("77")!;
    expect(claim).toMatchObject({ status: "rejected", siigo_credit_note_id: "NC-P1" });
    expect(claim.last_error).toContain("La DIAN rechazó la nota crédito NC-P1 sobre la factura INV-1");
    expect(fake.db.invoices.get("NC-P1")).toMatchObject({ status: "Rejected", payment_method: "Tarjeta" });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
  });

  it("task 4.10 — Draft (no DIAN answer): claim `unknown`, never `resolved`", async () => {
    await partial("Draft");
    expect(fake.db.cnClaims.get("77")).toMatchObject({ status: "unknown", siigo_credit_note_id: "NC-P1" });
  });

  it("task 4.10 — Rejected + INSERT fails → the fallback also closes it as `rejected`, never `resolved`", async () => {
    fake.failClient = [/INSERT INTO invoices/];
    const result = await partial("Rejected");
    expect(result.persisted).toBe(false);
    expect(fake.log.slice(-2)).toEqual(["client: ROLLBACK", "pool: UPDATE credit_note_claims SET"]);
    expect(fake.db.cnClaims.get("77")!.status).toBe("rejected");
  });

  it("INSERT fails → ROLLBACK + the claim transition alone; persisted: false", async () => {
    fake.failClient = [/INSERT INTO invoices/];
    const result = await partial();
    expect(result.persisted).toBe(false);
    expect(fake.log.slice(-2)).toEqual(["client: ROLLBACK", "pool: UPDATE credit_note_claims SET"]);
    expect(fake.db.cnClaims.get("77")!.status).toBe("resolved");
    expect(fake.db.invoices.has("NC-P1")).toBe(false);
  });

  it("database down → persisted: false, claim stays pending, no exception", async () => {
    fake.poolDown = true;
    await expect(partial()).resolves.toMatchObject({ persisted: false });
    expect(fake.db.cnClaims.get("77")!.status).toBe("pending");
  });
});

describe("insertHistoryRow", () => {
  const entry = { invoiceId: "INV-1", cufe: "CUFE-NEW", status: "Accepted", consultationId: "C1", paymentMethod: "Efectivo", emittedAt: AT } as const;
  const client = { query: async (sql: string, params?: unknown[]) => fake.run("client", sql, params) } as never;

  it("conflict → returns the stored row (sanitized), not the one built", async () => {
    fake.db.invoices.set("INV-1", originalRow({ cufe: "CUFE-ORIG", form_snapshot: { name: "" } }));
    const result = await insertHistoryRow(client, entry, null);
    expect(result.inserted).toBe(false);
    expect(result.entry).toMatchObject({ cufe: "CUFE-ORIG" });
    expect(result.entry.formSnapshot).toBeUndefined();
  });

  it("conflict with an invalid stored row → the stored row is left untouched and it is logged", async () => {
    fake.db.invoices.set("INV-1", originalRow({ cufe: "CUFE-ORIG", consultation_id: "" }));
    const result = await insertHistoryRow(client, entry, null);
    expect(result.inserted).toBe(false);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ cufe: "CUFE-ORIG" });
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("no es válida"));
  });

  it("a required field invalid → throws (the transaction rolls back), nothing written", async () => {
    const client = { query: vi.fn() } as never;
    await expect(
      insertHistoryRow(client, { invoiceId: "X", cufe: "", status: "Accepted", consultationId: "", paymentMethod: "", emittedAt: AT }, null),
    ).rejects.toBeInstanceOf(InvalidHistoryEntryError);
    expect((client as { query: ReturnType<typeof vi.fn> }).query).not.toHaveBeenCalled();
  });
});

describe("task 11.6 — stamp_requested / document_kind / target_invoice_id on insert", () => {
  const client = { query: async (sql: string, params?: unknown[]) => fake.run("client", sql, params) } as never;
  const t11 = (id: string) => {
    const row = fake.db.invoices.get(id)!;
    return { stamp_requested: row.stamp_requested, document_kind: row.document_kind, target_invoice_id: row.target_invoice_id };
  };

  it("sandbox emission (stamp.send false) → stamp_requested false, invoice, no target", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    const result = await emission({ stampRequested: false });
    expect(t11("INV-1")).toEqual({ stamp_requested: false, document_kind: "invoice", target_invoice_id: null });
    expect(result.entry).toMatchObject({ stampRequested: false, documentKind: "invoice" });
  });

  it("production emission (stamp.send true) → stamp_requested true", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    await emission({ stampRequested: true });
    expect(t11("INV-1")).toEqual({ stamp_requested: true, document_kind: "invoice", target_invoice_id: null });
  });

  it("persisted: false still answers the requested stamp and kind", async () => {
    fake.poolDown = true;
    const result = await emission({ stampRequested: true });
    expect(result.entry).toMatchObject({ stampRequested: true, documentKind: "invoice" });
  });

  it("full annulment → the NC row is true + credit_note + the annulled invoice; the original keeps its own", async () => {
    fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" });
    fake.db.invoices.set("INV-1", originalRow({ stamp_requested: false, document_kind: "invoice", target_invoice_id: null }));
    const result = await recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "", status: "Draft" }, emittedAt: AT });
    expect(t11("NC-1")).toEqual({ stamp_requested: true, document_kind: "credit_note", target_invoice_id: "INV-1" });
    expect(t11("INV-1")).toEqual({ stamp_requested: false, document_kind: "invoice", target_invoice_id: null });
    expect(result.entry).toMatchObject({ stampRequested: true, documentKind: "credit_note", targetInvoiceId: "INV-1" });
  });

  it("full annulment, database down → the answered entry still carries them", async () => {
    fake.poolDown = true;
    const result = await recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", status: "Draft" }, emittedAt: AT });
    expect(result.entry).toMatchObject({ stampRequested: true, documentKind: "credit_note", targetInvoiceId: "INV-1" });
  });

  it("partial credit note → true + partial_credit_note + the credited invoice", async () => {
    fake.db.cnClaims.set("77", { status: "pending", siigo_credit_note_id: null });
    fake.db.invoices.set("INV-1", originalRow());
    const result = await recordPartialCreditNote({ actorUserId: null,
      attempt: CN_ATTEMPT,
      consultationId: "C1",
      siigoInvoiceId: "INV-1",
      response: { id: "NC-P1", status: "Draft" },
      emittedAt: AT,
    });
    expect(t11("NC-P1")).toEqual({ stamp_requested: true, document_kind: "partial_credit_note", target_invoice_id: "INV-1" });
    expect(result.entry).toMatchObject({ stampRequested: true, documentKind: "partial_credit_note", targetInvoiceId: "INV-1" });
  });

  it.each([
    ["Accepted", "Annulled", true],
    ["Draft", "Accepted", false],
    ["Rejected", "Accepted", false],
  ] as const)("writeAnnulmentRows (T6 reconciler's path) — NC %s → original %s (11.9a)", async (status, originalStatus, annulled) => {
    fake.db.invoices.set("INV-1", originalRow());
    const result = await writeAnnulmentRows(client, { consultationId: "C1", invoiceId: "INV-1" }, { id: "NC-R", status }, AT, null);
    expect(fake.db.invoices.get("NC-R")).toMatchObject({ status });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: originalStatus });
    expect(result.originalAnnulled).toBe(annulled);
  });

  it("writeAnnulmentRows (also the orphan-claim reconciler) → the credit note is always stamp_requested true", async () => {
    await writeAnnulmentRows(client, { consultationId: "C1", invoiceId: "INV-1" }, { id: "NC-R", status: "Accepted" }, AT, null);
    expect(t11("NC-R")).toEqual({ stamp_requested: true, document_kind: "credit_note", target_invoice_id: "INV-1" });
  });

  it("an entry without the T11 fields (invoice from the repair / reconciler) → all three NULL", async () => {
    await insertHistoryRow(client, { invoiceId: "INV-9", cufe: "", status: "Draft", consultationId: "C9", paymentMethod: "", emittedAt: AT }, null);
    expect(t11("INV-9")).toEqual({ stamp_requested: null, document_kind: null, target_invoice_id: null });
  });

  it("an invalid document kind is dropped (D4), the row is still written", async () => {
    await insertHistoryRow(client, {
      invoiceId: "INV-8", cufe: "", status: "Draft", consultationId: "C8", paymentMethod: "", emittedAt: AT,
      documentKind: "receipt" as never,
    }, null);
    expect(t11("INV-8")).toMatchObject({ document_kind: null });
  });

  it("a repeated INSERT never rewrites them (DO NOTHING)", async () => {
    fake.db.invoices.set("INV-1", originalRow({ stamp_requested: false, document_kind: "invoice", target_invoice_id: null }));
    const result = await insertHistoryRow(client, {
      invoiceId: "INV-1", cufe: "", status: "Draft", consultationId: "C1", paymentMethod: "", emittedAt: AT,
      stampRequested: true, documentKind: "credit_note", targetInvoiceId: "X",
    }, null);
    expect(result.inserted).toBe(false);
    expect(t11("INV-1")).toEqual({ stamp_requested: false, document_kind: "invoice", target_invoice_id: null });
    expect(result.entry).toMatchObject({ stampRequested: false, documentKind: "invoice" });
    expect(result.entry.targetInvoiceId).toBeUndefined();
  });

  it("the dian_* columns are never written on insert", async () => {
    await insertHistoryRow(client, {
      invoiceId: "INV-7", cufe: "", status: "Draft", consultationId: "C7", paymentMethod: "", emittedAt: AT,
      dianStatusRaw: "Rejected", dianErrors: "x", dianCheckedAt: AT,
    }, null);
    const row = fake.db.invoices.get("INV-7")!;
    expect(Object.keys(row).filter((k) => k.startsWith("dian_"))).toEqual([]);
  });

  it("rowToEntry: a blank target_invoice_id → absent", () => {
    expect(rowToEntry({ ...originalRow(), target_invoice_id: "  " } as never).targetInvoiceId).toBeUndefined();
  });

  it("rowToEntry: NULL T11 columns → absent fields; set ones → mapped", () => {
    const legacy = rowToEntry({
      ...originalRow(),
      stamp_requested: null, document_kind: null, target_invoice_id: null,
      dian_status_raw: null, dian_checked_at: null, dian_errors: null, dian_status_changed_at: null,
    } as never);
    for (const k of ["stampRequested", "documentKind", "targetInvoiceId", "dianStatusRaw", "dianCheckedAt", "dianErrors", "dianStatusChangedAt"]) {
      expect(legacy).not.toHaveProperty(k, expect.anything());
    }
    const checked = new Date("2026-10-05T00:00:00.000Z");
    expect(
      rowToEntry({
        ...originalRow(),
        stamp_requested: true, document_kind: "credit_note", target_invoice_id: "INV-0",
        dian_status_raw: "Rejected", dian_checked_at: checked, dian_errors: "Regla FAK24", dian_status_changed_at: checked,
      } as never),
    ).toMatchObject({
      stampRequested: true, documentKind: "credit_note", targetInvoiceId: "INV-0",
      dianStatusRaw: "Rejected", dianCheckedAt: checked, dianErrors: "Regla FAK24", dianStatusChangedAt: checked,
    });
  });
});

describe("task 8.9 — emitted_by / annulled_by", () => {
  const STAFF_A = "11111111-1111-4111-8111-111111111111";
  const STAFF_B = "22222222-2222-4222-8222-222222222222";
  const client = { query: async (sql: string, params?: unknown[]) => fake.run("client", sql, params) } as never;

  it("emission: emitted_by bound to the actor, in the INSERT inside the claim's transaction", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    const result = await emission({ actorUserId: STAFF_A });
    expect(result.persisted).toBe(true);
    expect(fake.log).toEqual(["client: BEGIN", "client: UPDATE invoice_claims SET", "client: INSERT INTO invoices", "client: COMMIT"]);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ emitted_by: STAFF_A });
  });

  it("emission by a shared login → emitted_by NULL", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    await emission({ actorUserId: null });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ emitted_by: null });
  });

  it("emission whose INSERT fails → ROLLBACK: no row, so no emitted_by anywhere (the claim falls back alone)", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    fake.failClient = [/INSERT INTO invoices/];
    const result = await emission({ actorUserId: STAFF_A });
    expect(result.persisted).toBe(false);
    expect(fake.db.invoices.size).toBe(0);
    expect(fake.db.invoiceClaims.get("C1")).toEqual({ status: "emitted", invoice_id: "INV-1" });
  });

  it("a repeated INSERT (DO NOTHING) never rewrites the stored emitted_by", async () => {
    fake.db.invoices.set("INV-1", originalRow({ emitted_by: STAFF_A }));
    const result = await insertHistoryRow(client, { invoiceId: "INV-1", cufe: "", status: "Draft", consultationId: "C1", paymentMethod: "", emittedAt: AT }, STAFF_B);
    expect(result.inserted).toBe(false);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ emitted_by: STAFF_A });
  });

  it("full annulment, Accepted: the credit note's emitted_by and the original's annulled_by, in the same transaction", async () => {
    fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" });
    fake.db.invoices.set("INV-1", originalRow({ emitted_by: STAFF_A }));
    await recordAnnulment({ actorUserId: STAFF_B, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "CUDE-1", status: "Accepted" }, emittedAt: AT });
    expect(fake.log).toEqual([
      "client: BEGIN",
      "client: UPDATE invoice_claims SET",
      "client: SELECT invoice_id, invoice_number,",
      "client: INSERT INTO invoices",
      "client: UPDATE invoices SET",
      "client: COMMIT",
    ]);
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ emitted_by: STAFF_B });
    // The original keeps who emitted it; annulled_by is who annulled it.
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Annulled", emitted_by: STAFF_A, annulled_by: STAFF_B });
  });

  it.each(["Draft", "Rejected"])("full annulment, %s: the credit note carries emitted_by, the original gets no annulled_by", async (status) => {
    fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" });
    fake.db.invoices.set("INV-1", originalRow());
    await recordAnnulment({ actorUserId: STAFF_B, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "", status }, emittedAt: AT });
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ emitted_by: STAFF_B });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Accepted" });
    expect(fake.db.invoices.get("INV-1")).not.toHaveProperty("annulled_by");
  });

  it("markOriginalAnnulled: annulled_by in the same guarded UPDATE; an already Annulled row keeps its own", async () => {
    const calls: [string, unknown[]][] = [];
    const spy = { query: async (sql: string, params: unknown[] = []) => (calls.push([sql, params]), fake.run("client", sql, params)) } as never;
    fake.db.invoices.set("INV-1", originalRow());
    expect(await markOriginalAnnulled(spy, "INV-1", "obs", STAFF_A)).toBe(true);
    expect(calls[0][0]).toMatch(/SET status = 'Annulled', observations = \$2, annulled_by = \$3\s+WHERE invoice_id = \$1 AND status <> 'Annulled'/);
    expect(calls[0][1]).toEqual(["INV-1", "obs", STAFF_A]);
    expect(await markOriginalAnnulled(spy, "INV-1", "obs", STAFF_B)).toBe(false);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ annulled_by: STAFF_A });
  });

  it("partial credit note: emitted_by is the actor, inside the claim's transaction; the original is untouched", async () => {
    fake.db.cnClaims.set("77", { status: "pending", siigo_credit_note_id: null });
    fake.db.invoices.set("INV-1", originalRow({ emitted_by: STAFF_A }));
    const result = await recordPartialCreditNote({
      actorUserId: STAFF_B,
      attempt: CN_ATTEMPT,
      consultationId: "C1",
      siigoInvoiceId: "INV-1",
      response: { id: "NC-P1", cufe: "CUDE-P", status: "Accepted" },
      emittedAt: AT,
    });
    expect(result.persisted).toBe(true);
    expect(fake.log[0]).toBe("client: BEGIN");
    expect(fake.log.at(-1)).toBe("client: COMMIT");
    expect(fake.db.invoices.get("NC-P1")).toMatchObject({ emitted_by: STAFF_B });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ emitted_by: STAFF_A, status: "Accepted" });
  });

  it("writeAnnulmentRows (reconciler) with null → NULL on both columns", async () => {
    fake.db.invoices.set("INV-1", originalRow());
    await writeAnnulmentRows(client, { consultationId: "C1", invoiceId: "INV-1" }, { id: "NC-R", status: "Accepted" }, AT, null);
    expect(fake.db.invoices.get("NC-R")).toMatchObject({ emitted_by: null });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ status: "Annulled", annulled_by: null });
  });
});

describe("P4/A2 T3 — payment_mode", () => {
  it("emission: the INSERT sends the mode it was given (contado and credito)", async () => {
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    const result = await emission();
    expect(result.persisted).toBe(true);
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "contado" });
    expect(result.entry.paymentMode).toBe("contado");

    fake.db.invoices.clear();
    fake.db.invoiceClaims.set("C1", { status: "pending", invoice_id: null });
    await emission({ paymentMode: "credito" });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "credito" });
  });

  it("full annulment: the credit note's row is NULL; the original keeps its mode", async () => {
    fake.db.invoiceClaims.set("C1", { status: "annulling", invoice_id: "INV-1" });
    fake.db.invoices.set("INV-1", originalRow({ payment_mode: "contado" }));
    await recordAnnulment({ actorUserId: null, attempt: ANN_ATTEMPT, invoiceId: "INV-1", response: { id: "NC-1", cufe: "CUDE-1", status: "Accepted" }, emittedAt: AT });
    expect(fake.db.invoices.get("NC-1")).toMatchObject({ payment_mode: null });
    expect(fake.db.invoices.get("INV-1")).toMatchObject({ payment_mode: "contado", status: "Annulled" });
  });

  it("partial credit note: its row is NULL even when the original is contado", async () => {
    fake.db.cnClaims.set("77", { status: "pending", siigo_credit_note_id: null });
    fake.db.invoices.set("INV-1", originalRow({ payment_mode: "contado" }));
    await recordPartialCreditNote({ actorUserId: null, attempt: CN_ATTEMPT, consultationId: "C1", siigoInvoiceId: "INV-1", response: { id: "NC-P1", cufe: "CUDE-P", status: "Accepted" }, emittedAt: AT });
    expect(fake.db.invoices.get("NC-P1")).toMatchObject({ payment_mode: null });
  });

  it("rowToEntry: payment_mode mapped; NULL → absent", () => {
    expect(rowToEntry({ ...originalRow(), payment_mode: "credito" } as never).paymentMode).toBe("credito");
    expect(rowToEntry({ ...originalRow(), payment_mode: null } as never)).not.toHaveProperty("paymentMode", expect.anything());
    expect(rowToEntry({ ...originalRow(), payment_mode: "Credito" } as never).paymentMode).toBeUndefined();
  });
});
