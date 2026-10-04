import { z } from "zod";
import { invoiceRequestSchema } from "@/schemas/invoiceRequest";
import { toCents } from "@/schemas/provet";

/**
 * Audit event (task 3.2, docs/AUDIT_REPORT.md §7.2-A) — pure, side-effect free.
 *
 * `auditEventSchema` mirrors the CHECK constraints of `docs/SQL_T3_auditoria.sql`
 * (event regex/length, outcome and actor_role enums, column lengths).
 * `detail` is a closed per-event allow-list (§7.2-A1/A2): any other key — email,
 * identification, name, message, … — is dropped before the INSERT, never stored.
 */

export const AUDIT_OUTCOMES = ["ok", "failed", "uncertain", "blocked"] as const;
export const AUDIT_ACTOR_ROLES = ["admin", "employee", "anonymous", "system"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];
export type AuditActorRole = (typeof AUDIT_ACTOR_ROLES)[number];

const shortText = z.string().min(1).max(100);
const bool = z.boolean();
const count = z.number().int().min(0);

/** Allowed `detail` keys per event (§7.2-A1). Events not listed carry no `detail`. */
export const AUDIT_DETAIL_SCHEMAS = {
  "invoice.emit": z.object({ number: shortText, persisted: bool, reconciled: bool }).partial().strict(),
  "annulment.emit": z.object({ persisted: bool, annulledOriginal: bool }).partial().strict(),
  "partial_credit_note.emit": z.object({ persisted: bool }).partial().strict(),
  "claim.admin_release": z.object({ previousStatus: shortText }).partial().strict(),
  "credit_note_claim.admin_release": z.object({ previousStatus: shortText }).partial().strict(),
  "history.repair": z.object({ kind: shortText }).partial().strict(),
  "config.catalog_mapping": z.object({ versionFrom: count, versionTo: count }).partial().strict(),
  "config.emission_mode": z.object({ mode: z.enum(["sandbox", "production"]) }).partial().strict(),
  "auth.login": z.object({ role: z.enum(["admin", "employee"]) }).partial().strict(),
  "auth.login_failed": z.object({ count: z.number().int().min(1) }).partial().strict(),
} as const;

export const auditEventSchema = z.object({
  event: z.string().max(64).regex(/^[a-z_]+(\.[a-z_]+)+$/),
  outcome: z.enum(AUDIT_OUTCOMES),
  actor_role: z.enum(AUDIT_ACTOR_ROLES),
  http_status: z.number().int().min(-32768).max(32767).nullable(),
  code: z.string().min(1).max(64).nullable(),
  consultation_id: shortText.nullable(),
  document_id: shortText.nullable(),
  related_id: shortText.nullable(),
  amount_cents: z.number().int().safe().nullable(),
  detail: z.record(z.unknown()).nullable(),
  vercel_id: z.string().min(1).max(200).nullable(),
});

export type AuditEvent = z.infer<typeof auditEventSchema>;
/** What callers pass in: optional fields default to null. */
export type AuditEventInput = Pick<AuditEvent, "event" | "outcome" | "actor_role"> &
  Partial<Omit<AuditEvent, "event" | "outcome" | "actor_role">>;

const OPTIONAL_FIELDS = [
  "http_status", "code", "consultation_id", "document_id", "related_id", "amount_cents", "vercel_id",
] as const;

function sanitizeDetail(event: string, raw: unknown): Record<string, unknown> | null {
  const schema = (AUDIT_DETAIL_SCHEMAS as Record<string, z.ZodObject<z.ZodRawShape>>)[event];
  if (!schema || typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema.shape)) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const parsed = field.safeParse((raw as Record<string, unknown>)[key]);
    if (parsed.success && parsed.data !== undefined) clean[key] = parsed.data;
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

/**
 * Keep only what satisfies the schema. A mandatory field that fails (event,
 * outcome, actor_role) → `null` (nothing is written); an optional field that
 * fails is dropped to null; `detail` keeps only its allow-listed valid keys.
 */
export function sanitizeAuditEvent(input: unknown): AuditEvent | null {
  if (typeof input !== "object" || input === null) return null;
  const src = input as Record<string, unknown>;
  const base = auditEventSchema.pick({ event: true, outcome: true, actor_role: true }).safeParse(src);
  if (!base.success) return null;
  const out: Record<string, unknown> = { ...base.data };
  for (const key of OPTIONAL_FIELDS) {
    const parsed = auditEventSchema.shape[key].safeParse(src[key] ?? null);
    out[key] = parsed.success ? parsed.data : null;
  }
  out.detail = sanitizeDetail(base.data.event, src.detail);
  const final = auditEventSchema.safeParse(out);
  return final.success ? final.data : null;
}

// --- Route describers (task 3.3, §7.2-A8) ---------------------------------------------------

/** What `withAudit` hands a describer: parsed COPIES of the exchange, never the live objects. */
export interface AuditExchange {
  /** Request body as JSON, or `undefined` if it was not JSON. */
  request: unknown;
  /** Response status, or `null` when the handler threw (nothing was answered). */
  status: number | null;
  /** Response body as JSON, or `undefined`. */
  response: unknown;
}
/** `actor_role` and `vercel_id` are filled in by `withAudit`, not by the describer. */
export type AuditDescription = Omit<AuditEventInput, "actor_role" | "vercel_id">;
/** Pure: builds the event from the allow-list only. `null` → nothing is written. */
export type AuditDescriber = (exchange: AuditExchange) => AuditDescription | null;

/** The handler threw instead of answering: whatever it had done (a claim, a POST) is unknown. */
export const UNHANDLED_EXCEPTION_CODE = "unhandled_exception";

