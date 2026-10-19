import { z } from "zod";
import { historyRepairNeedsReview } from "@/mappers/historyRepairOutcome";

/**
 * Pure layer behind the admin "Emisiones bloqueadas" panel.
 *
 * The component that renders this is a thin `.tsx`; everything decidable —
 * response parsing, status wording, and how each API failure is explained to
 * the admin — lives here so it is covered by the node-environment Vitest suite
 * (this repo has no jsdom/RTL, by convention: see the Task 5.1 note in
 * PROJECT_STATE.md).
 *
 * Why the panel exists at all: releasing a claim is the only way to unwedge a
 * consultation left `pending` by a dead lambda or `unknown` by a timeout, and
 * until now the only route to that was hand-written SQL against production.
 * SQL bypasses the one protection that matters — DELETE refuses to release an
 * `emitted` claim, because releasing it lets a second document be stamped at
 * the DIAN for an invoice that demonstrably exists. That has already happened
 * once on this project.
 */

/** Wire shape of GET /api/invoice-claims (claimedAt arrives as an ISO string). */
export const invoiceClaimWireSchema = z.object({
  consultationId: z.string().min(1),
  status: z.enum(["pending", "emitted", "unknown", "annulling", "annulled"]),
  invoiceId: z.string().nullable(),
  claimedAt: z.string().min(1),
  lastError: z.string().nullable(),
  /** Task 6.11 — null when the server could not read the reconciliation state. */
  reconcile: z
    .object({
      checkedAt: z.string().nullable(),
      absentCount: z.number().int().nonnegative(),
      firstAbsentAt: z.string().nullable(),
      absentProven: z.boolean(),
    })
    .nullish(),
});

export const heartbeatWireSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), lastRunAt: z.string().min(1), outcome: z.string(), code: z.string().nullable() }),
  z.object({ status: z.literal("none") }),
  z.object({ status: z.literal("unreadable") }),
]);
export type HeartbeatWire = z.infer<typeof heartbeatWireSchema>;

export const invoiceClaimsResponseSchema = z.object({
  claims: z.array(invoiceClaimWireSchema),
  count: z.number().int().nonnegative(),
  heartbeat: heartbeatWireSchema.optional(),
});

export type InvoiceClaimWire = z.infer<typeof invoiceClaimWireSchema>;
export type InvoiceClaimStatusWire = InvoiceClaimWire["status"];

/** Spanish label + severity tone for each claim state, for the status pill. */
export interface ClaimStatusPresentation {
  label: string;
  tone: "warning" | "danger" | "neutral";
  /** Whether the admin may attempt to release this claim from the UI. */
  releasable: boolean;
  hint: string;
}

const STATUS_PRESENTATION: Record<InvoiceClaimStatusWire, ClaimStatusPresentation> = {
  pending: {
    label: "En curso",
    tone: "warning",
    releasable: true,
    hint: "La emisión quedó en curso. Si ningún dispositivo está facturando esta consulta, el proceso murió a mitad de camino.",
  },
  unknown: {
    label: "Resultado desconocido",
    tone: "danger",
    releasable: true,
    hint: "Siigo falló de forma ambigua (timeout o 5xx). No hay prueba de que el documento NO se haya creado.",
  },
  annulling: {
    label: "Anulación en curso",
    tone: "warning",
    releasable: true,
    hint: "Se está emitiendo una nota crédito para esta consulta. Si ningún dispositivo la está anulando, el proceso murió a mitad de camino — verifique en Siigo Nube antes de liberar.",
  },
  emitted: {
    label: "Ya facturada",
    tone: "neutral",
    releasable: false,
    hint: "Esta consulta ya tiene factura. Para volver a facturarla, anúlela con una nota crédito.",
  },
  annulled: {
    label: "Anulada",
    tone: "neutral",
    releasable: false,
    hint: "La factura fue anulada con una nota crédito; la consulta ya puede volver a facturarse.",
  },
};

/**
 * Task 11.9b — an `annulling` with a reason is a credit note Siigo returned
 * without a DIAN `Accepted` (4.9): the invoice is still alive and the DIAN pass
 * closes the claim when it is accepted. Not releasable; the server refuses too.
 */
