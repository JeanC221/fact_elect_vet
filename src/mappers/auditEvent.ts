import { z } from "zod";
import { invoiceRequestSchema, INVOICE_ORIGINS } from "@/schemas/invoiceRequest";
import { creditNoteRequestSchema } from "@/schemas/creditNoteRequest";
import { partialCreditNoteRequestSchema } from "@/schemas/partialCreditNoteRequest";
import { consultationIdSchema } from "@/schemas/invoiceClaimRelease";
import { historyRepairBodySchema } from "@/schemas/historyRepair";
import { provetCreditNoteIdSchema } from "@/schemas/creditNoteClaimRelease";
import { toCents } from "@/schemas/provet";
import { MAX_REFUSED_FIELDS, refusedInvoiceRequest } from "@/mappers/auditRefusedInvoice";
import type { ReconcileCode } from "@/mappers/claimReconciliation";
import type { CreditNoteReadCode, DianDecision } from "@/mappers/dianStatus";
import { STAFF_ID_PATTERN } from "@/schemas/staffUser";
import { DIRECT_EMISSION_DISABLED_CODE, DIRECT_NOT_ELIGIBLE_CODE } from "@/services/directEmission";
import { puestoShape } from "@/mappers/auditPuesto";

/**
 * Audit event (task 3.2, docs/AUDIT_REPORT.md §7.2-A) — pure, side-effect free.
 *
 * `auditEventSchema` mirrors the CHECK constraints of `docs/sql/SQL_T3_auditoria.sql`
 * (event regex/length, outcome and actor_role enums, column lengths).
 * `detail` is a closed per-event allow-list (§7.2-A1/A2): any other key — email,
 * identification, name, message, … — is dropped before the INSERT, never stored.
 */

export const AUDIT_OUTCOMES = ["ok", "failed", "uncertain", "blocked"] as const;
export const AUDIT_ACTOR_ROLES = ["admin", "employee", "mapper", "anonymous", "system"] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];
export type AuditActorRole = (typeof AUDIT_ACTOR_ROLES)[number];

const shortText = z.string().min(1).max(100);
const bool = z.boolean();
const count = z.number().int().min(0);
const isoInstant = z.string().datetime({ offset: true });

/** Task 6.7 — what started a reconciliation pass (§8.2-E/F/G). */
export const RECONCILE_TRIGGERS = ["cron", "queue", "admin"] as const;
export type ReconcileTrigger = (typeof RECONCILE_TRIGGERS)[number];
/** Task 11.12 — `dian.refresh` also runs from a row's «Consultar DIAN» button (`manual`); no other event does. */
export const DIAN_REFRESH_TRIGGERS = [...RECONCILE_TRIGGERS, "manual"] as const;
export type DianRefreshTrigger = (typeof DIAN_REFRESH_TRIGGERS)[number];

/** `code` of `claim.reconcile`: the §8.2-D table plus 6.6's extra codes, nothing else. */
export const CLAIM_RECONCILE_CODES = [
  "emitted", "ambiguous", "absent", "released", "absent_proven", "annulled", "annulment_unconfirmed",
  "annulment_released", "truncated", "error", "claim_changed", "unreliable_start", "document_seen", "not_eligible",
] as const satisfies readonly ReconcileCode[];

/** `code` of `ops.reconcile_run`: why the pass ended early; `null` = it ran to the end. */
export const RECONCILE_RUN_CODES = ["database_unavailable", "deadline", "siigo_cap", "siigo_error", "siigo_auth"] as const;
export type ReconcileRunCode = (typeof RECONCILE_RUN_CODES)[number];

/**
 * Task 11.8 — `code` of `dian.refresh`: 11.4's decision, or why the document's
 * read did not reach a decision (404, the row moved, the pass was cut on it);
 * 11.9 — or why a credit note's acceptance did not close its claim.
 */
export const DIAN_REFRESH_CODES = [
  "accepted", "rejected", "accepted_without_cufe", "regression_on_accepted", "annulled_final", "stamp_absent",
  "unknown_status", "already_accepted", "already_rejected", "still_draft",
  "not_found", "row_changed", "siigo_error", "deadline", "database_unavailable",
  "claim_unchanged", "cap_exceeded", "cap_unproven",
] as const satisfies readonly (DianDecision["code"] | "not_found" | "row_changed" | ReconcileRunCode | CreditNoteReadCode)[];

/** Events whose `code` is a closed list: any other value is dropped to null. */
export const AUDIT_CODE_ALLOWLISTS: Readonly<Record<string, readonly string[]>> = {
  "claim.reconcile": CLAIM_RECONCILE_CODES,
  "ops.reconcile_run": RECONCILE_RUN_CODES,
  "dian.refresh": DIAN_REFRESH_CODES,
  "invoice.vat_check": ["match", "mismatch", "no_provet_rows", "provet_vat_missing", "siigo_taxes_missing"],
};

