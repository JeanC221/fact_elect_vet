import type { InvoiceStatus } from "@/mappers/consultationQueue";
import { KNOWN_INVOICE_STATUSES } from "@/mappers/invoiceHistory";

/**
 * Task 11.4 — pure rules of the DIAN status refresh (docs/AUDIT_REPORT.md
 * §10.1-C/E, §10.2-D). No I/O. Fail-closed: only a documented `stamp.status`
 * ever writes, and nothing is inferred from an absent, unknown or error read.
 * [DOC] `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` «Estados de factura electrónica».
 */
export type DianDocumentKind = "invoice" | "credit_note" | "partial_credit_note";

/** The raw `stamp` of one GET, as the reader of 11.5 returns it. */
export type DianStampRead =
  | "absent"
  | { statusRaw: string | null; cufe: string | null; cude: string | null };

export type DianDecision =
  | { write: "accepted"; code: "accepted"; cufe: string }
  | { write: "rejected"; code: "rejected" }
  | { write: null; code: "accepted_without_cufe" | "regression_on_accepted"; anomaly: true }
  | {
      write: null;
      code: "annulled_final" | "stamp_absent" | "unknown_status" | "already_accepted" | "already_rejected" | "still_draft";
    };

/**
 * Task 11.9 — why a credit note's DIAN read did not simply close its claim:
 * accepted but the claim is not the expected one (`claim_unchanged`, the row is
 * written), or the partial cap failed (`cap_exceeded`/`cap_unproven`, nothing written).
 */
export type CreditNoteReadCode = "claim_unchanged" | "cap_exceeded" | "cap_unproven";

function assertStatus(status: InvoiceStatus): void {
  if (!KNOWN_INVOICE_STATUSES.includes(status)) throw new Error(`dianStatus: estado actual desconocido: ${String(status)}`);
}

/** Invoice → CUFE only; credit note → CUDE, or CUFE if Siigo names it so. Blank = none. */
function dianIdentifier(kind: DianDocumentKind, s: { cufe: string | null; cude: string | null }): string | null {
  const candidates = kind === "invoice" ? [s.cufe] : [s.cude, s.cufe];
  for (const c of candidates) if (typeof c === "string" && c.trim() !== "") return c.trim();
  return null;
}

