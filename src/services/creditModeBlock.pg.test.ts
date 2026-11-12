import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Pool } from "pg";
import { createEmissionSchema } from "@/test/pgRouteHarness";

/**
 * P4/A2 T4 — the credit-mode block inside the REAL claim transactions
 * (`acquireAnnulmentClaim`, `acquireCreditNoteClaim`) against a real Postgres
 * (`TEST_PG_URL=postgres://… npx vitest run creditModeBlock.pg`); skipped
 * otherwise. Tables from the harness, so `invoices.payment_mode` and its CHECK
 * come from the REAL `SQL_P4_modo_pago.sql`. Pins: a refused credit note
 * leaves the invoice claim `emitted` and writes no credit-note claim.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tp4_t4_credit_block";
const pool = url ? new Pool({ connectionString: url, max: 4, options: `-c search_path=${SCHEMA}` }) : undefined;
vi.mock("@/services/db", () => ({ getPool: () => pool }));

const { acquireAnnulmentClaim } = await import("./invoiceClaims");
const { acquireCreditNoteClaim } = await import("./creditNoteClaims");
const { CreditModeInvoiceError } = await import("./creditModeBlock");

let seq = 0;
/** A consultation as `POST /api/invoices` leaves it: claim `emitted` + its row (`payment_mode` as given; `undefined` = no row). */
async function invoiced(paymentMode: "contado" | "credito" | null | undefined) {
  const cid = `t4-${++seq}`;
  const inv = `INV-${cid}`;
  await pool!.query(
    "INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id, resolved_at) VALUES ($1, 'emitted', 'KSEED', $2, now())",
    [cid, inv],
  );
  if (paymentMode !== undefined) {
    await pool!.query(
      `INSERT INTO invoices (invoice_id, invoice_number, cufe, status, consultation_id, payment_method, emitted_at, document_kind, payment_mode)
       VALUES ($1, 'FV-2-22', $2, 'Accepted', $3, 'Efectivo', now(), 'invoice', $4)`,
      [inv, `CUFE-${inv}`, cid, paymentMode],
    );
  }
  return { cid, inv };
}

const claimStatus = async (cid: string) =>
  (await pool!.query<{ status: string }>("SELECT status FROM invoice_claims WHERE consultation_id = $1", [cid])).rows[0]?.status;
const creditNoteClaims = async (inv: string) =>
  Number((await pool!.query<{ n: string }>("SELECT count(*) AS n FROM credit_note_claims WHERE siigo_invoice_id = $1", [inv])).rows[0].n);

const partial = (cid: string, inv: string) => ({
  provetCreditNoteId: `P-${cid}`,
  consultationId: cid,
  siigoInvoiceId: inv,
  dianReason: 2,
  idempotencyKey: `k-${cid}`,
  amountCents: 1_000,
  invoiceTotalCents: 10_000,
  actorUserId: null,
});

async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
    return null;
  } catch (err) {
    return err;
  }
}

describe.skipIf(!url)("credit-mode block in the claim transactions (P4/A2 T4, Postgres)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    await createEmissionSchema(pool!, SCHEMA, []);
  });
  beforeEach(async () => {
    await pool!.query("DELETE FROM credit_note_claims; DELETE FROM invoice_claims; DELETE FROM invoices");
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it.each([
    ["credito", "credit"],
    [null, "unknown"],
    [undefined, "unknown"],
  ] as const)("annulment of a %s invoice → CreditModeInvoiceError(%s), claim stays `emitted`", async (mode, reason) => {
    const { cid, inv } = await invoiced(mode);
    const err = await rejection(acquireAnnulmentClaim(cid, inv, null));
    expect(err).toBeInstanceOf(CreditModeInvoiceError);
    expect((err as InstanceType<typeof CreditModeInvoiceError>).reason).toBe(reason);
    expect(await claimStatus(cid)).toBe("emitted");
  });

  it("annulment of a contado invoice → `annulling`, as today", async () => {
    const { cid, inv } = await invoiced("contado");
    await expect(acquireAnnulmentClaim(cid, inv, null)).resolves.toMatchObject({ consultationId: cid });
    expect(await claimStatus(cid)).toBe("annulling");
  });

  it.each([
    ["credito", "credit"],
    [null, "unknown"],
    [undefined, "unknown"],
  ] as const)("partial credit note of a %s invoice → CreditModeInvoiceError(%s), no credit-note claim", async (mode, reason) => {
    const { cid, inv } = await invoiced(mode);
    const err = await rejection(acquireCreditNoteClaim(partial(cid, inv)));
    expect(err).toBeInstanceOf(CreditModeInvoiceError);
    expect((err as InstanceType<typeof CreditModeInvoiceError>).reason).toBe(reason);
    expect(await creditNoteClaims(inv)).toBe(0);
    expect(await claimStatus(cid)).toBe("emitted");
  });

  it("partial credit note of a contado invoice → claim taken, as today", async () => {
    const { cid, inv } = await invoiced("contado");
    await expect(acquireCreditNoteClaim(partial(cid, inv))).resolves.toMatchObject({ provetCreditNoteId: `P-${cid}` });
    expect(await creditNoteClaims(inv)).toBe(1);
  });

  it("the claim-state answer wins over the mode: an `annulled` claim is not reported as a credit invoice", async () => {
    const { cid, inv } = await invoiced("credito");
    await pool!.query("UPDATE invoice_claims SET status = 'annulled' WHERE consultation_id = $1", [cid]);
    const err = await rejection(acquireAnnulmentClaim(cid, inv, null));
    expect(err).not.toBeInstanceOf(CreditModeInvoiceError);
    expect((err as Error).name).toBe("AnnulmentNotAllowedError");
  });
});
