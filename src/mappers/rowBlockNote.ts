import type { EmitReadiness } from "@/mappers/quickEmitReadiness";

/** Under the grey «Facturar»: how many Siigo products are missing, then the other reasons exactly as the rule words them. */
export const mappingText = (n: number): string => (n === 1 ? "Falta mapear 1 producto" : `Faltan mapear ${n} productos`);

/**
 * The status cell already says «Falta mapear», but the action cell has to say why «Facturar» is grey and what to do:
 * mapping first (it is fixed by administration), then the form fields (`note`, already capped to one line by `rowNote`).
 */
export function blockNote(r: Pick<EmitReadiness, "unmappedCount" | "note">): string | null {
  const parts = [r.unmappedCount > 0 ? mappingText(r.unmappedCount) : null, r.note].filter((x): x is string => !!x);
  return parts.length ? parts.join(" · ") : null;
}