/** Allowed `detail` keys per event (§7.2-A1). Events not listed carry no `detail`. */
export const AUDIT_DETAIL_SCHEMAS = {
  // E.2 — `origin`: which button sent it (§22.6); declared by the browser, for measuring only.
  // 2026-12-17 — `fields`: the paths a schema refusal named (`auditRefusedInvoice.ts`), never values.
  "invoice.emit": z.object({ number: shortText, persisted: bool, reconciled: bool, origin: z.enum(INVOICE_ORIGINS), fields: z.array(shortText).min(1).max(MAX_REFUSED_FIELDS) }).partial().strict(),
  // F.8 — the hand-made Siigo FVs the user checked before emitting anyway (FV numbers only, never the customer).
  "invoice.external_match_confirmed": z.object({ matches: z.array(shortText).min(1).max(50), origin: z.enum(INVOICE_ORIGINS) }).partial().strict(),
  // Post-emission VAT cross-check (`vatCrossCheck.ts`): Σ VAT of Provet vs Σ VAT Siigo returned, in cents. Amounts only.
  "invoice.vat_check": z.object({ provetVatCents: z.number().int().safe(), siigoVatCents: z.number().int().safe() }).partial().strict(),
  "annulment.emit": z.object({ persisted: bool, annulledOriginal: bool }).partial().strict(),
  "partial_credit_note.emit": z.object({ persisted: bool }).partial().strict(),
  "claim.admin_release": z.object({ previousStatus: shortText }).partial().strict(),
  "credit_note_claim.admin_release": z.object({ previousStatus: shortText }).partial().strict(),
  // `trigger`/`persistent` only on the reconciliation pass's repairs (6.12): `persistent` is what its backoff counts.
  "history.repair": z.object({ kind: shortText, trigger: z.enum(RECONCILE_TRIGGERS), persistent: bool }).partial().strict(),
  "config.catalog_mapping": z.object({ versionFrom: count, versionTo: count }).partial().strict(),
  "config.emission_mode": z.object({ from: z.enum(["sandbox", "production"]).nullable(), to: z.enum(["sandbox", "production"]) }).partial().strict(),
  // F.1 — the billing cutoff before and after the save (`from` null = there was none).
  "config.billing_start": z.object({ from: isoInstant.nullable(), to: isoInstant }).partial().strict(),
  "auth.login": z.object({ role: z.enum(["admin", "employee", "mapper"]) }).partial().strict(),
  "auth.login_failed": z.object({ count: z.number().int().min(1) }).partial().strict(),
  // Task 8.4 — `scripts/usuarios.ts`: the new user's role. The other `staff.*` events carry no detail
  // (the affected user's id goes in `related_id`; never their email or name).
  "staff.user_created": z.object({ role: z.enum(["admin", "employee", "mapper"]) }).partial().strict(),
  "claim.reconcile": z
    .object({ previousStatus: shortText, absentCount: count, trigger: z.enum(RECONCILE_TRIGGERS), persisted: bool })
    .partial()
    .strict(),
  "ops.reconcile_run": z
    .object({
      trigger: z.enum(RECONCILE_TRIGGERS), candidates: count, decided: count, skipped: count, siigoRequests: count,
      // Task 11.8 — only when the DIAN phase ran after the claims.
      dianChecked: count, dianSiigoRequests: count, dianStop: z.enum(RECONCILE_RUN_CODES),
    })
    .partial()
    .strict(),
  // Task 11.8 — one per document read. Never the text of `/stamp/errors` (it may carry customer data; it lives in `invoices`).
  "dian.refresh": z
    .object({
      // 50 code points, as `dian_status_raw` (`char_length`): `.max()` counts UTF-16 units and would drop an emoji status.
      previousStatus: z.enum(["Draft", "Rejected"]), statusRaw: z.string().min(1).refine((s) => Array.from(s).length <= 50),
      trigger: z.enum(DIAN_REFRESH_TRIGGERS),
      kind: z.enum(["invoice", "credit_note", "partial_credit_note"]),
    })
    .partial()
    .strict(),
  // Task 6.8 — the endpoint's throttle slot, written before a cron/admin pass (`reconcileThrottle.ts`).
  "ops.reconcile_start": z.object({ trigger: z.enum(RECONCILE_TRIGGERS) }).partial().strict(),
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
  detail: z.record(z.string(), z.unknown()).nullable(),
  vercel_id: z.string().min(1).max(200).nullable(),
  // T8 (8.7): the `staff_users.id` of the person who acted; `null` = shared login, anonymous or system.
  actor_user_id: z.string().regex(STAFF_ID_PATTERN).transform((id) => id.toLowerCase()).nullable(),
});

export type AuditEvent = z.infer<typeof auditEventSchema>;
/** What callers pass in: optional fields default to null. */
export type AuditEventInput = Pick<AuditEvent, "event" | "outcome" | "actor_role"> &
  Partial<Omit<AuditEvent, "event" | "outcome" | "actor_role">>;

const OPTIONAL_FIELDS = [
  "http_status", "code", "consultation_id", "document_id", "related_id", "amount_cents", "vercel_id", "actor_user_id",
] as const;

