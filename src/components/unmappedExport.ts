/**
 * Ítems de Provet sin producto de Siigo, para decidir fuera de la app (Excel,
 * contaduría) si se crea el producto en Siigo o se mapea a un genérico. Puro:
 * todo sale de las filas y el catálogo que la pantalla ya tiene, sin red.
 * Solo catálogo: ningún dato de cliente ni de paciente.
 */
import { nameSimilarity, type ItemMappingRow } from "@/mappers/catalogMapping";
import type { SiigoProduct } from "@/schemas/siigo";

/** Enum `type_code` publicado por Provet (`docs/apis/API_PROVET_CLOUD_GUIAS.md §3.3`). */
const TYPE_LABELS: Record<number, string> = {
  1: "procedimiento",
  2: "medicamento",
  3: "insumo",
  4: "alimento",
  5: "análisis de laboratorio",
  6: "panel de análisis",
};

export const NO_DATA = "sin dato";

/** Un código fuera del enum se muestra tal cual: no se adivina a qué tipo pertenece. */
export function provetTypeLabel(code: number | null): string {
  if (code === null) return NO_DATA;
  return TYPE_LABELS[code] ?? `otro (código ${code})`;
}

/** `null` es «Provet no lo dijo», nunca «no». */
const yesNo = (v: boolean | null): string => (v === null ? NO_DATA : v ? "sí" : "no");

export interface UnmappedExportRow {
  provetId: string;
  provetItemCode: string;
  name: string;
  type: string;
  archived: string;
  hidden: string;
  /** Pista, no sugerencia: el producto de Siigo con más palabras en común. Vacío si no comparte ninguna. */
  bestSiigoCode: string;
  bestSiigoName: string;
  /** 0–100, entero: Excel en español no confunde la coma decimal. */
  similarity: number;
}

/** Mejor producto por `nameSimilarity`; empate: el primero del catálogo (como `rankSiigoProductsFor`). */
function bestMatch(name: string, products: readonly SiigoProduct[]): { product: SiigoProduct; score: number } | null {
  let best: { product: SiigoProduct; score: number } | null = null;
  for (const p of products) {
    const score = nameSimilarity(name, p.name);
    if (score > 0 && (!best || score > best.score)) best = { product: p, score };
  }
  return best;
}

export function buildUnmappedExportRows(rows: readonly ItemMappingRow[], products: readonly SiigoProduct[]): UnmappedExportRow[] {
  return rows
    .filter((r) => !r.mapped)
    .map((r) => {
      const best = bestMatch(r.provetName, products);
      return {
        provetId: r.provetCode,
        provetItemCode: r.provetItemCode ?? "",
        name: r.provetName,
        type: provetTypeLabel(r.provetTypeCode),
        archived: yesNo(r.archived),
        hidden: yesNo(r.hidden),
        bestSiigoCode: best?.product.code ?? "",
        bestSiigoName: best?.product.name ?? "",
        similarity: best ? Math.round(best.score * 100) : 0,
      };
    });
}

const HEADER = [
  "ID Provet (clave del mapeo)",
  "Código Provet",
  "Nombre",
  "Tipo Provet",
  "Archivado",
  "Oculto en consultas",
  "Mejor coincidencia Siigo (código)",
  "Mejor coincidencia Siigo (nombre)",
  "Parecido (%)",
];

/**
 * Comillas si el valor trae «;», comillas o saltos de línea (RFC 4180 con «;»).
 * Un texto que empieza por = + - @ lleva un apóstrofo delante: Excel lo
 * leería como fórmula (un nombre «-10 % dto.» saldría «#¿NOMBRE?»).
 */
export function csvCell(value: string | number): string {
  let s = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** UTF-8 con BOM, «;» y CRLF: lo que Excel en español abre sin asistente. */
export function unmappedCsv(rows: readonly UnmappedExportRow[]): string {
  const lines = [HEADER, ...rows.map((r) => [r.provetId, r.provetItemCode, r.name, r.type, r.archived, r.hidden, r.bestSiigoCode, r.bestSiigoName, r.similarity])];
  return `﻿${lines.map((l) => l.map(csvCell).join(";")).join("\r\n")}\r\n`;
}

export interface UnmappedBreakdown {
  total: number;
  /** Por tipo, de mayor a menor. */
  byType: { type: string; count: number }[];
  archived: number;
  hidden: number;
  /** Archivados u ocultos (sin contar dos veces): casi seguro no se facturan. */
  archivedOrHidden: number;
}

export function unmappedBreakdown(rows: readonly ItemMappingRow[]): UnmappedBreakdown {
  const unmapped = rows.filter((r) => !r.mapped);
  const counts = new Map<string, number>();
  for (const r of unmapped) {
    const t = provetTypeLabel(r.provetTypeCode);
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  return {
    total: unmapped.length,
    byType: [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count),
    archived: unmapped.filter((r) => r.archived === true).length,
    hidden: unmapped.filter((r) => r.hidden === true).length,
    archivedOrHidden: unmapped.filter((r) => r.archived === true || r.hidden === true).length,
  };
}

/** Una línea legible para la pantalla. */
export function unmappedBreakdownText(b: UnmappedBreakdown): string {
  const types = b.byType.map((t) => `${t.count} ${t.type}`).join(" · ");
  return `Por tipo: ${types}. Archivados: ${b.archived} · ocultos en consultas: ${b.hidden} (${b.archivedOrHidden} en total; esos casi seguro no se facturan).`;
}

export function unmappedCsvFilename(now: Date): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return `provet-sin-producto-siigo-${d}.csv`;
}
