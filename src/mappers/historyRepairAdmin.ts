import { z } from "zod";
import { extractErrorMessage, formatClaimAge } from "@/mappers/invoiceClaimsAdmin";

/**
 * Task 4.8 — pure layer behind the admin «Reparar historial» panel, same split
 * as `stalePendingAdmin.ts`: parsing and wording live here (node Vitest, no
 * jsdom); the `.tsx` only renders and calls fetch. Server: task 4.7,
 * `/api/invoice-history/repair`.
 */

export const historyOrphanWireSchema = z.object({
  kind: z.enum(["invoice", "annulment", "partial_credit_note"]),
  documentId: z.string().min(1),
  consultationId: z.string().min(1),
  resolvedAt: z.string().nullable(),
  provetCreditNoteId: z.string().optional(),
});

export const historyOrphansResponseSchema = z.object({
  orphans: z.array(historyOrphanWireSchema),
  count: z.number().int().nonnegative(),
});

export type HistoryOrphanWire = z.infer<typeof historyOrphanWireSchema>;

/**
 * Null, not throw, on an unexpected body: an unreadable response must never
 * render as "sin huérfanos" (same null-vs-[] rule as the other panels).
 */
export function parseHistoryOrphansResponse(raw: unknown): HistoryOrphanWire[] | null {
  const parsed = historyOrphansResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data.orphans : null;
}

/** "factura · consulta #N · emitida hace X" (plus the Provet id of a partial credit note). */
export function describeOrphan(orphan: HistoryOrphanWire, now: Date = new Date()): string {
  const kind =
    orphan.kind === "invoice"
      ? "factura"
      : orphan.kind === "annulment"
        ? "nota crédito total"
        : `nota crédito parcial${orphan.provetCreditNoteId ? ` (Provet #${orphan.provetCreditNoteId})` : ""}`;
  const when = orphan.resolvedAt === null ? "fecha desconocida" : `emitida ${formatClaimAge(orphan.resolvedAt, now)}`;
  return `${kind} · consulta #${orphan.consultationId} · ${when}`;
}

/** Error text for a non-2xx answer to the list, by status. */
export function historyOrphansErrorMessage(status: number): string {
  if (status === 401) return "La sesión expiró. Vuelva a iniciar sesión.";
  if (status === 403) return "Se requiere rol de administrador para ver los documentos sin historial.";
  if (status === 503) return "La base de datos no respondió. No se muestra una lista incompleta.";
  return "No se pudo consultar los documentos sin historial.";
}

export type RepairResult = { tone: "ok" | "warn" | "bad"; message: string };

/**
 * Outcome of `POST /api/invoice-history/repair` for one row. The server's
 * `message` wins (the 4.7 codes are not in `errorTranslator`); the fallbacks
 * only cover a body without one.
 */
export function interpretRepairResponse(status: number, body: unknown): RepairResult {
  if (status === 200) {
    const outcome = z.object({ outcome: z.enum(["repaired", "already_present"]) }).safeParse(body);
    if (!outcome.success) return { tone: "bad", message: "Respuesta inesperada del servidor. Actualice la lista para ver el estado real." };
    return outcome.data.outcome === "repaired"
      ? { tone: "ok", message: "Historial reparado: la fila ya está escrita." }
      : { tone: "ok", message: "Ya estaba en el historial; no se escribió nada." };
  }
  const message = extractErrorMessage(body);
  if (status === 409) return { tone: "warn", message: message ?? "No se puede reparar este documento. No se escribió nada." };
  if (status === 401) return { tone: "bad", message: "La sesión expiró. Vuelva a iniciar sesión." };
  if (status === 403) return { tone: "bad", message: "Se requiere rol de administrador para reparar el historial." };
  return { tone: "bad", message: message ?? `No se pudo reparar el historial (HTTP ${status}). No se escribió nada.` };
}