export function claimStatusPresentation(status: InvoiceClaimStatusWire, lastError: string | null = null): ClaimStatusPresentation {
  if (status === "annulling" && lastError !== null) {
    return {
      label: "NC sin aceptación de la DIAN",
      tone: "danger",
      releasable: false,
      hint: "La nota crédito está en Siigo sin aceptación de la DIAN: la factura sigue vigente. El bloqueo se cierra solo cuando la DIAN la acepte; no se desbloquea. Si la DIAN la rechazó, corríjala y reenvíela en Siigo Nube.",
    };
  }
  return STATUS_PRESENTATION[status];
}

/**
 * Parse a GET /api/invoice-claims body.
 *
 * Returns null rather than throwing so the component can show "no se pudo
 * leer la lista" instead of rendering a partially-trusted table. An empty
 * `claims` array and an unreadable response must never look the same to the
 * admin — the caller distinguishes them by null vs [].
 */
export function parseClaimsResponse(raw: unknown): InvoiceClaimWire[] | null {
  const parsed = invoiceClaimsResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data.claims : null;
}

/** The heartbeat of a GET body; a missing or malformed one is `unreadable`, never «fine». */
export function parseHeartbeat(raw: unknown): HeartbeatWire {
  const parsed = z.object({ heartbeat: heartbeatWireSchema }).safeParse(raw);
  return parsed.success ? parsed.data.heartbeat : { status: "unreadable" };
}

// --- Task 6.11: reconciliation status (§8.2-H) ---------------------------------

/** §8.2-F — the hourly cron is considered dead after this long without a pass. */
export const HEARTBEAT_STALE_MS = 3 * 60 * 60 * 1000;

export interface PanelNotice {
  tone: "warn" | "bad";
  text: string;
}

/**
 * Notice above the list about the hourly cron (`trigger = 'cron'` only, §H 6.10).
 * `null` = healthy: a pass ended less than 3 h ago and did not fail. Anything
 * else — never ran, unreadable, stale, failed — is shown; silence is reserved
 * for a proven-healthy cron.
 */
export function heartbeatNotice(heartbeat: HeartbeatWire, now: Date = new Date()): PanelNotice | null {
  if (heartbeat.status === "unreadable") {
    return { tone: "warn", text: "No se pudo leer cuándo corrió la última reconciliación automática. No se sabe si el cron está vivo." };
  }
  if (heartbeat.status === "none") {
    return { tone: "warn", text: "La reconciliación automática (cron horario) aún no ha corrido ninguna vez." };
  }
  const last = new Date(heartbeat.lastRunAt);
  if (Number.isNaN(last.getTime())) {
    return { tone: "warn", text: "La fecha de la última reconciliación automática es ilegible. No se sabe si el cron está vivo." };
  }
  if (now.getTime() - last.getTime() > HEARTBEAT_STALE_MS) {
    return {
      tone: "bad",
      text: `La última reconciliación automática fue ${formatClaimAge(heartbeat.lastRunAt, now)} (más de 3 h): el cron horario puede haber dejado de correr. Revise el workflow «reconcile-claims» en GitHub.`,
    };
  }
  if (heartbeat.outcome === "failed") {
    return { tone: "bad", text: `La última reconciliación automática (${formatClaimAge(heartbeat.lastRunAt, now)}) falló${heartbeat.code ? ` (${heartbeat.code})` : ""}. Los bloqueos no se están revisando.` };
  }
  return null;
}

export interface ClaimReconcileLines {
  /** «Último chequeo hace 5 min», or that none happened yet. */
  checked: string;
  /** «Ausente 2 veces desde hace 20 min», or null with no absences. */
  absent: string | null;
  /** Only when the pass proved the absence. */
  provenLabel: string | null;
}

export function claimReconcileLines(claim: InvoiceClaimWire, now: Date = new Date()): ClaimReconcileLines | null {
  const r = claim.reconcile;
  if (!r) return null;
  return {
    checked: r.checkedAt ? `Último chequeo ${formatClaimAge(r.checkedAt, now)}` : "Aún sin chequeo automático",
    absent:
      r.absentCount > 0 && r.firstAbsentAt
        ? `Ausente ${r.absentCount} ${r.absentCount === 1 ? "vez" : "veces"} desde ${formatClaimAge(r.firstAbsentAt, now)}`
        : null,
    provenLabel: r.absentProven ? "Ausencia probada — liberación segura" : null,
  };
}

/** Same pattern as the server's `AMBIGUOUS_LAST_ERROR` (`claimPredicates.ts`) and the reconciler's `KNOWN_AMBIGUOUS`. */
const AMBIGUOUS_LAST_ERROR = /facturas con la (?:misma )?marca/i;

