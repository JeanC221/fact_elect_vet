import { z } from "zod";
import { parseDisplayName, parseEmail } from "@/mappers/staffAdminRules";
import { STAFF_ID_PATTERN } from "@/schemas/staffUser";

/**
 * U2 — strict input of `/api/settings/users` (`docs/PLAN_USUARIOS_PANEL.md`).
 * Email and name go through the same rules as the script (`staffAdminRules.ts`):
 * the output is already normalized, so `createStaffUser` accepts it as is.
 * Unknown keys are refused (`.strict()`): a `password` or `active` sent by
 * mistake never reaches the service.
 */

export const STAFF_ROLES = ["admin", "employee"] as const;

export const createStaffUserBodySchema = z
  .object({
    email: z.string().transform((raw, ctx) => parseEmail(raw) ?? (ctx.addIssue({ code: "custom", message: "email" }), z.NEVER)),
    displayName: z
      .string()
      .transform((raw, ctx) => parseDisplayName(raw) ?? (ctx.addIssue({ code: "custom", message: "displayName" }), z.NEVER)),
    role: z.enum(STAFF_ROLES),
  })
  .strict();
export type CreateStaffUserBody = z.output<typeof createStaffUserBodySchema>;

/** The `[id]` segment: a `staff_users.id`, lowercased like every other read of it. */
export const staffUserIdSchema = z
  .string()
  .regex(STAFF_ID_PATTERN)
  .transform((id) => id.toLowerCase());

export const STAFF_USER_ACTIONS = ["reset", "deactivate", "reactivate", "revoke"] as const;
export type StaffUserAction = (typeof STAFF_USER_ACTIONS)[number];

export const staffUserActionBodySchema = z.object({ action: z.enum(STAFF_USER_ACTIONS) }).strict();
