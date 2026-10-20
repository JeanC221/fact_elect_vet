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

/** "Factura · consulta #N · emitida hace X" (plus the Provet id of a partial credit note). */
export function describeOrphan(orphan: HistoryOrphanWire, now: Date = new Date()): string {
  const kind =
    orphan.kind === "invoice"
      ? "Factura"
      : orphan.kind === "annulment"
        ? "Nota crédito total"
        : `Nota crédito parcial${orphan.provetCreditNoteId ? ` · devolución #${orphan.provetCreditNoteId}` : ""}`;
  const when = orphan.resolvedAt === null ? "fecha desconocida" : `emitida ${formatClaimAge(orphan.resolvedAt, now)}`;
  return `${kind} · consulta #${orphan.consultationId} · ${when}`;
}

/** Error text for a non-2xx answer to the list, by status. */
export function historyOrphansErrorMessage(status: number): string {
  if (status === 401) return "Su sesión venció. Vuelva a iniciar sesión.";
  if (status === 403) return "Esta sección es solo para administración.";
  if (status === 503) return "No se pudo leer el historial. No se muestra una lista incompleta.";
  return "No se pudo buscar lo que falta en el historial.";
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
    if (!outcome.success) return { tone: "bad", message: "Respuesta inesperada del servidor. Pulse «Buscar» para ver el estado real." };
    return outcome.data.outcome === "repaired"
      ? { tone: "ok", message: "Listo: ya aparece en el historial." }
      : { tone: "ok", message: "Ya estaba en el historial; no se agregó nada." };
  }
  const message = extractErrorMessage(body);
  if (status === 409) return { tone: "warn", message: message ?? "No se puede agregar este documento al historial. No se escribió nada." };
  if (status === 401) return { tone: "bad", message: "Su sesión venció. Vuelva a iniciar sesión." };
  if (status === 403) return { tone: "bad", message: "Esta sección es solo para administración." };
  return { tone: "bad", message: message ?? "No se pudo agregar el documento al historial. No se escribió nada. Pulse «Buscar» para ver el estado real y vuelva a intentar." };
}
