import { z } from "zod";
import { hasEmissionMarker } from "@/mappers/emissionMarker";
import { computeNitCheckDigit } from "@/mappers/nitCheckDigit";
import { formatColombiaDate, toCents } from "@/schemas/provet";

/**
 * F.5 (`docs/AUDIT_REPORT.md` §19.2-B) — does a queue row already have an
 * invoice made by hand in Siigo Nube? Pure: the Siigo index (F.6) and the rows
 * come in. Heuristic: a warning plus a confirmation at emission (F.8), never a
 * hard block. A row and an FV match when all three hold:
 * - same customer document (letters and digits; a NIT on its digits, with or without its DV);
 * - same total to the cent (Q3: exact; F.0 measured #16471 equal);
 * - |Siigo `date` − Provet finalization day| ≤ 1, both in Colombia time.
 * An FV is never «consumed»: one matching two rows leaves both ambiguous, so
 * the caller must pass EVERY queue row of the window, not only billable ones.
 */
export type ExternalMatch = { kind: "none" } | { kind: "one"; name: string } | { kind: "many"; names: string[] };

/** One FV of the Siigo listing, as F.6 maps it. */
export interface SiigoIndexedInvoice {
  /** Document name, e.g. `FV-3-19861`. Unique per company. */
  name: string;
  /** `customer.identification` of the listing. */
  customerIdentification: string;
  total: number;
  /** Elaboration day `yyyy-MM-dd` (no time; EVIDENCIA §1.19 SG1). */
  date: string;
  observations?: string | null;
}

export interface ExternalMatchRow {
  id: string;
  /** Provet document as the queue shows it (`identificationNumber`). */
  customerIdentification: string;
  /** Only a NIT may differ by its DV; a cédula one digit longer is another person. */
  isNit: boolean;
  total: number;
  /** F.2 `finalizedAt` (UTC ISO) or `null` when Provet gave no usable instant. */
  finalizedAt: string | null;
}

export interface ExternalMatchResult {
  byRow: Map<string, ExternalMatch>;
  /** FVs dropped for an unreadable name, document, total or date: >0 means «not checked», never «none». */
  unreadable: number;
  /**
   * Rows an unreadable FV could belong to (same document, a NIT ± DV, or an FV
   * without a readable or with the generic document): their verdict is «not
   * checked». The other rows are unaffected (F.6 review #6).
   */
  uncertain: Set<string>;
}

/** Days either side of the finalization day still counted as the same sale. */
export const MATCH_DAY_TOLERANCE = 1;

/** «Consumidor final» of the DIAN annex. Says nothing about who bought (Q5): total + day only, never «one». */
export const GENERIC_DOCUMENT = "222222222222";

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const MAX_NIT_DIGITS = 15;
/** FV numbers in numeric order (`FV-3-9` before `FV-3-10`). */
export const byNumber = new Intl.Collator("en", { numeric: true }).compare;

const digits = (raw: string | null | undefined): string => (raw ?? "").replace(/\D/g, "");
/**
 * Comparable document: uppercase letters and digits only (dots, dashes, spaces
 * dropped). Keeps the letters of a passport, PEP or foreign document — digits
 * only would turn «AB123456» into another person's «123456» (F.8 review #1).
 * A NIT is still compared on its digits (`documentKeys`).
 */
