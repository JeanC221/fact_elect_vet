import { z } from "zod";

/**
 * Task 3.11 — pure layer behind the admin «Auditoría» panel (same split as
 * `stalePendingAdmin.ts`): parsing, query building and wording live here; the
 * `.tsx` only renders and calls fetch. Mirrors `GET /api/audit-events` (3.10).
 */

const nullableText = z.string().nullable();

export const auditEventWireSchema = z.object({
  id: z.string().regex(/^[0-9]+$/),
  occurredAt: z.string().refine((s) => !Number.isNaN(new Date(s).getTime())),
  event: z.string().min(1),
  outcome: z.string().min(1),
  actorRole: z.string().min(1),
  httpStatus: z.number().int().nullable(),
  code: nullableText,
  consultationId: nullableText,
  documentId: nullableText,
  relatedId: nullableText,
  amountCents: z.number().nullable(),
  detail: z.record(z.unknown()).nullable(),
});

export const auditResponseSchema = z.object({
  events: z.array(auditEventWireSchema),
  count: z.number().int().nonnegative(),
  nextCursor: z.string().regex(/^[0-9]+$/).nullable(),
});

export type AuditEventWire = z.infer<typeof auditEventWireSchema>;
export type AuditResponse = z.infer<typeof auditResponseSchema>;

/** Event-prefix options for the filter (prefixes, per §7.2-A9). */
export const AUDIT_EVENT_FILTERS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Todos los eventos" },
  { value: "invoice", label: "Facturas" },
  { value: "annulment", label: "Anulaciones" },
  { value: "partial_credit_note", label: "Notas crédito parciales" },
  { value: "claim", label: "Liberaciones de factura" },
  { value: "credit_note_claim", label: "Liberaciones de nota crédito" },
  { value: "history", label: "Reparaciones de historial" },
  { value: "config", label: "Configuración" },
  { value: "auth", label: "Inicios de sesión" },
];

/** Null, not throw, on an unexpected body: it must never render as «Sin eventos». */
export function parseAuditResponse(raw: unknown): AuditResponse | null {
  const parsed = auditResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Query string for the route; empty filters are omitted (the route is `.strict()`). */
export function buildAuditQuery(
  filters: { event?: string; consultationId?: string },
  cursor?: string | null,
): string {
  const params = new URLSearchParams();
  if (filters.event) params.set("event", filters.event);
  const consultationId = filters.consultationId?.trim();
  if (consultationId) params.set("consultationId", consultationId);
  if (cursor) params.set("before", cursor);
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

/** Appends the next page; an overlapping id (a retry) is never shown twice. */
export function mergeAuditPages(current: AuditEventWire[], next: AuditEventWire[]): AuditEventWire[] {
  const seen = new Set(current.map((e) => e.id));
  return [...current, ...next.filter((e) => !seen.has(e.id))];
}

/** Colombian local time (the server stores UTC). */
export function formatAuditTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "America/Bogota",
    dateStyle: "short",
    timeStyle: "medium",
    hour12: false,
  }).format(d);
}

const OUTCOME_WORDS: Record<string, string> = {
  ok: "correcto",
  failed: "fallido",
  uncertain: "incierto",
  blocked: "bloqueado",
};
const ROLE_WORDS: Record<string, string> = {
  admin: "admin",
  employee: "empleado",
  anonymous: "anónimo",
  system: "sistema",
};

export function describeAuditOutcome(outcome: string): string {
  return OUTCOME_WORDS[outcome] ?? outcome;
}

export function describeAuditRole(role: string): string {
  return ROLE_WORDS[role] ?? role;
}

/** Tone key for the badge: unknown outcomes get the cautious one. */
export function auditOutcomeTone(outcome: string): "accepted" | "rejected" | "draft" {
  if (outcome === "ok") return "accepted";
  if (outcome === "failed" || outcome === "blocked") return "rejected";
  return "draft";
}

/** One line of context: consultation, document, amount, status, code. */
export function describeAuditContext(e: AuditEventWire): string {
  return [
    e.consultationId ? `consulta #${e.consultationId}` : null,
    e.documentId ? `documento ${e.documentId}` : null,
    e.relatedId ? `relacionado ${e.relatedId}` : null,
    e.amountCents !== null ? `$${(e.amountCents / 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : null,
    e.httpStatus !== null ? `HTTP ${e.httpStatus}` : null,
    e.code,
    e.detail ? Object.entries(e.detail).map(([k, v]) => `${k}: ${String(v)}`).join(", ") : null,
  ].filter(Boolean).join(" · ");
}

export function auditErrorMessage(status: number): string {
  if (status === 401) return "La sesión expiró. Vuelva a iniciar sesión.";
  if (status === 403) return "Se requiere rol de administrador para ver la auditoría.";
  if (status === 400) return "Los filtros de auditoría no son válidos.";
  if (status === 503) return "No se pudo leer el registro de auditoría. No se muestra una lista incompleta.";
  return "No se pudo consultar la auditoría.";
}