/**
 * M.3 — whether the server will accept a release NOW (`releaseClaimAsAdmin`): `pending`, `unknown` and an
 * `annulling` without a reason need the reconciler's proven absence; an `unknown` Siigo holds several
 * documents for is the manual exception. The button is only offered when this is true, and `blockedReason`
 * says why it is not. The server re-checks everything: this only avoids offering an action bound to fail.
 */
export function claimReleaseAvailability(claim: InvoiceClaimWire): { releasable: boolean; blockedReason: string | null } {
  if (!claimStatusPresentation(claim.status, claim.lastError).releasable) return { releasable: false, blockedReason: null };
  if (claim.status === "unknown" && claim.lastError !== null && AMBIGUOUS_LAST_ERROR.test(claim.lastError)) {
    return { releasable: true, blockedReason: null };
  }
  if (claim.reconcile?.absentProven) return { releasable: true, blockedReason: null };
  return {
    releasable: false,
    blockedReason:
      "Aún no se puede desbloquear: la revisión automática no ha comprobado que el documento no exista en Siigo " +
      "(dos búsquedas con al menos 10 minutos de diferencia). Se habilita sola cuando lo compruebe.",
  };
}

/** True when no scan has ever found the document absent: the release needs the reinforced warning. */
export function needsReinforcedRelease(claim: InvoiceClaimWire): boolean {
  return !claim.reconcile || claim.reconcile.absentCount === 0;
}

/** Extra paragraph of the release confirmation for a claim with `absent_count = 0` (§8.2-H). */
export const REINFORCED_RELEASE_WARNING =
  "ATENCIÓN: la reconciliación automática nunca comprobó que esta factura NO exista en Siigo (0 ausencias registradas). " +
  "Busque la marca en Siigo Nube con cuidado; liberar una emisión que sí existe genera un segundo documento ante la DIAN.";

export type ReconcileNowOutcome =
  | { kind: "ok"; message: string }
  | { kind: "warn"; message: string }
  | { kind: "error"; message: string };

const reconcileBodySchema = z.object({
  throttled: z.boolean(),
  candidates: z.number().int().nonnegative().optional(),
  decided: z.number().int().nonnegative().optional(),
  skipped: z.number().int().nonnegative().optional(),
  siigoRequests: z.number().int().nonnegative().optional(),
  stop: z.string().nullable().optional(),
  codes: z.record(z.number()).optional(),
  historyRepairs: z.record(z.number().int().nonnegative()).optional(),
});

/** The history-orphan part of a pass (6.12), or null when it repaired nothing and failed nothing. */
function historyRepairNote(counts: Record<string, number> | undefined): { text: string; failed: boolean } | null {
  let repaired = 0;
  let failed = 0;
  for (const [outcome, n] of Object.entries(counts ?? {})) {
    if (outcome === "repaired") repaired += n;
    else if (historyRepairNeedsReview(outcome)) failed += n;
  }
  if (repaired === 0 && failed === 0) return null;
  const parts = [];
  if (repaired > 0) parts.push(`${repaired} ${repaired === 1 ? "fila reparada" : "filas reparadas"}`);
  if (failed > 0) parts.push(`${failed} sin reparar (ver auditoría «history.repair»)`);
  return { text: `Historial de facturas: ${parts.join(", ")}.`, failed: failed > 0 };
}

const STOP_ERRORS: Record<string, string> = {
  database_unavailable: "La base de datos falló durante la pasada.",
  siigo_error: "Siigo respondió con error y la pasada se cortó.",
  siigo_auth: "No se pudo autenticar con Siigo; la pasada no revisó nada.",
};
const STOP_WARNINGS: Record<string, string> = {
  deadline: "La pasada se quedó sin tiempo antes de revisar todo.",
  siigo_cap: "La pasada llegó al tope de peticiones a Siigo antes de revisar todo.",
};

/**
 * Turn a POST /api/claims/reconcile response into what the admin sees. A pass
 * that ended on an error is an error — never «no hay pendientes» — and an
 * unreadable 200 is an error too: nothing is claimed that the body does not say.
 */