function sanitizeDetail(event: string, raw: unknown): Record<string, unknown> | null {
  const schema = (AUDIT_DETAIL_SCHEMAS as Record<string, z.ZodObject<Record<string, z.ZodType>>>)[event];
  if (!schema || typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, field] of Object.entries({ ...schema.shape, ...puestoShape(event) })) {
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
  const codes = Object.prototype.hasOwnProperty.call(AUDIT_CODE_ALLOWLISTS, base.data.event) ? AUDIT_CODE_ALLOWLISTS[base.data.event] : null;
  if (codes && !codes.includes(out.code as string)) out.code = null;
  out.detail = sanitizeDetail(base.data.event, src.detail);
  const final = auditEventSchema.safeParse(out);
  return final.success ? final.data : null;
}

// --- Route describers (task 3.3, §7.2-A8) ---------------------------------------------------

/** What `withAudit` hands a describer: parsed COPIES of the exchange, never the live objects. */
export interface AuditExchange {
  /** Request body as JSON, or `undefined` if it was not JSON. */
  request: unknown;
  /** Query parameters of the request URL — the FIRST value per key, as `searchParams.get` reads it. */
  query?: Readonly<Record<string, string>>;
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
  // Task 10.12 — app codes (never Siigo's): the item guard against the saved mapping.
  unmapped_item: { status: 400, outcome: "blocked" },
  item_taxes_mismatch: { status: 400, outcome: "blocked" },
  // Task 10.14 — `stamp.send` ≠ the stored emission mode; the stored mode unreadable/corrupt.
  emission_mode_mismatch: { status: 400, outcome: "blocked" }, customer_id_only_disabled: { status: 400, outcome: "blocked" }, // + Plan CE · CE2 (switch off)
  // E.2 — the direct button's own refusals, before anything is read: `netConfirmed` from it; the server switch off.
  [DIRECT_NOT_ELIGIBLE_CODE]: { status: 400, outcome: "blocked" },
  [DIRECT_EMISSION_DISABLED_CODE]: { status: 409, outcome: "blocked" },
  config_corrupt: { status: 503, outcome: "blocked" },
  // F.3 — the billing cutoff: Producción without one, a sale finalized before it (or without a readable date), `app_settings` without its row.
  billing_start_missing: { status: 409, outcome: "blocked" },
  before_billing_start: { status: 409, outcome: "blocked" },
  settings_missing: { status: 503, outcome: "blocked" },
  // F.8a — the live Siigo search found an FV the request did not confirm.
  external_invoice_match: { status: 409, outcome: "blocked" },
  // F.8 — more FVs than one confirmation may carry; the live search could not be trusted.
  external_invoice_match_too_many: { status: 409, outcome: "blocked" },
  external_check_unavailable: { status: 503, outcome: "blocked" },
  consultation_already_claimed: { status: 409, outcome: "blocked" },
  queue_row_dismissed: { status: 409, outcome: "blocked" }, // Plan V · V3.3 — «Ya está en Siigo»; before the claim, or after it with the claim released
  no_provet_invoice: { status: 409, outcome: "blocked" },
  ambiguous_consultation_invoice: { status: 409, outcome: "blocked" },
  consultation_fully_reversed: { status: 409, outcome: "blocked" },
  credit_note_confirmation_required: { status: 409, outcome: "blocked" },
  emission_not_started_time_budget: { status: 503, outcome: "blocked" },
  database_unavailable: { status: 503, outcome: "blocked" },
  // P4/A2 T6 — the payload's payment mode against the saved one; the saved one unreadable.
  payment_mode_changed: { status: 409, outcome: "blocked" },
  missing_emission_setting: { status: 409, outcome: "blocked" },
  payment_mode_unavailable: { status: 503, outcome: "blocked" },
  emission_setting_mismatch: { status: 409, outcome: "blocked" }, // Plan PC · PC2 — comprobante/vendedor vs the saved ones
  // Provet reads / Siigo auth, before the claim (502). `request_timeout`,
  // `service_unavailable`, `invalid_payload` and `default` are NOT here: the
  // Siigo POST answers them with 502 too, after the claim. (A failed
  // reconciliation lookup is `emission_unverified` since task 6.3.)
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
  emission_unverified: { status: 502, outcome: "uncertain" },
  // Siigo refused the POST (4xx, errorTranslator codes): the route released the
  // claim — nothing was created. Not here, on purpose: `duplicated_document`/
  // `already_exists` (a document DOES exist), `invalid_payload` (also a Zod
  // failure reading a 2xx answer, claim `unknown`) and `default` (until task
  // 6.3 also a 4xx from the reconciliation GET with the claim wrongly
  // released; kept out so older audit rows and new ones read alike).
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
  // Two statuses: `requests_limit` (Provet 429 → 502, row above; a Siigo POST 429 keeps its 429 → claim released) and
  // `missing_emission_setting` (409 credit form, T6; 503 comprobante/vendedor absent, PC2 — both before the claim).
  if (status === 429 && code === "requests_limit") return "failed";
  if (status === 503 && code === "missing_emission_setting") return "blocked";
  const rule = code !== null && Object.prototype.hasOwnProperty.call(INVOICE_EMIT_CODE_OUTCOMES, code) ? INVOICE_EMIT_CODE_OUTCOMES[code] : undefined;
  if (!rule) return "uncertain";
  const matches = rule.status === "4xx" ? status >= 400 && status < 500 : rule.status === status;
  return matches ? rule.outcome : "uncertain";
}

