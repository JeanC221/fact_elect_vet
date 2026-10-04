import { z } from "zod";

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