const docKey = (raw: string | null | undefined): string => (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Day number of a `yyyy-MM-dd`, or `null` when it is not a real calendar day. */
export function dayNumber(day: string | null | undefined): number | null {
  const m = DAY.exec((day ?? "").trim());
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === m[0] ? ms / MS_PER_DAY : null;
}

/** Colombia calendar day number of a UTC instant (a 10 pm COT close is still that day). */
export function finalizedDay(finalizedAt: string | null): number | null {
  const ms = finalizedAt === null ? NaN : Date.parse(finalizedAt);
  return Number.isFinite(ms) ? dayNumber(formatColombiaDate(new Date(ms))) : null;
}

/** A NIT as itself, with its DV appended, and without a trailing digit that is the DV of the rest. */
function nitKeys(doc: string): string[] {
  const keys = [doc];
  if (doc.length < MAX_NIT_DIGITS) keys.push(doc + computeNitCheckDigit(doc));
  const head = doc.slice(0, -1);
  if (head.length > 0 && head.length <= MAX_NIT_DIGITS && computeNitCheckDigit(head) === doc.slice(-1)) keys.push(head);
  return keys;
}

interface IndexedEntry { name: string; cents: number; day: number; generic: boolean }

interface IndexedInvoices {
  byDoc: Map<string, IndexedEntry[]>;
  unreadable: number;
  /** Documents of unreadable FVs; `null` = one had no readable document (or the generic one): it could be anyone's. */
  unreadableDocs: Set<string> | null;
}

/** Siigo listing → document → FVs, without app-made FVs. Generic FVs also go under `GENERIC_DOCUMENT`. */
function indexInvoices(invoices: readonly SiigoIndexedInvoice[]): IndexedInvoices {
  const byDoc = new Map<string, IndexedEntry[]>();
  const seen = new Set<string>();
  let unreadable = 0;
  let unreadableDocs: Set<string> | null = new Set();
  for (const fv of invoices) {
    // App-made FVs are excluded whatever else they carry (invoice_claims covers them).
    if (hasEmissionMarker(fv.observations)) continue;
    const doc = docKey(fv.customerIdentification);
    const day = dayNumber(fv.date);
    const name = fv.name?.trim();
    if (!name || !doc || day === null || !Number.isFinite(fv.total)) {
      unreadable++;
      if (!doc || doc === GENERIC_DOCUMENT) unreadableDocs = null;
      else unreadableDocs?.add(doc);
      continue;
    }
    if (seen.has(name)) continue; // pages may overlap
    seen.add(name);
    const list = byDoc.get(doc) ?? [];
    list.push({ name, cents: toCents(fv.total), day, generic: doc === GENERIC_DOCUMENT });
    byDoc.set(doc, list);
  }
  return { byDoc, unreadable, unreadableDocs };
}

interface Candidates { names: string[]; dated: boolean; generic: boolean }

/**
 * Documents an FV of this customer may carry, as `docKey`: itself, and for a
 * NIT (digits only) with or without its DV. Empty when nothing comparable is
 * left. The one rule for the queue mark (F.5) and the live search (F.8).
 */
export function documentKeys(customerIdentification: string, isNit: boolean): string[] {
  if (isNit) {
    const doc = digits(customerIdentification);
    return doc ? nitKeys(doc) : [];
  }
  const doc = docKey(customerIdentification);
  return doc ? [doc] : [];
}

const rowKeys = (row: ExternalMatchRow): string[] => documentKeys(row.customerIdentification, row.isNit);

/** FVs one row matches before collisions. A generic FV is a candidate for any document. */
function candidatesFor(row: ExternalMatchRow, byDoc: Map<string, IndexedEntry[]>): Candidates {
  const own = rowKeys(row);
  const day = finalizedDay(row.finalizedAt);
  const found = new Map<string, boolean>();
  if (own.length > 0 && Number.isFinite(row.total)) {
    const cents = toCents(row.total);
    const keys = new Set([...own, GENERIC_DOCUMENT]);
    for (const key of keys) {
      for (const fv of byDoc.get(key) ?? []) {
        // No usable finalization day: total + document only, and never «one» (below).
        if (fv.cents === cents && (day === null || Math.abs(fv.day - day) <= MATCH_DAY_TOLERANCE)) found.set(fv.name, fv.generic);
      }
    }
  }
  const names = [...found.keys()].sort(byNumber);
  return { names, dated: day !== null, generic: own.includes(GENERIC_DOCUMENT) || [...found.values()].some(Boolean) };
}

/**
 * `one` only when the row has exactly one FV, that FV matches no other dated
 * row, neither side is «consumidor final» and the day is known; every other
 * non-empty case is `many` («Posible factura en Siigo — revise»). Undated rows
 * still get `many` but do not make a dated row's FV ambiguous.
 */
export function matchExternalInvoices(
  rows: readonly ExternalMatchRow[],
  invoices: readonly SiigoIndexedInvoice[],
): ExternalMatchResult {
  const { byDoc, unreadable, unreadableDocs } = indexInvoices(invoices);
  const perRow = rows.map((row) => ({ id: row.id, ...candidatesFor(row, byDoc) }));

  const datedRowsPerInvoice = new Map<string, number>();
  for (const c of perRow) {
    if (c.dated) for (const n of c.names) datedRowsPerInvoice.set(n, (datedRowsPerInvoice.get(n) ?? 0) + 1);
  }

  const byRow = new Map<string, ExternalMatch>();
  for (const c of perRow) {
    if (c.names.length === 0) { byRow.set(c.id, { kind: "none" }); continue; }
    const certain = c.names.length === 1 && c.dated && !c.generic && datedRowsPerInvoice.get(c.names[0]) === 1;
    byRow.set(c.id, certain ? { kind: "one", name: c.names[0] } : { kind: "many", names: c.names });
  }
  const uncertain = new Set<string>();
  if (unreadable > 0) {
    for (const row of rows) {
      const keys = rowKeys(row);
      if (unreadableDocs === null || keys.length === 0 || keys.some((k) => unreadableDocs.has(k))) uncertain.add(row.id);
    }
  }
  return { byRow, unreadable, uncertain };
}

/**
 * One FV of a `GET /v1/invoices` listing → `SiigoIndexedInvoice` (F.6 index, F.8 live search).
 * Lenient per FV: a malformed one becomes empty fields that F.5 counts as
 * `unreadable`; only a page without `results` fails the read.
 */
const listedFvSchema = z
  .object({
    name: z.unknown(),
    customer: z.object({ identification: z.unknown() }).partial().nullable().optional(),
    total: z.unknown(),
    date: z.unknown(),
    observations: z.unknown(),
  })
  .partial();

const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

export function toIndexedInvoice(raw: unknown): SiigoIndexedInvoice {
  const fv = listedFvSchema.safeParse(raw);
  if (!fv.success) return { name: "", customerIdentification: "", total: NaN, date: "" };
  const d = fv.data;
  return {
    name: text(d.name),
    customerIdentification: text(d.customer?.identification),
    total: typeof d.total === "number" ? d.total : NaN,
    date: text(d.date),
    observations: typeof d.observations === "string" ? d.observations : null,
  };
}
