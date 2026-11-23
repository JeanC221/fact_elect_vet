import { SANDBOX_CREDIT_NOTE_WARNING } from "@/mappers/emissionModeCopy";

/**
 * UX1a — the warning above «Esto no se puede deshacer» in the annulment and partial credit note dialogs. Presentation only:
 * `sandbox` comes from the page's shared, server-confirmed mode (`options.gate`), never from a fetch of its own and never a guess.
 */
export function SandboxCreditNoteNote({ sandbox }: { sandbox: boolean }) {
  if (!sandbox) return null;
  return <p data-testid="sandbox-credit-note-note" className="mb-1 font-semibold text-status-draft-text">{SANDBOX_CREDIT_NOTE_WARNING}</p>;
}
