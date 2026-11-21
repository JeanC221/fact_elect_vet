import type { QueueStateStatus, QueueStateWire } from "@/mappers/queueStateWire";

/**
 * M.5 (`docs/AUDIT_REPORT.md` §16.3-C) — what the open «Edición Rápida» panel says about its own row.
 * Pure: the panel used to ignore `queueState`, so a PC that opened a consultation kept an enabled
 * button while another PC emitted it (E2) or Provet changed it underneath (E13).
 *
 * Only a verified server state counts (`status === "ok"`, same rule as `partitionQueueRows`): cached
 * or unverified rows never lock the button, because the claim on the server stays the real mutex.
 * The soft lock (EN_EDICION) is the `EditLockNotice`'s business, and PENDIENTE (also «rebill») is billable.
 */
export type DrawerRowTone = "amber" | "green" | "red";

export interface DrawerRowStatus {
  tone: DrawerRowTone;
  /** Fixed Spanish text for recepción; no jargon, no server free text. */
  text: string;
  /** «Emitir Factura» stays off while this banner is up. */
  blocksEmit: true;
  /** Nothing to do from this panel (already invoiced, or F.2: billed outside the app): it offers «Cerrar» instead of a retry. */
  offerClose: boolean;
}

const UNKNOWN_TEXT =
  "No sabemos todavía si la factura se creó. La app lo está comprobando con Siigo; no la emita de nuevo. Si en 30 min sigue así, avise al área que corresponde.";

export function drawerRowStatus(
  queueState: QueueStateWire | null | undefined,
  status: QueueStateStatus | null,
): DrawerRowStatus | null {
  if (status !== "ok" || !queueState) return null;
  const { state, reason, invoiceId, attemptName } = queueState;
  // §16.6 Q6: the name when the server has one, else «Otro puesto».
  const who = attemptName ? attemptName : "Otro puesto";
  switch (state) {
    case "PENDIENTE":
    case "EN_EDICION":
      return null;
    case "FUERA_DE_CORTE":
      return {
        tone: "amber",
        text:
          reason === "before_billing_start"
            ? "Esta consulta se finalizó en Provet antes del inicio de la app. Se factura en Siigo Nube, no aquí."
            : "Provet no informa cuándo se finalizó esta consulta. No la emita aquí; avise al área que corresponde.",
        blocksEmit: true,
        offerClose: true,
      };
    case "DESCARTADA":
      // V3.2 — quitada de la lista con «Ya está en Siigo»; el servidor la rechaza desde V3.3.
      return {
        tone: "amber",
        text: "Esta factura se quitó de la lista porque ya está en Siigo. No la emita aquí; si fue un error, vuelva a ponerla en la lista.",
        blocksEmit: true,
        offerClose: true,
      };
    case "FACTURADO":
      return {
        tone: "green",
        text: invoiceId
          ? `Esta consulta ya fue facturada (factura ${invoiceId}) desde otro puesto.`
          : "Esta consulta ya fue facturada desde otro puesto.",
        blocksEmit: true,
        offerClose: true,
      };
    case "EN_PROCESO":
      return {
        tone: "amber",
        text:
          reason === "annulling"
            ? `${who} está anulando la factura de esta consulta en este momento. Espere; no la emita aquí.`
            : `${who} está emitiendo esta factura en este momento. Espere; no la emita aquí.`,
        blocksEmit: true,
        offerClose: false,
      };
    case "ERROR":
      if (reason === "dian_rejected") {
        return {
          tone: "red",
          text: "La DIAN rechazó la factura de esta consulta. No la vuelva a emitir aquí: corríjala y reenvíela desde Siigo Nube.",
          blocksEmit: true,
          offerClose: false,
        };
      }
      if (reason === "orphan_annulling") {
        return {
          tone: "amber",
          text: "Hay una anulación sin confirmar en esta consulta. No la emita de nuevo; avise al área que corresponde.",
          blocksEmit: true,
          offerClose: false,
        };
      }
      if (reason === "unknown_status") {
        return {
          tone: "red",
          text: "El estado de esta consulta no se reconoce. No la emita; avise al área que corresponde.",
          blocksEmit: true,
          offerClose: false,
        };
      }
      return { tone: "amber", text: UNKNOWN_TEXT, blocksEmit: true, offerClose: false };
  }
}

/** The inputs of the amounts Provet can change under an open panel: header total and every line. */
export interface ChangeSignatureSource {
  total: number;
  items: readonly { code: string; quantity: number; lineTotal: number }[];
}

/** Stable text of the total and the lines; two details with equal amounts yield the same string. */
export function detailSignature(detail: ChangeSignatureSource | null | undefined): string | null {
  if (!detail) return null;
  const lines = detail.items.map((i) => `${i.code}|${i.quantity}|${i.lineTotal}`).join(";");
  return `${detail.total}#${lines}`;
}

/** E13: the total or the lines now differ from what the panel opened (and the user last reviewed) with. */
export function providerChangedUnderPanel(baseline: string | null, current: string | null): boolean {
  return baseline !== null && current !== null && baseline !== current;
}

export const PROVET_CHANGED_TEXT =
  "Provet cambió esta consulta mientras la tenía abierta (total o líneas). Revise los datos antes de emitir.";