export function interpretReconcileResponse(status: number, body: unknown): ReconcileNowOutcome {
  if (status === 401) return { kind: "error", message: "Su sesión expiró. Vuelva a iniciar sesión." };
  if (status === 403) return { kind: "error", message: "Se requiere rol de administrador para reconciliar." };
  if (status !== 200) {
    return { kind: "error", message: extractErrorMessage(body) ?? "No se pudo reconciliar. Inténtelo de nuevo en unos minutos." };
  }
  const parsed = reconcileBodySchema.safeParse(body);
  if (!parsed.success) {
    return { kind: "error", message: "El servidor devolvió una respuesta inesperada: no se sabe si la reconciliación corrió." };
  }
  const r = parsed.data;
  if (r.throttled) {
    return { kind: "warn", message: "Ya hubo una reconciliación hace menos de 2 minutos; no se hizo otra. Espere y reintente." };
  }
  const stop = r.stop ?? null;
  const summary = `${r.candidates ?? 0} revisadas, ${r.decided ?? 0} resueltas, ${r.skipped ?? 0} sin revisar.`;
  const history = historyRepairNote(r.historyRepairs);
  const withHistory = (text: string) => (history ? `${text} ${history.text}` : text);
  if (stop !== null && STOP_ERRORS[stop]) return { kind: "error", message: withHistory(`${STOP_ERRORS[stop]} ${summary}`) };
  if (stop !== null) {
    return { kind: "warn", message: withHistory(`${STOP_WARNINGS[stop] ?? `La pasada terminó antes de tiempo (${stop}).`} ${summary}`) };
  }
  // A failed history repair never reads as a clean pass, even when the claims all resolved.
  const kind = history?.failed ? "warn" : "ok";
  if ((r.candidates ?? 0) === 0) {
    return { kind, message: withHistory("No había emisiones bloqueadas con la antigüedad mínima para reconciliar.") };
  }
  return { kind, message: withHistory(`Reconciliación terminada: ${summary}`) };
}

/** Human-readable claim age, so an admin can tell a live emission from a wedged one. */
export function formatClaimAge(claimedAt: string, now: Date = new Date()): string {
  const then = new Date(claimedAt);
  if (Number.isNaN(then.getTime())) return "fecha desconocida";
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60000);
  if (minutes < 0) return "hace un momento";
  if (minutes < 1) return "hace menos de un minuto";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

/** Confirmation text shown before a release. Names the consultation explicitly. */
export function releaseConfirmationMessage(consultationId: string, reinforced = false): string {
  return (
    `Va a desbloquear la consulta ${consultationId}. ` +
    "Antes de continuar, verifique en Siigo Nube que NO exista una factura para esta consulta. " +
    "Si existe y la desbloquea, podría emitirse un segundo documento ante la DIAN." +
    (reinforced ? ` ${REINFORCED_RELEASE_WARNING}` : "")
  );
}

export type ReleaseOutcome =
  | { kind: "released"; consultationId: string; message: string }
  | { kind: "blocked"; message: string }
  | { kind: "gone"; message: string }
  | { kind: "error"; message: string };

/**
 * Turn a DELETE /api/invoice-claims response into what the admin sees.
 *
 * The 409 `claim_emitted` is surfaced with the server's own wording and is
 * NOT offered as something to force: the server refusing is the protection.
 */
export function interpretReleaseResponse(
  status: number,
  body: unknown,
  consultationId: string,
): ReleaseOutcome {
  const message = extractErrorMessage(body);

  if (status === 200) {
    // M.3 — a dead annulment proven absent goes back to `emitted`: the invoice is alive, nothing to bill again.
    const restored = typeof body === "object" && body !== null && (body as { restoredToEmitted?: unknown }).restoredToEmitted === true;
    return {
      kind: "released",
      consultationId,
      message: restored
        ? `La anulación de la consulta ${consultationId} no llegó a Siigo: la consulta sigue facturada. Puede anularla de nuevo.`
        : `Consulta ${consultationId} desbloqueada. Ya puede facturarse de nuevo.`,
    };
  }
  if (status === 409) {
    return {
      kind: "blocked",
      message:
        message ??
        "Esta consulta ya tiene una factura emitida ante la DIAN y no puede desbloquearse. Anúlela con una nota crédito.",
    };
  }
  if (status === 404) {
    return {
      kind: "gone",
      message: message ?? "Esta consulta ya no tiene ninguna emisión bloqueada.",
    };
  }
  if (status === 403) {
    return { kind: "error", message: "Se requiere rol de administrador para desbloquear consultas." };
  }
  if (status === 401) {
    return { kind: "error", message: "Su sesión expiró. Vuelva a iniciar sesión." };
  }
  return {
    kind: "error",
    message: message ?? "No se pudo desbloquear la consulta. Inténtelo de nuevo.",
  };
}

