/**
 * Plan CE · CE2 (P-CE1) — the server switch for the «solo referencia» customer
 * (`customerRef.ts`): an invoice to a third party that already exists in Siigo
 * with an email carries its document only. Off by default, and off for anything
 * but the exact text `true` (as `DIRECT_EMISSION_ENABLED`): a typo, an empty
 * value or `1` must never change the body of a document before the DIAN.
 * Read on every request (no cache): Jean flips it in Vercel for the first
 * supervised invoice (CE8) and back off if Siigo refuses the reduced body.
 *
 * The drawer learns it from `customerIdOnly` of `GET /api/emission-mode` (the
 * shared `emissionModeSync.ts` refresh); that only decides which body the
 * drawer builds. The emission route re-checks this function on every request
 * whose customer is a reference.
 */
export function customerIdOnlyEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return env.CUSTOMER_ID_ONLY_ENABLED?.trim() === "true";
}

export const CUSTOMER_ID_ONLY_DISABLED_CODE = "customer_id_only_disabled";

export const CUSTOMER_ID_ONLY_DISABLED_MESSAGE =
  "Esta factura se armó con solo el documento del cliente, pero esa opción no está activada en el servidor. " +
  "Recargue la página y vuelva a emitir: el panel enviará los datos completos del cliente. " +
  "No se envió nada a Siigo y nada quedó bloqueado.";