/** Σ payments of a validated payload, in cents. */
const paymentsCents = (payments: readonly { value: number }[]): number =>
  payments.reduce((sum, p) => sum + toCents(p.value), 0);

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
  // A refused request may carry any text: only its strictly-valid key and the refused paths (2026-12-17).
  const refused = parsed.success ? null : refusedInvoiceRequest(request, parsed.error);
  const base = {
    event: "invoice.emit",
    http_status: status,
    consultation_id: parsed.success ? parsed.data.documentKey : refused!.documentKey, // V2.3 — the claim's key, not the Provet consultation
    amount_cents: parsed.success ? paymentsCents(parsed.data.payload.payments) : null,
  };
  // E.2 (§22.6) — on every answer to a valid request, `blocked` included; absent in the request = `drawer`.
  const origin = parsed.success ? parsed.data.origin : undefined;
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE, detail: { origin } };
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
        origin,
      },
    };
  }
  const code = errorCode(body);
  return {
    ...base,
    outcome: refusedAtSchema(parsed.success, status, code) ? "blocked" : invoiceEmitOutcome(status, code),
    code,
    detail: refused?.fields.length ? { origin, fields: refused.fields } : { origin },
  };
};

/**
 * A request the route's schema refuses ends at its first step: the Zod 400, or
 * 500 `default` for a body that is not JSON. Anything else (e.g. the copy could
 * not be read) goes through the route's table like any other answer.
 */
function refusedAtSchema(requestValid: boolean, status: number, code: string | null): boolean {
  return !requestValid && ((status === 400 && code === "invalid_payload") || (status === 500 && code === "default"));
}

const errorCode = (body: Record<string, unknown>): string | null => {
  const raw = asRecord(body.error).code;
  return typeof raw === "string" ? raw : null;
};

// --- Credit notes (task 3.4) ---------------------------------------------------------------

/**
 * How a credit-note route's error answer maps to an outcome. Unlike the
 * invoice route, both credit-note routes release their claim on EXACTLY the
 * 4xx that `provablyCreatedNothing` accepts, and nothing else they answer
 * after the claim is a 4xx with another code — so "4xx, not listed below" is
 * `failed` without a closed list of Siigo's (open-ended) validation codes.
 */
export interface CreditNoteEmitRules {
  /** Refused before the claim and before Siigo, valid only at these statuses (any other → `uncertain`). */
  blocked: Readonly<Record<string, readonly number[]>>;
  /** Never `failed`, whatever the status: a document may exist, or the claim was kept. */
  uncertain: readonly string[];
  /** Any other code at this status was answered before the claim. */
  blockedStatus?: number;
}

/**
 * The session guard's own refusal (`routeAuthz.ts`): recorded only when the
 * session verified as `withAudit` began and the guard then refused it.
 */
const GUARD_REFUSALS = { unauthorized: [401], forbidden: [403] } as const;

export function creditNoteOutcome(rules: CreditNoteEmitRules, status: number, code: string | null): AuditOutcome {
  if (code === null || rules.uncertain.includes(code)) return "uncertain";
  if (Object.prototype.hasOwnProperty.call(rules.blocked, code)) {
    return rules.blocked[code].includes(status) ? "blocked" : "uncertain";
  }
  if (status >= 400 && status < 500) return "failed";
  return status === rules.blockedStatus ? "blocked" : "uncertain";
}

/**
 * `POST /api/credit-notes`. Its 4xx after the claim: a Siigo POST refusal
 * (claim released → `failed`), or a reconciliation GET that failed — whose
 * errors only ever carry `default`/`invalid_payload`/`service_unavailable`/
 * `request_timeout` (`creditNoteReconciliation.ts`) and keep the claim
 * `annulling`. A 502 is NOT blocked by default: the POST's own error, re-thrown
 * after a reconciliation that found nothing, and a reconciliation that failed
 * both answer 502 with the same codes.
 */
export const ANNULMENT_EMIT_RULES: CreditNoteEmitRules = {
  blocked: {
    ...GUARD_REFUSALS,
    credit_note_settings_unavailable: [503],
    missing_credit_note_document_type: [409],
    credit_note_source_unavailable: [502, 503],
    credit_note_not_started_time_budget: [503],
    credit_note_source_unverified: [409],
    credit_note_source_mismatch: [409],
    source_not_accepted: [409],
    annulment_blocked_by_credit_note: [409],
    annulment_invoice_mismatch: [409],
    annulment_not_allowed: [409],
    // P4/A2 T4 — the credit-mode block, before any POST (claim left `emitted`).
    credit_mode_invoice: [409],
    credit_mode_unknown: [409],
    // Siigo auth runs only before the claim; a SiigoAuthError has no status → 502.
    missing_credentials: [502],
    auth_failed: [502],
  },
  uncertain: [
    "default", // also every 4xx of the reconciliation GET
    "invalid_payload", // also a 2xx answer Zod could not read (POST sent)
    "duplicated_document",
    "already_exists",
    "ambiguous_reconciliation",
    "reconciliation_truncated",
    "annulment_time_budget_exhausted",
  ],
};

