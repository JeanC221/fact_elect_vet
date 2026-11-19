import { catalogMappingSchema } from "@/mappers/catalogMapping";
import { MissingEmissionSettingError } from "@/mappers/provetToSiigo";

/**
 * Plan PC · PC1 (`docs/PLAN_PUESTOS_CONCURRENTES.md` H-1) — the server half
 * of the invoice's comprobante and seller. The browser builds the payload
 * from a mapping polled every `CATALOG_POLL_MS` (≤ 60 s), so a PC can still
 * carry the `document.id`/`seller` an admin just replaced in Ajustes. The
 * route (PC2) checks them against `catalog_mapping` before the claim and
 * before Siigo: a mismatch holds nothing and sends nothing. Pure.
 *
 * Same shape as `checkPayloadPaymentMode` (`paymentModeCheck.ts`).
 */

/**
 * What the route read from `catalog_mapping` (`document_type_id`,
 * `seller_id`), unparsed: the check decides what is readable. `null` = no row.
 */
export type SavedEmissionSettings = { documentTypeId: unknown; sellerId: unknown } | null;

export const EMISSION_SETTING_MISMATCH_MESSAGE =
  "El comprobante o el vendedor de Ajustes cambió. Recargue la página y vuelva a emitir. No se envió nada a Siigo y la consulta no quedó bloqueada.";

export type PayloadSettingsCheck =
  | { ok: true }
  | { ok: false; code: "emission_setting_mismatch" | "missing_emission_setting"; message: string };

/** `.unwrap()` drops `.default(null)`: NULL, absent and non-positive-integer all read as «not configured». */
const documentTypeIdSchema = catalogMappingSchema.shape.documentTypeId.unwrap().unwrap();
const sellerIdSchema = catalogMappingSchema.shape.sellerId.unwrap().unwrap();

/**
 * - Saved row absent, or a saved value NULL/absent/not a positive integer ⇒
 *   `missing_emission_setting` (fail loudly; never «not compared»). Checked
 *   first: when the setting itself is broken, that is what must be fixed.
 * - Otherwise `payload.document.id === documentTypeId` and
 *   `payload.seller === sellerId`, strictly: `"27"` never equals `27`.
 */
export function checkPayloadDocumentSeller(
  payload: { document: { id: unknown }; seller: unknown },
  saved: SavedEmissionSettings,
): PayloadSettingsCheck {
  const documentTypeId = documentTypeIdSchema.safeParse(saved?.documentTypeId);
  if (!documentTypeId.success) return missing("documentTypeId");
  const sellerId = sellerIdSchema.safeParse(saved?.sellerId);
  if (!sellerId.success) return missing("sellerId");
  const matches = payload.document.id === documentTypeId.data && payload.seller === sellerId.data;
  return matches ? { ok: true } : { ok: false, code: "emission_setting_mismatch", message: EMISSION_SETTING_MISMATCH_MESSAGE };
}

const missing = (setting: "documentTypeId" | "sellerId"): PayloadSettingsCheck => ({
  ok: false,
  code: "missing_emission_setting",
  message: new MissingEmissionSettingError(setting).message,
});
