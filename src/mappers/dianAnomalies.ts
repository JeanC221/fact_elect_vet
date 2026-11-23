import { formatDianCheckedAgo } from "@/mappers/invoiceHistory";
import type { AuditEventWire } from "@/mappers/auditAdmin";

/**
 * Task 11.13 — credit-note anomalies of the DIAN pass (§H 11.9 «Tope que
 * falla», 11.9b) for the «Estado DIAN» panel, read from `dian.refresh` events.
 * The route cannot filter by `code`, and the pass writes one event per read,
 * so the panel pages back over a bounded window and says how far it got.
 */

export const NC_ANOMALY_CODES = ["cap_exceeded", "cap_unproven", "claim_unchanged"] as const;
type AnomalyCode = (typeof NC_ANOMALY_CODES)[number];

/** An open anomaly repeats on every read while its row stays leased (≤ 72 h Draft, 30 d Rejected, 1/day). */
export const ANOMALY_WINDOW_DAYS = 30;
/** Pages of 200 (`AUDIT_LIST_MAX_LIMIT`) read at most per load: 1 000 events, all from our own database. */
export const ANOMALY_MAX_PAGES = 5;

export interface DianAnomaly {
  documentId: string;
  code: AnomalyCode;
  text: string;
  seen: string;
  times: number;
}

const ANOMALY_TEXT: Record<AnomalyCode, string> = {
  cap_exceeded: "La DIAN aceptó un crédito que supera el total de la factura. Revíselo con el área que corresponde.",
  cap_unproven: "La DIAN aceptó la nota crédito parcial pero no se pudo probar que cabe en el total de la factura: el bloqueo sigue abierto.",
  claim_unchanged: "La DIAN aceptó la nota crédito pero no había un bloqueo que cerrar (liberado o en otro estado). Verifique en Siigo Nube.",
};

/** Query of one page; `before` = the previous page's `nextCursor`. */
export function dianEventsQuery(now: Date, before: string | null): string {
  const since = new Date(now.getTime() - ANOMALY_WINDOW_DAYS * 86_400_000).toISOString();
  const params = new URLSearchParams({ event: "dian.refresh", since, limit: "200" });
  if (before) params.set("before", before);
  return `?${params.toString()}`;
}

/** Newest first (the route's order); one line per document and code, with how many reads repeated it. */
export function dianAnomalies(events: AuditEventWire[], now: Date): DianAnomaly[] {
  const byKey = new Map<string, DianAnomaly>();
  for (const ev of events) {
    const code = NC_ANOMALY_CODES.find((c) => c === ev.code);
    if (ev.event !== "dian.refresh" || !code || !ev.documentId) continue;
    const key = `${ev.documentId}|${code}`;
    const seen = byKey.get(key);
    if (seen) seen.times += 1;
    else byKey.set(key, { documentId: ev.documentId, code, text: ANOMALY_TEXT[code], seen: formatDianCheckedAgo(new Date(ev.occurredAt), now), times: 1 });
  }
  return [...byKey.values()];
}

/** Said only when the pages ran out before the window did: how far back the anomalies are complete. */
export function anomalyCoverageNotice(events: AuditEventWire[], truncated: boolean, now: Date): string | null {
  if (!truncated) return null;
  const oldest = events[events.length - 1];
  const reach = oldest ? formatDianCheckedAgo(new Date(oldest.occurredAt), now) : "?";
  return `Anomalías de NC revisadas solo hasta ${reach} (${events.length} consultas DIAN leídas); las anteriores no se muestran.`;
}
