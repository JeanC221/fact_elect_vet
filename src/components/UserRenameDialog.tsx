"use client";

import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useDialogBehavior } from "@/components/ui/useDialogBehavior";
import type { StaffUserRow } from "@/mappers/staffUsersView";

interface Props {
  /** `null` = closed. */
  user: StaffUserRow | null;
  onClose: () => void;
  /** `null` = saved (the dialog closes); otherwise the Spanish message shown inside. */
  onSubmit: (user: StaffUserRow, displayName: string) => Promise<string | null>;
}

/** UP4 (U-07) — fix the visible name only; the email never changes. The server validates (1–80, no invisible characters). */
export function UserRenameDialog({ user, onClose, onSubmit }: Props) {
  return user === null ? null : <Inner key={user.id} user={user} onClose={onClose} onSubmit={onSubmit} />;
}

function Inner({ user, onClose, onSubmit }: Props & { user: StaffUserRow }) {
  const titleId = useId();
  const inputId = useId();
  const [name, setName] = useState(user.displayName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDialogBehavior<HTMLDivElement>({ open: true, busy, onClose });
  const unchanged = name.trim() === user.displayName;

  async function save() {
    setBusy(true);
    setError(null);
    const failure = await onSubmit(user, name);
    setBusy(false);
    if (failure === null) onClose();
    else setError(failure);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className="flex w-[520px] max-w-full flex-col rounded-md bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]">
        <h2 id={titleId} className="px-5 pt-4 text-lg font-semibold text-slate-text">Editar nombre de {user.displayName}</h2>
        <div className="flex flex-col gap-1.5 px-5 py-3 text-sm text-slate-text">
          <label htmlFor={inputId} className="text-[13px] font-semibold">Nombre visible</label>
          <input
            id={inputId}
            value={name}
            maxLength={80}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            className="h-9 rounded-md border border-grid-line bg-pure-white px-2.5 text-sm outline-none focus:border-clinical-blue focus:ring-1 focus:ring-clinical-blue"
          />
          <span className="text-xs text-muted">
            Se ve en «la tiene abierta» y en el historial (también en lo ya emitido). La barra superior de esa persona lo muestra cuando vuelva a entrar. El correo no cambia.
          </span>
          {error && <p role="alert" className="rounded-md border border-status-rejected-border bg-status-rejected-bg px-2.5 py-2 text-[13px] text-status-rejected-text">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="primary" size="lg" onClick={() => void save()} disabled={busy || name.trim() === "" || unchanged}>
            {busy ? (<><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />Guardando…</>) : "Guardar nombre"}
          </Button>
        </div>
      </div>
    </div>
  );
}
