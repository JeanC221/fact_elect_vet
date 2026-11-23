import { STAFF_ID_PATTERN } from "@/schemas/staffUser";

/** Prefix of the post-emission VAT alert (`mappers/vatCrossCheck.ts`). */
export const VAT_CHECK_EVENT = "invoice.vat_check";

/**
 * Only one account reads `invoice.vat_check` (Jean's decision, 2026-11-23): the
 * staff id in `VAT_CHECK_VIEWER_ID`. Fails closed: unset, empty or not a staff id
 * → nobody sees it. An id, never an email, so no personal data sits in the env.
 */
export function canSeeVatCheck(staffId: string): boolean {
  const viewer = (process.env.VAT_CHECK_VIEWER_ID ?? "").trim();
  return STAFF_ID_PATTERN.test(viewer) && viewer.toLowerCase() === staffId.toLowerCase();
}
