import { z } from "zod";

const instant = z.string().datetime({ offset: true });

/**
 * F.1 (§19.2-A) — body of `PUT /api/settings/billing-start`: the instant from
 * which the app bills. An explicit offset is required (`Z` or `-05:00`): a
 * naive «2026-10-21T08:00» would be read in the server's zone (UTC on
 * Vercel), five hours off the clinic's.
 *
 * `expectedBillingStartAt` is the value the admin was looking at (`null` =
 * none); if another admin changed it meanwhile the save is refused (409)
 * instead of silently overwriting it. Required, so a client cannot skip it.
 */
export const billingStartBodySchema = z
  .object({ billingStartAt: instant, expectedBillingStartAt: instant.nullable() })
  .strict();

/**
 * How far from now the cutoff may be set. A cutoff in the PAST is the
 * dangerous direction — everything finalized since then becomes billable,
 * including invoices already made by hand in Siigo Nube — so it is kept to the
 * slack of fixing it «at C-11» (a day). A cutoff in the future only holds the
 * emission back until then; a week covers scheduling the switch-over.
 *
 * Consequence, accepted: a cutoff moved forward by mistake cannot be moved
 * back more than a day through the API (that is the dangerous direction). It
 * is corrected by hand in the SQL Editor, after checking Siigo Nube.
 */
export const BILLING_START_MAX_PAST_MS = 24 * 60 * 60 * 1000;
export const BILLING_START_MAX_FUTURE_MS = 7 * 24 * 60 * 60 * 1000;

export type BillingStartRangeError = "too_early" | "too_late";

/** `null` = inside `[now − 1 d, now + 7 d]`, both ends included. */
export function billingStartRangeError(at: Date, now: Date): BillingStartRangeError | null {
  const delta = at.getTime() - now.getTime();
  if (delta < -BILLING_START_MAX_PAST_MS) return "too_early";
  if (delta > BILLING_START_MAX_FUTURE_MS) return "too_late";
  return null;
}
