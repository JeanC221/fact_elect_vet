import { credentialsConfigSchema, type CredentialsConfig, type EnvironmentMode } from "@/mappers/credentials";
import { modeSaveOutcome } from "@/mappers/emissionModeState";

/**
 * Plan PC · PC5 (H-2) — lado cliente de `PUT /api/emission-mode`.
 * La pantalla manda `expectedMode` = el modo que **leyó del servidor** al abrir (nunca la copia de `localStorage`).
 */

/** `updatedAt` que devuelve `GET /api/emission-mode` cuando no hay fila (`DEFAULT_CONFIG` de la ruta): ningún guardado real lo produce. */
export const NO_ROW_UPDATED_AT = "1970-01-01T00:00:00.000Z";

export interface ServerExpectation {
  config: CredentialsConfig;
  /** El modo a mostrar (sin fila: Pruebas, que es un hecho: nadie configuró la cuenta). */
  mode: EnvironmentMode;
  /** Lo que el servidor debe tener para aceptar el PUT: el modo de la fila, o `null` si no hay fila. */
  expectedMode: EnvironmentMode | null;
}

/** `null` si la respuesta no es una configuración legible: sin lectura no hay nada que esperar y el guardado no se habilita. */
export function readServerExpectation(data: unknown): ServerExpectation | null {
  const parsed = credentialsConfigSchema.safeParse(data);
  if (!parsed.success) return null;
  const config = parsed.data;
  return { config, mode: config.mode, expectedMode: config.updatedAt === NO_ROW_UPDATED_AT ? null : config.mode };
}

export function buildModePutBody(config: CredentialsConfig, expectedMode: EnvironmentMode | null) {
  return { ...config, expectedMode };
}

export interface ModeSaveResult {
  saved: boolean;
  /** 409: el modo del servidor cambió; la pantalla recarga el modo y no cambia nada local. */
  conflict: boolean;
  message: string;
}

const CONFLICT_FALLBACK = "El modo de emisión cambió desde otra pestaña o puesto. No se cambió nada. Recargue la página y vuelva a elegir el modo.";

export function modeSaveResult(
  response: { ok: boolean; status: number; data?: unknown } | null,
  mode: EnvironmentMode,
): ModeSaveResult {
  if (response?.status === 409) {
    const message = (response.data as { error?: { message?: unknown } } | null)?.error?.message;
    return { saved: false, conflict: true, message: typeof message === "string" && message ? message : CONFLICT_FALLBACK };
  }
  return { ...modeSaveOutcome(response, mode), conflict: false };
}
