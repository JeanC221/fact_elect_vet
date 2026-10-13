import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Task 11.9 — a credit note's DIAN read against in-memory `invoices`,
 * `invoice_claims` and `credit_note_claims` with real BEGIN/COMMIT/ROLLBACK
 * (a snapshot restored on ROLLBACK). The fake reads the WHERE guards from the
 * SQL it receives, so dropping one in the source writes where Postgres would.
 * The lock order and the SQL itself ran on Postgres 16 (docs/AUDIT_REPORT.md §10.3, 11.9).
 */

interface Doc { status: string; kind: string; cufe: string; raw: string | null; observations: string | null; emitted_by?: string | null; annulled_by?: string | null }
interface InvoiceClaim { consultation_id: string; status: string; invoice_id: string | null; last_error: string | null }
interface NoteClaim { provet: string; consultation: string; invoice: string; status: string; note: string | null; amount: number; last_error: string | null }
interface State { docs: Map<string, Doc>; claims: InvoiceClaim[]; notes: NoteClaim[] }

const { db, query, release } = vi.hoisted(() => {
  const empty = (): State => ({ docs: new Map(), claims: [], notes: [] });
  const clone = (s: State): State => ({
    docs: new Map([...s.docs].map(([k, v]) => [k, { ...v }])),
    claims: s.claims.map((c) => ({ ...c })),
    notes: s.notes.map((n) => ({ ...n })),
  });
  const db = { state: empty(), saved: null as State | null, log: [] as string[], fail: null as RegExp | null, empty };
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    const t = sql.replace(/\s+/g, " ").trim();
    db.log.push(t.split(" ").slice(0, 3).join(" "));
    if (db.fail?.test(t)) throw new Error("db down");
    const s = db.state;
    const p = (i: number) => params[i - 1];
    if (t === "BEGIN") { db.saved = clone(s); return { rowCount: 0, rows: [] }; }
    if (t === "COMMIT") { db.saved = null; return { rowCount: 0, rows: [] }; }
    if (t === "ROLLBACK") { if (db.saved) db.state = db.saved; db.saved = null; return { rowCount: 0, rows: [] }; }
    if (t.startsWith("SELECT consultation_id, status, last_error FROM invoice_claims WHERE invoice_id = $1 FOR UPDATE")) {
      const rows = s.claims.filter((c) => c.invoice_id === p(1));
      return { rowCount: rows.length, rows };
    }
    if (t.startsWith("SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1 FOR UPDATE")) {
      const rows = s.claims.filter((c) => c.consultation_id === p(1));
      return { rowCount: rows.length, rows };
    }
    if (t.startsWith("UPDATE invoice_claims SET status = 'annulled'")) {
      const c = s.claims.find((x) => x.consultation_id === p(1) && /status = 'annulling'/.test(t) && x.status === "annulling");
      if (!c) return { rowCount: 0, rows: [] };
      Object.assign(c, { status: "annulled", invoice_id: p(2), last_error: null });
      return { rowCount: 1, rows: [] };
    }
    if (t.startsWith("UPDATE invoice_claims SET resolved_at = now(), last_error = $2")) {
      const c = s.claims.find((x) => x.consultation_id === p(1) && /status = 'annulling'/.test(t) && x.status === "annulling");
      if (!c) return { rowCount: 0, rows: [] };
      c.last_error = String(p(2));
      return { rowCount: 1, rows: [] };
    }
    if (t.startsWith("SELECT provet_credit_note_id, siigo_invoice_id FROM credit_note_claims WHERE siigo_credit_note_id = $1 AND status = 'unknown' FOR UPDATE")) {
      const rows = s.notes.filter((n) => n.note === p(1) && n.status === "unknown").map((n) => ({ provet_credit_note_id: n.provet, siigo_invoice_id: n.invoice }));
      return { rowCount: rows.length, rows };
    }
    if (t.startsWith("UPDATE credit_note_claims SET status = 'rejected'")) {
      const n = s.notes.find((x) => x.provet === p(1) && x.status === "unknown" && /status = 'unknown'/.test(t) && x.note === p(2));
      if (!n) return { rowCount: 0, rows: [] };
      Object.assign(n, { status: "rejected", last_error: p(3) });
      return { rowCount: 1, rows: [] };
    }
    if (t.startsWith("SELECT provet_credit_note_id, original_consultation_id, siigo_invoice_id FROM credit_note_claims WHERE siigo_credit_note_id = $1")) {
      const rows = s.notes.filter((n) => n.note === p(1)).map((n) => ({ provet_credit_note_id: n.provet, original_consultation_id: n.consultation, siigo_invoice_id: n.invoice }));
      return { rowCount: rows.length, rows };
    }
    if (t.startsWith("SELECT provet_credit_note_id, status, siigo_credit_note_id FROM credit_note_claims WHERE siigo_invoice_id = $1 FOR UPDATE")) {
      const rows = s.notes.filter((n) => n.invoice === p(1)).map((n) => ({ provet_credit_note_id: n.provet, status: n.status, siigo_credit_note_id: n.note }));
      return { rowCount: rows.length, rows };
    }
    if (t.startsWith("SELECT COALESCE(SUM(amount_cents), 0) AS credited FROM credit_note_claims")) {
      const active = t.match(/status IN \(([^)]*)\)/)![1].split(",").map((x) => x.trim().replace(/'/g, ""));
      const sum = s.notes.filter((n) => n.invoice === p(1) && active.includes(n.status) && n.provet !== p(2)).reduce((a, n) => a + n.amount, 0);
      return { rowCount: 1, rows: [{ credited: String(sum) }] };
    }
    if (t.startsWith("UPDATE credit_note_claims SET status = 'resolved'")) {
      const n = s.notes.find((x) => x.provet === p(1) && x.status === p(2) && x.note === p(3));
      if (!n) return { rowCount: 0, rows: [] };
      Object.assign(n, { status: "resolved", last_error: null });
      return { rowCount: 1, rows: [] };
    }
    if (t.startsWith("UPDATE invoices SET status = 'Annulled'")) {
      const d = s.docs.get(String(p(1)));
      if (!d || (/status <> 'Annulled'/.test(t) && d.status === "Annulled")) return { rowCount: 0, rows: [] };
      Object.assign(d, { status: "Annulled", observations: p(2) });
      if (/annulled_by = \$3/.test(t)) d.annulled_by = p(3) as string | null;
      return { rowCount: 1, rows: [] };
    }
    if (t.startsWith("UPDATE invoices SET dian_status_raw = $3")) {
      const d = s.docs.get(String(p(1)));
      if (!d || !/status = \$2/.test(t) || d.status !== p(2) || !/document_kind = \$4/.test(t) || d.kind !== p(4)) return { rowCount: 0, rows: [] };
      d.raw = p(3) as string | null;
      const to = t.match(/, status = '(\w+)'/);
      if (to) d.status = to[1];
      if (/cufe = \$5/.test(t)) d.cufe = String(p(5));
      return { rowCount: 1, rows: [] };
    }
    if (t === "SELECT emitted_by FROM invoices WHERE invoice_id = $1") {
      const d = s.docs.get(String(p(1)));
      return d ? { rowCount: 1, rows: [{ emitted_by: d.emitted_by ?? null }] } : { rowCount: 0, rows: [] };
    }
    throw new Error(`Unexpected SQL in test: ${t}`);
  });
  const release = vi.fn();
  return { db, query, release };
});