export function decideDianTransition(input: {
  current: InvoiceStatus;
  kind: DianDocumentKind;
  stamp: DianStampRead;
}): DianDecision {
  const { current, kind, stamp } = input;
  assertStatus(current);
  if (current === "Annulled") return { write: null, code: "annulled_final" };
  if (stamp === "absent") return { write: null, code: "stamp_absent" };
  const raw = stamp.statusRaw;
  if (raw !== "Accepted" && raw !== "Rejected" && raw !== "Draft") return { write: null, code: "unknown_status" };
  if (current === "Accepted") {
    return raw === "Accepted"
      ? { write: null, code: "already_accepted" }
      : { write: null, code: "regression_on_accepted", anomaly: true };
  }
  if (raw === "Draft") return { write: null, code: "still_draft" };
  if (raw === "Rejected") {
    return current === "Rejected" ? { write: null, code: "already_rejected" } : { write: "rejected", code: "rejected" };
  }
  const cufe = dianIdentifier(kind, stamp);
  return cufe === null
    ? { write: null, code: "accepted_without_cufe", anomaly: true }
    : { write: "accepted", code: "accepted", cufe };
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/**
 * Draft: due at each emittedAt + point not yet covered by a check (by time, not
 * by count: a manual check or a missed pass moves the schedule). Data, so the
 * lease of 11.7 can bind it as `interval[]` instead of copying it into SQL.
 */
export const DRAFT_CHECK_POINTS_MS = [5 * MIN, 15 * MIN, HOUR, 6 * HOUR, DAY, 2 * DAY] as const;
/** From emittedAt; at or after it a Draft is «Sin respuesta DIAN», button only. */
export const DRAFT_GIVE_UP_MS = 72 * HOUR;
export const REJECTED_RECHECK_MS = DAY;
/** From the change to Rejected (emittedAt if rejected in the POST); then button only. */
export const REJECTED_GIVE_UP_MS = 30 * DAY;

function time(d: Date, name: string): number {
  const t = d instanceof Date ? d.getTime() : NaN;
  if (!Number.isFinite(t)) throw new Error(`dianStatus: ${name} inválida`);
  return t;
}
const optTime = (d: Date | null, name: string) => (d === null ? null : time(d, name));

/** When the automatic pass may check this document next (≤ now = due); null = not a candidate. */
export function nextCheckAt(input: {
  emittedAt: Date;
  lastCheckedAt: Date | null;
  statusChangedAt: Date | null;
  status: InvoiceStatus;
  now: Date;
}): Date | null {
  const emitted = time(input.emittedAt, "emittedAt");
  const now = time(input.now, "now");
  const last = optTime(input.lastCheckedAt, "lastCheckedAt");
  const changed = optTime(input.statusChangedAt, "statusChangedAt");
  assertStatus(input.status);
  if (input.status === "Draft") {
    if (now - emitted >= DRAFT_GIVE_UP_MS) return null;
    const point = DRAFT_CHECK_POINTS_MS.find((p) => last === null || emitted + p > last);
    return point === undefined ? null : new Date(emitted + point);
  }
  if (input.status === "Rejected") {
    const base = changed ?? emitted;
    const due = Math.max(last ?? base, base) + REJECTED_RECHECK_MS;
    return now - base < REJECTED_GIVE_UP_MS && due - base < REJECTED_GIVE_UP_MS ? new Date(due) : null;
  }
  return null;
}

export const STAMP_ERRORS_MAX_CHARS = 2000;
export const STAMP_ERRORS_UNREADABLE = "Siigo no devolvió un detalle legible";
/** Only field-name-like keys are listed: a body keyed by data (a NIT, a name) is not echoed. */
const FIELD_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;

const clean = (s: string) => s.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim();
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const scalar = (v: unknown) => (typeof v === "string" ? clean(v) : typeof v === "number" ? String(v) : "");
const field = (e: Record<string, unknown>, name: string) => scalar(e[name]) || scalar(e[name[0].toUpperCase() + name.slice(1)]);

function entryText(e: unknown): string {
  if (typeof e === "string") return clean(e);
  if (!isRecord(e)) return "";
  const text = field(e, "message") || field(e, "description");
  const code = field(e, "code");
  return code && text ? `${code}: ${text}` : text || code;
}

function truncate(s: string): string {
  const chars = Array.from(s);
  return chars.length <= STAMP_ERRORS_MAX_CHARS ? s : chars.slice(0, STAMP_ERRORS_MAX_CHARS - 1).join("") + "…";
}

/**
 * `/stamp/errors` (shape undocumented, §10.1-C) → text for a person; never
 * decides a status. Reads text, arrays, `{message|description|code}` in either
 * case and Siigo's error envelope `{Status, Errors: […]}` ([DOC] §1.8 of the
 * Siigo reference). Anything else → fixed message plus field names, no values.
 */
export function formatStampErrors(body: unknown): string {
  const envelope = isRecord(body) ? (body.Errors ?? body.errors) : undefined;
  const entries = Array.isArray(envelope) ? envelope : Array.isArray(body) ? body : [body];
  const text = entries.map(entryText).filter(Boolean).join("\n");
  if (text) return truncate(text);
  const all = [...new Set([body, ...entries].filter(isRecord).flatMap((e) => Object.keys(e)))];
  const keys = all.filter((k) => FIELD_NAME.test(k)).slice(0, 10);
  const hidden = all.length - keys.length;
  const list = [...keys, ...(hidden > 0 ? [`+${hidden} sin listar`] : [])];
  return list.length ? `${STAMP_ERRORS_UNREADABLE} (claves: ${list.join(", ")})` : STAMP_ERRORS_UNREADABLE;
}