type CodeRule = { status: number | "4xx"; outcome: AuditOutcome };
const BLOCKED_502: CodeRule = { status: 502, outcome: "blocked" };
const SIIGO_REFUSED: CodeRule = { status: "4xx", outcome: "failed" };

/**
 * `POST /api/invoices` error code → outcome, valid only at the status the route
 * answers it with (any other status falls through to `uncertain`). One row per
 * code the route can return; a code not listed — or listed at another status —
 * is `uncertain`: the audit never claims more than the response proves.
 */
export const INVOICE_EMIT_CODE_OUTCOMES: Readonly<Record<string, CodeRule>> = {
  // Refused before the claim and before Siigo: nothing sent, nothing held.
  invalid_idempotency_key: { status: 400, outcome: "blocked" },
  total_mismatch: { status: 400, outcome: "blocked" },
  consultation_already_claimed: { status: 409, outcome: "blocked" },
  no_provet_invoice: { status: 409, outcome: "blocked" },
  ambiguous_consultation_invoice: { status: 409, outcome: "blocked" },
  consultation_fully_reversed: { status: 409, outcome: "blocked" },
  credit_note_confirmation_required: { status: 409, outcome: "blocked" },
  emission_not_started_time_budget: { status: 503, outcome: "blocked" },
  database_unavailable: { status: 503, outcome: "blocked" },
  // Provet reads / Siigo auth, before the claim (502). `request_timeout`,
  // `service_unavailable`, `invalid_payload` and `default` are NOT here: the
  // Siigo POST and its reconciliation answer them with 502 too, after the claim.
  missing_credentials: BLOCKED_502,
  missing_config: BLOCKED_502,
  auth_failed: BLOCKED_502,
  request_failed: BLOCKED_502,
  requests_limit: BLOCKED_502,
  parse_failed: BLOCKED_502,
  too_many_pages: BLOCKED_502,
  request_budget_exhausted: BLOCKED_502,
  // Claim parked in `unknown`: the document may exist.
  ambiguous_reconciliation: { status: 409, outcome: "uncertain" },
  reconciliation_truncated: { status: 409, outcome: "uncertain" },
  emission_time_budget_exhausted: { status: 504, outcome: "uncertain" },
  // Siigo refused the POST (4xx, errorTranslator codes): the route released the
  // claim — nothing was created. Not here, on purpose: `duplicated_document`/
  // `already_exists` (a document DOES exist), `invalid_payload` (also a Zod
  // failure reading a 2xx answer, claim `unknown`) and `default` (also a 4xx
  // from the reconciliation GET after an ambiguous POST).
  invalid_identification: SIIGO_REFUSED,
  invalid_total_payments: SIIGO_REFUSED,
  parameter_required: SIIGO_REFUSED,
  invalid_reference: SIIGO_REFUSED,
  invalid_date: SIIGO_REFUSED,
  invalid_payment: SIIGO_REFUSED,
  parameter_inactive: SIIGO_REFUSED,
  customer_settings: SIIGO_REFUSED,
  invalid_email: SIIGO_REFUSED,
  document_settings: SIIGO_REFUSED,
  invalid_value: SIIGO_REFUSED,
  invalid_document: SIIGO_REFUSED,
};

function invoiceEmitOutcome(status: number, code: string | null): AuditOutcome {
  // `requests_limit` has two statuses: the Provet 429 surfaces as 502 (row
  // above, before the claim); a Siigo POST 429 keeps its 429 → claim released.
  if (status === 429 && code === "requests_limit") return "failed";
  const rule = code !== null && Object.prototype.hasOwnProperty.call(INVOICE_EMIT_CODE_OUTCOMES, code)
    ? INVOICE_EMIT_CODE_OUTCOMES[code]
    : undefined;
  if (!rule) return "uncertain";
  const matches = rule.status === "4xx" ? status >= 400 && status < 500 : rule.status === status;
  return matches ? rule.outcome : "uncertain";
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * `invoice.emit` (§7.2-A1). Reads only ids, codes, the stamp status, the
 * history flag and the payment amounts; the sanitizer drops anything invalid.
 * A request that fails the route's own schema and got the route's schema
 * answer (Zod 400, or 500 for a body that is not JSON) → `blocked`.
 */
export const describeInvoiceEmit: AuditDescriber = ({ request, status, response }) => {
  const parsed = invoiceRequestSchema.safeParse(request);
  // Only from a request the route accepted: a refused one may carry any text.
  const base = {
    event: "invoice.emit",
    http_status: status,
    consultation_id: parsed.success ? parsed.data.consultationId : null,
    amount_cents: parsed.success ? parsed.data.payload.payments.reduce((sum, p) => sum + toCents(p.value), 0) : null,
  };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) {
    return {
      ...base,
      outcome: "ok",
      code: typeof body.status === "string" ? body.status : null,
      document_id: typeof body.id === "string" ? body.id : null,
      detail: {
        number: typeof body.number === "number" ? String(body.number) : undefined,
        persisted: asRecord(body.history).persisted,
      },
    };
  }
  const rawCode = asRecord(body.error).code;
  const code = typeof rawCode === "string" ? rawCode : null;
  // A request the route's schema refuses ends at its first step: the Zod 400,
  // or 500 `default` for a body that is not JSON. Anything else (e.g. the copy
  // could not be read) goes through the table like any other answer.
  const refusedAtSchema = !parsed.success &&
    ((status === 400 && code === "invalid_payload") || (status === 500 && code === "default"));
  return { ...base, outcome: refusedAtSchema ? "blocked" : invoiceEmitOutcome(status, code), code };
};
