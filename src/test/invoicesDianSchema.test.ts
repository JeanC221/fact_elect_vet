import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildAnnulmentHistory, type DocumentKind, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/**
 * `docs/sql/SQL_T11_estado_dian.sql` is run by hand in Supabase and is invisible to
 * tsc, vitest and `next build` (the same blind spot as §8.1-B of
 * docs/AUDIT_REPORT.md). This asserts SHAPE only; the proof that the script
 * applies is Jean's V1–V4 (task 11.2).
 */
const sql = readFileSync(
  path.resolve(process.cwd(), "docs/sql/SQL_T11_estado_dian.sql"),
  "utf8",
).replace(/\r\n/g, "\n");
const noComments = sql
  .split("\n")
  .map((l) => l.replace(/--.*$/, ""))
  .join("\n");

/**
 * Every value of `DocumentKind` (§10.2-A). `Record<…>` makes tsc (gate 1) fail
 * when a kind is added to the type and not here, or listed here and not in the
 * type (pattern of invoiceClaimsSchema.test.ts); the assertions below then tie
 * this list to the SQL CHECK.
 */
const KINDS: Record<DocumentKind, true> = {
  invoice: true,
  credit_note: true,
  partial_credit_note: true,
};
const DOCUMENT_KINDS = Object.keys(KINDS).sort();

/**
 * The two markers the total-NC backfills match, taken from the mapper that writes
 * them: if `buildAnnulmentHistory` changes its text, the SQL stops matching
 * anything and this test must fail before 11.2 runs it.
 */
const ORIGINAL: InvoiceHistoryEntry = {
  invoiceId: "INVX",
  cufe: "",
  status: "Accepted",
  consultationId: "C",
  paymentMethod: "",
  emittedAt: new Date(0),
};
const marks = buildAnnulmentHistory(
  { consultationId: "C", invoiceId: "INVX" },
  ORIGINAL,
  { id: "NCX", status: "Accepted" },
  new Date(0),
);
const NC_PREFIX = marks.creditNoteEntry.observations!.replace(/INVX$/, "");
const ANNULLED_PREFIX = marks.annulledOriginal!.observations!.replace(/NCX$/, "");

function quotedList(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).sort();
}

const [, afterBegin = ""] = noComments.split(/^BEGIN;\s*$/m);
/** The statements inside the transaction; the read-only V-queries come after COMMIT. */
const [tx = "", verification = ""] = afterBegin.split(/^COMMIT;\s*$/m);
/** Each statement of the transaction, without surrounding whitespace. */
const statements = tx
  .split(";")
  .map((s) => s.trim())
  .filter(Boolean);
const backfills = statements.filter((s) => /^UPDATE\b/.test(s));

const COLUMNS: Array<[string, RegExp]> = [
  ["stamp_requested", /boolean$/],
  ["document_kind", /text$/],
  ["target_invoice_id", /text$/],
  ["dian_status_raw", /text$/],
  ["dian_checked_at", /timestamptz$/],
  ["dian_check_count", /smallint NOT NULL DEFAULT 0$/],
  ["dian_status_changed_at", /timestamptz$/],
  ["dian_errors", /text$/],
];

