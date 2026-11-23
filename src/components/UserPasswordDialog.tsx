"use client";

import { useId, useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useDialogBehavior } from "@/components/ui/useDialogBehavior";
import { PASSWORD_MIN_LENGTH } from "@/mappers/auth";
import { chosenPasswordSchema } from "@/schemas/staffUserAdmin";
import type { StaffUserRow } from "@/mappers/staffUsersView";

interface Props {
  /** `null` = closed. */
  user: StaffUserRow | null;
  onClose: () => void;
  /** `null` = saved (the dialog closes); otherwise the Spanish message shown inside. */
  onSubmit: (user: StaffUserRow, password: string) => Promise<string | null>;
}

const INPUT = "h-9 rounded-md border border-grid-line bg-pure-white px-2.5 text-sm outline-none focus:border-clinical-blue focus:ring-1 focus:ring-clinical-blue";

/**
 * The admin types the password the person will use. Same policy as «Cambiar contraseña»
 * (`chosenPasswordSchema`); the server checks it again. It is definitive: the person is not
 * asked to change it (they can any time from «Cambiar contraseña»). Lives in this render only: never logged or stored.
 */
export function UserPasswordDialog({ user, onClose, onSubmit }: Props) {
  return user === null ? null : <Inner key={user.id} user={user} onClose={onClose} onSubmit={onSubmit} />;
}

function Inner({ user, onClose, onSubmit }: Props & { user: StaffUserRow }) {
  const titleId = useId();
  const passId = useId();
  const repeatId = useId();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useDialogBehavior<HTMLFormElement>({ open: true, busy, onClose });
  const type = show ? "text" : "password";

  async function save() {
    const checked = chosenPasswordSchema.safeParse(password);
    if (!checked.success) return setError(checked.error.issues[0]?.message ?? "Contraseña inválida.");
    if (repeat.trim() !== checked.data) return setError("Las contraseñas no coinciden.");
    setBusy(true);
    setError(null);
    const failure = await onSubmit(user, checked.data);
    setBusy(false);
    if (failure === null) onClose();
    else setError(failure);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onSubmit={(e) => { e.preventDefault(); void save(); }}
        className="flex w-[520px] max-w-full flex-col rounded-md bg-pure-white shadow-[0_20px_48px_rgba(15,23,42,0.28)]"
      >
        <h2 id={titleId} className="px-5 pt-4 text-lg font-semibold text-slate-text">Escribir la contraseña de {user.displayName}</h2>
        <div className="flex flex-col gap-1.5 px-5 py-3 text-sm text-slate-text">
          <label htmlFor={passId} className="text-[13px] font-semibold">Contraseña nueva</label>
          <input id={passId} type={type} value={password} autoComplete="new-password" disabled={busy} onChange={(e) => setPassword(e.target.value)} className={INPUT} />
          <label htmlFor={repeatId} className="mt-1 text-[13px] font-semibold">Repita la contraseña</label>
          <input id={repeatId} type={type} value={repeat} autoComplete="new-password" disabled={busy} onChange={(e) => setRepeat(e.target.value)} className={INPUT} />
          <Button variant="ghost" size="sm" onClick={() => setShow((s) => !s)} aria-pressed={show} className="self-start">
            {show ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            {show ? "Ocultar" : "Ver"}
          </Button>
          <span className="text-xs text-muted">
            Mínimo {PASSWORD_MIN_LENGTH} caracteres. Sus sesiones abiertas se cierran y {user.displayName} entra con esta contraseña. Entréguela en persona o por un canal privado.
          </span>
          {error && <p role="alert" className="rounded-md border border-status-rejected-border bg-status-rejected-bg px-2.5 py-2 text-[13px] text-status-rejected-text">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 px-5 pb-4 pt-1">
          <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button type="submit" variant="primary" size="lg" disabled={busy || password === "" || repeat === ""}>
            {busy ? (<><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />Guardando…</>) : "Guardar contraseña"}
          </Button>
        </div>
      </form>
    </div>
  );
}
