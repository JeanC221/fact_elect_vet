"use client";

import { useCallback, useEffect, useState } from "react";
import { actionErrorTitle, type StaffUserRow } from "@/mappers/staffUsersView";
import type { StaffRole } from "@/mappers/staffAdminRules";
import {
  createStaffUserRequest,
  listStaffUsersRequest,
  renameStaffUserRequest,
  setStaffPasswordRequest,
  staffUserActionRequest,
  type ClientFailure,
} from "@/services/staffAdminClient";
import type { StaffUserAction } from "@/schemas/staffUserAdmin";
import { accountDeactivatedText, accountReactivatedText } from "@/mappers/uxOrtografia";

/**
 * U3 — state of the staff accounts screen: the list, the one action in flight, the guards' answer
 * and the notice. The passwords the admin types live only in the dialogs (never logged nor stored).
 */

export interface ActionError {
  title: string;
  text: string;
}

const SUCCESS: Record<StaffUserAction, (name: string) => string> = {
  deactivate: accountDeactivatedText,
  reactivate: accountReactivatedText,
  revoke: (n) => `Se cerraron las sesiones abiertas de ${n}.`,
  unlock: (n) => `Se quitó el bloqueo de ${n}: puede volver a intentar entrar.`,
  delete: (n) => `Se eliminó la cuenta de ${n}.`,
};

export function useStaffUsers() {
  const [users, setUsers] = useState<StaffUserRow[] | null>(null);
  const [failure, setFailure] = useState<ClientFailure | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailure(null);
    const r = await listStaffUsersRequest();
    if (r.ok) setUsers(r.data);
    else {
      setUsers(null);
      setFailure(r.failure);
    }
  }, []);

  useEffect(() => {
    // Initial read of the list: state is set only after the awaited request resolves.
    void load();
  }, [load]);

  /** `null` = created (the drawer closes); otherwise the Spanish message the drawer shows. */
  const create = useCallback(
    async (body: { email: string; displayName: string; role: StaffRole; password: string }): Promise<string | null> => {
      const r = await createStaffUserRequest(body);
      if (!r.ok) {
        if (r.failure.kind === "error") return r.failure.message;
        setFailure(r.failure);
        return r.failure.kind === "session" ? "Su sesión venció. Vuelva a entrar." : "Esta sección es solo para administración.";
      }
      setActionError(null);
      setNotice(`Se creó la cuenta de ${body.displayName}. Entregue el correo y la contraseña en persona.`);
      void load();
      return null;
    },
    [load],
  );

  const act = useCallback(
    async (user: StaffUserRow, action: StaffUserAction) => {
      setBusyId(user.id);
      setActionError(null);
      setNotice(null);
      const r = await staffUserActionRequest(user.id, action);
      setBusyId(null);
      if (!r.ok) {
        if (r.failure.kind !== "error") setFailure(r.failure);
        else setActionError({ title: actionErrorTitle(action, user.displayName), text: r.failure.message });
        // The COMMIT may have landed even when the answer was lost: reread before the next click.
        if (r.failure.kind === "error" && (r.failure.status === null || r.failure.status >= 500)) void load();
        return;
      }
      setNotice(SUCCESS[action](user.displayName));
      void load();
    },
    [load],
  );

  /** `null` = saved (the dialog closes); otherwise the Spanish message the dialog shows. */
  const rename = useCallback(
    async (user: StaffUserRow, displayName: string): Promise<string | null> => {
      const r = await renameStaffUserRequest(user.id, displayName);
      if (!r.ok) {
        if (r.failure.kind === "error") return r.failure.message;
        setFailure(r.failure);
        return r.failure.kind === "session" ? "Su sesión venció. Vuelva a entrar." : "Esta sección es solo para administración.";
      }
      setActionError(null);
      setNotice(`El nombre de ${user.displayName} ahora es ${r.data.displayName}.`);
      void load();
      return null;
    },
    [load],
  );

  /** `null` = saved (the dialog closes); otherwise the Spanish message the dialog shows. */
  const setPassword = useCallback(
    async (user: StaffUserRow, password: string): Promise<string | null> => {
      const r = await setStaffPasswordRequest(user.id, password);
      if (!r.ok) {
        if (r.failure.kind === "error") return r.failure.message;
        setFailure(r.failure);
        return r.failure.kind === "session" ? "Su sesión venció. Vuelva a entrar." : "Esta sección es solo para administración.";
      }
      setActionError(null);
      setNotice(`La contraseña de ${user.displayName} quedó cambiada y sus sesiones abiertas se cerraron.`);
      void load();
      return null;
    },
    [load],
  );

  return {
    users, failure, busyId, actionError, notice,
    load, create, act, rename, setPassword,
    clearActionError: useCallback(() => setActionError(null), []),
    clearNotice: useCallback(() => setNotice(null), []),
  };
}