/**
 * `POST /api/partial-credit-notes`. No reconciliation: after the claim it only
 * answers a released-claim 4xx (Siigo refused), 502 `credit_note_unknown` or
 * 504 `credit_note_time_budget_exhausted`. Every other 502 is a Provet read or
 * the Siigo auth, both before the claim.
 */
export const PARTIAL_CREDIT_NOTE_EMIT_RULES: CreditNoteEmitRules = {
  blocked: {
    ...GUARD_REFUSALS,
    invalid_idempotency_key: [400],
    reason_not_allowed: [400],
    // Task 10.23 — the item guard against the saved mapping, and its read, before Provet.
    unmapped_item: [400],
    item_taxes_mismatch: [400],
    database_unavailable: [503],
    credit_note_not_found: [404],
    credit_note_invalid: [409],
    full_reversal_use_annulment: [409],
    payload_mismatch: [409],
    credit_note_precondition: [409],
    credit_note_already_claimed: [409],
    credit_note_exceeds_invoice: [409],
    credit_mode_invoice: [409], // P4/A2 T4 — refused inside the claim transaction; nothing claimed.
    credit_mode_unknown: [409],
    credit_note_not_started_time_budget: [503],
  },
  uncertain: ["credit_note_unknown", "credit_note_time_budget_exhausted", "duplicated_document", "already_exists"],
  blockedStatus: 502,
};

/** The response of a created credit note: Siigo's id + DIAN status, and the history write. */
function creditNoteCreated(body: Record<string, unknown>) {
  return {
    outcome: "ok" as const,
    // `Rejected`/`Draft` are still `ok`: the document exists; the DIAN verdict is the code.
    code: typeof body.status === "string" ? body.status : null,
    document_id: typeof body.id === "string" ? body.id : null,
  };
}

/**
 * `annulment.emit` (§7.2-A1): the credit note's id, the invoice it voids as
 * `related_id`, `persisted` and whether the original row became `Annulled`.
 */
export const describeAnnulmentEmit: AuditDescriber = ({ request, status, response }) => {
  const parsed = creditNoteRequestSchema.safeParse(request);
  const base = {
    event: "annulment.emit",
    http_status: status,
    consultation_id: parsed.success ? parsed.data.consultationId : null,
    related_id: parsed.success ? parsed.data.invoiceId : null,
  };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) {
    const history = asRecord(body.history);
    return {
      ...base,
      ...creditNoteCreated(body),
      detail: {
        persisted: history.persisted,
        // `recordAnnulment` answers the original's new row, or null when it was not marked.
        annulledOriginal: "annulledOriginal" in history ? history.annulledOriginal !== null : undefined,
      },
    };
  }
  const code = errorCode(body);
  const outcome = refusedAtSchema(parsed.success, status, code) ? "blocked" : creditNoteOutcome(ANNULMENT_EMIT_RULES, status, code);
  return { ...base, outcome, code };
};

/**
 * `partial_credit_note.emit` (§7.2-A1): the credit note's id, the Provet
 * credit note it mirrors as `related_id`, its amount and `persisted`. The
 * amount is Σ payments of the payload, recorded only past `blocked`: the route
 * claims (and so answers anything but `blocked`) only after checking that sum
 * against Provet to the cent; a refused request keeps the client's figure out.
 * The request carries no consultation: it is the one the route re-derived
 * from Provet, read from the stored history row — so only on a 200.
 */
export const describePartialCreditNoteEmit: AuditDescriber = ({ request, status, response }) => {
  const parsed = partialCreditNoteRequestSchema.safeParse(request);
  const base = {
    event: "partial_credit_note.emit",
    http_status: status,
    consultation_id: null as string | null,
    related_id: parsed.success ? parsed.data.provetCreditNoteId : null,
    amount_cents: parsed.success ? paymentsCents(parsed.data.payload.payments) : null,
  };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) {
    const history = asRecord(body.history);
    const consultationId = asRecord(history.entry).consultationId;
    return {
      ...base,
      ...creditNoteCreated(body),
      consultation_id: typeof consultationId === "string" ? consultationId : null,
      detail: { persisted: history.persisted },
    };
  }
  const code = errorCode(body);
  const outcome = refusedAtSchema(parsed.success, status, code) ? "blocked" : creditNoteOutcome(PARTIAL_CREDIT_NOTE_EMIT_RULES, status, code);
  return { ...base, outcome, code, amount_cents: outcome === "blocked" ? null : base.amount_cents };
};

// --- Admin claim releases (task 3.5) --------------------------------------------------------

