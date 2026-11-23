import type { StaffUserRow } from "@/mappers/staffUsersView";

/**
 * Plan UX · UX2 (U-01) — the confirmation each row action that cuts someone off asks for. Pure wording: the server
 * still decides (guards in `staffAdmin.ts`). «Cerrar sesiones» bumps `session_epoch`, which ends EVERY session of the
 * person, the one on this screen included: on one's own row the text says so (never «sus otras sesiones»).
 */
export type ConfirmedAction = "deactivate" | "reset" | "revoke" | "delete";

export interface ConfirmCopy {
  title: string;
  consequence: string;
  confirmLabel: string;
  busyLabel: string;
}

export function confirmFor(action: ConfirmedAction, user: StaffUserRow, selfId: string): ConfirmCopy {
  const name = user.displayName;
  switch (action) {
    case "deactivate":
      return {
        title: `¿Desactivar a ${name}?`,
        consequence: "No podrá entrar y se cierran sus sesiones abiertas. Sus facturas y la auditoría se conservan. Puede reactivarla cuando quiera.",
        confirmLabel: "Desactivar",
        busyLabel: "Desactivando…",
      };
    case "delete":
      return {
        title: `¿Eliminar la cuenta de ${name}?`,
        consequence: "Es definitivo: la cuenta desaparece y no se puede recuperar. Si ya facturó, descartó o confirmó algo a su nombre no se podrá eliminar: Desactívela. Los eventos de auditoría de sus entradas quedan sin su nombre.",
        confirmLabel: "Eliminar cuenta",
        busyLabel: "Eliminando…",
      };
    case "reset":
      return {
        title: `¿Restablecer la contraseña de ${name}?`,
        consequence: "La actual deja de servir y se cierran sus sesiones. Se genera una contraseña temporal para entregarle en persona; si está emitiendo, se interrumpe.",
        confirmLabel: "Restablecer contraseña",
        busyLabel: "Restableciendo…",
      };
    case "revoke":
      return user.id === selfId
        ? {
            title: "¿Cerrar todas sus sesiones?",
            consequence: "Se cierran en todos los equipos, incluida esta: tendrá que volver a entrar con su contraseña.",
            confirmLabel: "Cerrar mis sesiones",
            busyLabel: "Cerrando…",
          }
        : {
            title: `¿Cerrar las sesiones de ${name}?`,
            consequence: "Tendrá que volver a entrar con su contraseña. Si está emitiendo, se interrumpe.",
            confirmLabel: "Cerrar sesiones",
            busyLabel: "Cerrando…",
          };
  }
}
