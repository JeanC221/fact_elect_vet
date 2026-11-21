import { apiRequest } from "@/services/apiClient";
import { dismissFailureMessage, QUEUE_DISMISSAL_EVENT } from "@/mappers/queueDismissClient";

/** Plan V · V3.4 — calls `/api/queue-dismissals` (V3.2). Nothing is written to Provet or Siigo. */
export type DismissalResult = { ok: true } | { ok: false; message: string };

async function call(path: string, method: "POST" | "DELETE", id: string, what: "quitar" | "volver", body?: unknown): Promise<DismissalResult> {
  try {
    const { ok, status, data } = await apiRequest<Record<string, unknown>>(path, { method, body, cache: "no-store" });
    // Fail loudly: a 200 without the JSON body is not a confirmed write.
    if (!ok || data === null) return { ok: false, message: dismissFailureMessage(ok ? 502 : status, data, what) };
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(QUEUE_DISMISSAL_EVENT, { detail: { id } }));
    return { ok: true };
  } catch {
    return { ok: false, message: dismissFailureMessage(null, null, what) };
  }
}

export const requestDismiss = (id: string): Promise<DismissalResult> =>
  call("/api/queue-dismissals", "POST", id, "quitar", { documentKey: id });

export const requestRestore = (id: string): Promise<DismissalResult> =>
  call(`/api/queue-dismissals?documentKey=${encodeURIComponent(id)}`, "DELETE", id, "volver");
