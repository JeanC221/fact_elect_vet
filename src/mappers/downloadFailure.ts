import type { InvoiceStatus } from "@/mappers/consultationQueue";

/**
 * The second line of the toast when a PDF or XML download fails. The download route asks Siigo for the stored document whatever its DIAN
 * state; what Siigo returns for a document the DIAN has not accepted (waiting, rejected) or one that was annulled is not measured, so the
 * text only says what may be happening and where to look — it never claims a cause.
 */
const RETRY = "Intente de nuevo en un minuto.";

export function downloadFailureHint(status: InvoiceStatus | undefined, format: "pdf" | "xml"): string {
  const file = format.toUpperCase();
  switch (status) {
    case "Draft": return `${RETRY} Mientras la DIAN no responda, el ${file} puede no estar listo; si no sale, descárguelo desde Siigo Nube.`;
    case "Rejected": return `${RETRY} Es una factura rechazada por la DIAN: si no sale, descargue el ${file} desde Siigo Nube.`;
    case "Annulled": return `${RETRY} Es una factura anulada: si no sale, descargue el ${file} desde Siigo Nube.`;
    default: return RETRY;
  }
}
