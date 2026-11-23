"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, fieldAria, inputClasses } from "@/components/ui/Field";
import { PASSWORD_MIN_LENGTH } from "@/mappers/auth";
import { parseDisplayName, type StaffRole } from "@/mappers/staffAdminRules";
import { STAFF_EMAIL_DOMAIN, parseUsername } from "@/mappers/staffUsername";
import { chosenPasswordSchema } from "@/schemas/staffUserAdmin";
import { roleLabel } from "@/mappers/staffUsersView";

interface Props {
  open: boolean;
  onClose: () => void;
  /** `null` = created (this drawer closes); otherwise the message to show. */
  onSubmit: (body: { email: string; displayName: string; role: StaffRole; password: string }) => Promise<string | null>;
}

/** The two roles the web creates (`CREATABLE_ROLES`); «Recepción» sola is no longer offered. The narrower one is first and the default. */
const ROLES: { value: StaffRole; does: string }[] = [
  { value: "mapper", does: "Emite facturas y notas crédito, ve la cola y el historial, y mapea los ítems de Provet a productos de Siigo." },
  { value: "admin", does: "Todo lo anterior, y además ajustes (credenciales, modo de emisión, catálogos), usuarios, herramientas, auditoría y descartar consultas («Ya está en Siigo»)." },
];

/** Radio card: a real radio inside its label, like `EmissionModeCards`. */
const card = (on: boolean, busy: boolean) =>
  `flex cursor-pointer items-start gap-2 rounded-md border bg-pure-white p-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-clinical-blue ${
    on ? "border-clinical-blue ring-1 ring-inset ring-clinical-blue" : "border-input-border hover:bg-cool-grey"}${busy ? " cursor-not-allowed opacity-50" : ""}`;

/**
 * U3 (U-02) — «Crear usuario»: name, user, role and the password the admin chooses for the person. The person types
 * the user only; the email is `user@38plus.com` (`staffUsername.ts`). That password is definitive: no temporary one and
 * no forced change at the first login. The same rules as the server run here only to point at the field; the server decides.
 * The role starts on the narrower one: Administración is a deliberate choice.
 */
export function UserCreateDrawer({ open, onClose, onSubmit }: Props) {
  const [name, setName] = useState("");
  const [user, setUser] = useState("");
  const [role, setRole] = useState<StaffRole>("mapper");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanName = parseDisplayName(name);
  const parsed = parseUsername(user);
  const nameError = submitted && cleanName === null ? "Escriba un nombre de 1 a 80 caracteres." : undefined;
  const userError = (submitted || user.includes("@")) && !parsed.ok ? parsed.message : undefined;

  const checked = chosenPasswordSchema.safeParse(password);
  const passError = submitted && !checked.success ? checked.error.issues[0]?.message : undefined;
  const repeatError = submitted && checked.success && repeat.trim() !== checked.data ? "Las contraseñas no coinciden." : undefined;
  const type = show ? "text" : "password";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (cleanName === null || !parsed.ok || !checked.success || repeat.trim() !== checked.data) return;
    setBusy(true);
    setError(null);
    const message = await onSubmit({ email: parsed.email, displayName: cleanName, role, password: checked.data });
    setBusy(false);
    if (message === null) {
      setName(""); setUser(""); setRole("mapper"); setPassword(""); setRepeat(""); setShow(false); setSubmitted(false);
      onClose();
    } else setError(message);
  }

  return (
    <Drawer
      open={open}
      title="Crear usuario"
      onClose={onClose}
      busy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="lg" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="primary" size="lg" type="submit" form="user-create-form" disabled={busy}>
            {busy ? <><Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />Creando…</> : "Crear usuario"}
          </Button>
        </div>
      }
    >
      <form id="user-create-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="user-name" label="Nombre visible" error={nameError} help="Es el nombre que verán los demás en «la tiene abierta».">
          <input id="user-name" className={inputClasses(!!nameError)} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" {...fieldAria("user-name", nameError, true)} />
        </Field>
        <Field id="user-login" label="Usuario" error={userError} help={parsed.ok ? <>Entrará con <b className="font-semibold text-slate-text">{parsed.email}</b></> : `La app agrega @${STAFF_EMAIL_DOMAIN} al crearlo.`}>
          <div className={`flex h-[34px] overflow-hidden rounded-md border bg-pure-white focus-within:outline focus-within:outline-2 focus-within:outline-clinical-blue ${userError ? "border-danger ring-1 ring-inset ring-danger" : "border-input-border"}`}>
            <input id="user-login" className="min-w-0 flex-1 bg-transparent px-2.5 text-sm text-slate-text outline-none" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} {...fieldAria("user-login", userError, true)} />
            <span className="flex items-center border-l border-input-border bg-cool-grey px-2.5 text-sm text-muted">@{STAFF_EMAIL_DOMAIN}</span>
          </div>
        </Field>
        <fieldset className="space-y-1.5" disabled={busy}>
          <legend className="mb-1 block text-[13px] font-medium text-slate-text">Rol</legend>
          {ROLES.map((r) => (
            <label key={r.value} className={card(role === r.value, busy)}>
              <input type="radio" name="user-role" value={r.value} checked={role === r.value} onChange={() => setRole(r.value)} className="mt-0.5 h-4 w-4 shrink-0 accent-clinical-blue" />
              <span className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold text-slate-text">{roleLabel(r.value)}</span>
                <span className="text-xs text-muted">{r.does}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field id="user-password" label="Contraseña" error={passError} help={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`}>
          <input id="user-password" type={type} className={inputClasses(!!passError)} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" {...fieldAria("user-password", passError, true)} />
        </Field>
        <Field id="user-password-repeat" label="Repita la contraseña" error={repeatError}>
          <input id="user-password-repeat" type={type} className={inputClasses(!!repeatError)} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" {...fieldAria("user-password-repeat", repeatError, true)} />
        </Field>
        <Button variant="ghost" size="sm" onClick={() => setShow((v) => !v)} aria-pressed={show} className="-mt-2 self-start">
          {show ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
          {show ? "Ocultar" : "Ver"}
        </Button>
        <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Esta es su contraseña">
          La persona entra con ella y no se le pide cambiarla. Entréguesela en persona o por un canal privado.
        </Alert>
        {error && <Alert tone="err" title="No se pudo crear la cuenta">{error}</Alert>}
      </form>
    </Drawer>
  );
}