/** The session guard's refusals, recorded under their own code (both admin releases). */
const GUARD_RELEASE_REFUSALS = Object.fromEntries(
  Object.entries(GUARD_REFUSALS).map(([code, [status]]) => [code, { status, code }]),
);

/**
 * `DELETE /api/invoice-claims` error code → `code` recorded and outcome, valid
 * only at the status the route answers it with. `not_found`/`refused_emitted`/
 * `refused_unconfirmed` (11.9b) are the service's own outcomes (§7.2-A1): nothing was deleted. A 500 is
 * `uncertain`: the `DELETE` may have committed before the connection dropped.
 */
export const CLAIM_RELEASE_REFUSALS: Readonly<Record<string, { status: number; code: string }>> = {
  claim_not_found: { status: 404, code: "not_found" },
  claim_emitted: { status: 409, code: "refused_emitted" },
  claim_annulment_unconfirmed: { status: 409, code: "refused_unconfirmed" },
  claim_may_be_in_flight: { status: 409, code: "refused_in_flight" },
  claim_not_proven_absent: { status: 409, code: "refused_unproven" },
  invalid_consultation_id: { status: 400, code: "invalid_consultation_id" },
  ...GUARD_RELEASE_REFUSALS,
};

/**
 * `claim.admin_release` (§7.2-A1): the consultation (from the query, only if
 * the route's own schema accepts it), and on a release the invoice id and
 * status the deleted row held — `document_id` and `detail.previousStatus`.
 */
export const describeInvoiceClaimRelease: AuditDescriber = ({ query, status, response }) => {
  const parsed = consultationIdSchema.safeParse(query?.consultationId ?? "");
  const base = { event: "claim.admin_release", http_status: status, consultation_id: parsed.success ? parsed.data : null };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200 && body.released === true) {
    return {
      ...base,
      outcome: "ok",
      code: "released",
      document_id: typeof body.previousInvoiceId === "string" ? body.previousInvoiceId : null,
      detail: { previousStatus: body.previousStatus },
    };
  }
  const code = errorCode(body);
  const refusal = code !== null && Object.prototype.hasOwnProperty.call(CLAIM_RELEASE_REFUSALS, code)
    ? CLAIM_RELEASE_REFUSALS[code]
    : undefined;
  if (refusal && refusal.status === status) {
    return { ...base, outcome: "blocked", code: refusal.code };
  }
  return { ...base, outcome: "uncertain", code };
};

/**
 * `DELETE /api/credit-note-claims` error code → `code` recorded, valid only at
 * the status the route answers it with. `refused_resolved` is the service's
 * own outcome and covers every refusal: a `resolved` claim, and an `unknown`
 * (4.10) or `rejected` (11.9b) one pinned to a Siigo document. The 409 does not
 * tell them apart.
 */
export const CREDIT_NOTE_CLAIM_RELEASE_REFUSALS: Readonly<Record<string, { status: number; code: string }>> = {
  claim_not_found: { status: 404, code: "not_found" },
  claim_resolved: { status: 409, code: "refused_resolved" },
  claim_may_be_in_flight: { status: 409, code: "refused_in_flight" },
  invalid_credit_note_id: { status: 400, code: "invalid_credit_note_id" },
  ...GUARD_RELEASE_REFUSALS,
};

/**
 * `credit_note_claim.admin_release` (§7.2-A1): the Provet credit note
 * (`related_id`, from the query, only if the route's own schema accepts it);
 * on a release the original consultation, the Siigo document and the status
 * the deleted row held — read from the 200, never invented on a refusal.
 */
export const describeCreditNoteClaimRelease: AuditDescriber = ({ query, status, response }) => {
  const parsed = provetCreditNoteIdSchema.safeParse(query?.provetCreditNoteId ?? "");
  const base = { event: "credit_note_claim.admin_release", http_status: status, related_id: parsed.success ? parsed.data : null };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200 && body.released === true) {
    return {
      ...base,
      outcome: "ok",
      code: "released",
      consultation_id: typeof body.originalConsultationId === "string" ? body.originalConsultationId : null,
      document_id: typeof body.previousSiigoCreditNoteId === "string" ? body.previousSiigoCreditNoteId : null,
      detail: { previousStatus: body.previousStatus },
    };
  }
  const code = errorCode(body);
  const refusal = code !== null && Object.prototype.hasOwnProperty.call(CREDIT_NOTE_CLAIM_RELEASE_REFUSALS, code)
    ? CREDIT_NOTE_CLAIM_RELEASE_REFUSALS[code]
    : undefined;
  if (refusal && refusal.status === status) {
    return { ...base, outcome: "blocked", code: refusal.code };
  }
  return { ...base, outcome: "uncertain", code };
};

// --- Configuration changes (task 3.7) -------------------------------------------------------

/**
 * `PUT` error code → status it is answered with, per config route. Each is a
 * refusal before anything was written (`blocked`); a code listed at another
 * status, an unknown one, or a 500 (the write may have committed) is `uncertain`.
 */
