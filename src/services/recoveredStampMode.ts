import type { EnvironmentMode } from "@/mappers/credentials";
import { readCredentialsConfig, storedEmissionMode } from "@/services/emissionModeStore";

/**
 * 2026-12-17 — the stored emission mode for a recovered invoice without a
 * stamp. Never blocks the repair: unreadable or corrupt → `null` (the row keeps
 * `stamp_requested` NULL, as before) and a `[history-repair]` log.
 */
export async function emissionModeForRecovery(documentId: string): Promise<EnvironmentMode | null> {
  try {
    const mode = storedEmissionMode(await readCredentialsConfig());
    if (mode === null) console.error(`[history-repair] modo de emisión corrupto: la factura ${documentId} queda con stamp_requested NULL.`);
    return mode;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[history-repair] modo de emisión ilegible (${reason}): la factura ${documentId} queda con stamp_requested NULL.`);
    return null;
  }
}
