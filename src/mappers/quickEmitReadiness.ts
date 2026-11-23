import { buildQuickEditDetailFromQueueRow, sumQuickEditItems, type ConsultationQueueRow, type QuickEditDetail, type QuickEditFormValues } from "@/mappers/consultationQueue";
import { directEmissionBlockers, initialValues, withPaymentMode, type Blocker, type BlockerCode, type DirectContext } from "@/mappers/emissionEligibility";
import { detailSignature } from "@/mappers/drawerRowStatus";
import type { EnvironmentMode } from "@/mappers/credentials";

/**
 * Plan D · D1 (`docs/PLAN_FACTURAR_DIRECTO.md` §4–§6). What the queue row shows for the direct
 * «Facturar»: a WRAPPER over `directEmissionBlockers` (the drawer's rule on the untouched form
 * plus D1–D7, D28). No condition is decided here; this only reads the blockers. Pure, O(lines).
 */

/** `hidden` = no «Facturar» at all (D1–D3); `ready` = no blocker; `blocked` = grey «Facturar» + note. */
export type EmitReadinessKind = "hidden" | "ready" | "blocked";

/** §6: what the inline confirmation shows. `total` is the lines' sum (the drawer's button), never Provet's header. */
export interface EmitSummary {
  total: number; clientName: string; identificationType: string; identificationNumber: string;
  email: string; phone: string; paymentLabel: string | null; mode: EnvironmentMode;
}

export interface EmitReadiness {
  kind: EmitReadinessKind;
  blockers: Blocker[];
  /** Every distinct reason (suffix-free): the grey «Facturar»'s `title`. */
  reasons: string[];
  /** §5: the reasons the status cell does not already show; `note` = those that fit in one line, the rest «+N». */
  noteReasons: string[];
  note: string | null;
  /** How many of the row's items have no Siigo product (D15): `rowBlockNote` says it under the grey «Facturar». */
  unmappedCount: number;
  /** The drawer field the note opens on (first blocker with a target); `fiscal` = inside the folded address block. */
  focus?: { target: string; fiscal?: true };
  summary: EmitSummary;
  /** §4.1: a confirmation is valid only while this string is unchanged. */
  signature: string;
  /** «Solo documento» on and only D22 blocks: the row cannot know if Siigo has the customer, so it shows just «Revisar y facturar», no note, no grey «Facturar». */
  reviewOnly?: true;
  /** The detail and untouched form the rule checked: what the direct emission must send (§2), never rebuilt elsewhere. */
  detail: QuickEditDetail;
  values: QuickEditFormValues;
}

/** Same inputs as the drawer and the direct rule. `unmappedItems` is required (from `findUnmappedItems`, §2.1): omitting it must not read as «all mapped». */
export type ReadinessContext = DirectContext & { unmappedItems: NonNullable<DirectContext["unmappedItems"]>; customerIdOnly?: boolean };

/** Fixed one-line cap of the note (§5); calibrated at 1366 px in D5. The «+N» suffix counts. */
export const NOTE_MAX_CHARS = 72;

/** Already said by `QueueStatusContent` (Sin finalizar, estado, Falta mapear) or by no button at all (D1–D3). */
const SHOWN_ELSEWHERE = new Set<BlockerCode>(["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D15"]);
/** The buttons already say «Revisar y facturar»: the note drops the pointer to it. */
const REVIEW_SUFFIX = /( · use Revisar| en Revisar)$/;

const distinctTexts = (bs: readonly Blocker[]): string[] => [...new Set(bs.map((b) => b.rowText.replace(REVIEW_SUFFIX, "")).filter(Boolean))];

/** §5 / P5: reasons joined by « · » while the line (with its «+N») fits; the first one always shows. */
export function rowNote(blockers: readonly Blocker[]): { noteReasons: string[]; note: string | null } {
  const noteReasons = distinctTexts(blockers.filter((b) => !SHOWN_ELSEWHERE.has(b.code)));
  if (noteReasons.length === 0) return { noteReasons, note: null };
  const n = noteReasons.length;
  const suffix = (k: number): string => (k < n ? ` +${n - k}` : "");
  // Running length of the first `shown` reasons joined by « · » (3 chars): O(n).
  let shown = 1;
  let joined = noteReasons[0].length;
  while (shown < n && joined + 3 + noteReasons[shown].length + suffix(shown + 1).length <= NOTE_MAX_CHARS) joined += 3 + noteReasons[shown++].length;
  return { noteReasons, note: noteReasons.slice(0, shown).join(" · ") + suffix(shown) };
}

export function rowEmitReadiness(row: ConsultationQueueRow, ctx: ReadinessContext): EmitReadiness {
  const blockers = directEmissionBlockers(row, ctx);
  const detail = buildQuickEditDetailFromQueueRow(row);
  const values = withPaymentMode(initialValues(detail, ctx), ctx.paymentMode);
  const kind: EmitReadinessKind = blockers.some((b) => b.hidesButton) ? "hidden" : blockers.length === 0 ? "ready" : "blocked";
  const first = blockers.find((b) => b.target);
  const summary: EmitSummary = {
    total: sumQuickEditItems(detail.items), clientName: values.personType === "Company" ? values.name : `${values.firstName} ${values.lastName}`.trim(),
    identificationType: values.identificationType, identificationNumber: values.identificationNumber, email: values.email, phone: values.phone,
    paymentLabel: ctx.paymentMode === "credito" ? values.paymentMethod : null, mode: ctx.gate.mode,
  };
  // Everything the invoice carries that Provet, Ajustes or the server can change under an open confirmation (V-5, V-10):
  // amounts and lines, the whole untouched form (name halves, document, contact, address from Provet or the admin defaults,
  // payment), the server's state, the mode and the settings the payload is built with.
  const signature = JSON.stringify([
    detailSignature(detail), detail.clientName, values, row.queueState?.state ?? null, ctx.paymentMode ?? null, ctx.gate.mode,
    ctx.documentTypeId ?? null, ctx.sellerId ?? null, ctx.fallbackItemCode ?? null,
  ]);
  const reviewOnly = ctx.customerIdOnly === true && blockers.length > 0 && blockers.every((b) => b.code === "D22");
  return {
    kind, blockers, ...(reviewOnly ? { reviewOnly: true as const } : {}), reasons: distinctTexts(blockers), ...rowNote(blockers), unmappedCount: blockers.some((b) => b.code === "D15") ? ctx.unmappedItems.length : 0,
    ...(first?.target ? { focus: first.fiscal ? { target: first.target, fiscal: true as const } : { target: first.target } } : {}),
    summary, signature, detail, values,
  };
}
