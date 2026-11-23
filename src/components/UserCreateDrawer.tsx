"use client";

import { useState, type FormEvent } from "react";
import { Info, Loader2 } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, fieldAria, inputClasses, selectClasses } from "@/components/ui/Field";
import { parseDisplayName, parseEmail, type StaffRole } from "@/mappers/staffAdminRules";
import { roleLabel } from "@/mappers/staffUsersView";

interface Props {
  open: boolean;
  onClose: () => void;
  /** `null` = created (this drawer closes); otherwise the message to show. */
  onSubmit: (body: { email: string; displayName: string; role: StaffRole }) => Promise<string | null>;
}

const ROLES: StaffRole[] = ["employee", "mapper", "admin"];

/**
 * U3 (U-02) — «Crear usuario»: name, email and role; no password field (the app generates a temporary one).
 * The same email and name rules as the script run here only to point at the field; the server decides.
 * The role starts on Recepción, the narrower one: Administración is a deliberate choice.
 */
export function UserCreateDrawer({ open, onClose, onSubmit }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("employee");
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cleanName = parseDisplayName(name);
  const cleanEmail = parseEmail(email);
  const nameError = submitted && cleanName === null ? "Escriba un nombre de 1 a 80 caracteres." : undefined;
  const emailError = submitted && cleanEmail === null ? "Escriba un correo válido, por ejemplo ana@clinica.co." : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (cleanName === null || cleanEmail === null) return;
    setBusy(true);
    setError(null);
    const message = await onSubmit({ email: cleanEmail, displayName: cleanName, role });
    setBusy(false);
    if (message === null) {
      setName(""); setEmail(""); setRole("employee"); setSubmitted(false);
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
        <Alert tone="info" icon={<Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title="Contraseña temporal">
          Se genera una contraseña temporal que verá una sola vez. La persona la cambia al entrar.
        </Alert>
        {error && <Alert tone="err" title="No se pudo crear la cuenta">{error}</Alert>}
      </form>
    </Drawer>
  );
}
