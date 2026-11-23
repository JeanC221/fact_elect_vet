"use client";

import { useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";

/**
 * Plan UX · UX2 (F-05) — Esc, a click outside or the X used to drop what was typed in the drawer without a word.
 * With `dirty`, a close request asks first; without it, it closes as before. Render `dialog` next to the drawer.
 */
export function useDiscardGuard(dirty: boolean, onClose: () => void) {
  const [asking, setAsking] = useState(false);
  const requestClose = () => (dirty ? setAsking(true) : onClose());
  const dialog = (
    <ConfirmDialog
      open={asking}
      title="¿Descartar los cambios de esta factura?"
      consequence="Lo que corrigió en este panel no se guarda. Al volver a abrirlo, empieza con los datos de Provet."
      confirmLabel="Descartar cambios"
      cancelLabel="Seguir editando"
      onConfirm={() => { setAsking(false); onClose(); }}
      onCancel={() => setAsking(false)}
    />
  );
  return { requestClose, dialog };
}
