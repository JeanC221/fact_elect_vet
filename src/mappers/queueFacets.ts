import { externalMarkView } from "./externalMatchView";
import { isUnmappedBillable, filterByQueueFilter, type QueueFilter } from "./queueFilters";
import type { ConsultationQueueRow } from "./consultationQueue";

/**
 * Filtros de la cola por Estado y por Tipo (mezcla aprobada 2026-11-21). Se aplican DENTRO de la vista elegida
 * (Listas / Todas / una de «Otras»): varios estados = filas con cualquiera (O); Estado y Tipo se cruzan (Y).
 * Los estados son los que la tabla ya pinta (`QueueStatusContent`); aquí solo se decide a cuál pertenece cada fila.
 * Solo presentación: ni la regla de emisión ni lo que cada vista contiene (`queueFilters.ts`) cambian.
 */
export const STATE_FACETS = ["ready", "unmapped", "siigoCheck", "creditNote", "open", "editing", "emitting"] as const;
export type StateFacet = (typeof STATE_FACETS)[number];
export const KIND_FACETS = ["consulta", "venta"] as const;
export type KindFacet = (typeof KIND_FACETS)[number];

export const STATE_FACET_LABEL: Record<StateFacet, string> = {
  ready: "Lista", unmapped: "Falta mapear", siigoCheck: "Revisar en Siigo", creditNote: "Nota crédito",
  open: "Sin finalizar en Provet", editing: "En edición", emitting: "Emitiendo",
};
/** Color por familia de la app (el mismo `tone` que la etiqueta de la tabla). */
export const STATE_FACET_TONE: Record<StateFacet, "ok" | "warn" | "err" | "info"> = {
  ready: "ok", unmapped: "warn", siigoCheck: "warn", creditNote: "err", open: "warn", editing: "warn", emitting: "info",
};
export const STATE_FACET_GROUPS: ReadonlyArray<{ title: string; ids: readonly StateFacet[] }> = [
  // UX10 (C-03): Lista, Falta mapear y Sin finalizar ya son vistas; aquí quedan solo los estados que ninguna vista cubre.
  { title: "Para facturar", ids: ["siigoCheck", "creditNote"] },
  { title: "En curso", ids: ["editing", "emitting"] },
];
export const KIND_FACET_LABEL: Record<KindFacet, string> = { consulta: "Consulta", venta: "Venta de mostrador" };

/** Una venta de mostrador no tiene consulta (`consultationId` null); una fila en caché sin el campo es una consulta (igual que `queueRowKind`). */
export const rowKind = (row: Pick<ConsultationQueueRow, "consultationId">): KindFacet => (row.consultationId === null ? "venta" : "consulta");

type FacetRow = Pick<ConsultationQueueRow, "id" | "consultationId" | "provetStatus" | "queueState" | "externalMatch" | "hasCreditNote" | "totalMismatch" | "fullyReversed">;

/**
 * Los estados de una fila, con el mismo criterio que la columna Estado: «Lista» solo si no hay nada más que atender;
 * «Nota crédito» y «Revisar en Siigo» o «Falta mapear» pueden ir juntos. Un error, una descartada o una ya facturada en Siigo no tienen estado aquí.
 */
export function rowStateFacets(row: FacetRow, unmapped: ReadonlyMap<string, number>): StateFacet[] {
  const q = row.queueState;
  if (row.provetStatus === "pending" && (!q || q.state === "PENDIENTE")) return ["open"];
  const out: StateFacet[] = [];
  if (row.hasCreditNote && !row.totalMismatch && !row.fullyReversed) out.push("creditNote");
  const mark = externalMarkView(row);
  if (mark?.kind === "many") out.push("siigoCheck");
  if (isUnmappedBillable(row as ConsultationQueueRow, unmapped)) out.push("unmapped");
  if (q?.state === "PENDIENTE" && q.reason === null) { if (!mark && out.length === 0) out.push("ready"); }
  else if (q?.state === "EN_EDICION") out.push("editing");
  else if (q?.state === "EN_PROCESO") out.push("emitting");
  return out;
}

const NONE: ReadonlySet<never> = new Set();
const matchesStates = (r: FacetRow, states: ReadonlySet<StateFacet>, unmapped: ReadonlyMap<string, number>) => states.size === 0 || rowStateFacets(r, unmapped).some((s) => states.has(s));
const matchesKinds = (r: FacetRow, kinds: ReadonlySet<KindFacet>) => kinds.size === 0 || kinds.has(rowKind(r));

/** Las filas que pasan los dos filtros; sin ninguno marcado, todas. */
export function applyFacets<T extends FacetRow>(rows: readonly T[], states: ReadonlySet<StateFacet>, kinds: ReadonlySet<KindFacet>, unmapped: ReadonlyMap<string, number>): T[] {
  if (states.size === 0 && kinds.size === 0) return [...rows];
  return rows.filter((r) => matchesKinds(r, kinds) && matchesStates(r, states, unmapped));
}

export interface FacetCounts { states: Record<StateFacet, number>; kinds: Record<KindFacet, number> }

/** Cuántas filas daría cada opción dentro de la vista: cada filtro cuenta con el OTRO aplicado, no con el suyo (para poder sumar opciones). */
export function facetCounts(rows: readonly ConsultationQueueRow[], view: QueueFilter, states: ReadonlySet<StateFacet>, kinds: ReadonlySet<KindFacet>, unmapped: ReadonlyMap<string, number>): FacetCounts {
  const scoped = filterByQueueFilter([...rows], view, unmapped);
  const byKind = scoped.filter((r) => matchesKinds(r, kinds));
  const byState = scoped.filter((r) => matchesStates(r, states, unmapped));
  const sc = Object.fromEntries(STATE_FACETS.map((s) => [s, 0])) as Record<StateFacet, number>;
  for (const r of byKind) for (const s of rowStateFacets(r, unmapped)) sc[s]++;
  const kc: Record<KindFacet, number> = { consulta: 0, venta: 0 };
  for (const r of byState) kc[rowKind(r)]++;
  return { states: sc, kinds: kc };
}

/** Marca o desmarca una opción sin mutar el conjunto. */
export function toggleIn<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}
export const NO_STATES: ReadonlySet<StateFacet> = NONE;
export const NO_KINDS: ReadonlySet<KindFacet> = NONE;
