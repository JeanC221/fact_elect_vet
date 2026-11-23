import { z } from "zod";
import { documentRefText, normalizeDocumentFilter } from "@/mappers/documentNumberView";

/**
 * Task 3.11 — pure layer behind the admin «Auditoría» panel (same split as `stalePendingAdmin.ts`):
 * parsing, query building and wording live here; the `.tsx` only renders. Mirrors `GET /api/audit-events` (3.10).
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
  detail: z.record(z.string(), z.unknown()).nullable(),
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
  { value: "claim", label: "Desbloqueos de factura" },
  { value: "credit_note_claim", label: "Desbloqueos de nota crédito" },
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
  const consultationId = normalizeDocumentFilter(filters.consultationId ?? "");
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
    e.consultationId ? documentRefText(e.consultationId) : null,
    e.documentId ? `documento ${e.documentId}` : null,
    e.relatedId ? `relacionado ${e.relatedId}` : null,
    e.amountCents !== null ? `$${(e.amountCents / 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : null,
    e.httpStatus !== null ? `HTTP ${e.httpStatus}` : null,
    e.code,
    e.detail ? Object.entries(e.detail).map(([k, v]) => `${k}: ${String(v)}`).join(", ") : null,
  ].filter(Boolean).join(" · ");
}

/**
 * T14 14.18b (AD-10) — nombre en español de cada evento. Solo se muestra: los ids de `auditEvent.ts` no se tocan
 * (son lo que se guarda y se filtra). Un evento nuevo sin entrada se muestra con su id.
 */
export const AUDIT_EVENT_LABELS: Readonly<Record<string, string>> = {
  "invoice.emit": "Factura emitida",
  "invoice.vat_check": "Revisión del IVA (Siigo contra Provet)",
  "annulment.emit": "Factura anulada",
  "partial_credit_note.emit": "Nota crédito parcial emitida",
  "claim.admin_release": "Consulta desbloqueada",
  "credit_note_claim.admin_release": "Devolución desbloqueada",
  "claim.reconcile": "Revisión de un bloqueo en Siigo",
  "claim.fence_miss": "Respuesta de Siigo sin consulta que actualizar",
  "credit_note_claim.fence_miss": "Respuesta de Siigo sin devolución que actualizar",
  "ops.reconcile_start": "Inicio de la revisión automática",
  "ops.reconcile_run": "Revisión automática de bloqueos",
  "dian.refresh": "Consulta del estado ante la DIAN",
  "history.repair": "Documento agregado al historial",
  "config.catalog_mapping": "Cambio del catálogo",
  "config.emission_mode": "Cambio de modo de emisión",
  "queue.edit_takeover": "Edición tomada por otro equipo",
  "auth.login": "Inicio de sesión",
  "auth.login_failed": "Inicio de sesión fallido",
  "staff.password_changed": "Cambio de contraseña",
  "staff.user_created": "Usuario creado",
  "invoice.receipt_confirmed": "Recibo de abono marcado como hecho",
};

export function describeAuditEvent(event: string): string {
  return AUDIT_EVENT_LABELS[event] ?? event;
}

const OUTCOME_LABELS: Record<string, string> = { ok: "Correcto", failed: "Fallido", uncertain: "Sin confirmar", blocked: "Bloqueado" };

/** Resultado para la insignia (con mayúscula inicial); uno desconocido se muestra tal cual. */
export function auditOutcomeLabel(outcome: string): string {
  return OUTCOME_LABELS[outcome] ?? outcome;
}

const ACTOR_LABELS: Record<string, string> = { admin: "administración", employee: "recepción", system: "sistema", anonymous: "sin sesión" };

/** Rol de quien actuó, como lo dice el personal («administración», no «admin»). */
export function auditActorLabel(role: string): string {
  return ACTOR_LABELS[role] ?? role;
}

/** «consulta #48230 · documento … · $ 310.000»: lo que el personal reconoce, sin HTTP ni claves internas. */
export function describeAuditSubject(e: AuditEventWire): string {
  return [
    e.consultationId ? documentRefText(e.consultationId) : null,
    e.documentId ? `documento ${e.documentId}` : null,
    e.relatedId ? `relacionado ${e.relatedId}` : null,
    e.amountCents !== null ? `$ ${(e.amountCents / 100).toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : null,
  ].filter(Boolean).join(" · ");
}

/** «HTTP 200 · refused_in_flight · persisted: true»: para soporte; va plegado. */
export function describeAuditTechnical(e: AuditEventWire): string {
  return [
    e.httpStatus !== null ? `HTTP ${e.httpStatus}` : null,
    e.code,
    e.detail ? Object.entries(e.detail).map(([k, v]) => `${k}: ${String(v)}`).join(", ") : null,
  ].filter(Boolean).join(" · ");
}

export function auditErrorMessage(status: number): string {
  if (status === 401) return "Su sesión venció. Vuelva a iniciar sesión.";
  if (status === 403) return "Esta sección es solo para administración.";
  if (status === 400) return "Revise los filtros: alguno no es válido.";
  if (status === 503) return "No se pudo leer el registro de auditoría. No se muestra una lista a medias.";
  return "No se pudo consultar la auditoría.";
}
