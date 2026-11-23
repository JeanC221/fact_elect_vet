import { z } from "zod";
import { formatClaimAge } from "@/mappers/invoiceClaimsAdmin";

/**
 * Task 2.18 — pure layer behind the admin «Pendientes antiguos» panel, same
 * split as `annulmentDetectorAdmin.ts`: parsing and wording live here (node
 * Vitest, no jsdom); the `.tsx` only renders and calls fetch.
 */

const provetInvoiceSchema = z
  .object({ id: z.string().min(1), number: z.string().nullable(), total: z.number().nullable() })
  .nullable();

const baseRowSchema = z.object({
  consultationId: z.string().min(1),
  created: z.string(),
  modified: z.string(),
  finished: z.boolean(),
  provetInvoice: provetInvoiceSchema,
  multipleProvetInvoices: z.boolean(),
  hasCreditNote: z.boolean(),
});

export const stalePendingWireSchema = baseRowSchema.extend({
  claimStatus: z.enum(["annulled"]).nullable(),
});

export const staleOpenClaimWireSchema = baseRowSchema.extend({
  claimStatus: z.string().min(1),
  claimedAt: z.string(),
  lastError: z.string().nullable(),
});

export const stalePendingResponseSchema = z.object({
  stale: z.array(stalePendingWireSchema),
  openClaims: z.array(staleOpenClaimWireSchema),
  count: z.number().int().nonnegative(),
  meta: z.object({
    syncWindowDays: z.number().positive(),
    rangeDays: z.number().int().positive(),
    from: z.string(),
    to: z.string(),
    provetConsultations: z.number().int().nonnegative(),
  }),
});

export type StalePendingWire = z.infer<typeof stalePendingWireSchema>;
export type StaleOpenClaimWire = z.infer<typeof staleOpenClaimWireSchema>;
export type StalePendingResponse = z.infer<typeof stalePendingResponseSchema>;

/**
 * Null, not throw, on an unexpected body: an unreadable response must never
 * render as "no hay pendientes" (same null-vs-[] rule as the other panels).
 */
export function parseStalePendingResponse(raw: unknown): StalePendingResponse | null {
  const parsed = stalePendingResponseSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** "factura Provet #N · $total" plus the C-18 / ambiguity flags, or why there is none. */
export function describeProvetInvoice(
  row: Pick<StalePendingWire, "provetInvoice" | "multipleProvetInvoices" | "hasCreditNote">,
): string {
  const inv = row.provetInvoice;
  const total = inv?.total == null ? "sin total en Provet" : `$ ${inv.total.toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;
  return [
    inv ? `factura Provet #${inv.number ?? inv.id} · ${total}` : "sin factura en Provet",
    row.multipleProvetInvoices ? "varias facturas en Provet" : null,
    row.hasCreditNote ? "con nota crédito en Provet" : null,
  ].filter(Boolean).join(" · ");
}

/** Staff wording of an open (non-emitted) claim status. */
export function describeOpenClaim(status: string): string {
  if (status === "unknown") return "resultado sin confirmar";
  if (status === "pending") return "emisión sin terminar";
  if (status === "annulling") return "anulación sin terminar";
  return "estado no reconocido";
}

/** Age of the consultation, from its Provet `created`. */
export function formatConsultationAge(created: string, now: Date = new Date()): string {
  return formatClaimAge(created, now);
}

/** Error text for a non-2xx answer, by status. */
export function stalePendingErrorMessage(status: number): string {
  if (status === 401) return "Su sesión venció. Vuelva a iniciar sesión.";
  if (status === 403) return "Esta sección es solo para administración.";
  if (status === 502) return "No se pudo consultar Provet. No se muestra una lista incompleta.";
  if (status === 503) return "No se pudo leer el registro de emisiones. No se muestra una lista incompleta.";
  return "No se pudieron buscar los pendientes antiguos.";
}
