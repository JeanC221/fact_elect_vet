import { z } from "zod";
import { siigoDocLabel } from "@/mappers/siigoDocLabel";
import { DRAFT_GIVE_UP_MS, REJECTED_GIVE_UP_MS } from "@/mappers/dianStatus";
import { formatDianCheckedAgo, invoiceHistoryEntrySchema, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import type { AuditEventWire } from "@/mappers/auditAdmin";
import { dianAnomalies, type DianAnomaly } from "@/mappers/dianAnomalies";
import type { CreditNoteClaimWire, InvoiceClaimWire } from "@/mappers/invoiceClaimsAdmin";

/**
 * Task 11.13 — pure layer of the admin «Estado DIAN» panel (§10.1-F). Sources,
 * all already served: `GET /api/invoice-history` (documents), the claim lists
 * (`/api/invoice-claims`, `/api/credit-note-claims`; the first carries the cron
 * heartbeat) and `dian.refresh` events (`dianAnomalies.ts`). 0 Siigo calls.
 */

/** §10.1-F — a Draft with `stamp.send` this old is worth an admin's eye. */
export const DRAFT_WATCH_MS = 60 * 60 * 1000;
export interface DianDocLine {
  id: string;
  label: string;
  age: string;
  checked: string | null;
  errors: string | null;
}
export interface BlockedCreditNote {
  key: string;
  text: string;
  /** The automatic pass no longer reads it (Draft ≥ 72 h): only Siigo Nube or the row button settle it. */
  outOfLease: boolean;
}
export interface DianPanelView {
  rejected: DianDocLine[];
  draftPending: DianDocLine[];
  noResponse: DianDocLine[];
  blocked: BlockedCreditNote[];
  anomalies: DianAnomaly[];
}

/** null = unreadable: the panel must never show «nada pendiente» on a body it could not trust. */
export function parseHistoryBody(raw: unknown): InvoiceHistoryEntry[] | null {
  const parsed = z.array(invoiceHistoryEntrySchema).safeParse(raw);
  return parsed.success ? parsed.data : null;
}

const KIND_LABEL = { invoice: "Factura", credit_note: "Nota crédito", partial_credit_note: "Nota crédito parcial" } as const;
const docLabel = (e: InvoiceHistoryEntry) =>
  `${e.documentKind ? KIND_LABEL[e.documentKind] : "Documento"} ${siigoDocLabel(e.invoiceNumber)} · consulta #${e.consultationId}`;
const ageMs = (e: InvoiceHistoryEntry, now: Date) => now.getTime() - e.emittedAt.getTime();
const waitsOnDian = (e: InvoiceHistoryEntry) => e.status === "Draft" && e.stampRequested === true;

function line(e: InvoiceHistoryEntry, now: Date): DianDocLine {
  return {
    id: e.invoiceId,
    label: docLabel(e),
    age: `emitida ${formatDianCheckedAgo(e.emittedAt, now)}`,
    checked: e.dianCheckedAt ? `última consulta ${formatDianCheckedAgo(e.dianCheckedAt, now)}` : null,
    errors: e.dianErrors ?? null,
  };
}

/** Mirrors the lease's `DUE` (`dianStatusStore.ts`): would the automatic pass still read this row? */
function leased(e: InvoiceHistoryEntry, now: Date): boolean {
  if (e.stampRequested !== true || !e.documentKind) return false;
  if (e.status === "Draft") return ageMs(e, now) < DRAFT_GIVE_UP_MS;
  const base = (e.dianStatusChangedAt ?? e.emittedAt).getTime();
  return e.status === "Rejected" && now.getTime() - base < REJECTED_GIVE_UP_MS;
}

const STATE_TEXT: Record<string, string> = {
  Accepted: "aceptada por la DIAN, pero el bloqueo sigue abierto",
  Rejected: "rechazada por la DIAN",
  Draft: "en espera de la DIAN",
  Annulled: "anulada",
};

function rowState(e: InvoiceHistoryEntry | undefined, now: Date): { text: string; outOfLease: boolean } {
  if (!e) return { text: "documento no encontrado en el historial", outOfLease: true };
  const late = e.status === "Draft" && ageMs(e, now) >= DRAFT_GIVE_UP_MS;
  return { text: late ? "sin respuesta de la DIAN en 72 h" : STATE_TEXT[e.status] ?? `estado en el historial: ${e.status}`, outOfLease: !leased(e, now) };
}

/** UX5 (G-05) — the visible number of a Siigo document by its internal id; never the id itself. */
function numberOf(history: InvoiceHistoryEntry[], id: string | null | undefined): string {
  return siigoDocLabel(id ? history.find((e) => e.invoiceId === id)?.invoiceNumber : undefined);
}

/** 11.9a/11.9b — claims a credit note without DIAN acceptance keeps closed (not releasable from the app). `history` newest first. */
function blockedCreditNotes(
  history: InvoiceHistoryEntry[],
  claims: InvoiceClaimWire[],
  cnClaims: CreditNoteClaimWire[],
  now: Date,
): BlockedCreditNote[] {
  const out: BlockedCreditNote[] = [];
  for (const c of claims) {
    if (c.status !== "annulling" || c.lastError === null) continue;
    // Any kind but a partial note or an invoice: a legacy row may carry the target without a kind.
    const nc = history.find((e) => e.targetInvoiceId === c.invoiceId && e.documentKind !== "partial_credit_note" && e.documentKind !== "invoice");
    const s = rowState(nc, now);
    out.push({
      key: `a:${c.consultationId}`,
      text: `Anulación de la factura ${numberOf(history, c.invoiceId)} (consulta #${c.consultationId}) · nota crédito ${siigoDocLabel(nc?.invoiceNumber)}: ${s.text}`,
      outOfLease: s.outOfLease,
    });
  }
  for (const c of cnClaims) {
    // 4.10 / 11.9b — `unknown` and `rejected` pinned to a Siigo document are not releasable.
    if ((c.status !== "rejected" && c.status !== "unknown") || !c.siigoCreditNoteId) continue;
    const s = rowState(history.find((e) => e.invoiceId === c.siigoCreditNoteId), now);
    out.push({
      key: `p:${c.provetCreditNoteId}`,
      text: `Nota crédito parcial ${numberOf(history, c.siigoCreditNoteId)} de la factura ${numberOf(history, c.siigoInvoiceId)} (devolución #${c.provetCreditNoteId} de Provet): ${s.text}`,
      outOfLease: s.outOfLease,
    });
  }
  return out;
}

/** Claim lists or events that could not be read come in as null: their sections stay empty and the panel warns. */
export function buildDianPanel(input: {
  history: InvoiceHistoryEntry[];
  claims: InvoiceClaimWire[] | null;
  creditNoteClaims: CreditNoteClaimWire[] | null;
  events: AuditEventWire[] | null;
  now: Date;
}): DianPanelView {
  const { history, now } = input;
  const newestFirst = [...history].sort((a, b) => b.emittedAt.getTime() - a.emittedAt.getTime());
  const waiting = newestFirst.filter((e) => waitsOnDian(e) && ageMs(e, now) >= DRAFT_WATCH_MS);
  return {
    rejected: newestFirst.filter((e) => e.status === "Rejected").map((e) => line(e, now)),
    draftPending: waiting.filter((e) => ageMs(e, now) < DRAFT_GIVE_UP_MS).map((e) => line(e, now)),
    noResponse: waiting.filter((e) => ageMs(e, now) >= DRAFT_GIVE_UP_MS).map((e) => line(e, now)),
    blocked: blockedCreditNotes(newestFirst, input.claims ?? [], input.creditNoteClaims ?? [], now),
    anomalies: dianAnomalies(input.events ?? [], now),
  };
}