export const CATALOG_MAPPING_REFUSALS: Readonly<Record<string, number>> = {
  invalid_payload: 400,
  version_conflict: 409,
  // P4/A2 T7: `credito` refused before the UPDATE (no id, an id the synced catalog lacks as an
  // active form with `due_date: true`, or that catalog unreadable); nothing was written.
  credit_payment_type_required: 400,
  credit_payment_type_invalid: 400,
  payment_catalog_unavailable: 503,
  // Rol «mapper»: the body changes something besides `items`; refused before the UPDATE, nothing written.
  mapping_scope_forbidden: 403,
  // Only after the guarded `UPDATE` matched no row (or the follow-up read failed): nothing was written.
  storage_unavailable: 503,
  ...Object.fromEntries(Object.entries(GUARD_REFUSALS).map(([code, [status]]) => [code, status])),
};
export const EMISSION_MODE_REFUSALS: Readonly<Record<string, number>> = {
  invalid_payload: 400, emission_mode_conflict: 409, config_corrupt: 503, // PC4: both rolled back, nothing written
  ...Object.fromEntries(Object.entries(GUARD_REFUSALS).map(([code, [status]]) => [code, status])),
};

function describeConfigRefusal(
  refusals: Readonly<Record<string, number>>,
  base: Omit<AuditDescription, "outcome">,
  status: number,
  body: Record<string, unknown>,
): AuditDescription {
  const code = errorCode(body);
  if (code !== null && Object.prototype.hasOwnProperty.call(refusals, code) && refusals[code] === status) {
    return { ...base, outcome: "blocked", code };
  }
  return { ...base, outcome: "uncertain", code };
}

/**
 * `config.catalog_mapping` (§7.2-A1): only the version the client edited
 * (`versionFrom`, from the request) and the one it produced (`versionTo`, from
 * the 200). The items, payments and the 409's `current` mapping are never read.
 */
export const describeCatalogMappingChange: AuditDescriber = ({ request, status, response }) => {
  const base = { event: "config.catalog_mapping", http_status: status };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  const versionFrom = asRecord(request).version;
  if (status === 200) {
    return { ...base, outcome: "ok", code: "saved", detail: { versionFrom, versionTo: body.version, ...paymentModeChange(body), ...directEmissionChange(body) } };
  }
  return describeConfigRefusal(CATALOG_MAPPING_REFUSALS, { ...base, detail: { versionFrom } }, status, body);
};

/** P4/A2 T7 (plan §2.3): previous and new payment mode / credit id, only when the 200 shows a change. */
function paymentModeChange(body: Record<string, unknown>): Record<string, unknown> {
  if (!("previousInvoicePaymentMode" in body)) return {};
  const from = { mode: body.previousInvoicePaymentMode, id: body.previousCreditPaymentTypeId ?? null };
  const to = { mode: body.invoicePaymentMode, id: body.creditPaymentTypeId ?? null };
  if (from.mode === to.mode && from.id === to.id) return {};
  return { paymentModeFrom: from.mode, paymentModeTo: to.mode, creditPaymentTypeIdFrom: from.id, creditPaymentTypeIdTo: to.id };
}

/** Plan D · D3b (§2.2): the «Facturar directo» switch before and after, only when the 200 shows a change. */
const directEmissionChange = (b: Record<string, unknown>) => (!("previousDirectEmissionEnabled" in b) || b.previousDirectEmissionEnabled === b.directEmissionEnabled ? {} : { directEmissionFrom: b.previousDirectEmissionEnabled, directEmissionTo: b.directEmissionEnabled });

/** `config.emission_mode` (§7.2-A1, PC4): the mode before (`null` = no row) and after, as the 200 echoes them. */
export const describeEmissionModeChange: AuditDescriber = ({ status, response }) => {
  const base = { event: "config.emission_mode", http_status: status };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) return { ...base, outcome: "ok", code: "saved", detail: { from: body.previousMode, to: body.mode } };
  return describeConfigRefusal(EMISSION_MODE_REFUSALS, base, status, body);
};

/** F.1 — `PUT /api/settings/billing-start`. Its 500 (`storage_error`) may have committed: `uncertain`. */
export const BILLING_START_REFUSALS: Readonly<Record<string, number>> = {
  invalid_payload: 400,
  billing_start_out_of_range: 400,
  billing_start_conflict: 409,
  // `row_missing`: the locked read found no row. `storage_unavailable`: failed before the COMMIT, rolled back.
  settings_missing: 503,
  storage_unavailable: 503,
  ...Object.fromEntries(Object.entries(GUARD_REFUSALS).map(([code, [status]]) => [code, status])),
};

/**
 * `config.billing_start` (F.1, §19.2-A): the cutoff before and after, as the
 * 200 echoes them. A refusal keeps only the value that was asked for (in UTC).
 */
export const describeBillingStartChange: AuditDescriber = ({ request, status, response }) => {
  const base = { event: "config.billing_start", http_status: status };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200) {
    return { ...base, outcome: "ok", code: "saved", detail: { from: body.previousBillingStartAt, to: body.billingStartAt } };
  }
  // Normalised as the 200 stores it, so one instant is one string in `detail`.
  const asked = isoInstant.safeParse(asRecord(request).billingStartAt);
  const detail = asked.success ? { to: new Date(asked.data).toISOString() } : undefined;
  return describeConfigRefusal(BILLING_START_REFUSALS, { ...base, detail }, status, body);
};