const errorBodySchema = z.object({
  error: z.object({ code: z.string().optional(), message: z.string().min(1) }),
});

/** Pull the server's Spanish message out of an error body, or null if absent. */
export function extractErrorMessage(body: unknown): string | null {
  const parsed = errorBodySchema.safeParse(body);
  return parsed.success ? parsed.data.error.message : null;
}

// --- C-19: partial credit-note claims (`/api/credit-note-claims`) -------------

export const creditNoteClaimWireSchema = z.object({
  provetCreditNoteId: z.string().min(1),
  originalConsultationId: z.string().min(1),
  siigoInvoiceId: z.string().min(1),
  status: z.enum(["pending", "resolved", "unknown", "rejected", "annulled"]),
  siigoCreditNoteId: z.string().nullable(),
  dianReason: z.number().int(),
  amountCents: z.number().int(),
  claimedAt: z.string().min(1),
  resolvedAt: z.string().nullable(),
  lastError: z.string().nullable(),
});
export type CreditNoteClaimWire = z.infer<typeof creditNoteClaimWireSchema>;

export function parseCreditNoteClaimsResponse(raw: unknown): CreditNoteClaimWire[] | null {
  const parsed = z.object({ claims: z.array(creditNoteClaimWireSchema), count: z.number().int().nonnegative() }).safeParse(raw);
  return parsed.success ? parsed.data.claims : null;
}

const CREDIT_NOTE_STATUS: Record<CreditNoteClaimWire["status"], ClaimStatusPresentation> = {
  pending: {
    label: "NC en curso",
    tone: "warning",
    releasable: true,
    hint: "La nota crédito parcial quedó en curso. Si nadie la está emitiendo, el proceso murió a mitad de camino.",
  },
  unknown: {
    label: "NC con resultado desconocido",
    tone: "danger",
    releasable: true,
    hint: "Siigo falló de forma ambigua. No hay prueba de que la nota crédito NO se haya creado.",
  },
  rejected: {
    label: "NC rechazada por la DIAN",
    tone: "danger",
    releasable: true,
    hint: "La DIAN la rechazó y Siigo no devolvió ningún documento. Verifique en Siigo Nube que no exista antes de desbloquearla: la app la ofrecerá de nuevo para emitir otra.",
  },
  resolved: {
    label: "NC emitida",
    tone: "neutral",
    releasable: false,
    hint: "La nota crédito ya existe en Siigo.",
  },
  annulled: {
    label: "NC anulada",
    tone: "neutral",
    releasable: false,
    hint: "Reservado; ningún flujo lo produce hoy.",
  },
};

/**
 * Task 4.10 — an `unknown` pinned to a Siigo document (returned without a DIAN
 * `Accepted`) is not releasable: the document exists, and releasing it would
 * let the app emit a second one. Task 11.9b — same for a `rejected` one: the
 * clinic may resend it from Siigo Nube and the DIAN pass resolves the claim.
 * The server refuses both too.
 */
export function creditNoteClaimPresentation(status: CreditNoteClaimWire["status"], siigoCreditNoteId: string | null = null): ClaimStatusPresentation {
  if (status === "rejected" && siigoCreditNoteId) {
    return {
      label: "NC rechazada por la DIAN",
      tone: "danger",
      releasable: false,
      hint: `La DIAN rechazó la nota crédito ${siigoCreditNoteId}: no acredita nada ni cuenta para el tope. Corríjala y reenvíela en Siigo Nube; el bloqueo se cierra solo cuando la DIAN la acepte. No se desbloquea: el documento sigue en Siigo.`,
    };
  }
  if (status === "unknown" && siigoCreditNoteId) {
    return {
      label: "NC sin aceptación de la DIAN",
      tone: "danger",
      releasable: false,
      hint: `Siigo devolvió la nota crédito ${siigoCreditNoteId} sin confirmar que la DIAN la aceptara. El documento existe: cuenta para el tope y no se desbloquea. Verifíquela en Siigo Nube.`,
    };
  }
  return CREDIT_NOTE_STATUS[status];
}

export function creditNoteReleaseConfirmationMessage(provetCreditNoteId: string): string {
  return (
    `Va a desbloquear la nota crédito de Provet #${provetCreditNoteId}. ` +
    "Antes de continuar, verifique en Siigo Nube que NO exista ya una nota crédito por ese valor sobre la factura. " +
    "Si existe y la desbloquea, podría emitirse un segundo documento ante la DIAN."
  );
}
