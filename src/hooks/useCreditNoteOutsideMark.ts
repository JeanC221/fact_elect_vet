import { useCallback, useState } from "react";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import type { ToastTone } from "@/components/ui/Toast";
import { requestOutsideMark, requestOutsideUnmark } from "@/services/creditNoteOutsideMarkClient";

interface Options {
  /** Reads the queue again: the refresh after a confirmed save (the row must leave without F5). */
  reload: () => void;
  showToast: (title: string, tone?: ToastTone, detail?: string) => void;
}

/** State of the «Ya la hice en Siigo» dialog. The server confirms the write before the row leaves the list. */
export function useCreditNoteOutsideMark({ reload, showToast }: Options) {
  const [target, setTarget] = useState<CreditNoteQueueItem | null>(null);
  const [siigoNumber, setSiigoNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unmarkingId, setUnmarkingId] = useState<string | null>(null);

  const open = useCallback((item: CreditNoteQueueItem) => {
    setSiigoNumber("");
    setError(null);
    setTarget(item);
  }, []);
  const close = useCallback(() => {
    if (!busy) setTarget(null);
  }, [busy]);

  const confirm = useCallback(async () => {
    if (!target || busy) return;
    setBusy(true);
    setError(null);
    const result = await requestOutsideMark(target.provetCreditNoteId, siigoNumber);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    showToast(`Devolución #${target.provetCreditNoteId} marcada como hecha en Siigo.`, "ok", "Salió de la lista.");
    setTarget(null);
    reload();
  }, [target, busy, siigoNumber, reload, showToast]);

  /** «Deshacer»: the row is back in the list only after the server confirmed, then the queue is read again. */
  const undo = useCallback(async (item: CreditNoteQueueItem) => {
    if (unmarkingId !== null) return;
    setUnmarkingId(item.provetCreditNoteId);
    const result = await requestOutsideUnmark(item.provetCreditNoteId);
    setUnmarkingId(null);
    if (!result.ok) {
      showToast("No se pudo deshacer.", "err", result.message);
      return;
    }
    showToast(`Devolución #${item.provetCreditNoteId} volvió a la lista.`, "ok");
    reload();
  }, [unmarkingId, reload, showToast]);

  return { unmarkingId, undo, target, siigoNumber, setSiigoNumber, busy, error, open, close, confirm };
}
