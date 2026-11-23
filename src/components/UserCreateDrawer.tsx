"use client";

import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Info, Loader2 } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, fieldAria, inputClasses, selectClasses } from "@/components/ui/Field";
import { PASSWORD_MIN_LENGTH } from "@/mappers/auth";
import { parseDisplayName, parseEmail, type StaffRole } from "@/mappers/staffAdminRules";
import { chosenPasswordSchema } from "@/schemas/staffUserAdmin";
import { roleLabel } from "@/mappers/staffUsersView";

interface Props {
  open: boolean;
  onClose: () => void;
  /** `null` = created (this drawer closes); otherwise the message to show. */
  onSubmit: (body: { email: string; displayName: string; role: StaffRole; password: string }) => Promise<string | null>;
}

const ROLES: StaffRole[] = ["employee", "mapper", "admin"];

/**
 * U3 (U-02) — «Crear usuario»: name, email, role and the password the admin chooses for the person. That password is
 * definitive: there is no temporary one and no forced change at the first login (the person can change it any time).
 * The same email, name and password rules as the server run here only to point at the field; the server decides.
 * The role starts on Recepción, the narrower one: Administración is a deliberate choice.
 */
export function UserCreateDrawer({ open, onClose, onSubmit }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("employee");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanName = parseDisplayName(name);
  const cleanEmail = parseEmail(email);
  const nameError = submitted && cleanName === null ? "Escriba un nombre de 1 a 80 caracteres." : undefined;
  const emailError = submitted && cleanEmail === null ? "Escriba un correo válido, por ejemplo ana@clinica.co." : undefined;

  const checked = chosenPasswordSchema.safeParse(password);
  const passError = submitted && !checked.success ? checked.error.issues[0]?.message : undefined;
  const repeatError = submitted && checked.success && repeat.trim() !== checked.data ? "Las contraseñas no coinciden." : undefined;
  const type = show ? "text" : "password";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (cleanName === null || cleanEmail === null || !checked.success || repeat.trim() !== checked.data) return;
    setBusy(true);
    setError(null);
    const message = await onSubmit({ email: cleanEmail, displayName: cleanName, role, password: checked.data });
    setBusy(false);
    if (message === null) {
      setName(""); setEmail(""); setRole("employee"); setPassword(""); setRepeat(""); setShow(false); setSubmitted(false);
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
      <form id="user-create-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
        <Field id="user-name" label="Nombre visible" error={nameError} help="Es el nombre que verán los demás en «la tiene abierta».">
          <input id="user-name" className={inputClasses(!!nameError)} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" {...fieldAria("user-name", nameError, true)} />
        </Field>
        <Field id="user-email" label="Correo" error={emailError}>
          <input id="user-email" type="email" className={inputClasses(!!emailError)} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" {...fieldAria("user-email", emailError)} />
        </Field>
        <Field id="user-role" label="Rol" help="Recepción: cola, emitir, historial. Recepción con catálogo: lo de Recepción y además mapea ítems. Administración además gestiona ajustes y usuarios.">
          <select id="user-role" className={selectClasses()} value={role} onChange={(e) => setRole(e.target.value as StaffRole)} {...fieldAria("user-role", undefined, true)}>
            {ROLES.map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
        </Field>
        <Field id="user-password" label="Contraseña" error={passError} help={`Mínimo ${PASSWORD_MIN_LENGTH} caracteres.`}>
          <input id="user-password" type={type} className={inputClasses(!!passError)} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" {...fieldAria("user-password", passError, true)} />
        </Field>
        <Field id="user-password-repeat" label="Repita la contraseña" error={repeatError}>
          <input id="user-password-repeat" type={type} className={inputClasses(!!repeatError)} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" {...fieldAria("user-password-repeat", repeatError, true)} />
        </Field>
        <Button variant="ghost" size="sm" onClick={() => setShow((v) => !v)} aria-pressed={show} className="self-start">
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
