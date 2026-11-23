import { z } from "zod";
import { parseDisplayName, parseEmail } from "@/mappers/staffAdminRules";
import { STAFF_ID_PATTERN } from "@/schemas/staffUser";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/mappers/auth";

/**
 * U2 — strict input of `/api/settings/users` (`docs/PLAN_USUARIOS_PANEL.md`).
 * Email and name go through the same rules as the script (`staffAdminRules.ts`):
 * the output is already normalized, so `createStaffUser` accepts it as is.
 * Unknown keys are refused (`.strict()`): an `active` sent by mistake never
 * reaches the service. Creating needs the `password` the admin typed.
 */

export const STAFF_ROLES = ["admin", "employee", "mapper"] as const;

/**
 * Roles the web can create (Jean, 2026-11-23): «Recepción» sola (`employee`) is no longer offered. Existing
 * `employee` accounts keep working and `scripts/usuarios.ts` still creates them; only this endpoint refuses it.
 */
export const CREATABLE_ROLES = ["mapper", "admin"] as const;

/**
 * A password the admin types for someone: same policy as `passwordChangeSchema` (trimmed, ≥ 10
 * characters, ≤ 128 UTF-16 units), so what is stored is what the login will compare.
 */
export const chosenPasswordSchema = z
  .string()
  .trim()
  .refine((p) => [...p].length >= PASSWORD_MIN_LENGTH, `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres`)
  .refine((p) => p.length <= PASSWORD_MAX_LENGTH, `La contraseña no puede tener más de ${PASSWORD_MAX_LENGTH} caracteres`);

export const createStaffUserBodySchema = z
  .object({
    email: z.string().transform((raw, ctx) => parseEmail(raw) ?? (ctx.addIssue({ code: "custom", message: "email" }), z.NEVER)),
    displayName: z
      .string()
      .transform((raw, ctx) => parseDisplayName(raw) ?? (ctx.addIssue({ code: "custom", message: "displayName" }), z.NEVER)),
    role: z.enum(CREATABLE_ROLES),
    /** The password the admin typed: it is definitive (no forced change). Never echoed back, logged nor audited. */
    password: chosenPasswordSchema,
  })
  .strict();
export type CreateStaffUserBody = z.output<typeof createStaffUserBodySchema>;

/** The `[id]` segment: a `staff_users.id`, lowercased like every other read of it. */
export const staffUserIdSchema = z
  .string()
  .regex(STAFF_ID_PATTERN)
  .transform((id) => id.toLowerCase());

const displayNameField = z
  .string()
  .transform((raw, ctx) => parseDisplayName(raw) ?? (ctx.addIssue({ code: "custom", message: "displayName" }), z.NEVER));

/**
 * One account's action. The random temporary password («reset») is gone: the admin always types the password
 * (`setPassword`). UP2 adds `unlock` (clear the email's login lockout) and
 * `rename` (only `display_name`; the email never changes, D-UP2). Strict per
 * action: `displayName` on anything but `rename` is refused.
 */
export const staffUserActionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("deactivate") }).strict(),
  z.object({ action: z.literal("reactivate") }).strict(),
  z.object({ action: z.literal("revoke") }).strict(),
  z.object({ action: z.literal("unlock") }).strict(),
  z.object({ action: z.literal("delete") }).strict(),
  z.object({ action: z.literal("rename"), displayName: displayNameField }).strict(),
  z.object({ action: z.literal("setPassword"), password: chosenPasswordSchema }).strict(),
]);
export type StaffUserActionBody = z.output<typeof staffUserActionBodySchema>;
/** The actions with no payload; `rename` and `setPassword` carry one and have their own client call. */
export type StaffUserAction = Exclude<StaffUserActionBody["action"], "rename" | "setPassword">;