vi.mock("@/services/db", () => ({ getPool: () => ({ query, connect: async () => ({ query, release }) }) }));

import { applyCreditNoteStampRead } from "@/services/dianCreditNoteStore";
import type { DianLease } from "@/services/dianStatusStore";

const accepted = { statusRaw: "Accepted", cufe: null, cude: "CUDE-1" };
const UNCONFIRMED = "Siigo no confirmó que la DIAN aceptara la nota crédito NC1…";

function full(status: "Draft" | "Rejected" = "Draft", target: string | null = "F1"): Pick<DianLease, "invoiceId" | "kind" | "targetInvoiceId" | "status"> {
  return { invoiceId: "NC1", kind: "credit_note", targetInvoiceId: target, status };
}
function partial(status: "Draft" | "Rejected" = "Rejected"): Pick<DianLease, "invoiceId" | "kind" | "targetInvoiceId" | "status"> {
  return { invoiceId: "PNC1", kind: "partial_credit_note", targetInvoiceId: "F1", status };
}
const doc = (status: string, kind = "invoice"): Doc => ({ status, kind, cufe: "", raw: null, observations: null });
const note = (over: Partial<NoteClaim> = {}): NoteClaim => ({
  provet: "P1", consultation: "C1", invoice: "F1", status: "rejected", note: "PNC1", amount: 30_000, last_error: "La DIAN rechazó…", ...over,
});

