import { environmentModeSchema, type EnvironmentMode } from "@/mappers/credentials";
import { apiRequest } from "@/services/apiClient";

/**
 * Plan CE · CE5 — what `GET /api/emission-mode` confirmed: the mode and the «solo documento» switch (P-CE1). One read,
 * one refresh (`emissionModeSync.ts`), for the chip, the drawer's gate and the drawer's customer body. Anything but the
 * boolean `true` is off: an absent or malformed value never turns the reduced customer body on.
 */
export interface ServerModeRead { mode: EnvironmentMode; customerIdOnly: boolean }

export function parseServerModeRead(data: unknown): ServerModeRead {
  const d = data as { mode?: unknown; customerIdOnly?: unknown } | null;
  return { mode: environmentModeSchema.parse(d?.mode), customerIdOnly: d?.customerIdOnly === true };
}

/** `null` when the request failed: never read as a confirmed sandbox, nor as the switch being off. */
export async function fetchServerModeRead(): Promise<ServerModeRead | null> {
  try {
    // `no-store`: el modo se relee para enterarse de un cambio; una copia del navegador lo taparía.
    const { ok, data } = await apiRequest<unknown>("/api/emission-mode", { cache: "no-store" });
    if (!ok) return null;
    return parseServerModeRead(data);
  } catch {
    return null;
  }
}

/** The mode alone, for the nav bar's chip. Returns null when the request failed. */
export async function fetchServerMode(): Promise<EnvironmentMode | null> {
  return (await fetchServerModeRead())?.mode ?? null;
}