describe("T11 SQL — DIAN status columns on invoices", () => {
  it("runs in exactly one transaction with the V-queries after it", () => {
    expect(noComments.match(/^BEGIN;\s*$/gm)).toHaveLength(1);
    expect(noComments.match(/^COMMIT;\s*$/gm)).toHaveLength(1);
    for (const v of ["information_schema.columns", "pg_get_constraintdef", "pg_indexes", "GROUP BY"]) {
      expect(verification).toContain(v);
    }
    // The V-queries only read.
    expect(verification).not.toMatch(/\b(ALTER|UPDATE|INSERT|DELETE|CREATE|DROP)\b/i);
  });

  it("bounds the wait for the table lock before any DDL", () => {
    const timeout = tx.indexOf("SET LOCAL lock_timeout = '5s';");
    expect(timeout).toBeGreaterThan(-1);
    expect(timeout).toBeLessThan(tx.indexOf("ALTER TABLE"));
    expect(timeout).toBeLessThan(tx.indexOf("CREATE INDEX"));
  });

  it("adds the eight columns of §10.2-A idempotently, with no invented default", () => {
    const added = [...tx.matchAll(/ADD COLUMN IF NOT EXISTS (\w+)\s+([^,;]+?)\s*[,;]/g)].map(
      (m) => [m[1], m[2].trim()] as const,
    );
    expect(added.map(([name]) => name)).toEqual(COLUMNS.map(([name]) => name));
    for (const [name, type] of COLUMNS) {
      expect(added.find(([n]) => n === name)![1]).toMatch(type);
    }
    // A DEFAULT on stamp_requested / document_kind would fabricate evidence for old rows.
    expect(tx).not.toMatch(/stamp_requested\s+boolean[^,;]*DEFAULT/);
    expect(tx).not.toMatch(/document_kind\s+text[^,;]*DEFAULT/);
  });

  it("allows exactly the three document kinds, via a replaceable named CHECK", () => {
    expect(tx).toMatch(/DROP CONSTRAINT IF EXISTS invoices_document_kind_check,/);
    const check = tx.match(
      /ADD CONSTRAINT invoices_document_kind_check\s+CHECK \(document_kind IN \(([^)]*)\)\)/,
    );
    expect(check).not.toBeNull();
    expect(quotedList(check![1])).toEqual(DOCUMENT_KINDS);
  });

  it("caps the raw status at 50, the error text at 2,000 and keeps the counter non-negative", () => {
    expect(tx).toMatch(/DROP CONSTRAINT IF EXISTS invoices_dian_status_raw_check,/);
    expect(tx).toMatch(/CHECK \(char_length\(dian_status_raw\) <= 50\)/);
    expect(tx).toMatch(/DROP CONSTRAINT IF EXISTS invoices_dian_errors_check,/);
    expect(tx).toMatch(/CHECK \(char_length\(dian_errors\) <= 2000\)/);
    expect(tx).toMatch(/DROP CONSTRAINT IF EXISTS invoices_dian_check_count_check,/);
    expect(tx).toMatch(/CHECK \(dian_check_count >= 0\)/);
  });

  it("never touches the status CHECK: 'Rejected' is already valid", () => {
    expect(tx).not.toMatch(/invoices_status_check/);
    expect(tx).not.toMatch(/SET\s+status\s*=/);
  });

  it("backfills each document kind only where it is still NULL", () => {
    // Without the guard a second run, or any run after 11.6, would overwrite what
    // the app recorded at insert time.
    expect(backfills).toHaveLength(4);
    for (const update of backfills) {
      expect(update).toMatch(/^UPDATE public\.invoices\b/);
      expect(update).toMatch(/\bdocument_kind IS NULL\s*$/);
    }
    const kinds = backfills.map((u) => u.match(/SET document_kind = '(\w+)'/)?.[1]);
    expect(kinds).toEqual(["partial_credit_note", "invoice", "credit_note", "invoice"]);
    expect([...new Set(kinds)].sort()).toEqual(DOCUMENT_KINDS);
  });

  it("classifies from the claims first and from observations text last", () => {
    // observations of an invoice is free text (form / Siigo stamp): the claims must
    // classify a row before a text prefix can.
    const [partial, invoice, total, annulled] = backfills;
    expect(partial).toMatch(/FROM public\.credit_note_claims n\b/);
    expect(partial).toMatch(/n\.siigo_credit_note_id = i\.invoice_id/);
    expect(partial).toMatch(/target_invoice_id = n\.siigo_invoice_id/);
    expect(partial).not.toMatch(/observations/);

    // An 'annulled' claim's invoice_id is the credit note's id; 'annulling' keeps
    // the original invoice's.
    expect(invoice).toMatch(/FROM public\.invoice_claims c\b/);
    expect(quotedList(invoice.match(/c\.status IN \(([^)]*)\)/)![1])).toEqual(["annulling", "emitted"]);
    expect(invoice).toMatch(/c\.invoice_id = i\.invoice_id/);
    expect(invoice).not.toMatch(/target_invoice_id|observations/);

    expect(total).toContain(`'${NC_PREFIX}'`);
    expect(total).toMatch(/left\(observations, char_length\('[^']+'\)\) = '[^']+'/);
    expect(total).not.toMatch(/\bI?LIKE\b/i);
    expect(total).toMatch(/target_invoice_id = substr\(observations, char_length\('[^']+'\) \+ 1\)/);

    // An already-annulled original: both directions of the link must agree.
    expect(annulled).toMatch(/FROM public\.invoices nc\b/);
    expect(annulled).toMatch(/nc\.document_kind = 'credit_note'/);
    expect(annulled).toMatch(/nc\.target_invoice_id = i\.invoice_id/);
    expect(annulled).toContain(`i.observations = '${ANNULLED_PREFIX}' || nc.invoice_id`);
  });

  it("never backfills stamp_requested or any dian_* column", () => {
    for (const update of backfills) {
      expect(update).not.toMatch(/stamp_requested|dian_/);
    }
  });

  it("indexes only refresh candidates, idempotently", () => {
    const idx = tx.match(
      /CREATE INDEX IF NOT EXISTS invoices_dian_refresh_idx\s+ON public\.invoices \(dian_checked_at NULLS FIRST\)\s+WHERE stamp_requested AND status IN \(([^)]*)\);/,
    );
    expect(idx).not.toBeNull();
    expect(quotedList(idx![1])).toEqual(["Draft", "Rejected"]);
  });

  it("never deletes data and writes only to invoices", () => {
    expect(tx).not.toMatch(/\b(DROP TABLE|DROP COLUMN|DROP INDEX|TRUNCATE|DELETE|INSERT)\b/i);
    const written = [...tx.matchAll(/\b(?:ALTER TABLE|UPDATE|CREATE INDEX IF NOT EXISTS \w+\s+ON)\s+(?:public\.)?(\w+)/gi)].map(
      (m) => m[1],
    );
    expect(written.length).toBeGreaterThan(0);
    expect(new Set(written)).toEqual(new Set(["invoices"]));
    expect(tx).not.toMatch(/(?:ALTER TABLE|UPDATE)\s+(?:public\.)?(invoice_claims|credit_note_claims)\b/);
  });
});