beforeEach(() => {
  db.state = db.empty();
  db.saved = null;
  db.log = [];
  db.fail = null;
  query.mockClear();
  release.mockClear();
});

describe("full credit note (`credit_note`) accepted after the POST", () => {
  beforeEach(() => {
    db.state.docs.set("F1", doc("Accepted"));
    db.state.docs.set("NC1", doc("Draft", "credit_note"));
    db.state.claims.push({ consultation_id: "C1", status: "annulling", invoice_id: "F1", last_error: UNCONFIRMED });
  });

  it("annulling + reason → annulled, original Annulled, NC Accepted — one transaction, claim locked first", async () => {
    expect(await applyCreditNoteStampRead(full(), accepted)).toEqual({ code: "accepted", write: "accepted", anomaly: false });
    expect(db.state.claims[0]).toMatchObject({ status: "annulled", invoice_id: "NC1", last_error: null });
    expect(db.state.docs.get("F1")).toMatchObject({ status: "Annulled", observations: "Anulada vía nota crédito NC1" });
    expect(db.state.docs.get("NC1")).toMatchObject({ status: "Accepted", cufe: "CUDE-1", raw: "Accepted" });
    expect(db.log).toEqual(["BEGIN", "SELECT consultation_id, status,", "UPDATE invoices SET", "SELECT emitted_by FROM", "UPDATE invoices SET", "UPDATE invoice_claims SET", "COMMIT"]);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("task 8.9 — the original's annulled_by is the credit note's emitted_by (who asked for it), not the refresher", async () => {
    const STAFF = "22222222-2222-4222-8222-222222222222";
    db.state.docs.get("NC1")!.emitted_by = STAFF;
    db.state.docs.get("F1")!.emitted_by = "11111111-1111-4111-8111-111111111111";
    await applyCreditNoteStampRead(full(), accepted);
    expect(db.state.docs.get("F1")).toMatchObject({ status: "Annulled", annulled_by: STAFF, emitted_by: "11111111-1111-4111-8111-111111111111" });
  });

  it("task 8.9 — a credit note without emitted_by (shared login, pre-T8) → annulled_by NULL", async () => {
    await applyCreditNoteStampRead(full(), accepted);
    expect(db.state.docs.get("F1")).toMatchObject({ status: "Annulled", annulled_by: null });
  });

  it("from Rejected (corrected and resent in Siigo Nube) → same close", async () => {
    db.state.docs.get("NC1")!.status = "Rejected";
    expect(await applyCreditNoteStampRead(full("Rejected"), accepted)).toMatchObject({ code: "accepted", anomaly: false });
    expect(db.state.claims[0].status).toBe("annulled");
  });

  it.each([
    ["annulling without a reason (attempt in flight, T6's)", { status: "annulling", last_error: null }],
    ["annulling for another credit note", { status: "annulling", last_error: "La DIAN rechazó la nota crédito NC0…" }],
    ["already annulled", { status: "annulled", invoice_id: "F1" }],
    ["back to emitted", { status: "emitted" }],
  ])("claim %s → claim_unchanged (anomaly); the original is Annulled anyway (the DIAN voided it)", async (_n, over) => {
    Object.assign(db.state.claims[0], over);
    const before = { ...db.state.claims[0] };
    expect(await applyCreditNoteStampRead(full(), accepted)).toEqual({ code: "claim_unchanged", write: "accepted", anomaly: true });
    expect(db.state.claims[0]).toEqual(before);
    expect(db.state.docs.get("F1")?.status).toBe("Annulled");
    expect(db.state.docs.get("NC1")?.status).toBe("Accepted");
  });

  it("no claim (released by an admin) → original Annulled, claim_unchanged; no target → the NC row only", async () => {
    db.state.claims = [];
    expect(await applyCreditNoteStampRead(full(), accepted)).toMatchObject({ code: "claim_unchanged", anomaly: true });
    expect(db.state.docs.get("F1")?.status).toBe("Annulled");
    db.state.docs.get("F1")!.status = "Accepted";
    db.state.docs.get("NC1")!.status = "Draft";
    db.state.claims.push({ consultation_id: "C1", status: "annulling", invoice_id: "F1", last_error: UNCONFIRMED });
    expect(await applyCreditNoteStampRead(full("Draft", null), accepted)).toMatchObject({ code: "claim_unchanged", anomaly: true });
    expect(db.state.claims[0].status).toBe("annulling");
    expect(db.state.docs.get("F1")?.status).toBe("Accepted");
  });

  it("the NC row moved since the lease → row_changed, ROLLBACK: claim and original untouched", async () => {
    db.state.docs.get("NC1")!.status = "Accepted";
    expect(await applyCreditNoteStampRead(full("Draft"), accepted)).toEqual({ code: "row_changed", write: null, anomaly: false });
    expect(db.state.claims[0].status).toBe("annulling");
    expect(db.state.docs.get("F1")?.status).toBe("Accepted");
    expect(db.log.at(-1)).toBe("ROLLBACK");
  });

  it("Accepted without CUDE/CUFE → anomaly, no claim lock, nothing closed", async () => {
    expect(await applyCreditNoteStampRead(full(), { statusRaw: "Accepted", cufe: " ", cude: null })).toEqual({ code: "accepted_without_cufe", write: null, anomaly: true });
    expect(db.log).not.toContain("SELECT consultation_id, status,");
    expect(db.state.claims[0].status).toBe("annulling");
    expect(db.state.docs.get("NC1")).toMatchObject({ status: "Draft", raw: "Accepted" });
  });

  it("Rejected → the claim stays annulling, its reason now says rejected; the original untouched", async () => {
    expect(await applyCreditNoteStampRead(full(), { statusRaw: "Rejected", cufe: null, cude: null })).toEqual({ code: "rejected", write: "rejected", anomaly: false });
    expect(db.state.claims[0].status).toBe("annulling");
    expect(db.state.claims[0].last_error).toMatch(/^La DIAN rechazó la nota crédito NC1: la factura F1 sigue vigente/);
    expect(db.state.docs.get("NC1")?.status).toBe("Rejected");
    expect(db.state.docs.get("F1")?.status).toBe("Accepted");
  });

  it("still Draft → no claim lock, raw status only", async () => {
    expect(await applyCreditNoteStampRead(full(), { statusRaw: "Draft", cufe: null, cude: null })).toEqual({ code: "still_draft", write: null, anomaly: false });
    expect(db.log).not.toContain("SELECT consultation_id, status,");
    expect(db.state.claims[0].last_error).toBe(UNCONFIRMED);
  });

  it("a failure mid-transaction → ROLLBACK, throws, nothing half-written", async () => {
    db.fail = /^UPDATE invoices SET status = 'Annulled'/;
    await expect(applyCreditNoteStampRead(full(), accepted)).rejects.toThrow("db down");
    expect(db.state.claims[0].status).toBe("annulling");
    expect(db.state.docs.get("NC1")?.status).toBe("Draft");
    expect(release).toHaveBeenCalledWith(undefined);
  });
});

describe("partial credit note accepted after the POST", () => {
  beforeEach(() => {
    db.state.docs.set("F1", doc("Accepted"));
    db.state.docs.set("PNC1", doc("Rejected", "partial_credit_note"));
    db.state.claims.push({ consultation_id: "C1", status: "emitted", invoice_id: "F1", last_error: null });
  });

  it("rejected, no other active credit → resolved (fits: its acquisition proved amount ≤ total)", async () => {
    db.state.notes.push(note(), note({ provet: "P0", note: "PNC0", status: "rejected" }), note({ provet: "P9", note: "PNC9", status: "annulled" }));
    expect(await applyCreditNoteStampRead(partial(), accepted)).toEqual({ code: "accepted", write: "accepted", anomaly: false });
    expect(db.state.notes[0]).toMatchObject({ status: "resolved", last_error: null });
    expect(db.state.docs.get("PNC1")?.status).toBe("Accepted");
  });

  it("unknown (Draft row) → resolved even with other active credit: it already counted", async () => {
    db.state.docs.get("PNC1")!.status = "Draft";
    db.state.notes.push(note({ status: "unknown" }), note({ provet: "P2", note: "PNC2", status: "resolved" }));
    expect(await applyCreditNoteStampRead(partial("Draft"), accepted)).toMatchObject({ code: "accepted", anomaly: false });
    expect(db.state.notes[0].status).toBe("resolved");
  });

  it.each(["resolved", "pending", "unknown"])("rejected + other active (%s) credit → cap_unproven: nothing written", async (other) => {
    db.state.notes.push(note(), note({ provet: "P2", note: "PNC2", status: other }));
    expect(await applyCreditNoteStampRead(partial(), accepted)).toEqual({ code: "cap_unproven", write: null, anomaly: true });
    expect(db.state.notes[0].status).toBe("rejected");
    expect(db.state.docs.get("PNC1")).toMatchObject({ status: "Rejected", raw: null });
    expect(db.log.at(-1)).toBe("ROLLBACK");
  });

  it.each([
    ["in annulment", { status: "annulling" }],
    ["annulled", { status: "annulled", invoice_id: "NCX" }],
    ["re-billed on another invoice", { status: "emitted", invoice_id: "F2" }],
  ])("invoice %s → cap_exceeded: nothing written", async (_n, over) => {
    Object.assign(db.state.claims[0], over);
    db.state.notes.push(note());
    expect(await applyCreditNoteStampRead(partial(), accepted)).toEqual({ code: "cap_exceeded", write: null, anomaly: true });
    expect(db.state.notes[0].status).toBe("rejected");
    expect(db.state.docs.get("PNC1")?.status).toBe("Rejected");
  });

  it("claim no longer rejected/unknown, or missing → only the row + claim_unchanged", async () => {
    db.state.notes.push(note({ status: "resolved" }));
    expect(await applyCreditNoteStampRead(partial(), accepted)).toEqual({ code: "claim_unchanged", write: "accepted", anomaly: true });
    expect(db.state.notes[0].status).toBe("resolved");
    db.state.docs.get("PNC1")!.status = "Rejected";
    db.state.notes = [];
    expect(await applyCreditNoteStampRead(partial(), accepted)).toMatchObject({ code: "claim_unchanged", write: "accepted" });
  });

  it("locks the invoice claim before the invoice's credit-note claims, and both before the row", async () => {
    db.state.notes.push(note());
    await applyCreditNoteStampRead(partial(), accepted);
    expect(db.log).toEqual([
      "BEGIN", "SELECT provet_credit_note_id, original_consultation_id,", "SELECT status, invoice_id", "SELECT provet_credit_note_id, status,",
      "SELECT COALESCE(SUM(amount_cents), 0)", "UPDATE credit_note_claims SET", "UPDATE invoices SET", "COMMIT",
    ]);
  });

  it("the row moved since the lease → ROLLBACK: the claim's resolution is undone", async () => {
    db.state.notes.push(note());
    db.state.docs.get("PNC1")!.status = "Accepted";
    expect(await applyCreditNoteStampRead(partial(), accepted)).toMatchObject({ code: "row_changed", write: null });
    expect(db.state.notes[0].status).toBe("rejected");
  });

  it("Draft → Rejected with an `unknown` claim → `rejected` with the reason (out of the cap, 4.10's close)", async () => {
    db.state.docs.get("PNC1")!.status = "Draft";
    db.state.notes.push(note({ status: "unknown", last_error: "Siigo no confirmó…" }));
    expect(await applyCreditNoteStampRead(partial("Draft"), { statusRaw: "Rejected", cufe: null, cude: null })).toEqual({ code: "rejected", write: "rejected", anomaly: false });
    expect(db.state.notes[0].status).toBe("rejected");
    expect(db.state.notes[0].last_error).toMatch(/^La DIAN rechazó la nota crédito PNC1 sobre la factura F1/);
  });

  it("Rejected read but the row moved → ROLLBACK: the `unknown` claim stays", async () => {
    db.state.docs.get("PNC1")!.status = "Accepted";
    db.state.notes.push(note({ status: "unknown" }));
    expect(await applyCreditNoteStampRead(partial("Draft"), { statusRaw: "Rejected", cufe: null, cude: null })).toMatchObject({ code: "row_changed" });
    expect(db.state.notes[0].status).toBe("unknown");
  });

  it("still Draft / unknown status → raw only, no claim touched", async () => {
    db.state.notes.push(note({ status: "unknown" }));
    db.state.docs.get("PNC1")!.status = "Draft";
    expect(await applyCreditNoteStampRead(partial("Draft"), { statusRaw: "EnProceso", cufe: null, cude: null })).toEqual({ code: "unknown_status", write: null, anomaly: false });
    expect(db.state.notes[0].status).toBe("unknown");
    expect(db.state.docs.get("PNC1")).toMatchObject({ status: "Draft", raw: "EnProceso" });
  });
});

it("refuses an invoice lease (programming error), without a connection", async () => {
  await expect(applyCreditNoteStampRead({ invoiceId: "F1", kind: "invoice", targetInvoiceId: null, status: "Draft" }, accepted)).rejects.toThrow(RangeError);
  expect(query).not.toHaveBeenCalled();
});
