import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import type { SiigoIndexMeta } from "@/services/siigoInvoiceIndex";

/**
 * F.7 (§19.2-B) — what the queue shows for the Siigo verdict of a row (`externalMatch`, F.5/F.6).
 * Pure presentation. `null` / `none` show nothing on the row: «no verificado» is told once, above the
 * table (`siigoIndexNotice`), never as «sin coincidencias» on every row.
 */
export interface ExternalMarkView {
  /** `one` = «Ya facturada en Siigo · FV» (no «Facturar»); `many` = «Posible…» (heuristic, «Facturar» stays). */
  kind: "one" | "many";
  label: string;
  tone: "neutral" | "warn";
  note: string;
}

/** «FV-3-20841, 20842»: la primera completa y las demás sin el prefijo que comparten con ella (hasta el último guion). */
export function fvList(names: readonly string[]): string {
  const [first = "", ...rest] = names;
  const prefix = first.slice(0, first.lastIndexOf("-") + 1);
  return [first, ...rest.map((n) => (prefix && n.startsWith(prefix) ? n.slice(prefix.length) : n))].join(", ");
}

/** Only a plain PENDIENTE row carries the mark: any other state (EN_PROCESO, ERROR, FACTURADO, `rebill`…) says more. */
export function externalMarkView(row: Pick<ConsultationQueueRow, "queueState" | "externalMatch">, pairNote?: string): ExternalMarkView | null {
  const match = row.externalMatch;
  const state = row.queueState;
  if (!match || !state || state.state !== "PENDIENTE" || state.reason !== null) return null;
  if (match.kind === "one") {
    return { kind: "one", label: `Ya facturada en Siigo · ${match.name}`, tone: "neutral", note: "hecha en Siigo Nube · no la emita aquí" };
  }
  if (match.kind === "many") {
    return { kind: "many", label: "Revisar en Siigo", tone: "warn", note: pairNote ?? `Mismo valor que ${fvList(match.names)}` };
  }
  return null;
}

type PairRow = Pick<ConsultationQueueRow, "id" | "queueState" | "externalMatch">;

/**
 * Wording only, never a decision: rows marked «Revisar en Siigo» with the SAME set of FVs are counted against
 * those FVs. Fewer FVs than consultations still says «puede faltar facturar alguna»; the warning itself, the button
 * and the emission's live check do not change. `rows` must be
 * the whole queue, not a filtered page. Siigo FVs carry no patient, so the animal cannot tell them apart.
 */
export function externalPairNotes(rows: readonly PairRow[]): Map<string, string> {
  const groups = new Map<string, { names: string[]; ids: string[] }>();
  for (const row of rows) {
    if (externalMarkView(row)?.kind !== "many" || row.externalMatch?.kind !== "many") continue;
    const key = row.externalMatch.names.join("|");
    const group = groups.get(key) ?? { names: row.externalMatch.names, ids: [] };
    group.ids.push(row.id);
    groups.set(key, group);
  }
  const notes = new Map<string, string>();
  for (const { names, ids } of groups.values()) {
    const [g, f, list] = [ids.length, names.length, fvList(names)];
    const note = g >= 2 && g > f ? `${g} consultas y solo ${f} facturas de Siigo del mismo valor: ${list} · puede faltar facturar alguna` : `Mismo valor que ${list}`;
    for (const id of ids) notes.set(id, note);
  }
  return notes;
}

/** «Ya facturada en Siigo» leaves «Por facturar» and loses its button; «Posible…» is not a block. */
export const isExternallyInvoiced = (row: Pick<ConsultationQueueRow, "queueState" | "externalMatch">): boolean =>
  externalMarkView(row)?.kind === "one";

export interface SiigoIndexNotice {
  title: string;
  detail: string;
}

/** Whole minutes between `readAt` and `now`, at least 1 («hace 0 min» reads as «ahora»). */
function minutesAgo(readAt: string, now: number): number | null {
  const at = Date.parse(readAt);
  return Number.isNaN(at) ? null : Math.max(1, Math.round((now - at) / 60_000));
}

/**
 * The warning above the queue when the Siigo read is not whole (F-08). `null` = a fresh, complete, readable index.
 * Order matters: no index > old index > truncated > unreadable FVs.
 */
export function siigoIndexNotice(meta: SiigoIndexMeta | null | undefined, now: number): SiigoIndexNotice | null {
  if (!meta) return null;
  const BEFORE_ISSUING = "Antes de emitir, la app vuelve a comprobarlo.";
  if (meta.state === "unavailable" || meta.complete === null) {
    return { title: "No se pudo leer Siigo", detail: `Las ventas facturadas a mano en Siigo Nube no se marcan ahora. ${BEFORE_ISSUING}` };
  }
  if (meta.state === "stale") {
    const mins = meta.readAt ? minutesAgo(meta.readAt, now) : null;
    return {
      title: mins === null ? "No se pudo leer Siigo" : `No se pudo leer Siigo (último dato: hace ${mins} min)`,
      detail: `Las facturas hechas a mano en Siigo Nube en los últimos minutos pueden no estar marcadas. ${BEFORE_ISSUING}`,
    };
  }
  if (!meta.complete) {
    return { title: "Se leyó solo parte de Siigo", detail: `Algunas ventas facturadas a mano pueden no estar marcadas. ${BEFORE_ISSUING}` };
  }
  if (meta.unreadable) {
    return { title: "Algunas facturas de Siigo no se pudieron leer", detail: `Las ventas que podrían corresponderles no se marcan. ${BEFORE_ISSUING}` };
  }
  return null;
}

/** F.8 — the dialog of mockup F-09 for a 409 `external_invoice_match`. */
export interface ExternalMatchDialogText {
  lead: string;
  /** The checkbox the user must tick before «Emitir de todos modos». */
  check: string;
}

/** «FV-a», «FV-a ni en FV-b», «FV-a, FV-b ni en FV-c». */
function listNi(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} ni en ${names[names.length - 1]}`;
}

export function externalMatchDialogText(names: readonly string[]): ExternalMatchDialogText {
  const one = names.length === 1;
  return {
    lead: one
      ? "Siigo tiene una factura del mismo cliente por el mismo total, de esos días:"
      : `Siigo tiene ${names.length} facturas del mismo cliente por el mismo total, de esos días:`,
    check: `Revisé Siigo Nube: esta consulta no está en ${listNi(names)}.`,
  };
}

/** Siigo's `yyyy-MM-dd` as the clinic reads it (`dd/MM/yyyy`); anything else unchanged. */
export function siigoDayLabel(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : day;
}
