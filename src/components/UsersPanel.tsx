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
import { UserPasswordDialog } from "@/components/UserPasswordDialog";
import { UserRenameDialog } from "@/components/UserRenameDialog";
import { UsersTable } from "@/components/UsersTable";
import { useStaffUsers } from "@/hooks/useStaffUsers";
import { confirmFor, type ConfirmedAction } from "@/mappers/staffUserConfirm";
import { hiddenCount, rosterSummary, visibleUsers, type RowAction, type StaffUserRow } from "@/mappers/staffUsersView";

/**
 * U3 (U-01…U-05) — staff accounts, admin only (the page and `/api/settings/users` both enforce it).
 * Presentation: the list state lives in `useStaffUsers`, the HTTP in `staffAdminClient`. The guards
 * («último administrador», «usted mismo») are the server's: their Spanish answer is shown here as is.
 */
export function UsersPanel({ selfId }: { selfId: string }) {
  const s = useStaffUsers();
  const [creating, setCreating] = useState(false);
  // UX2 (U-01): «Desactivar», «Restablecer contraseña» and «Cerrar sesiones» cut someone off: each asks first.
  const [confirming, setConfirming] = useState<{ action: ConfirmedAction; user: StaffUserRow } | null>(null);
  const [acting, setActing] = useState(false);
  const [renaming, setRenaming] = useState<StaffUserRow | null>(null);
  const [choosing, setChoosing] = useState<StaffUserRow | null>(null);
  const [hideInactive, setHideInactive] = useState(true);

  async function confirmed({ action, user }: { action: ConfirmedAction; user: StaffUserRow }) {
    setActing(true);
    await s.act(user, action);
    setActing(false);
    setConfirming(null);
  }

  function onAction(action: RowAction["id"], user: StaffUserRow) {
    if (action === "deactivate" || action === "reset" || action === "revoke" || action === "delete") setConfirming({ action, user });
    else if (action === "rename") setRenaming(user);
    else if (action === "setPassword") setChoosing(user);
    else void s.act(user, action);
  }

  const copy = confirming ? confirmFor(confirming.action, confirming.user, selfId) : null;
  const f = s.failure;
  const hidden = s.users ? hiddenCount(s.users) : 0;
  const hiding = hideInactive && hidden > 0;
  const shown = s.users ? visibleUsers(s.users, hiding) : null;
  return (
    <PanelCard
      wide
      title="Usuarios"
      hideTitle
      meta={shown ? rosterSummary(shown, hiding) : undefined}
      actions={
        <>
          {hidden > 0 && (
            <label className="mr-3 flex cursor-pointer items-center gap-1.5 text-[13px] text-slate-text">
              <input type="checkbox" checked={hideInactive} onChange={(e) => setHideInactive(e.target.checked)} className="h-4 w-4 accent-clinical-blue" />
              <span>Ocultar desactivadas{hideInactive && <span className="text-muted"> · {hidden} {hidden === 1 ? "oculta" : "ocultas"}</span>}</span>
            </label>
          )}
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />Crear usuario
          </Button>
        </>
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
        <UsersTable users={shown} selfId={selfId} busyId={s.busyId} now={new Date()} onAction={onAction} />
      ) : null}

      <UserRenameDialog user={renaming} onClose={() => setRenaming(null)} onSubmit={s.rename} />
      <UserPasswordDialog user={choosing} onClose={() => setChoosing(null)} onSubmit={s.setPassword} />
      <UserCreateDrawer open={creating} onClose={() => setCreating(false)} onSubmit={s.create} />
      <ConfirmDialog
        open={copy !== null}
        title={copy?.title}
        consequence={copy?.consequence}
        confirmLabel={copy?.confirmLabel ?? ""}
        busyLabel={copy?.busyLabel}
        busy={acting}
        onConfirm={() => confirming && void confirmed(confirming)}
        onCancel={() => setConfirming(null)}
      />
      {s.temp && <TemporaryPasswordDialog name={s.temp.name} password={s.temp.password} onClose={s.clearTemp} />}
    </PanelCard>
  );
}
