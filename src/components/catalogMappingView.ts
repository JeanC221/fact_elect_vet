/** Textos y estados de la pantalla Catálogo (A-09…A-12). Puro: sin red ni almacenamiento. */

export type SavedStatus =
  | { kind: "loading"; label: string }
  | { kind: "saving"; label: string }
  | { kind: "dirty"; label: string }
  | { kind: "saved"; label: string };

/** Los cambios se cuentan por lo que la persona tocó (fila, campo), no por diferencias contra el servidor. */
export function savedStatus({ loaded, isSaving, dirty, changes }: { loaded: boolean; isSaving: boolean; dirty: boolean; changes: number }): SavedStatus {
  if (isSaving) return { kind: "saving", label: "Guardando…" };
  if (!loaded) return { kind: "loading", label: "Cargando…" };
  if (!dirty) return { kind: "saved", label: "Todo guardado" };
  if (changes <= 0) return { kind: "dirty", label: "Cambios sin guardar" };
  return { kind: "dirty", label: `${changes} ${changes === 1 ? "cambio sin guardar" : "cambios sin guardar"}` };
}

/** «Otro equipo guardó primero» (409): dice que lo editado se descartó, cuánto era y qué hacer. */
export function conflictNotice(lostChanges: number): { title: string; text: string } {
  const lost = lostChanges <= 0 ? "sus cambios no se guardaron" : lostChanges === 1 ? "su cambio no se guardó" : `sus ${lostChanges} cambios no se guardaron`;
  return {
    title: `Otro equipo guardó el catálogo antes que usted: ${lost}`,
    text: "La pantalla ya muestra la versión guardada desde el otro equipo. Revise las filas que había cambiado, vuelva a elegirlas y pulse «Guardar».",
  };
}

/** Resumen sobre la tabla de ítems. `null` si no hay nada pendiente. */
export function unmappedSummary(unmapped: number): { title: string; text: string } | null {
  if (unmapped <= 0) return null;
  return {
    title: unmapped === 1 ? "1 ítem sin producto de Siigo" : `${unmapped} ítems sin producto de Siigo`,
    text: "Las consultas que los usen no se pueden facturar. Elija el producto de Siigo en cada fila y pulse «Guardar».",
  };
}

/**
 * C-10 — resumen de «Sugerir coincidencias». `byCode`/`byName` son las
 * sugerencias aún aplicadas; `review`, las filas sin sugerencia. Si no salió
 * ninguna lo dice sin rodeos: el trabajo sigue siendo a mano.
 */
export function suggestionSummary(byCode: number, byName: number, review: number): { tone: "info" | "warn"; title: string; text: string } {
  const total = byCode + byName;
  const left = `Quedan ${review} para revisar a mano`;
  if (total === 0) {
    return {
      tone: "warn",
      title: "Ninguna coincidencia inequívoca",
      text: `${left}: ningún ítem tiene un único producto de Siigo con el mismo código o el mismo nombre.`,
    };
  }
  return {
    tone: "info",
    title: `Sugeridos ${total} (${byCode} por código, ${byName} por nombre) · ${left.charAt(0).toLowerCase()}${left.slice(1)}`,
    text: "Aún no se guardó nada. Revise las filas marcadas «Sugerido» —el producto decide IVA, cuenta e inventario en Siigo— y pulse «Guardar».",
  };
}

const TAX_LABELS: Record<string, string> = {
  Taxed: "Gravado",
  Exempt: "Exento",
  Excluded: "Excluido",
  IVA_19: "IVA 19 %",
  IVA_5: "IVA 5 %",
  EXCLUIDO: "Excluido",
  EXENTO: "Exento",
  INC: "INC",
};

/** Clasificación de impuesto de Siigo en español (CA-01). Un valor desconocido se muestra tal cual. */
export function taxLabel(classification: string | null | undefined): string {
  return classification ? TAX_LABELS[classification] ?? classification : "—";
}
