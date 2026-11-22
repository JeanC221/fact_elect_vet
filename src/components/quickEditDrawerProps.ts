import type { QuickEditDetail, QuickEditFormValues } from "@/mappers/consultationQueue";
import type { EmissionGate } from "@/mappers/emissionModeState";
import type { UnmappedItem } from "@/mappers/provetToSiigo";
import type { InvoicePaymentMode } from "@/mappers/paymentMode";
import type { EditLockSnapshot } from "@/hooks/editLockController";
import type { QueueStateStatus, QueueStateWire } from "@/mappers/queueStateWire";
import type { CustomerRefInput } from "@/mappers/customerRef";
import type { QuickAction } from "@/services/errorTranslator";

/** Props of `QuickEditDrawer` (moved out of the component by Plan CF · CF7 to keep it under 150 lines). */
export interface QuickEditDrawerProps {
  detail: QuickEditDetail | null; isSubmitting: boolean; errorMessage: string | null;
  /** Technical text behind the message: Siigo's own, or the DIAN's for a rejection. Shown folded, never instead of `errorMessage`. */
  errorDetail?: string | null;
  /** `TranslatedError.code` of the failed emission («rejected» = the DIAN refused it). */
  errorCode?: string | null; errorSeverity?: "error" | "warning"; errorQuickAction?: QuickAction; onQuickAction?: (action: QuickAction) => void;
  /** E-07: current automatic retry (0 = none) out of `maxRetries`, shown in the footer while emitting. */
  retryAttempt?: number; maxRetries?: number;
  /** E-04: administration sees the link to the catalog; reception is told to ask for it. */
  isAdmin?: boolean;
  /** Configured fallback Siigo product code (Ajustes → Mapeo); 10.10 lines with no Siigo product (non-empty blocks). */
  fallbackItemCode?: string; unmappedItems?: readonly UnmappedItem[];
  /** Configured Siigo FV document type and seller — required to emit, no hardcoded fallback. */
  documentTypeId?: number; sellerId?: number;
  /** T9 (9.10): admin defaults from Ajustes → Mapeo; city preselected when Provet's has no exact match. */
  defaultCity?: string | null; defaultFiscalResponsibility?: string | null;
  /** P4/A2 · T9 — the clinic's payment mode (Ajustes → Mapeo). The server re-checks it (T6). */
  paymentMode?: InvoicePaymentMode;
  /** Emission-mode gate. Blocks the button when the mode could not be confirmed. */
  gate: EmissionGate; isRetryingMode?: boolean; onRetryMode?: () => void;
  onClose: () => void; /** CE5: `customerRef` is what the button was enabled with; `submitEmission` must build the same body (`null` = the full one). */
  onSubmit: (values: QuickEditFormValues, customerRef?: CustomerRefInput | null) => void;
  /** Plan CE · CE5 — `CUSTOMER_ID_ONLY_ENABLED` as the server last confirmed it (`useEmissionOptions`); off when unknown. */
  customerIdOnly?: boolean;
  /** M.4 — this consultation's last emission ended without a known outcome: the button stays off until the queue confirms. */
  emissionBlocked?: boolean;
  /** Soft edit lock (T5). Advisory: only drives a notice, never `canSubmit`. */
  lock?: EditLockSnapshot & { takeover: () => void; dismissNotice: () => void };
  /** M.5 — the server's current word on this row (§16.3-C). Only used with `queueStateStatus === "ok"`. */
  rowState?: QueueStateWire | null; queueStateStatus?: QueueStateStatus | null;
  /** Plan D · D6 (§5): opened from the queue's grey note — errors shown, cursor on `target` (`fiscal` kept for the callers). */
  initialFocus?: { target: string; fiscal?: true };
}
