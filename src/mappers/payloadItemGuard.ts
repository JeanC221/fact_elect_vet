import { FALLBACK_PROVET_CODE, type ItemMapping } from "@/mappers/catalogMapping";

/**
 * Task 10.12 (§12.2-D.2) — server half of the unmapped-item guard. The
 * browser builds `items[].code`/`items[].taxes` (10.10 blocks there, as UX);
 * a direct POST or an old bundle skips that. This checks every line against
 * the snapshot saved with the mapping (10.11): the code must be one of the
 * snapshot's codes and its `taxes`, as a set, exactly that code's tax ids.
 * Siigo applies no tax without `items.taxes` (docs/apis/EVIDENCIA_APIS.md §1.7), so a
 * missing or foreign tax id changes the DIAN document silently.
 *
 * What it guarantees: payload ≡ saved mapping. Not payload ≡ Siigo's current
 * product configuration — the snapshot is as fresh as the catalog of the
 * device that last saved ("Sincronizar" before "Guardar", 10.11).
 *
 * `mapping` is `null` when the stored items are unreadable: treated like a
 * mapping saved before 10.11 (no snapshot), never as "anything goes".
 *
 * Task 10.23 — also the partial credit note's guard: typed by the fields it
 * reads, so an invoice line and a credit-note line both fit.
 */
export type PayloadItemCheck =
  | { ok: true }
  | { ok: false; code: "unmapped_item" | "item_taxes_mismatch"; message: string };

type PayloadItem = { code: string; description: string; taxes?: readonly { id: number }[] };

// Ajustes → Mapeo and its PUT are admin-only (`proxy.ts`): say who can fix it.
const RESAVE =
  "Un administrador debe abrir Ajustes → Mapeo de catálogos, pulsar «Sincronizar» y luego «Guardar». No se envió nada a Siigo.";

/** Distinct, sorted ids as a comparable key. */
const setKey = (ids: number[]): string => [...new Set(ids)].sort((a, b) => a - b).join(",");
const lineLabel = (item: PayloadItem): string => `«${item.description}» (código ${item.code})`;

/**
 * Per Siigo code: the distinct tax-id sets its snapshots hold. An empty set =
 * the code is in the mapping but no snapshot of it says its taxes (a fallback
 * code that did not resolve to one product when saved).
 *
 * Only rows that map a product count, plus the fallback entry: a row whose
 * `siigoProductId` is `null` was deliberately unmapped, and whatever snapshot
 * it still carries says nothing. A fallback with no taxes does not cancel an
 * ordinary row of the same code that has them: the payload still matches a
 * saved snapshot.
 */
function snapshotIndex(mapping: ItemMapping[]): Map<string, Set<string>> {
  const index = new Map<string, Set<string>>();
  for (const m of mapping) {
    if (m.siigoProductCode === undefined) continue;
    if (m.siigoProductId === null && m.provetCode !== FALLBACK_PROVET_CODE) continue;
    const sets = index.get(m.siigoProductCode) ?? new Set<string>();
    if (m.siigoTaxIds !== undefined) sets.add(setKey(m.siigoTaxIds));
    index.set(m.siigoProductCode, sets);
  }
  return index;
}

/**
 * Whether the mapping was saved before 10.11: no `__fallback__` entry (every
 * 10.11 save writes one) or a mapped row with no code snapshot.
 */
function predatesSnapshot(mapping: ItemMapping[]): boolean {
  return (
    !mapping.some((m) => m.provetCode === FALLBACK_PROVET_CODE) ||
    mapping.some((m) => m.provetCode !== FALLBACK_PROVET_CODE && m.siigoProductId !== null && m.siigoProductCode === undefined)
  );
}

export function checkPayloadItems(items: readonly PayloadItem[], mapping: ItemMapping[] | null): PayloadItemCheck {
  if (mapping === null) {
    return { ok: false, code: "unmapped_item", message: `El mapeo de catálogos guardado no se pudo leer. ${RESAVE}` };
  }
  const index = snapshotIndex(mapping);
  const unmapped: PayloadItem[] = [];
  const unknownTaxes: PayloadItem[] = [];
  const mismatched: string[] = [];
  for (const item of items) {
    const sets = index.get(item.code);
    if (sets === undefined) {
      unmapped.push(item);
      continue;
    }
    // No snapshot with taxes, or two with different ones: the mapping cannot
    // say which taxes are right.
    if (sets.size !== 1) {
      unknownTaxes.push(item);
      continue;
    }
    const sent = (item.taxes ?? []).map((t) => t.id);
    const [expected] = sets;
    // A repeated id is not the same set: Siigo would receive the tax twice.
    if (new Set(sent).size !== sent.length || setKey(sent) !== expected) {
      mismatched.push(`${lineLabel(item)}: enviados [${sent.join(", ") || "ninguno"}], mapeo [${expected || "ninguno"}]`);
    }
  }

  if (unmapped.length > 0) {
    if (predatesSnapshot(mapping)) {
      return {
        ok: false,
        code: "unmapped_item",
        message: `El mapeo de catálogos se guardó sin los códigos e impuestos de Siigo (versión anterior). ${RESAVE}`,
      };
    }
    return {
      ok: false,
      code: "unmapped_item",
      message:
        `Líneas con un código de Siigo que no está en el mapeo guardado: ${unmapped.map(lineLabel).join(", ")}. ` +
        `Mapee el ítem en Ajustes → Mapeo de catálogos y recargue la consulta o la cola de notas crédito. No se envió nada a Siigo.`,
    };
  }
  if (unknownTaxes.length > 0) {
    return {
      ok: false,
      code: "unmapped_item",
      message: `El mapeo guardado no tiene impuestos confiables para ${unknownTaxes.map(lineLabel).join(", ")}. ${RESAVE}`,
    };
  }
  if (mismatched.length > 0) {
    return {
      ok: false,
      code: "item_taxes_mismatch",
      message:
        `Los impuestos de estas líneas no coinciden con el mapeo guardado: ${mismatched.join("; ")}. ` +
        `Recargue la consulta o la cola de notas crédito; si el impuesto cambió en Siigo, sincronice y guarde el mapeo en Ajustes. No se envió nada a Siigo.`,
    };
  }
  return { ok: true };
}
