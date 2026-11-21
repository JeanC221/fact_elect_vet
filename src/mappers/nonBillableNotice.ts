import type { QuickEditItem } from "@/mappers/consultationQueue";
import { isNonBillableItem, isOmittableNonBillableLine } from "@/mappers/nonBillableItems";

/**
 * V6.3 (docs/PLAN_VENTAS_MOSTRADOR.md, P6) — what the drawer says about the «Control y corte de puntos» line.
 * V6.2 leaves the $0 line out of the Siigo payload; it must never go silently, so the drawer names it. Same rule
 * as the payload (D-5, `isOmittableNonBillableLine`): the note says «No se factura» only for a listed item at
 * exactly $0. A listed item with a price (or a non-finite amount) is invoiced and gets a warning instead.
 * Pure: no I/O. Refreshes with the row it reads (queue poller / `queue-state`); no data of its own.
 */
export interface NonBillableNoticeView { tone: "info" | "warn"; title: string; lines: string[] }

export function nonBillableNoticeView(items: readonly QuickEditItem[]): NonBillableNoticeView | null {
  const listed = items.filter((i) => isNonBillableItem(i.code));
  if (listed.length === 0) return null;
  const omitted = listed.filter((i) => isOmittableNonBillableLine({ code: i.code, sum_total: i.lineTotal }));
  const kept = listed.length - omitted.length;
  const lines: string[] = [];
  if (omitted.length > 0) {
    lines.push("Provet lo cobra en $0: esa línea no va a Siigo. El total de la factura no cambia.");
    if (omitted.length === items.length) lines.push("Es lo único que trae: no hay nada que emitir.");
  }
  if (kept > 0) lines.push("Trae precio en Provet (o un valor que no es $0): esa línea sí se factura como cualquier otra.");
  if (kept === 0) return { tone: "info", title: "No se factura: Control y corte de puntos", lines };
  return { tone: "warn", title: "Control y corte de puntos tiene precio en Provet", lines };
}
