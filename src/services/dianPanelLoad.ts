import { z } from "zod";
import { buildDianPanel, type DianPanelView } from "@/mappers/dianStatusPanel";
import { invoiceHistoryEntrySchema } from "@/mappers/invoiceHistory";
import { anomalyCoverageNotice, ANOMALY_MAX_PAGES, dianEventsQuery } from "@/mappers/dianAnomalies";
import { parseAuditResponse, type AuditEventWire } from "@/mappers/auditAdmin";
import {
  heartbeatNotice,
  parseClaimsResponse,
  parseCreditNoteClaimsResponse,
  parseHeartbeat,
  type PanelNotice,
} from "@/mappers/invoiceClaimsAdmin";
import { apiRequest } from "@/services/apiClient";

/**
 * Task 11.13 — the reads behind the admin «Estado DIAN» panel: our own GETs
 * (history, both claim lists, `dian.refresh` events), never Siigo. Browser-side
 * (`apiRequest`); every decision is in the mappers it calls. null = the history
 * itself could not be read, and the panel shows nothing rather than «all fine».
 */

export interface DianPanelData {
  view: DianPanelView;
  notices: PanelNotice[];
  /** Every source was read: only then may the panel say «nothing pending». */
  complete: boolean;
}

/** `GET /api/invoice-history?view=dian`: the non-accepted documents, capped by the server. */
const dianViewSchema = z.object({
  entries: z.array(invoiceHistoryEntrySchema),
  truncated: z.boolean(),
  skipped: z.number().int().min(0).default(0),
});

const get = (url: string) => apiRequest(url, { cache: "no-store" }).catch(() => null);

/** Pages back over the anomaly window; null = a page could not be read. */
async function loadDianEvents(now: Date): Promise<{ events: AuditEventWire[]; truncated: boolean } | null> {
  const events: AuditEventWire[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < ANOMALY_MAX_PAGES; page += 1) {
    const res = await get(`/api/audit-events${dianEventsQuery(now, cursor)}`);
    const body = res?.ok ? parseAuditResponse(res.data) : null;
    if (!body) return null;
    events.push(...body.events);
    cursor = body.nextCursor;
    if (!cursor) return { events, truncated: false };
  }
  return { events, truncated: true };
}

export async function loadDianPanel(): Promise<DianPanelData | null> {
  const now = new Date();
  const [history, claims, cnClaims, audit] = await Promise.all([
    get("/api/invoice-history?view=dian"),
    get("/api/invoice-claims"),
    get("/api/credit-note-claims"),
    loadDianEvents(now),
  ]);
  const view = history?.ok ? dianViewSchema.safeParse(history.data) : null;
  if (!view?.success) return null;
  const { entries, truncated: historyTruncated, skipped } = view.data;
  const claimList = claims?.ok ? parseClaimsResponse(claims.data) : null;
  const cnList = cnClaims?.ok ? parseCreditNoteClaimsResponse(cnClaims.data) : null;
  const notices: PanelNotice[] = [];
  const beat = heartbeatNotice(parseHeartbeat(claims?.ok ? claims.data : null), now);
  if (beat) notices.push(beat);
  if (historyTruncated) {
    notices.push({ tone: "warn", text: "Hay más documentos sin aceptar de los que el panel puede mostrar: la lista está incompleta." });
  }
  if (skipped > 0) {
    notices.push({ tone: "warn", text: `${skipped} registro(s) del historial no se pudieron leer por datos inválidos: la lista puede estar incompleta.` });
  }
  if (claimList === null || cnList === null) {
    notices.push({ tone: "warn", text: "No se pudieron leer los bloqueos de emisión: la lista de NC sin aceptar puede estar incompleta." });
  }
  if (audit === null) notices.push({ tone: "warn", text: "No se pudo leer la auditoría: no se muestran las anomalías de NC." });
  const coverage = audit && anomalyCoverageNotice(audit.events, audit.truncated, now);
  if (coverage) notices.push({ tone: "warn", text: coverage });
  return {
    view: buildDianPanel({ history: entries, claims: claimList, creditNoteClaims: cnList, events: audit?.events ?? null, now }),
    notices,
    complete: !historyTruncated && skipped === 0 && claimList !== null && cnList !== null && audit !== null && !audit.truncated,
  };
}
