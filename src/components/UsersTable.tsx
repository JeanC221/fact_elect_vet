import { Ban, CheckCircle2, Lock } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { TableSkeleton } from "@/components/ui/TableSkeleton";
import { TH_CLASS, THEAD_CLASS, THEAD_ROW_CLASS } from "@/components/tableHeadStyle";
import { formatLastLogin, formatLockedUntil, isLocked, roleLabel, rowActions, type RowAction, type StaffUserRow } from "@/mappers/staffUsersView";

interface Props {
  /** `null` = still reading: the table shows its skeleton. */
  users: StaffUserRow[] | null;
  selfId: string;
  /** The row whose action is in flight: its buttons are off. */
  busyId: string | null;
  now: Date;
  onAction: (action: RowAction["id"], user: StaffUserRow) => void;
}

const HEADS = ["Persona", "Rol", "Estado", "Último ingreso", "Acciones"];

/** U3 (U-01) — one row per person; the buttons say what they do, the off ones say why. Presentation only. */
export function UsersTable({ users, selfId, busyId, now, onAction }: Props) {
  return (
    <div className="scrollbar-thin overflow-x-auto rounded-md border border-grid-line">
      <table className="w-full border-collapse text-[13px]">
        <thead className={THEAD_CLASS}>
          <tr className={THEAD_ROW_CLASS}>
            {HEADS.map((h) => <th key={h} scope="col" className={TH_CLASS}>{h}</th>)}
          </tr>
        </thead>
        {users === null ? (
          <TableSkeleton rows={5} columns={HEADS.length} label="Cargando usuarios…" />
        ) : (
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="min-h-11 border-b border-grid-line align-middle last:border-b-0">
                <td className="px-2.5 py-2">
                  <span className="font-semibold text-slate-text">{u.displayName}</span>
                  {u.id === selfId && <span className="ml-1 text-xs text-muted">(usted)</span>}
                  <div className="text-xs text-muted">{u.email}</div>
                </td>
                <td className="px-2.5 py-2">{roleLabel(u.role)}</td>
                <td className="px-2.5 py-2">
                  {u.active && isLocked(u, now) && u.lockedUntil ? (
                    <Badge tone="warn" icon={<Lock className="h-3.5 w-3.5" aria-hidden="true" />}>Bloqueada hasta {formatLockedUntil(u.lockedUntil)}</Badge>
                  ) : u.active ? (
                    <Badge tone="ok" icon={<CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}>Activa</Badge>
                  ) : (
                    <Badge tone="neutral" icon={<Ban className="h-3.5 w-3.5" aria-hidden="true" />}>Desactivada</Badge>
                  )}
                </td>
                <td className="px-2.5 py-2 text-muted">{formatLastLogin(u.lastLoginAt, now)}</td>
                <td className="px-2.5 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    {rowActions(u, selfId, now).map((a) => (
                      <Button
                        key={a.id}
                        size="sm"
                        variant={a.id === "unlock" ? "primary" : a.id === "revoke" || a.id === "rename" ? "ghost" : "secondary"}
                        disabled={busyId === u.id}
                        aria-disabled={a.disabledReason ? true : undefined}
                        title={a.disabledReason}
                        className={a.disabledReason ? "opacity-45" : undefined}
                        onClick={() => !a.disabledReason && onAction(a.id, u)}
                      >
                        {a.label}
                      </Button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}
