/** UX9: textos con concordancia (género y número). Solo gramática: el vocabulario lo fija UX7. */

/** G-13: el nombre de la persona no concuerda con «desactivada/activa»; se habla de la cuenta. */
export const accountDeactivatedText = (name: string): string => `La cuenta de ${name} quedó desactivada y sus sesiones se cerraron.`;
export const accountReactivatedText = (name: string): string => `La cuenta de ${name} quedó activa de nuevo.`;

/** C-06: una o varias ventas abiertas. */
export const openInProvetNote = (count: number): string =>
  count === 1
    ? "La venta sigue abierta en Provet. Cuando la finalicen allá, pasa sola a «Listas por facturar»."
    : "Las ventas siguen abiertas en Provet. Cuando las finalicen allá, pasan solas a «Listas por facturar».";

/** C-07: «1 consultas» → singular. */
export const syncedToastText = (count: number): string =>
  `${count} ${count === 1 ? "consulta sincronizada" : "consultas sincronizadas"} desde Provet`;

/** C-08: el infinitivo «mapear» va en singular; el pronombre concuerda con el número. */
export const unmappedBadgeTitle = (n: number): string =>
  `${n === 1 ? "1 ítem no tiene" : `${n} ítems no tienen`} producto en Siigo. Avise al área que corresponde para ${n === 1 ? "mapearlo" : "mapearlos"} antes de facturar.`;
