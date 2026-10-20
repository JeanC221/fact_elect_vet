import type { ToastTone } from "@/components/ui/Toast";
import type { DianCheckResponse } from "@/mappers/dianCheck";
import type { InvoiceStatus } from "@/mappers/consultationQueue";

/** H-10 / M-25: the tone of the toast after a full annulment, by the credit note's status (texts live in the mapper). */
export function annulmentToastTone(creditNoteStatus: InvoiceStatus): ToastTone {
  if (creditNoteStatus === "Rejected") return "err";
  if (creditNoteStatus === "Accepted") return "ok";
  return "warn";
}

/** H-10: the tone of the «Consultar DIAN» toast; mirrors the branches of `dianCheckToastMessage`. */
export function dianCheckToastTone(response: DianCheckResponse): ToastTone {
  if (response.result === "throttled") return "info";
  if (response.outcome === "accepted") return "ok";
  if (response.outcome === "rejected") return "err";
  switch (response.entry?.status) {
    case "Accepted": return "ok";
    case "Rejected": return "err";
    case "Draft": return "warn";
    default: return "info";
  }
}