// --- History repair (task 3.8) --------------------------------------------------------------

/**
 * `POST /api/invoice-history/repair` error code → the status the route answers
 * it with. Each is a refusal that wrote nothing (`blocked`); a code listed at
 * another status or an unknown one is `uncertain`.
 */
export const HISTORY_REPAIR_REFUSALS: Readonly<Record<string, number>> = {
  invalid_payload: 400,
  history_repair_not_found: 404,
  history_repair_not_repairable: 409,
  history_repair_mismatch: 409,
  history_repair_claim_changed: 409,
  ...Object.fromEntries(Object.entries(GUARD_REFUSALS).map(([code, [status]]) => [code, status])),
};

/**
 * `history.repair` (§7.2-A1): the document (from the request only if the
 * route's schema accepts it; on a 200 from the stored row), the consultation
 * and, when a row was written, the deduced `kind`. 200 → `repaired` or
 * `already_present`. A Siigo failure (502/504) rolled back → `failed`; a 500
 * (database, unreadable body) may have committed → `uncertain`.
 */
export const describeHistoryRepair: AuditDescriber = ({ request, status, response }) => {
  const parsed = historyRepairBodySchema.safeParse(request);
  const base = { event: "history.repair", http_status: status, document_id: parsed.success ? parsed.data.documentId : null };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  if (status === 200 && (body.outcome === "repaired" || body.outcome === "already_present")) {
    const entry = asRecord(body.entry);
    return {
      ...base,
      outcome: "ok",
      code: body.outcome,
      document_id: typeof entry.invoiceId === "string" ? entry.invoiceId : base.document_id,
      consultation_id: typeof entry.consultationId === "string" ? entry.consultationId : null,
      ...(body.outcome === "repaired" ? { detail: { kind: body.kind } } : {}),
    };
  }
  const code = errorCode(body);
  if (code !== null && Object.prototype.hasOwnProperty.call(HISTORY_REPAIR_REFUSALS, code) && HISTORY_REPAIR_REFUSALS[code] === status) {
    return { ...base, outcome: "blocked", code };
  }
  return { ...base, outcome: status === 502 || status === 504 ? "failed" : "uncertain", code };
};

// --- Soft edit lock (task 5.6, §9.2-E) ------------------------------------------------------

/**
 * `queue.edit_takeover`: a workstation displaced another one's live soft lock
 * («Continuar de todos modos»). Only that is recorded — heartbeats, releases,
 * refusals and a takeover that found nobody to displace are noise (§9.2-E). The
 * consultation comes from the response (the route echoes the id it validated);
 * the lock is advisory, so there is no `blocked`/`failed` to record. A takeover
 * that threw, or whose 503 `edit_lock_unavailable` abandoned a transaction that
 * may still commit, is `uncertain`.
 */
export const describeEditTakeover: AuditDescriber = ({ request, query, status, response }) => {
  if (query?.release === "1" || asRecord(request).takeover !== true) return null;
  const base = { event: "queue.edit_takeover", http_status: status };
  if (status === null) return { ...base, outcome: "uncertain", code: UNHANDLED_EXCEPTION_CODE };
  const body = asRecord(response);
  const parsed = consultationIdSchema.safeParse(body.consultationId);
  const consultation_id = parsed.success ? parsed.data : null;
  if (status === 503 && errorCode(body) === "edit_lock_unavailable") {
    return { ...base, outcome: "uncertain", code: "edit_lock_unavailable", consultation_id };
  }
  if (status !== 200 || body.held !== true || body.tookOver !== true) return null;
  return { ...base, outcome: "ok", code: "taken_over", consultation_id };
};

// --- Login (task 3.9, §7.2-A1/A5/A8) --------------------------------------------------------

/**
 * `auth.login` (§7.2-A1): only the role that signed in. Never the email, its
 * hash, the IP or the user-agent — the event has no field that could carry them.
 * Failures are not described here: they go to the per-instance aggregator
 * (`recordLoginFailure`), one row per minute at most, since anyone can send them.
 */
export function describeLogin(role: "admin" | "employee" | "mapper", userId: string | null): AuditEventInput {
  return { event: "auth.login", outcome: "ok", actor_role: role, detail: { role }, actor_user_id: userId };
}

/**
 * T8 (8.8, §13.2-H) — `staff.password_changed`: the person changed their own
 * password at `/settings/password`. No `detail`: who is in `actor_user_id`
 * and, like the other `staff.*` events, `related_id` (the affected user). A
 * failed attempt is not described: the login rate limit counts it.
 */
export function describePasswordChanged(role: "admin" | "employee" | "mapper", userId: string): AuditEventInput {
  return {
    event: "staff.password_changed",
    outcome: "ok",
    actor_role: role,
    actor_user_id: userId,
    related_id: userId,
  };
}
