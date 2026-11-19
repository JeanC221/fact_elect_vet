"use client";

import { useState } from "react";
import { CheckCircle2, OctagonX, Plus } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PanelCard, PanelFailureAlert } from "@/components/ui/AdminPanel";
import { TemporaryPasswordDialog } from "@/components/TemporaryPasswordDialog";
import { UserCreateDrawer } from "@/components/UserCreateDrawer";
import { UsersTable } from "@/components/UsersTable";
import { useStaffUsers } from "@/hooks/useStaffUsers";
import { rosterSummary, type StaffUserRow } from "@/mappers/staffUsersView";

/**
 * U3 (U-01…U-05) — staff accounts, admin only (the page and `/api/settings/users` both enforce it).
 * Presentation: the list state lives in `useStaffUsers`, the HTTP in `staffAdminClient`. The guards
 * («último administrador», «usted mismo») are the server's: their Spanish answer is shown here as is.
 */
export function UsersPanel({ selfId }: { selfId: string }) {
  const s = useStaffUsers();
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState<StaffUserRow | null>(null);
  const [deactivating, setDeactivating] = useState(false);

  async function deactivate(user: StaffUserRow) {
    setDeactivating(true);
    await s.act(user, "deactivate");
    setDeactivating(false);
    setConfirming(null);
  }

  const f = s.failure;
  return (
    <PanelCard
      wide
      title="Usuarios"
      meta={s.users ? rosterSummary(s.users) : undefined}
      actions={
        <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Crear usuario
        </Button>
      }
    >
      {f?.kind === "session" || f?.kind === "forbidden" ? (
        <PanelFailureAlert failure={f} sessionText="Vuelva a entrar para ver y gestionar los usuarios; no se perdió nada." forbiddenText="Su cuenta no es de Administración." />
      ) : f ? (
        <Alert
          tone="err"
          icon={<OctagonX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          title="No se pudo leer la lista de usuarios"
          actions={<Button size="sm" variant="secondary" onClick={() => void s.load()}>Reintentar</Button>}
        >
          {f.message}
        </Alert>
      ) : null}
      {s.actionError && (
        <Alert tone="err" icon={<OctagonX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={s.actionError.title} onDismiss={s.clearActionError}>
          {s.actionError.text}
        </Alert>
      )}
      {s.notice && (
        <Alert tone="ok" icon={<CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />} title={s.notice} onDismiss={s.clearNotice} />
      )}

      {s.users?.length === 0 ? (
        <EmptyState title="Todavía no hay usuarios">Cree la primera cuenta con «Crear usuario».</EmptyState>
      ) : !f || s.users ? (
        <UsersTable users={s.users} selfId={selfId} busyId={s.busyId} now={new Date()} onAction={(action, user) => (action === "deactivate" ? setConfirming(user) : void s.act(user, action))} />
      ) : null}

      <UserCreateDrawer open={creating} onClose={() => setCreating(false)} onSubmit={s.create} />
      <ConfirmDialog
        open={confirming !== null}
        title={`¿Desactivar a ${confirming?.displayName ?? ""}?`}
        consequence="No podrá entrar y se cierran sus sesiones abiertas. Sus facturas y la auditoría se conservan. Puede reactivarla cuando quiera."
        confirmLabel="Desactivar"
        busyLabel="Desactivando…"
        busy={deactivating}
        onConfirm={() => confirming && void deactivate(confirming)}
        onCancel={() => setConfirming(null)}
      />
      {s.temp && <TemporaryPasswordDialog name={s.temp.name} password={s.temp.password} onClose={s.clearTemp} />}
    </PanelCard>
  );
}
