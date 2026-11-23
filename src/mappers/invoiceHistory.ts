import { z } from "zod";
import type { SiigoInvoicePayload, SiigoInvoiceResponse } from "@/schemas/siigo";
import {
  quickEditFormStoredSchema,
  type ConsultationQueueRow,
  type InvoiceStatus,
  type QuickEditFormValues,
} from "@/mappers/consultationQueue";
import { INVOICE_PAYMENT_MODES, type InvoicePaymentMode } from "@/mappers/paymentMode";

/**
 * Task 11.6 (§10.2-A/B) — the kind of DIAN document a history row describes.
 * Mirrors the `invoices_document_kind_check` CHECK of
 * `docs/sql/SQL_T11_estado_dian.sql` (`invoicesDianSchema.test.ts` keeps them equal).
 */
export const DOCUMENT_KINDS = ["invoice", "credit_note", "partial_credit_note"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/**
 * Task 11.6 — every credit note this app creates is sent with `stamp.send: true`
 * (full: `creditNoteFromSiigoInvoice`; partial: `partial-credit-notes/route.ts`):
 * a credit note is a legal document. So its row records `stampRequested: true`
 * even when written by the orphan-claim reconciler or the admin repair — those
 * only ever write the credit note of a claim, i.e. one this app POSTed.
 */
export const CREDIT_NOTE_STAMP_REQUESTED = true;

/**
 * Limits of the `invoices_dian_status_raw_check` / `invoices_dian_errors_check`
 * CHECKs (`docs/sql/SQL_T11_estado_dian.sql`). Postgres' `char_length` counts code
 * points, not UTF-16 units: measured the same way here, or a row the database
 * accepts (an emoji in a rejection text) would fail the whole history read.
 */
export const DIAN_STATUS_RAW_MAX_CHARS = 50;
export const DIAN_ERRORS_MAX_CHARS = 2000;
const maxCodePoints = (max: number) => z.string().refine((s) => Array.from(s).length <= max);

/** Persisted emission record linking a Siigo invoice to its Provet consultation. */
export interface InvoiceHistoryEntry {
  invoiceId: string;
  /** Human-readable Siigo invoice number/name (e.g. the consecutive "1234" or "FV-1-1234"), when Siigo returned one. Used for downloaded filenames instead of the opaque GUID id. */
  invoiceNumber?: string;
  cufe: string;
  status: InvoiceStatus;
  consultationId: string;
  /** Provet payment method label chosen by staff at emission time (e.g. "Efectivo"). Not sourced from Provet's API — selected manually in the Quick-Edit drawer. */
  paymentMethod: string;
  observations?: string;
  emittedAt: Date;
  /**
   * Patient name at the moment of emission. Captured separately from
   * formSnapshot (which mirrors the editable client fields only) because the
   * patient is read-only in the Quick-Edit drawer. Like formSnapshot, this is
   * the source of truth for the history view — an invoice must keep showing
   * its real patient even after the source consultation ages out of Provet's
   * sync window (PROVET_SYNC_WINDOW_DAYS) and is no longer in the live queue.
   */
  patientName?: string;
  /** Exact Quick-Edit form values confirmed by staff at the moment of emission — the read-only "eye" view in the history table shows this verbatim, not a reconstruction from the current consultation state (which may have since changed). */
  formSnapshot?: QuickEditFormValues;
  /**
   * Task 11.6 — `stamp.send` of the request that created the document. Absent
   * (NULL) = unknown: rows from before T11, and invoices written by the admin
   * repair or the orphan-claim reconciler (they read the document, not what was
   * asked; credit notes are always `true`, `CREDIT_NOTE_STAMP_REQUESTED`). Only
   * `true` rows are candidates for the DIAN status refresh (§10.1-B).
   */
  stampRequested?: boolean;
  /** Task 11.6 — absent (NULL) = legacy row without evidence. */
  documentKind?: DocumentKind;
  /** P4/A2 T3 — invoices: the mode it was emitted in. Absent (NULL) = unknown, and always on credit notes. */
  paymentMode?: InvoicePaymentMode;
  /** Task 11.6 — credit notes: the Siigo invoice they annul / credit. */
  targetInvoiceId?: string;
  /** Last raw `stamp.status` read by the DIAN refresh (or `absent`). Written only by the refresh (11.7+), never on insert. */
  dianStatusRaw?: string;
  /** Last DIAN status check. Written only by the refresh (11.7+), never on insert. */
  dianCheckedAt?: Date;
  /** Sanitized `/stamp/errors` text of a rejection. Written only by the refresh (11.7+), never on insert. */
  dianErrors?: string;
  /** Task 11.13 — last DIAN status change written by the refresh; the panel dates a rejection's 30-day re-read with it. */
  dianStatusChangedAt?: Date;
  /** T8 (8.14): `display_name` of who emitted / annulled it; read-only join of `GET /api/invoice-history`, never written. */
  emittedByName?: string;
  annulledByName?: string;
  /** P4/A2 «Recibo hecho»: when someone marked the credit invoice's receipt as made in Siigo Nube. Read-only listing field. */
  receiptConfirmedAt?: Date;
}

/** Zod schema for persisted history entries (runtime validation on load). */
export const invoiceHistoryEntrySchema = z.object({
  invoiceId: z.string().trim().min(1),
  invoiceNumber: z.string().trim().min(1).optional(),
  cufe: z.string(),
  status: z.enum(["Accepted", "Draft", "Rejected", "Annulled"]),
  consultationId: z.string().trim().min(1),
  paymentMethod: z.string().default(""),
  observations: z.string().optional(),
  emittedAt: z.coerce.date(),
  patientName: z.string().trim().min(1).optional(),
  formSnapshot: quickEditFormStoredSchema.optional(),
  stampRequested: z.boolean().optional(),
  documentKind: z.enum(DOCUMENT_KINDS).optional(),
  paymentMode: z.enum(INVOICE_PAYMENT_MODES).optional(),
  targetInvoiceId: z.string().trim().min(1).optional(),
  dianStatusRaw: maxCodePoints(DIAN_STATUS_RAW_MAX_CHARS).optional(),
  dianCheckedAt: z.coerce.date().optional(),
  dianErrors: maxCodePoints(DIAN_ERRORS_MAX_CHARS).optional(),
  dianStatusChangedAt: z.coerce.date().optional(),
  /** T8 (8.14): `display_name` of who emitted / annulled it. Read-only join of `GET /api/invoice-history`; never written, never an id or email. */
  emittedByName: z.string().trim().min(1).optional(),
  annulledByName: z.string().trim().min(1).optional(),
  receiptConfirmedAt: z.coerce.date().optional(),
});

/** Zod-validated JSON serialization of the full history array for localStorage persistence. */
export function serializeInvoiceHistory(entries: InvoiceHistoryEntry[]): string {
  return JSON.stringify(z.array(invoiceHistoryEntrySchema).parse(entries));
}
/** Parse + Zod-validate a stored JSON blob; throws on corrupt/invalid input. */
export function parseInvoiceHistory(stored: string): InvoiceHistoryEntry[] {
  return z.array(invoiceHistoryEntrySchema).parse(JSON.parse(stored));
}

/** Table view-model for the history table (joined with the consultation queue row). */
export interface InvoiceHistoryRow {
  invoiceId: string;
  invoiceNumber?: string;
  cufe: string;
  status: InvoiceStatus;
  consultationId: string;
  clientName: string;
  clientDoc: string;
  patientName: string;
  total: number;
  paymentMethod: string;
  /** P4/A2 · T9 — `undefined` = unknown (T3 repair pending): the UI treats it as «no se puede anular». */
  paymentMode?: InvoicePaymentMode;
  receiptConfirmedAt?: Date;
  emittedAt: Date;
  formSnapshot?: QuickEditFormValues;
  /** Task 11.11 — DIAN tracking, straight from the entry (absent = never checked / legacy row). */
  stampRequested?: boolean;
  documentKind?: DocumentKind;
  dianCheckedAt?: Date;
  dianErrors?: string;
  /** T8 (8.14): absent = shared login or a row from before T8 (the table shows «—»). */
  emittedByName?: string;
  annulledByName?: string;
}

/** Task 11.11 — «N facturas rechazadas por la DIAN» banner count (from the loaded history, 0 requests). */
export function countDianRejected(entries: ReadonlyArray<Pick<InvoiceHistoryEntry, "status">>): number {
  return entries.filter((e) => e.status === "Rejected").length;
}

/** Task 11.11 — «hace N min» for the last DIAN check. Pure: `now` is passed in. */
export function formatDianCheckedAgo(checkedAt: Date, now: Date): string {
  const min = Math.max(0, Math.floor((now.getTime() - new Date(checkedAt).getTime()) / 60_000));
  if (min < 1) return "hace menos de 1 min";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

/** Filter tabs of the history view: DIAN statuses + «Receipts» (Plan O · O9: credit invoices still waiting for their receipt) + «ReceiptsDone» (the ones whose receipt is marked). */
export type HistoryStatusFilter = "All" | InvoiceStatus | "Receipts" | "ReceiptsDone";
export const HISTORY_STATUS_FILTERS: HistoryStatusFilter[] = [
  "All",
  "Accepted",
  "Draft",
  "Rejected",
  "Annulled",
];

/** Known Siigo invoice statuses this app models explicitly. */
export const KNOWN_INVOICE_STATUSES: readonly InvoiceStatus[] = ["Accepted", "Draft", "Rejected", "Annulled"];

export function mapSiigoInvoiceStatus(raw: string): InvoiceStatus {
  return (KNOWN_INVOICE_STATUSES as readonly string[]).includes(raw)
    ? (raw as InvoiceStatus)
    : "Draft";
}

/**
 * The number a document shows in the Historial: the full name Siigo gives it («FV-3-19861», «NC-1-322»: prefix + consecutive), which is what
 * Siigo Nube shows and `GET /v1/…?name=` finds; the bare consecutive only when the response carries no name; nothing otherwise (the table
 * then falls back to the id).
 */
export function siigoDocumentNumber(r: { name?: string; number?: number }): string | undefined {
  return r.name ?? (r.number !== undefined ? String(r.number) : undefined);
}

/** Pure factory: build a persisted entry from a Siigo response + consultation link. */
export function toInvoiceHistoryEntry(
  response: SiigoInvoiceResponse,
  consultationId: string,
  emittedAt: Date,
  paymentMethod: string = "",
  formSnapshot?: QuickEditFormValues,
  patientName?: string,
): InvoiceHistoryEntry {
  return {
    invoiceId: response.id,
    invoiceNumber: siigoDocumentNumber(response),
    cufe: response.cufe,
    status: mapSiigoInvoiceStatus(response.status),
    consultationId,
    paymentMethod,
    observations: response.observations,
    emittedAt,
    patientName,
    formSnapshot,
    documentKind: "invoice",
  };
}

/**
 * Task 4.1 (a) — the optional `history` field of an emission request: what only
 * exists in the browser and is purely declarative (display). Nothing here
 * decides a claim; the server derives everything else from the validated payload.
 */
export const historySnapshotSchema = z.object({
  formSnapshot: quickEditFormStoredSchema.optional(),
  patientName: z.string().trim().min(1).max(200).optional(),
});
export type HistorySnapshot = z.infer<typeof historySnapshotSchema>;

/** Sum in cents so e.g. 0.1 + 0.2 stays 0.3 (payments carry max 2 decimals). */
function sumPayments(payments: SiigoInvoicePayload["payments"]): number {
  return payments.reduce((acc, p) => acc + Math.round(p.value * 100), 0) / 100;
}

/**
 * Task 4.1 (b) — the history row of a confirmed emission, built where the
 * payload is already validated. `paidAmount` (the history's "Total") and
 * `identificationNumber` are ALWAYS derived from the payload, overwriting
 * whatever the client declared; empty/absent display fields become `undefined`
 * (stored as NULL, never `""`).
 */
export function buildEmissionEntry(
  response: SiigoInvoiceResponse,
  consultationId: string,
  emittedAt: Date,
  payload: Pick<SiigoInvoicePayload, "payments" | "customer">,
  snapshot: HistorySnapshot | undefined,
  paymentMode: InvoicePaymentMode,
  paymentMethod: string = "",
): InvoiceHistoryEntry {
  const declared = snapshot?.formSnapshot;
  const formSnapshot: QuickEditFormValues | undefined = declared
    ? {
        ...declared,
        paidAmount: sumPayments(payload.payments),
        identificationNumber: payload.customer.identification,
      }
    : undefined;
  const patientName = snapshot?.patientName?.trim() || undefined;
  return { ...toInvoiceHistoryEntry(response, consultationId, emittedAt, paymentMethod, formSnapshot, patientName), paymentMode };
}

/** The fields of the server's credit-note response the history needs. */
export interface AnnulmentResponse {
  id: string;
  cufe?: string;
  status?: string;
  /** Siigo's `name` («NC-1-322») and consecutive `number`, for the number the table shows. */
  name?: string;
  number?: number;
}

/** `observations` of an invoice a full credit note voided (also task 11.9's late acceptance). */
export const annulledOriginalObservations = (creditNoteId: string): string => `Anulada vía nota crédito ${creditNoteId}`;

/**
 * Task 12.5 (D5) — history rows produced by a full annulment. The credit-note
 * row takes `status`/`cufe` from Siigo's response (a `Draft` stays `Draft`, it
 * is never promoted to `Accepted`), and the original invoice becomes `Annulled`
 * ONLY if the credit note came back `Accepted` (task 11.9a): a `Draft` NC the
 * DIAN rejects later annuls nothing, and task 11.9 annuls the original when the
 * DIAN accepts it. A missing status is `Draft` (mirrors `mapSiigoInvoiceStatus`).
 */
export function buildAnnulmentHistory(
  target: { consultationId: string; invoiceId: string },
  original: InvoiceHistoryEntry | undefined,
  response: AnnulmentResponse,
  emittedAt: Date,
): { creditNoteEntry: InvoiceHistoryEntry; annulledOriginal: InvoiceHistoryEntry | null; creditNoteStatus: InvoiceStatus } {
  const creditNoteStatus = mapSiigoInvoiceStatus(response.status ?? "Draft");
  const creditNoteEntry: InvoiceHistoryEntry = {
    invoiceId: response.id,
    invoiceNumber: siigoDocumentNumber(response),
    cufe: response.cufe ?? "",
    status: creditNoteStatus,
    consultationId: target.consultationId,
    paymentMethod: original?.paymentMethod ?? "",
    observations: `Nota crédito que anula ${target.invoiceId}`,
    emittedAt,
    patientName: original?.patientName,
    formSnapshot: original?.formSnapshot,
    stampRequested: CREDIT_NOTE_STAMP_REQUESTED,
    documentKind: "credit_note",
    targetInvoiceId: target.invoiceId,
  };
  const annulledOriginal: InvoiceHistoryEntry | null =
    original && creditNoteStatus === "Accepted"
      ? { ...original, status: "Annulled", observations: annulledOriginalObservations(response.id) }
      : null;
  return { creditNoteEntry, annulledOriginal, creditNoteStatus };
}

/** Toast after a full annulment, by the credit note's status (task 11.9a: only `Accepted` annuls). */
export function annulmentToastMessage(creditNoteId: string, invoiceId: string, creditNoteStatus: InvoiceStatus): string {
  if (creditNoteStatus === "Rejected") return `La DIAN rechazó la nota crédito ${creditNoteId}; la factura ${invoiceId} NO quedó anulada.`;
  if (creditNoteStatus === "Accepted") return `Nota crédito ${creditNoteId} generada · Factura ${invoiceId} anulada`;
  // M-24: sin «Draft» (inglés): lo que recepción necesita saber es que falta la respuesta y que la factura sigue vigente.
  return `Nota crédito ${creditNoteId} enviada; falta la respuesta de la DIAN. La factura ${invoiceId} sigue vigente hasta que la DIAN la acepte.`;
}

/** The fields of the server's partial credit-note response the history needs. */
export interface PartialCreditNoteResponse {
  id: string;
  cufe?: string;
  status?: string;
  name?: string;
  number?: number;
}

/**
 * Task 4.1 (d) — history row of a partial credit note (extracted verbatim from
 * `page.tsx`). Display fields are copied from the original invoice's row.
 */
export function buildPartialCreditNoteEntry(
  response: PartialCreditNoteResponse,
  target: { consultationId: string; provetCreditNoteId: string | number; siigoInvoiceId: string | null },
  original: InvoiceHistoryEntry | undefined,
  emittedAt: Date,
): InvoiceHistoryEntry {
  return {
    invoiceId: response.id,
    invoiceNumber: siigoDocumentNumber(response),
    cufe: response.cufe ?? "",
    status: mapSiigoInvoiceStatus(response.status ?? "Draft"),
    consultationId: target.consultationId,
    paymentMethod: original?.paymentMethod ?? "",
    observations: `Nota crédito parcial (NC Provet #${target.provetCreditNoteId}) sobre ${target.siigoInvoiceId}`,
    emittedAt,
    patientName: original?.patientName,
    formSnapshot: original?.formSnapshot,
    stampRequested: CREDIT_NOTE_STAMP_REQUESTED,
    documentKind: "partial_credit_note",
    targetInvoiceId: target.siigoInvoiceId ?? undefined,
  };
}

/**
 * Task 4.1 (e) — validate a row against `invoiceHistoryEntrySchema` before it is
 * stored (D4). An invalid OPTIONAL field (`formSnapshot`, `patientName`,
 * `observations`, `invoiceNumber`, and the T11 fields) is dropped; the row is never omitted. Returns
 * `null` only when a REQUIRED field (id, consultation, status, date) is invalid.
 */
export function sanitizeEntryForStore(entry: InvoiceHistoryEntry): InvoiceHistoryEntry | null {
  const full = invoiceHistoryEntrySchema.safeParse(entry);
  if (full.success) return full.data;
  const optional = [
    "invoiceNumber",
    "observations",
    "patientName",
    "formSnapshot",
    "stampRequested",
    "documentKind",
    "paymentMode",
    "targetInvoiceId",
    "dianStatusRaw",
    "dianCheckedAt",
    "dianErrors",
    "dianStatusChangedAt",
    "emittedByName",
    "annulledByName",
    "receiptConfirmedAt",
  ] as const;
  const cleaned: InvoiceHistoryEntry = { ...entry };
  for (const key of optional) {
    if (!invoiceHistoryEntrySchema.shape[key].safeParse(entry[key]).success) delete cleaned[key];
  }
  const retry = invoiceHistoryEntrySchema.safeParse(cleaned);
  return retry.success ? retry.data : null;
}

/**
 * Task 4.5 — the `history` block the server appends to the emission, full
 * annulment and partial credit-note responses (4.3/4.4). `persisted: false`
 * means the document exists in Siigo but its row is not in the database.
 */
export interface HistoryResult {
  persisted: boolean;
  entry: InvoiceHistoryEntry | undefined;
  annulledOriginal: InvoiceHistoryEntry | undefined;
}

const historyResultSchema = z.object({
  persisted: z.boolean(),
  entry: invoiceHistoryEntrySchema.optional().catch(undefined),
  annulledOriginal: invoiceHistoryEntrySchema.nullish().catch(undefined),
});

/**
 * Reads `history` off a server response. `null` when absent or malformed (an
 * older server, or a shape this client does not know): the caller then builds
 * the row locally, as it did before the server wrote the history.
 */
export function parseHistoryResult(response: unknown): HistoryResult | null {
  if (typeof response !== "object" || response === null) return null;
  const parsed = historyResultSchema.safeParse((response as { history?: unknown }).history);
  if (!parsed.success) return null;
  return { persisted: parsed.data.persisted, entry: parsed.data.entry, annulledOriginal: parsed.data.annulledOriginal ?? undefined };
}

/**
 * The client's history after a full annulment. The server's rows win; without
 * them (older server) the local ones are used, as before 4.4. A server answer
 * without `annulledOriginal` (NC not `Accepted`, rolled back, no row) annuls
 * nothing locally either: the local rule never overrides the server's.
 */
export function applyAnnulmentToHistory(
  prev: InvoiceHistoryEntry[],
  server: HistoryResult | null,
  local: Pick<ReturnType<typeof buildAnnulmentHistory>, "creditNoteEntry" | "annulledOriginal">,
): { history: InvoiceHistoryEntry[]; creditNoteEntry: InvoiceHistoryEntry } {
  const creditNoteEntry = server?.entry ?? local.creditNoteEntry;
  const annulledOriginal = server ? server.annulledOriginal : local.annulledOriginal;
  const history = [
    ...prev
      .filter((e) => e.invoiceId !== creditNoteEntry.invoiceId)
      .map((e) => (annulledOriginal && e.invoiceId === annulledOriginal.invoiceId ? annulledOriginal : e)),
    creditNoteEntry,
  ];
  return { history, creditNoteEntry };
}

/**
 * Task 4.5 (§6.2-A.3) — the notice shown when Siigo accepted the document but
 * the server could not record it. It must stay on screen until dismissed: the
 * one thing the user must not do is emit it again.
 */
export function historyNotPersistedMessage(documentLabel: string): string {
  return `${documentLabel} emitida. No se pudo registrar en el historial: NO la vuelva a emitir; un administrador debe usar «Reparar historial» en Ajustes → Herramientas.`;
}

/** Pure O(n) join of persisted entries with consultation rows via a Map lookup. */
export function buildInvoiceHistory(
  entries: InvoiceHistoryEntry[],
  rows: ConsultationQueueRow[],
): InvoiceHistoryRow[] {
  const rowMap = new Map(rows.map((r) => [r.id, r]));
  return entries.map((e) => {
    const r = rowMap.get(e.consultationId);
    // formSnapshot/patientName are frozen at emission time and are the
    // source of truth for a historical invoice — an already-emitted invoice
    // must keep showing correct client/patient/total data even once its
    // source consultation ages out of Provet's sync window and disappears
    // from the live queue. The live row is only used as a fallback for
    // entries persisted before this field existed (formSnapshot === undefined).
    return {
      invoiceId: e.invoiceId,
      invoiceNumber: e.invoiceNumber,
      cufe: e.cufe,
      status: e.status,
      consultationId: e.consultationId,
      clientName: e.formSnapshot?.name ?? r?.clientName ?? "Cliente desconocido",
      clientDoc: e.formSnapshot
        ? `${e.formSnapshot.identificationType} ${e.formSnapshot.identificationNumber}`
        : r?.clientDoc ?? "—",
      patientName: e.patientName ?? r?.patientName ?? (e.formSnapshot ? "—" : "Paciente desconocido"), // V2.7: a counter sale has no patient; only an entry with no snapshot is truly unknown
      total: e.formSnapshot?.paidAmount ?? r?.total ?? 0,
      paymentMethod: e.paymentMethod || "Pendiente",
      paymentMode: e.paymentMode,
      receiptConfirmedAt: e.receiptConfirmedAt,
      emittedAt: e.emittedAt,
      formSnapshot: e.formSnapshot,
      stampRequested: e.stampRequested,
      documentKind: e.documentKind,
      dianCheckedAt: e.dianCheckedAt,
      dianErrors: e.dianErrors,
      emittedByName: e.emittedByName,
      annulledByName: e.annulledByName,
    };
  });
}
