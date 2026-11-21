import { apiRequest } from "@/services/apiClient";
import { outsideMarkFailureMessage } from "@/mappers/creditNoteOutsideMark";

/** Browser half of «Ya la hice en Siigo» (`/api/credit-note-outside-marks`). Nothing is written to Provet or Siigo. */
export type OutsideMarkResult = { ok: true } | { ok: false; message: string };

async function call(path: string, method: "POST" | "DELETE", what: "marcar" | "deshacer", body?: unknown): Promise<OutsideMarkResult> {
  try {
    const { ok, status, data } = await apiRequest<Record<string, unknown>>(path, { method, body, cache: "no-store" });
    // Fail loudly: a 200 without the JSON body is not a confirmed write.
    if (!ok || data === null) return { ok: false, message: outsideMarkFailureMessage(ok ? 502 : status, data, what) };
    return { ok: true };
  } catch {
    return { ok: false, message: outsideMarkFailureMessage(null, null, what) };
  }
}

export const requestOutsideMark = (provetCreditNoteId: string, siigoNumber: string): Promise<OutsideMarkResult> =>
  call("/api/credit-note-outside-marks", "POST", "marcar", siigoNumber.trim() ? { provetCreditNoteId, siigoNumber: siigoNumber.trim() } : { provetCreditNoteId });

export const requestOutsideUnmark = (provetCreditNoteId: string): Promise<OutsideMarkResult> =>
  call(`/api/credit-note-outside-marks?provetCreditNoteId=${encodeURIComponent(provetCreditNoteId)}`, "DELETE", "deshacer");
