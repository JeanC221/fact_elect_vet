import { z } from "zod";
import { invoiceHistoryEntrySchema, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";

/**
 * Task 11.12 — the client side of «Consultar DIAN»
 * (`POST /api/invoices/[id]/dian-status`): parse the 200 answer, merge the row
 * it carries into the history and say what happened. Pure.
 */

const dianCheckResponseSchema = z.object({
  result: z.enum(["checked", "throttled"]),
  outcome: z.enum(["accepted", "rejected", "unchanged"]).optional(),
  // A row that fails the schema is dropped, not the answer: the next history poll brings it.
  entry: invoiceHistoryEntrySchema.nullable().catch(null),
});

export type DianCheckResponse = z.infer<typeof dianCheckResponseSchema>;

export function parseDianCheckResponse(data: unknown): DianCheckResponse | null {
  const parsed = dianCheckResponseSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
}

/** The server's row replaces the one with the same id; without it the history stays as it is. */
export function applyDianCheckToHistory(history: InvoiceHistoryEntry[], entry: InvoiceHistoryEntry | null): InvoiceHistoryEntry[] {
  if (!entry) return history;
  // P4/A2 «Recibo hecho»: the single-row read does not carry the listing-only mark; keep it.
  return history.map((e) => (e.invoiceId === entry.invoiceId ? { ...entry, receiptConfirmedAt: entry.receiptConfirmedAt ?? e.receiptConfirmedAt } : e));
}

export function dianCheckToastMessage(label: string, response: DianCheckResponse): string {
  if (response.result === "throttled") return `El documento ${label} se consultó hace menos de 1 minuto. Espere un momento antes de volver a consultar.`;
  if (response.outcome === "accepted") return `La DIAN aceptó el documento ${label}.`;
  if (response.outcome === "rejected") {
    return `La DIAN rechazó el documento ${label}. No lo vuelva a emitir aquí: corríjalo y reenvíelo desde Siigo Nube.`;
  }
  // Unchanged by this read: say what the row is now, never that the schedule will read it again (it may not: 72 h, forced row, 404).
  switch (response.entry?.status) {
    case "Accepted":
      return `El documento ${label} ya está aceptado por la DIAN.`;
    case "Rejected":
      return `El documento ${label} sigue rechazado por la DIAN. Corríjalo y reenvíelo desde Siigo Nube.`;
    case "Draft":
      return `El documento ${label} sigue sin respuesta de la DIAN. Es normal hasta 1 hora; la app vuelve a preguntar sola.`;
    default:
      return `Consulta hecha: sin cambios en el estado DIAN del documento ${label}.`;
  }
}
