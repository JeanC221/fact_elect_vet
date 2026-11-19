import { z } from "zod";

/**
 * Pure credentials layer (no side effects, no HTTP, no crypto).
 * Runtime validation for the admin credentials form + environment mode toggle.
 * Per docs/proyecto/PROJECT_REQUIREMENTS.md §2.1: secret VALUES are never persisted to
 * localStorage — only the environment `mode` and per-field `configured` flags.
 */

/** Emission mode: sandbox keeps stamp.send=false; production enables DIAN stamping. */
export const environmentModeSchema = z.enum(["sandbox", "production"]);
export type EnvironmentMode = z.infer<typeof environmentModeSchema>;

/**
 * Siigo credentials form schema (the only three values Siigo's `/auth` takes). Provet's OAuth2 client id/secret live in
 * Vercel (`PROVET_CLIENT_ID`/`PROVET_CLIENT_SECRET`), never in this form; unknown keys in a body (an older open tab
 * still sending them) are stripped, not rejected.
 * Partner-Id: 3-100 alphanumeric chars (§2.3 API Integration Standards).
 * Other fields: non-empty trimmed strings.
 */
export const credentialsSchema = z.object({
  partnerId: z
    .string()
    .trim()
    .min(3, "Partner-Id requiere entre 3 y 100 caracteres")
    .max(100, "Partner-Id no puede exceder 100 caracteres")
    .regex(/^[A-Za-z0-9]+$/, "Partner-Id solo admite caracteres alfanuméricos"),
  username: z.string().trim().min(1, "El usuario es obligatorio").max(100),
  accessKey: z.string().trim().min(1, "La llave de acceso es obligatoria").max(200),
});
export type Credentials = z.infer<typeof credentialsSchema>;

/** Cambiar el modo no necesita las llaves (el servidor no las recibe): vacías valen; si se escribe una, con formato válido. */
export const credentialsOptionalSchema = z.object({
  partnerId: z.union([z.literal(""), credentialsSchema.shape.partnerId]),
  username: z.union([z.literal(""), credentialsSchema.shape.username]),
  accessKey: z.union([z.literal(""), credentialsSchema.shape.accessKey]),
});

/** «Probar conexión» sí las exige: mensaje por campo, o null si están completas. */
export function strictCredentialErrors(values: Credentials): Partial<Record<keyof Credentials, string>> | null {
  const r = credentialsSchema.safeParse(values);
  if (r.success) return null;
  const out: Partial<Record<keyof Credentials, string>> = {};
  for (const i of r.error.issues) out[i.path[0] as keyof Credentials] ??= i.message;
  return out;
}

/** Persistable config: mode + per-field configured flags (NO secret values). */
export const credentialsConfigSchema = z.object({
  mode: environmentModeSchema,
  configured: z.record(z.string(), z.boolean()),
  updatedAt: z.string().min(1),
});
export type CredentialsConfig = z.infer<typeof credentialsConfigSchema>;

/**
 * Plan PC · PC4 — body of `PUT /api/emission-mode`: the mode the admin's screen
 * read from the server (`null` = no row) is required; `updatedAt` is accepted and ignored.
 */
export const emissionModeWriteSchema = credentialsConfigSchema.extend({
  expectedMode: environmentModeSchema.nullable(),
  updatedAt: z.string().optional(),
});

/** Spanish labels for each credential field. */
export const CREDENTIAL_LABELS: Record<keyof Credentials, string> = {
  partnerId: "Nombre del software (Partner-Id)",
  username: "Usuario de Siigo",
  accessKey: "Llave de acceso de Siigo",
};

/** Fields that must be masked as secrets in the UI. */
export const SECRET_FIELDS: ReadonlySet<keyof Credentials> = new Set(["accessKey"]);

export interface CredentialsFieldRow {
  id: keyof Credentials;
  label: string;
  configured: boolean;
  masked: string;
  secret: boolean;
}

const FIELD_ORDER: (keyof Credentials)[] = [
  "partnerId",
  "username",
  "accessKey",
];

/**
 * Mask a secret value for display: 8 bullets when configured+present, else empty.
 * Never returns the raw value.
 */
export function maskSecret(value: string, configured: boolean): string {
  return configured && value.trim().length > 0 ? "••••••••" : "";
}

/** Build presentational rows from the persisted config + current form values. */
export function buildCredentialsRows(
  config: CredentialsConfig,
  values: Credentials,
): CredentialsFieldRow[] {
  return FIELD_ORDER.map((id) => ({
    id,
    label: CREDENTIAL_LABELS[id],
    configured: Boolean(config.configured[id]),
    masked: maskSecret(values[id], Boolean(config.configured[id])),
    secret: SECRET_FIELDS.has(id),
  }));
}

/** Resolve the stamp.send flag from the emission mode (sandbox always false). */
export function stampSendFor(mode: EnvironmentMode): boolean {
  return mode === "production";
}

/** Zod-validated JSON serialization for localStorage persistence (no secrets). */
export function serializeCredentialsConfig(config: CredentialsConfig): string {
  return JSON.stringify(credentialsConfigSchema.parse(config));
}

/** Parse + Zod-validate a stored JSON blob; throws on corrupt/invalid input. */
export function parseCredentialsConfig(stored: string): CredentialsConfig {
  return credentialsConfigSchema.parse(JSON.parse(stored));
}

/** What the «Probar conexión» check concluded (A-08): the route already tells a rejection from an outage. */
export type ConnectionTestOutcome = "ok" | "rejected" | "unavailable";

/** `error.code`s of `POST /api/credentials/health` that mean Siigo (or the format check) refused the keys; anything else is an outage. */
const REJECTED_CODES: ReadonlySet<string> = new Set(["auth_failed", "invalid_partner_id", "invalid_credentials"]);

/** `response` is null when the request itself failed (offline); the keys could not be tested, so it is «no responde». */
export function connectionTestOutcome(
  response: { ok: boolean; data: { ok?: boolean; error?: { code?: string } } | null } | null,
): ConnectionTestOutcome {
  if (!response) return "unavailable";
  if (response.ok && response.data?.ok === true) return "ok";
  const code = response.data?.error?.code;
  return code !== undefined && REJECTED_CODES.has(code) ? "rejected" : "unavailable";
}
