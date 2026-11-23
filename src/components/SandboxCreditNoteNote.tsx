import { SANDBOX_CREDIT_NOTE_WARNING, UNCONFIRMED_CREDIT_NOTE_WARNING, type CreditNoteModeNote } from "@/mappers/emissionModeCopy";

/**
 * UX1a — the warning above «Esto no se puede deshacer» in the annulment and partial credit note dialogs. Presentation only:
 * `mode` comes from the page's shared, server-confirmed gate (`creditNoteModeNote(options.gate)`), never from a fetch of its own.
 */
export function SandboxCreditNoteNote({ mode }: { mode: CreditNoteModeNote }) {
  if (!mode) return null;
  return <p data-testid="sandbox-credit-note-note" className="mb-1 font-semibold text-status-draft-text">{mode === "sandbox" ? SANDBOX_CREDIT_NOTE_WARNING : UNCONFIRMED_CREDIT_NOTE_WARNING}</p>;
}
