import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { siigoInvoicePayloadSchema, type SiigoInvoiceResponse } from "@/schemas/siigo";
import { getSiigoAccessToken, SiigoAuthError } from "@/services/siigoAuth";
import { getProvetAccessToken, ProvetAuthError } from "@/services/provetAuth";
import { fetchCreditNotesForConsultation, fetchInvoiceRowsForInvoices, fetchInvoicesForConsultation, ProvetApiError } from "@/services/provetApi";
import { findFullReversal, invoiceIdOf } from "@/mappers/creditNoteReversal";
import { extractId } from "@/mappers/provetToQueue";
import {
  generateIdempotencyKey, idempotencyKeyHeaderSchema, SiigoApiError, SiigoResponseUnreadableError, SIIGO_POST_TIMEOUT_MS,
  submitInvoice, submitWithRateLimitWait,
} from "@/services/siigoApi";
import { createDeadline, REQUEST_BUDGET_MS, type Deadline } from "@/services/httpTimeout";
import {
  buildEmissionMarker,
  buildObservations,
  reconcileInvoice,
  AmbiguousReconciliationError,
  InvoiceDetailUnreadableError,
  RateLimitWait,
  type ReconciledInvoice,
  ReconciliationBudgetExhaustedError,
  ReconciliationTruncatedError,
} from "@/services/invoiceReconciliation";
import {
  acquireInvoiceClaim,
  claimConflictMessage,
  getInvoiceClaim,
  ConsultationAlreadyClaimedError,
  markClaimUnknown,
  releaseInvoiceClaim,
  type EmissionAttempt,
} from "@/services/invoiceClaims";
import {
  resolveConsultationInvoice,
  hasRealCreditNote,
  NoInvoiceForConsultationError,
  AmbiguousConsultationInvoiceError,
  InvoiceNotFinalizedError,
  isFinalizedProvetInvoice,
  provetInvoiceTotal,
  ProvetTotalMissingError,
} from "@/mappers/consultationInvoiceTotal";
import { requireSession } from "@/services/routeGuard";
import { opaqueError } from "@/services/routeErrors";
import { sessionUserId } from "@/services/auth";
import { schedule, withAudit } from "@/services/withAudit";
import { writeAuditEvent } from "@/services/auditLog";
import { describeInvoiceEmit } from "@/mappers/auditEvent";
import { assertEmissionDocument, EmissionDocumentMismatchError, emissionSubject, heldNoun } from "@/mappers/emissionDocument";
import { CounterSaleEmissionError, readCounterSaleAmounts, readCounterSaleInvoice } from "@/services/counterSaleEmission";
import { getPool } from "@/services/db";
import { recordInvoiceEmission } from "@/services/invoiceHistoryStore";
import { invoiceRequestSchema, externalInvoiceMatchError, MAX_EXTERNAL_MATCHES, unconfirmedExternalMatches } from "@/schemas/invoiceRequest";
import {
  directEmissionEnabled,
  DIRECT_EMISSION_DISABLED_CODE,
  DIRECT_EMISSION_DISABLED_MESSAGE,
  DIRECT_NOT_ELIGIBLE_CODE,
  DIRECT_NOT_ELIGIBLE_MESSAGE,
} from "@/services/directEmission";
import { customerIdOnlyEnabled, CUSTOMER_ID_ONLY_DISABLED_CODE, CUSTOMER_ID_ONLY_DISABLED_MESSAGE } from "@/services/idOnlyFlag";
import { isCustomerRef } from "@/schemas/customerRef";
import { catalogMappingSchema, historyPaymentMethod, type ItemMapping, type PaymentMapping } from "@/mappers/catalogMapping";
import { checkPayloadItems } from "@/mappers/payloadItemGuard";
import { CREDIT_PAYMENT_LABEL } from "@/mappers/paymentMode";
import { checkPayloadPaymentMode, parsePaymentModeSetting } from "@/mappers/paymentModeCheck";
import { checkPayloadLinesAgainstRows } from "@/mappers/payloadLineBinding";
import { crossCheckVat } from "@/mappers/vatCrossCheck";
import { checkPayloadDocumentSeller, type SavedEmissionSettings } from "@/mappers/payloadSettingsGuard";
import { stampSendFor, type EnvironmentMode } from "@/mappers/credentials";
import { readCredentialsConfig, storedEmissionMode } from "@/services/emissionModeStore";
import { readBillingStart, BillingStartStoreError } from "@/services/billingStartStore";
import { assertNotDismissed, DismissalGateError, QUEUE_DISMISSAL_TIMEOUT_MS } from "@/services/queueDismissals";
import { classifyFinalizedAt } from "@/mappers/billingCutoff";
import { ExternalCheckUnavailableError, findExternalMatches, siigoGet } from "@/services/siigoLiveMatch";
import { identificationTypeBySiigoCode } from "@/mappers/identificationTypes";
import { toCents } from "@/schemas/provet";
import type { ProvetInvoiceRaw } from "@/schemas/provetApi";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Task 4.3 (§6.2-B) — `catalog_mapping.payments`, read BEFORE the claim to
 * label the history row's payment method. A query failure throws (→ 503, no
 * claim). No row or an invalid stored value → `[]` (the label falls back to
 * `""` and is logged): it never blocks an emission.
 *
 * Task 10.12 — the same query brings `items` for `checkPayloadItems`. Unlike
 * `payments`, an unreadable value blocks: `null` (no snapshot), never `[]`
 * passed off as a valid empty mapping. No row → `[]` (every code unmapped).
 *
 * P4/A2 T6 — and the saved payment mode (`parsePaymentModeSetting`): an
 * unreadable one blocks too (503), never read as `contado`.
 *
 * Plan D · D3b — and the Ajustes switch for «Facturar directo»: on only when
 * the column is exactly `true`. No row, NULL, absent or anything else = off
 * (fail-closed: only `origin: "direct"` reads it; the drawer never does).
 *
 * Plan PC · PC2 — and the saved comprobante and seller, unparsed, for
 * `checkPayloadDocumentSeller` (`null` = no row: the check refuses it).
 */
async function readCatalogMapping(): Promise<{
  payments: PaymentMapping[];
  items: ItemMapping[] | null;
  paymentMode: ReturnType<typeof parsePaymentModeSetting>;
  directEmission: boolean;
  emissionSettings: SavedEmissionSettings;
}> {
  const result = await getPool().query<{
    payments: unknown; items: unknown; invoice_payment_mode: unknown; credit_payment_type_id: unknown; direct_emission_enabled: unknown;
    document_type_id: unknown; seller_id: unknown;
  }>(
    "SELECT payments, items, invoice_payment_mode, credit_payment_type_id, direct_emission_enabled, document_type_id, seller_id FROM catalog_mapping WHERE id = 1",
  );
  if (result.rowCount === 0) {
    return { payments: [], items: [], paymentMode: parsePaymentModeSetting(undefined), directEmission: false, emissionSettings: null };
  }
  const payments = catalogMappingSchema.shape.payments.safeParse(result.rows[0].payments);
  if (!payments.success) {
    console.error("[history] catalog_mapping.payments no es válido; la fila del historial queda sin método de pago.");
  }
  const items = catalogMappingSchema.shape.items.safeParse(result.rows[0].items);
  if (!items.success) console.error("[invoices] catalog_mapping.items no es válido; el guard de ítems bloquea la emisión.");
  return {
    payments: payments.success ? payments.data : [],
    items: items.success ? items.data : null,
    paymentMode: parsePaymentModeSetting(result.rows[0]),
    directEmission: directEmissionSetting(result.rows[0].direct_emission_enabled),
    emissionSettings: { documentTypeId: result.rows[0].document_type_id, sellerId: result.rows[0].seller_id },
  };
}

/** Plan D · D3b — `true` only for a stored `true`; a non-boolean is logged (fail loudly) and read as off (fail closed). */
function directEmissionSetting(value: unknown): boolean {
  if (typeof value !== "boolean") {
    console.error("[invoices] catalog_mapping.direct_emission_enabled no es booleano; «Facturar directo» queda apagado.");
  }
  return value === true;
}

/** E.2 + D3b — one answer for both switches of «Facturar»: nothing read is held, nothing sent. */
const directEmissionDisabled = () =>
  NextResponse.json({ error: { code: DIRECT_EMISSION_DISABLED_CODE, message: DIRECT_EMISSION_DISABLED_MESSAGE } }, { status: 409 });

class CatalogMappingUnavailableError extends Error {
  constructor(readonly dbError: unknown) {
    super("catalog_mapping no disponible");
    this.name = "CatalogMappingUnavailableError";
  }
}

/**
 * Task 10.14 — `credentials_config` could not be read (`database`) or its row
 * is corrupt (`corrupt`). Never read as sandbox: same rule as
 * `GET /api/emission-mode`. Thrown before the claim.
 */
class EmissionModeUnavailableError extends Error {
  constructor(
    readonly kind: "database" | "corrupt",
    readonly reason: unknown,
  ) {
    super("credentials_config no disponible");
    this.name = "EmissionModeUnavailableError";
  }
}

/**
 * F.3 — the server half of the queue's FUERA_DE_CORTE (the UI is not the
 * control): the consultation's Provet invoice was finalized before the saved
 * cutoff (`before`, made by hand in Siigo Nube), or its `invoice_date` is
 * absent or unreadable (`unknown`, fail closed). One code for both, its own
 * text for each.
 */
class BeforeBillingStartError extends Error {
  constructor(subject: string, cutoff: "before" | "unknown") {
    super(
      cutoff === "before"
        ? `La factura de Provet de ${subject} se finalizó antes de la fecha de inicio de la app: ` +
            `se factura en Siigo Nube, no aquí. No se envió nada a Siigo y la ${heldNoun(subject)} no quedó bloqueada.`
        : `La factura de Provet de ${subject} no trae fecha de finalización legible, así que no se ` +
            "puede saber si es anterior a la fecha de inicio de la app. No se emite: revísela en Provet Cloud. " +
            `No se envió nada a Siigo y la ${heldNoun(subject)} no quedó bloqueada.`,
    );
    this.name = "BeforeBillingStartError";
  }
}

const BILLING_START_MISSING_MESSAGE =
  "El modo de emisión es Producción y no hay fecha de inicio de la app guardada. Un administrador debe fijarla en " +
  "Ajustes antes de facturar: sin ella, la app podría volver a emitir ante la DIAN ventas ya facturadas a mano en " +
  "Siigo Nube. No se envió nada a Siigo y la consulta no quedó bloqueada.";

function emissionModeMismatchMessage(mode: EnvironmentMode): string {
  const configured = mode === "production" ? "Producción (timbra ante la DIAN)" : "Sandbox (no timbra ante la DIAN)";
  return (
    `El modo de emisión configurado es ${configured} y esta factura se preparó con el otro modo, ` +
    "probablemente porque la página tiene un modo desactualizado. Recargue la página y vuelva a emitir. " +
    "No se envió nada a Siigo y la consulta no quedó bloqueada."
  );
}

/** Thrown before the claim is taken — see the call site for why the order matters. */
class EmissionTotalMismatchError extends Error {
  constructor(readonly detail: string) {
    super(detail);
    this.name = "EmissionTotalMismatchError";
  }
}

/**
 * C-18 — thrown when a real Provet credit note exists for this consultation
 * and `netConfirmed` was not sent (or was `false`). Mirrors
 * `ConsultationHasCreditNoteError` (`provetToSiigo.ts`), the client-side
 * guard this is the server-side, non-evadable half of: the client-side one
 * is UX (it stops the drawer before the `fetch` is even made), this one is
 * the actual security boundary, since a direct POST to this route bypasses
 * the drawer entirely. Thrown before the claim is taken — see the call site.
 */
/**
 * §8.2 (C-19) — server-side twin of the queue's `fullyReversed`: the
 * consultation was reversed in full by native Provet credit note(s) before any
 * invoice existed. No sale, nothing to emit — with or without `netConfirmed`.
 */
class EmissionFullyReversedError extends Error {
  constructor(consultationId: string, provetCreditNoteIds: string[]) {
    super(
      `La consulta #${consultationId} fue revertida por completo en Provet (nota crédito ${provetCreditNoteIds.map((id) => `#${id}`).join(", ")}) ` +
        "antes de facturarse. No hubo venta: no se emite factura ni nota crédito.",
    );
    this.name = "EmissionFullyReversedError";
  }
}

class EmissionCreditNoteConfirmationRequiredError extends Error {
  constructor(readonly consultationId: string) {
    super(
      `La consulta #${consultationId} tiene una nota crédito real de Provet asociada. No se emite la factura ` +
        `ordinaria sin confirmación: envíe \`netConfirmed: true\` únicamente después de que una persona haya ` +
        `revisado la nota crédito en Provet Cloud.`,
    );
    this.name = "EmissionCreditNoteConfirmationRequiredError";
  }
}

/**
 * Task 1.5 — the internal retry was skipped because the request budget left
 * too little time for a second POST plus its reconciliation. Task 1.10 — also
 * thrown when the reconciliation itself ran out of request budget before
 * answering. Thrown with the claim held and no HTTP status, so the catch block
 * parks the claim in `unknown` (never released): the POST's outcome is still
 * unresolved.
 */
class EmissionTimeBudgetExhaustedError extends Error {
  constructor(
    message = "Siigo falló al emitir y la verificación inmediata no encontró la factura, pero no se reintentó por tiempo " +
      "(presupuesto de la petición agotado) y la factura aún podría aparecer con retraso. La consulta queda bloqueada: " +
      "revise en Siigo Nube si la factura existe antes de liberarla.",
  ) {
    super(message);
    this.name = "EmissionTimeBudgetExhaustedError";
  }
}

/**
 * Task 6.3 (§8.1-D) — the verification lookup after an ambiguous POST failed.
 * Deliberately NOT a `SiigoApiError` and without a status: the GET's own 4xx
 * (429 quota, 401 token, 404) used to reach `provablyCreatedNothing`, which
 * read it as Siigo refusing the POST and released the claim of an invoice that
 * may exist. A failed check proves nothing, so the claim stays `unknown`.
 */
class EmissionUnverifiedError extends Error {
  constructor(
    readonly verificationError: unknown,
    readonly postError: unknown,
  ) {
    // The message is also the claim's `last_error`, cut at 500 chars: the
    // POST's error and the found id go first, the advice last.
    const found = verificationError instanceof InvoiceDetailUnreadableError ? verificationError.foundInvoice : undefined;
    const lookup = verificationError instanceof InvoiceDetailUnreadableError ? verificationError.detailError : verificationError;
    super(
      `Siigo falló al emitir (${boundedErrorText(postError)}) ` +
        (found
          ? `pero la factura SÍ existe en Siigo (${foundInvoiceLabel(found)}); no se pudo leer su CUFE (${boundedErrorText(lookup)}). ` +
            "La consulta queda bloqueada: NO la reemita; verifíquela en Siigo Nube antes de resolver el bloqueo."
          : `y la verificación también falló (${boundedErrorText(lookup)}): no se sabe si la factura se creó. ` +
            "La consulta queda bloqueada: revise en Siigo Nube si la factura existe antes de liberarla."),
    );
    this.name = "EmissionUnverifiedError";
  }
}

/**
 * Audit 2026-11-04 (F-03) — Siigo answered 2xx (it CREATED the invoice) but the
 * body could not be read, and the reconciliation does not list it yet. That is
 * listing lag, not absence: a second POST with a fresh key would stamp a second
 * DIAN invoice. Claim `unknown`; the message (also `last_error`) carries «SÍ
 * existe» / «NO la reemita», which the reconciler's `DOCUMENT_SEEN` guard reads.
 */
class EmissionCreatedUnreadableError extends Error {
  constructor(readonly postError: SiigoResponseUnreadableError) {
    super(
      "Siigo confirmó la creación de la factura (HTTP 2xx), pero su respuesta no se pudo leer y la verificación aún no la lista: " +
        `la factura SÍ existe en Siigo${postError.documentId ? ` (id ${postError.documentId})` : ""}. ` +
        "La consulta queda bloqueada: NO la reemita; verifíquela en Siigo Nube antes de resolver el bloqueo.",
    );
    this.name = "EmissionCreatedUnreadableError";
  }
}

const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/**
 * Bounded copy for `EmissionUnverifiedError`: its message lands in the claim's
 * `last_error`, cut at 500 chars, and the "SÍ existe" / "NO la reemita" parts that
 * follow must survive the cut (the reconciler's document-seen guard reads them).
 * Two texts at 100 chars plus the fixed parts stay under ~450.
 */
const ERROR_TEXT_MAX = 100;
const boundedErrorText = (e: unknown): string => {
  const text = errorText(e);
  return text.length > ERROR_TEXT_MAX ? `${text.slice(0, ERROR_TEXT_MAX)}…` : text;
};
const foundInvoiceLabel = (found: ReconciledInvoice): string =>
  `id ${found.id}${found.number !== undefined ? `, número ${found.number}` : ""}`;

/**
 * Task 1.10 — reconciliation under the request deadline. Running out of budget
 * mid-check proves nothing either way, so it becomes the route's 504 with the
 * claim parked in `unknown`. The 504 replaces the POST's own error: logged so
 * whoever releases the claim can tell a Siigo 5xx from a hung POST.
 *
 * Task 6.3 — any other failure of the lookup becomes `EmissionUnverifiedError`
 * (claim `unknown`, never released). Only the two verdicts the search itself
 * reaches (`AmbiguousReconciliationError`, `ReconciliationTruncatedError`)
 * pass through as they are, to keep their 409.
 */
async function reconcileWithinBudget(
  marker: string,
  accessToken: string,
  partnerId: string,
  deadline: Deadline,
  consultationId: string,
  postError: unknown,
): Promise<SiigoInvoiceResponse | null> {
  try {
    // Task 10.8 — one wait on a 429 for the whole lookup, only if a read still fits after it.
    return await reconcileInvoice(marker, consultationId, accessToken, partnerId, deadline, new RateLimitWait());
  } catch (err) {
    if (err instanceof AmbiguousReconciliationError || err instanceof ReconciliationTruncatedError) throw err;
    if (!(err instanceof ReconciliationBudgetExhaustedError)) {
      console.error("[claims] la verificación falló tras un POST ambiguo:", consultationId, err, "error del POST:", postError);
      throw new EmissionUnverifiedError(err, postError);
    }
    console.error("[claims] emisión sin verificar por tiempo; error original del POST:", consultationId, postError);
    const found = err.foundInvoice;
    // The message is also the claim's `last_error` (admin panel): it carries
    // the found id, if any, and the POST's own error.
    throw new EmissionTimeBudgetExhaustedError(
      (found
        ? `Siigo falló al responder, pero la factura SÍ existe en Siigo (${foundInvoiceLabel(found)}); no quedó tiempo en la petición para leer su CUFE. ` +
          "La consulta queda bloqueada: NO la reemita; verifíquela en Siigo Nube antes de resolver el bloqueo."
        : "Siigo falló al emitir y no quedó tiempo en la petición para verificar si la factura se creó. " +
          "La consulta queda bloqueada: revise en Siigo Nube si la factura existe antes de liberarla.") +
        ` Error original de Siigo: ${errorText(postError)}`,
    );
  }
}

/**
 * Sum the payload the way Siigo will: quantity x VAT-inclusive unit price.
 *
 * `taxed_price` is required on every line here. The mapper only ever emits
 * `taxed_price` (siigoInvoiceItemSchema allows `price` as the exclusive-VAT
 * alternative), and a payload built with `price` is not comparable against a
 * VAT-inclusive Provet header at all — so that case is refused rather than
 * compared wrongly.
 *
 * Task 10.22 — the one exception is a gift line (H-18): `price: 0` +
 * `tax_base` + `taxpayer: "Company"`, no `taxed_price`
 * (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md §3.8`). It adds 0: Provet's row is
 * `sum_total: 0`, `price` is exactly 0 and the clinic absorbs the IVA, so it
 * cannot hide an amount charged to the customer. `taxpayer: "Customer"` (never
 * sent by the mapper) would put the gift's IVA on the customer: refused, like
 * any other line without `taxed_price`.
 */
function assertPayloadMatchesProvetTotal(
  payload: z.infer<typeof siigoInvoicePayloadSchema>,
  expectedTotal: number,
): void {
  const untaxed = payload.items.filter((i) => i.taxed_price === undefined && !(i.price === 0 && i.taxpayer === "Company"));
  if (untaxed.length > 0) {
    throw new EmissionTotalMismatchError(
      "El payload trae líneas con `price` en vez de `taxed_price` (fuera de un obsequio a cargo de la empresa), que no son comparables con el total de Provet. No se emite.",
    );
  }
  const itemsTotal = payload.items.reduce((sum, i) => sum + i.quantity * (i.taxed_price ?? 0), 0);
  if (toCents(itemsTotal) === toCents(expectedTotal)) return;
  const fmt = (n: number) => n.toFixed(2);
  throw new EmissionTotalMismatchError(
    `El total de Provet para esta consulta (${fmt(expectedTotal)}) no coincide con la suma de las líneas del ` +
      `documento (${fmt(itemsTotal)}); diferencia de ${fmt((toCents(itemsTotal) - toCents(expectedTotal)) / 100)}. ` +
      `No se emite: uno de los dos importes es incorrecto y no hay forma de saber cuál. Revise la factura en Provet Cloud.`,
  );
}

/**
 * Whether Siigo's response PROVES nothing was created.
 *
 * Only a 4xx tells us that: the request was refused at validation time, before
 * any document was written. A timeout, a dropped socket or a 5xx tells us
 * nothing on its own — which is what reconciliation is for.
 *
 * C-5 — `duplicated_document` and `already_exists` are 4xx too, but they mean
 * the OPPOSITE: Siigo is refusing the request precisely BECAUSE a document
 * already exists (`docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md`, "duplicated_document
 * llega con HTTP 400 y significa lo contrario de 'no se creó nada'" — Siigo's
 * own recommended defense against this is the Idempotency-Key already in use
 * here). Treating them like any other 4xx made the final catch block RELEASE
 * the claim — "nothing happened, free to retry" — when a receptionist's next
 * click would then emit a genuinely duplicate, DIAN-stamped invoice. Excluding
 * them here routes into the same reconcile-by-marker path already used for
 * ambiguous 5xx failures, so the existing invoice is found and reported as
 * success instead.
 */
function provablyCreatedNothing(err: unknown): boolean {
  if (!(err instanceof SiigoApiError)) return false;
  if (err.code === "duplicated_document" || err.code === "already_exists") return false;
  return typeof err.status === "number" && err.status >= 400 && err.status < 500;
}

/**
 * Give Siigo a moment to make a just-created document visible to the list
 * endpoint. Configurable so tests can drop it to 0 and so it can be tuned in
 * production without a code change.
 */
function reconcileDelayMs(): number {
  const configured = Number(process.env.SIIGO_RECONCILE_DELAY_MS);
  return Number.isFinite(configured) && configured >= 0 ? configured : 2_000;
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Task 2.8 — union of two Provet `/invoice/` reads, one entry per invoice (same key as `relatedIds` below). */
function unionById(...sets: ProvetInvoiceRaw[][]): ProvetInvoiceRaw[] {
  const byId = new Map<string, ProvetInvoiceRaw>();
  for (const inv of sets.flat()) {
    const key = extractId(inv.url) ?? inv.id;
    if (!byId.has(key)) byId.set(key, inv);
  }
  return Array.from(byId.values());
}

/**
 * Task 1.5 — time reserved for the reconciliation that follows the retry: one
 * list page + one detail GET at their 30 s ceiling (task 1.3). Design value,
 * not a measured Siigo latency; the worst case (5 pages + detail) is longer,
 * and since task 1.10 it is cut by the deadline itself
 * (`ReconciliationBudgetExhaustedError` → claim `unknown` + 504).
 */
const RECONCILE_ESTIMATE_MS = 60_000;

/**
 * Task 1.5 — shortest first POST worth sending. Design value (same order as
 * the 30 s read timeouts of task 1.3), not a measured Siigo latency. Below it
 * the request is refused BEFORE the claim: a near-zero POST would only time
 * out and wedge the consultation in `unknown` for a request Siigo barely saw.
 */
const MIN_POST_TIMEOUT_MS = 30_000;

/** Time that must stay free after a POST for the sleep + reconciliation that follow an ambiguous failure. */
const reconcileReserveMs = () => reconcileDelayMs() + RECONCILE_ESTIMATE_MS;

/**
 * Task 10.7 (§12.2-C) — `submitInvoice` with the bounded 429 wait of
 * `submitWithRateLimitWait` (moved to `siigoApi.ts` in 10.24). `waits` is
 * shared by every POST of the request; the reserve after each POST is a short
 * POST's worth of time plus its reconciliation.
 */
const submitInvoiceWithRateLimitWait = (
  payload: Parameters<typeof submitInvoice>[0],
  accessToken: string,
  partnerId: string,
  idempotencyKey: string,
  timeoutMs: number,
  deadline: Deadline,
  waits: { count: number },
): Promise<SiigoInvoiceResponse> =>
  submitWithRateLimitWait((key, timeout) => submitInvoice(payload, accessToken, partnerId, key, timeout), {
    idempotencyKey,
    timeoutMs,
    deadline,
    waits,
    minPostTimeoutMs: MIN_POST_TIMEOUT_MS,
    afterPostReserveMs: reconcileReserveMs,
    logLabel: `[invoices] ${payload.observations ?? ""} `,
    provablyCreatedNothing,
  });

/**
 * Task 2.5 — a pre-claim Provet read or the Siigo auth ran out of request
 * deadline: either it found it already spent, or its timeout (clamped to the
 * time left) fired with the deadline gone. A timeout with time still left is
 * Provet's/Siigo's own and keeps its 502. Only pre-claim calls receive the
 * deadline: nothing was sent, nothing claimed.
 */
function isPreClaimBudgetExhausted(err: unknown, deadline: Deadline): boolean {
  if (!(err instanceof ProvetAuthError || err instanceof ProvetApiError || err instanceof SiigoAuthError)) return false;
  return err.code === "request_budget_exhausted" || (err.code === "request_timeout" && deadline.expired());
}

const emissionNotStartedTimeBudget = () =>
  NextResponse.json(
    {
      error: {
        code: "emission_not_started_time_budget",
        message:
          "No se envió la factura a Siigo: las consultas previas a Provet/Siigo consumieron el tiempo de la petición. " +
          "No se creó nada y la consulta no quedó bloqueada; puede reintentar.",
      },
    },
    { status: 503 },
  );

/** F.8 — 503 of a live Siigo search that cannot be trusted (mockup F-10). */
const EXTERNAL_CHECK_UNAVAILABLE_MESSAGE =
  "No se pudo verificar en Siigo si esta venta ya se facturó en Siigo Nube. Reintente en un momento. " +
  "No se envió nada a Siigo y la consulta no quedó bloqueada.";

/** F.8 — 409 when the live search finds more FVs than one confirmation may carry (`MAX_EXTERNAL_MATCHES`). */
function externalMatchTooManyMessage(subject: string, count: number): string {
  return (
    `Siigo tiene ${count} facturas del mismo cliente, por el mismo total y de esos días, para ${subject}: ` +
    "son demasiadas para confirmarlas desde aquí. Revise en Siigo Nube y avise a Administración. " +
    `No se envió nada a Siigo y la ${heldNoun(subject)} no quedó bloqueada.`
  );
}

async function emitInvoice(req: NextRequest): Promise<NextResponse> {
  const deadline = createDeadline(REQUEST_BUDGET_MS);
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  // Task 8.10 — the actor comes from the session, never from the body.
  const actorUserId = sessionUserId(guard.payload);
  /**
   * M.2a (§16.3-A) — this attempt's claim write matched no row: an admin
   * released the claim while the attempt was in flight, and another request
   * may hold the consultation now. Nothing is overwritten. After an `emitted`
   * or `unknown` a second document may exist: an incident to review
   * (`claim.fence_miss`, written after the response like every audit event).
   * After a proven 4xx nothing was created: logged only.
   */
  const recordFenceMiss = (claimed: EmissionAttempt, write: "emitted" | "unknown" | "released", documentId: string | null) => {
    console.error(`[claims] el claim de la consulta ${claimed.consultationId} ya no es de este intento; no se tocó (${write}).`);
    if (write === "released") return;
    schedule(() =>
      writeAuditEvent({
        event: "claim.fence_miss",
        outcome: "uncertain",
        actor_role: guard.payload.role,
        actor_user_id: actorUserId,
        code: write,
        consultation_id: claimed.consultationId,
        document_id: documentId,
        vercel_id: req.headers.get("x-vercel-id"),
      }),
    );
  };
  let consultationId: string | null = null;
  // M.2a — set once the claim is taken: the identity every later claim write is fenced on.
  let attempt: EmissionAttempt | null = null;
  // Task 6.3 — set only where Siigo refused the POST itself (a provable 4xx).
  // The release decision is taken there, not re-derived from whatever error
  // reaches the catch: a lookup's 4xx after an ambiguous POST proves nothing.
  let postRefused = false;
  try {
    // F-02 — a body that is not JSON fails the schema below (400), never the catch-all 500.
    const body: unknown = await req.json().catch(() => undefined);
    const { documentKey, invoiceId, consultationId: id, payload, netConfirmed, history, confirmedExternalMatches, origin } = invoiceRequestSchema.parse(body);
    consultationId = id;

    // E.2 (§22.1-D12, §22.2) — the direct button's own refusals, first of all:
    // they depend on the request alone, so nothing is read and nothing is held.
    // Stricter for `direct`, never laxer: every check below runs the same for
    // both origins. `netConfirmed` is a person's judgment in the drawer.
    if (origin === "direct" && netConfirmed) {
      return NextResponse.json({ error: { code: DIRECT_NOT_ELIGIBLE_CODE, message: DIRECT_NOT_ELIGIBLE_MESSAGE } }, { status: 400 });
    }
    if (origin === "direct" && !directEmissionEnabled()) return directEmissionDisabled();
    // Plan CE · CE2 (P-CE1) — the «solo referencia» customer only with its switch on; nothing read, nothing held.
    if (isCustomerRef(payload.customer) && !customerIdOnlyEnabled()) {
      return NextResponse.json({ error: { code: CUSTOMER_ID_ONLY_DISABLED_CODE, message: CUSTOMER_ID_ONLY_DISABLED_MESSAGE } }, { status: 400 });
    }

    // Task 10.14 (§12.1-D) — `stamp.send` is decided by the mode stored in
    // `credentials_config`, not by the browser: a tab with a stale cached mode,
    // or a direct POST, must not choose whether the document goes to the DIAN.
    // The server refuses a mismatch instead of rewriting it, so the drawer and
    // the document never disagree. First of the pre-claim checks: one local
    // query, before any Provet or Siigo call.
    const storedConfig = await readCredentialsConfig().catch((dbErr: unknown) => {
      throw new EmissionModeUnavailableError("database", dbErr);
    });
    const mode = storedEmissionMode(storedConfig);
    if (mode === null) throw new EmissionModeUnavailableError("corrupt", storedConfig.kind === "corrupt" ? storedConfig.detail : null);
    if (payload.stamp.send !== stampSendFor(mode)) {
      return NextResponse.json({ error: { code: "emission_mode_mismatch", message: emissionModeMismatchMessage(mode) } }, { status: 400 });
    }

    // F.3 (§19.2-A) — the billing cutoff, read before Provet like the mode:
    // Producción without a saved cutoff is refused outright (Q2, fail closed);
    // Pruebas without one emits as before. A saved cutoff applies in both
    // modes, below, once the Provet invoice is known. A failed read throws
    // `BillingStartStoreError` (→ 503): never read as "no cutoff".
    const { billingStartAt } = await readBillingStart();
    if (mode === "production" && billingStartAt === null) {
      return NextResponse.json({ error: { code: "billing_start_missing", message: BILLING_START_MISSING_MESSAGE } }, { status: 409 });
    }
    await assertNotDismissed(documentKey); // V3.3 — «Ya está en Siigo» ⇒ 409 before Provet, Siigo and the claim (re-checked after it)

    // C-12 (session 4). Independently re-derive Provet's header total BEFORE the claim and before Siigo: a
    // request refused here holds nothing, and the number compared against `payload` no longer comes from the
    // client. Task 2.5 — every call here consumes the request deadline. V2.3 (D-3) — a consultation is read by
    // consultation; V1.5 — a counter sale (`consultationId: null`, no consultation) by its invoice id
    // (`readCounterSaleInvoice`). Either way the claim, history, audit and marker take `documentKey`, once
    // this fresh read proves it is that invoice's number.
    const provetToken = await getProvetAccessToken(deadline);
    const subject = emissionSubject(documentKey, consultationId);
    const consultationInvoices = consultationId === null ? [] : await fetchInvoicesForConsultation(consultationId, provetToken, deadline);
    const ordinaryInvoice =
      consultationId === null
        ? await readCounterSaleInvoice({ documentKey, invoiceId }, provetToken, deadline)
        : resolveConsultationInvoice(consultationId, consultationInvoices);
    // Corte C — only a Finalized Provet invoice is a closed sale. Checked before its rows are read: an open
    // running account can carry thousands of them (production 5904: up to 3,030). The sale path checks both.
    if (consultationId !== null) {
      if (!isFinalizedProvetInvoice(ordinaryInvoice)) throw new InvoiceNotFinalizedError(consultationId, ordinaryInvoice.status);
      assertEmissionDocument(ordinaryInvoice, { documentKey, invoiceId, consultationId });
    }
    // F.3 — the queue's cutoff rule (`rowCutoffClass`), repeated here on this
    // fresh read: only `after` (finalized at or after the cutoff) is the app's.
    // Before the credit-note and row reads, and before the claim.
    if (billingStartAt !== null) {
      const cutoff = classifyFinalizedAt(ordinaryInvoice.invoice_date, new Date(billingStartAt));
      if (cutoff !== "after") {
        // A claim already held answers first, as `acquireInvoiceClaim` would:
        // a cutoff moved later must never tell staff to bill by hand a sale the
        // app emitted (`emitted`) or may have (`unknown`, `pending`). Read
        // only; an `annulled` claim was voided and does not count.
        const held = await getInvoiceClaim(documentKey).catch((dbErr: unknown) => {
          throw new BillingStartStoreError("query_failed", "No se pudo leer el claim de la consulta.", { cause: dbErr });
        });
        if (held && held.status !== "annulled") throw new ConsultationAlreadyClaimedError(held, documentKey);
        throw new BeforeBillingStartError(subject, cutoff);
      }
    }

    // V1.5 — a counter sale: its total, its own rows, and V8.5 (an NC of the sale in Provet, by
    // `credit_note_original_invoice`, refuses it outright: no `netConfirmed` path, no reversal path).
    let provetTotal: number;
    let ordinaryRows: Awaited<ReturnType<typeof fetchInvoiceRowsForInvoices>>;
    let consultationHasCreditNote = false;
    if (consultationId === null) {
      ({ provetTotal, rows: ordinaryRows } = await readCounterSaleAmounts(ordinaryInvoice, provetToken, deadline));
    } else {
      // F-05 — `null` throws by name (409); never 0, never the VAT-exclusive `total`.
      provetTotal = provetInvoiceTotal(ordinaryInvoice, consultationId);
      const ordinaryInvoiceId = invoiceIdOf(ordinaryInvoice);
      // C-18 / C-15 layer D. Re-verified from a fresh Provet fetch on EVERY request, not only when
      // `netConfirmed` is true: after C-18(a) a payload built from the ordinaria's rows alone agrees with
      // `provetTotal`, so skipping this fetch would let a direct POST (bypassing the drawer's
      // `ConsultationHasCreditNoteError`, which is UX) emit the ordinaria at its gross amount unconfirmed.
      // `fetchInvoicesForConsultation` cannot answer it: a Provet credit note carries `consultation: null`
      // (C-1); the link back is `original_consultation`. Task 2.8 — the credit notes come from
      // `credit_note__is=true` filtered client-side (EVIDENCIA §2.14), united by id with the consultation's
      // invoices so a duplicate is never counted twice by `findFullReversal`. Task 10.25 — the ordinary
      // invoice's rows (`checkPayloadLinesAgainstRows` below) are read alongside, kept to that invoice's rows.
      let creditNotes: ProvetInvoiceRaw[];
      [creditNotes, ordinaryRows] = await Promise.all([
        fetchCreditNotesForConsultation(consultationId, provetToken, deadline),
        fetchInvoiceRowsForInvoices([ordinaryInvoiceId], provetToken, deadline).then((rows) =>
          rows.filter((r) => extractId(r.invoice) === ordinaryInvoiceId),
        ),
      ]);
      const allProvetInvoices = unionById(consultationInvoices, creditNotes);
      consultationHasCreditNote = hasRealCreditNote(consultationId, allProvetInvoices);

      // §8.2 (C-19). Checked BEFORE `netConfirmed` is even looked at: a native Provet credit note that
      // reverses this consultation ENTIRELY, before its invoice exists, means there was no sale (emitting
      // the gross invoice and then its full credit note would document an operation that never happened).
      // The credit notes' rows cost one extra, filtered `/invoicerow/` call, only when one exists.
      if (consultationHasCreditNote) {
        const creditNoteIds = new Set(
          allProvetInvoices.filter((i) => i.credit_note && extractId(i.original_consultation) === consultationId).map(invoiceIdOf),
        );
        const creditNoteRows = (await fetchInvoiceRowsForInvoices([...creditNoteIds], provetToken, deadline)).filter((r) =>
          creditNoteIds.has(extractId(r.invoice) ?? ""),
        );
        const reversal = findFullReversal(consultationId, allProvetInvoices, [...ordinaryRows, ...creditNoteRows]);
        if (reversal) throw new EmissionFullyReversedError(consultationId, reversal.provetCreditNoteIds);
      }
    }

    // C-18. Checked BEFORE `netConfirmed` decides anything: a real credit
    // note with no human confirmation must be refused outright, with an
    // honest reason — not silently pass `assertPayloadMatchesProvetTotal`
    // just because the ordinaria's own numbers happen to agree with
    // themselves. Same ordering rule as everything else here: before the
    // claim is acquired and before Siigo is touched.
    if (consultationId !== null && consultationHasCreditNote && !netConfirmed) {
      throw new EmissionCreditNoteConfirmationRequiredError(consultationId);
    }

    // C-15 / layer D. `netConfirmed` alone never skips the check below — a
    // client (or a frontend bug) sending it on ANY invoice would reopen
    // exactly what C-12 closed. This does NOT attempt to compute the correct
    // net total — that sign convention is not derivable (`### Por qué C-15 NO
    // netea la cabecera`, docs/PROJECT_STATE.md) — it only gates whether the
    // human's judgment call was even honest to make.
    const skipTotalMatch = netConfirmed && consultationHasCreditNote;

    // C-11 / D. Checked here, BEFORE the claim is acquired and before Siigo is
    // touched: exactly the ordering bug C-6 describes in reverse. A payload
    // that fails this check has not reached Siigo, so the consultation must
    // not be left holding a claim in `unknown`.
    if (!skipTotalMatch) assertPayloadMatchesProvetTotal(payload, provetTotal);

    // One emission attempt = one marker, reused across the internal retry so
    // reconciliation stays stable. The Idempotency-Key, by contrast, must be
    // fresh on the retry: Siigo records a key even when the request fails and
    // rejects its reuse with 400 documents_service (verified against the API).
    const emissionKey = req.headers.get("X-Idempotency-Key") ?? generateIdempotencyKey();

    // C-6. Validated HERE, before the claim is acquired and before Siigo is
    // authenticated: the same shape check `postToSiigo` runs deep inside
    // `submitInvoice` used to be the ONLY place this failed, which is AFTER
    // `acquireInvoiceClaim` below. A malformed header (a stray hyphen, over
    // 30 chars) never reaches Siigo — no fetch is made — but the consultation
    // was already left holding a claim, and the generic catch below reads
    // "not a SiigoApiError" as "cannot prove creation" and parks it in
    // `unknown` for a request that touched nothing. Failing fast here means
    // the claims table is never involved for a request that never left this
    // server.
    const keyCheck = idempotencyKeyHeaderSchema.safeParse(emissionKey);
    if (!keyCheck.success) {
      return NextResponse.json(
        { error: { code: "invalid_idempotency_key", message: keyCheck.error.issues[0]?.message ?? "Idempotency-Key inválido." } },
        { status: 400 },
      );
    }
    const marker = buildEmissionMarker(emissionKey);
    const markedPayload = { ...payload, observations: buildObservations(documentKey, emissionKey) }; // V2.3: the claim's key (reconciler)

    // Task 4.3 — the history row's payment label, resolved before the claim:
    // without the database there would be no claim either, so a failure here
    // is a clean 503 with nothing sent. P4/A2 T6 — the same read decides the
    // payment mode (below) and blocks the emission: never make it fail-open.
    const { payments: paymentMappings, items: itemMappings, paymentMode: savedPaymentMode, directEmission, emissionSettings } = await readCatalogMapping().catch((dbErr: unknown) => {
      throw new CatalogMappingUnavailableError(dbErr);
    });

    // Plan D · D3b (§2.2) — the second switch of «Facturar», the one a person
    // flips in Ajustes: off ⇒ E.2's own 409, before the claim and before Siigo
    // (nothing held, no Idempotency-Key spent). The drawer never reads it.
    if (origin === "direct" && !directEmission) return directEmissionDisabled();

    // Plan PC · PC2 (H-1) — the comprobante and the seller are the server's
    // too: the payload was built from a mapping polled every ≤ 60 s, so a PC
    // can still carry the ones an admin just replaced in Ajustes. Before the
    // claim and before Siigo's auth: nothing held, no Idempotency-Key spent.
    // Saved row absent or unreadable ⇒ 503, like the payment mode below.
    const settingsCheck = checkPayloadDocumentSeller(payload, emissionSettings);
    if (!settingsCheck.ok) {
      console.error(`[invoices] ${settingsCheck.code}: comprobante o vendedor del payload contra catalog_mapping; se bloquea la emisión.`);
      return NextResponse.json(
        { error: { code: settingsCheck.code, message: settingsCheck.message } },
        { status: settingsCheck.code === "emission_setting_mismatch" ? 409 : 503 },
      );
    }

    // P4/A2 T6 (plan §3.3) — the server decides the payment mode: the payload
    // was built in the browser from a mapping cached up to 60 s (V-1). Before
    // the claim and before Siigo, so a stale PC burns no Idempotency-Key.
    if (!savedPaymentMode.ok) {
      console.error(`[invoices] catalog_mapping.${savedPaymentMode.invalid} no es válido; se bloquea la emisión.`);
      return NextResponse.json(
        {
          error: {
            code: "payment_mode_unavailable",
            message:
              "La forma de pago configurada en Ajustes no es válida o no se pudo leer. Avise a Administración. " +
              "No se envió la factura a Siigo y la consulta no quedó bloqueada.",
          },
        },
        { status: 503 },
      );
    }
    const paymentModeCheck = checkPayloadPaymentMode(payload, savedPaymentMode.setting);
    if (!paymentModeCheck.ok) {
      return NextResponse.json({ error: { code: paymentModeCheck.code, message: paymentModeCheck.message } }, { status: 409 });
    }
    const verifiedPaymentMode = paymentModeCheck.mode;

    // Task 10.12 (§12.2-D.2) — every line's code and taxes against the
    // mapping's snapshot, before the claim and before Siigo: the drawer's
    // `UnmappedItemError` (10.10) is UX, a direct POST skips it. Applies to
    // gift lines (`price: 0`) too.
    const itemCheck = checkPayloadItems(payload.items, itemMappings);
    if (!itemCheck.ok) {
      return NextResponse.json({ error: { code: itemCheck.code, message: itemCheck.message } }, { status: 400 });
    }
    // Task 10.25 — and each line against the Provet row it bills: the check
    // above proves the pair is in the mapping, not that it is this row's item.
    // `itemMappings` is not null here: `checkPayloadItems` refuses that.
    const lineCheck = checkPayloadLinesAgainstRows(payload.items, ordinaryRows, provetTotal, itemMappings ?? []);
    if (!lineCheck.ok) {
      return NextResponse.json({ error: { code: lineCheck.code, message: lineCheck.message } }, { status: 400 });
    }
    // Plan §4 — in credito the label is a constant; it decides nothing (the column does).
    const paymentMethod = verifiedPaymentMode === "credito"
      ? CREDIT_PAYMENT_LABEL
      : historyPaymentMethod(history?.formSnapshot?.paymentMethod, payload.payments[0].id, paymentMappings);
    if (!paymentMethod) {
      console.error(`[history] el pago ${payload.payments[0].id} de ${subject} no tiene etiqueta en catalog_mapping; la fila se escribe sin método de pago.`);
    }
    // The stored snapshot records the confirmation this request actually
    // carried, like `paidAmount`/`identificationNumber` (overwritten from
    // `payload` by `buildEmissionEntry`).
    const snapshot = history && {
      ...history,
      formSnapshot: history.formSnapshot && { ...history.formSnapshot, netConfirmed },
    };
    /**
     * Task 4.3 (§6.2-A, D3) — Siigo returned a document: claim `emitted` + its
     * history row in one transaction. `recordInvoiceEmission` never throws: a
     * database failure here is NOT a failure of the emission, so the answer is
     * always 200 with the document and `history.persisted` says whether the
     * row was stored. Never `markClaimUnknown` for a database error after a
     * Siigo OK.
     * M.2a — a fence miss (the claim is no longer this attempt's) is still a
     * 200 with the document: it exists. It is recorded as `claim.fence_miss`.
     */
    const emitted = async (claimed: EmissionAttempt, response: SiigoInvoiceResponse) => {
      const { fenceMiss, ...history } = await recordInvoiceEmission({
        attempt: claimed,
        response,
        payload,
        snapshot,
        paymentMethod,
        // P4/A2 T6 — the mode the server read and verified above, never one declared by the browser.
        paymentMode: verifiedPaymentMode,
        stampRequested: payload.stamp.send,
        actorUserId,
      });
      if (fenceMiss) recordFenceMiss(claimed, "emitted", response.id);
      // Non-blocking: the invoice exists. A VAT that differs from Provet's is an alert for review, never a refusal.
      const vat = crossCheckVat(ordinaryRows, response);
      if (vat.status === "mismatch") console.error(`[invoices] IVA distinto al de Provet en ${subject}: Provet ${vat.provetCents / 100}, Siigo ${vat.siigoCents / 100}.`);
      schedule(() =>
        writeAuditEvent({
          event: "invoice.vat_check",
          outcome: vat.status === "match" ? "ok" : "uncertain",
          actor_role: guard.payload.role,
          actor_user_id: actorUserId,
          code: vat.status === "unverified" ? vat.reason : vat.status,
          consultation_id: claimed.consultationId,
          document_id: response.id,
          detail: vat.status === "unverified" ? null : { provetVatCents: vat.provetCents, siigoVatCents: vat.siigoCents },
          vercel_id: req.headers.get("x-vercel-id"),
        }),
      );
      return NextResponse.json({ ...response, history });
    };

    // Authenticate BEFORE claiming: an auth failure is unrelated to this
    // consultation and must not leave a claim behind that blocks the retry.
    const { accessToken, partnerId } = await getSiigoAccessToken(undefined, deadline);

    // F.8 (§19.2-B) — live Siigo search, no cache, before the claim: an FV of
    // this customer, total and day made by hand in Siigo Nube (R-F5: the
    // queue's index can be minutes old). Heuristic, so not a hard block: the
    // request goes on only when it confirms EXACTLY the set found now (F.8a).
    // A search that cannot be trusted is a 503 (Q4), never «nothing found».
    const payloadTotal = payload.payments.reduce((sum, p) => sum + p.value, 0);
    const found = await findExternalMatches(
      {
        customerIdentification: payload.customer.identification,
        isNit: identificationTypeBySiigoCode(payload.customer.id_type)?.key === "NIT",
        totals: [provetTotal, payloadTotal],
        finalizedAt: ordinaryInvoice.invoice_date ?? null,
      },
      siigoGet(accessToken, partnerId, deadline),
    );
    if (found.length > MAX_EXTERNAL_MATCHES) {
      // F.8a: a set the dialog cannot echo whole could never be confirmed; never cut it.
      return NextResponse.json({ error: { code: "external_invoice_match_too_many", message: externalMatchTooManyMessage(subject, found.length) } }, { status: 409 });
    }
    if (unconfirmedExternalMatches(found.map((m) => m.name), confirmedExternalMatches) !== null) {
      return NextResponse.json(externalInvoiceMatchError(subject, found), { status: 409 });
    }
    // Recorded once this attempt holds the claim (below): a request refused after this point emitted nothing.
    const confirmedMatches = found.map((m) => m.name);

    // Task 1.5 — the first POST gets its own 120 s ceiling clamped so that a
    // reconciliation (and V3.3's post-claim dismissal re-check) still fit. Checked BEFORE the claim:
    // if not even a short POST fits, nothing is sent and nothing is claimed.
    const firstPostTimeoutMs = Math.min(SIIGO_POST_TIMEOUT_MS, deadline.remainingMs() - reconcileReserveMs() - QUEUE_DISMISSAL_TIMEOUT_MS);
    if (firstPostTimeoutMs < MIN_POST_TIMEOUT_MS) return emissionNotStartedTimeBudget();

    // Atomic claim. If another device already holds this consultation, we
    // never reach Siigo — the losing request stops here, not after stamping.
    attempt = await acquireInvoiceClaim(documentKey, emissionKey, actorUserId);
    const claimed = attempt;
    // V3.3 — re-read under the key's lock now the claim is committed: a dismissal from another PC lands first (refused
    // here; nothing was sent, so the claim is released) or sees this claim and is refused (`dismissQueueRow`).
    await assertNotDismissed(documentKey).catch((gateErr: unknown) => { postRefused = true; throw gateErr; });
    if (confirmedMatches.length > 0) {
      // F.8 — the person checked Siigo Nube and chose to emit anyway; one event per attempt that holds the claim.
      schedule(() =>
        writeAuditEvent({
          event: "invoice.external_match_confirmed",
          outcome: "ok",
          actor_role: guard.payload.role,
          actor_user_id: actorUserId,
          code: "confirmed",
          consultation_id: claimed.consultationId,
          detail: { matches: confirmedMatches, origin },
          vercel_id: req.headers.get("x-vercel-id"),
        }),
      );
    }

    const rateLimitWaits = { count: 0 };
    let response: SiigoInvoiceResponse;
    try {
      response = await submitInvoiceWithRateLimitWait(markedPayload, accessToken, partnerId, emissionKey, firstPostTimeoutMs, deadline, rateLimitWaits);
    } catch (first) {
      if (provablyCreatedNothing(first)) {
        postRefused = true;
        throw first;
      }

      // Ambiguous failure. Measured on the Siigo sandbox, POST /v1/invoices
      // returns HTTP 500 on ~1 request in 10 with an identical payload. Do not
      // guess: ask Siigo whether the document exists.
      await sleep(reconcileDelayMs());
      const existing = await reconcileWithinBudget(marker, accessToken, partnerId, deadline, documentKey, first);
      if (existing) {
        // It was created; only the response was lost. Report success.
        return await emitted(claimed, existing);
      }
      // F-03 — a 2xx already proved creation: an empty listing is lag. Never a second POST.
      if (first instanceof SiigoResponseUnreadableError) throw new EmissionCreatedUnreadableError(first);

      // Siigo answered and the document is genuinely absent, so exactly one
      // more attempt is safe. A NEW key is required (see above); the marker
      // stays the same so the second reconciliation still matches.
      //
      // Task 1.5 — only if a full POST plus its reconciliation still fits in
      // the request budget. Otherwise the platform could kill the function
      // mid-retry; stopping here leaves the claim `unknown` with an honest
      // message instead.
      if (deadline.remainingMs() < SIIGO_POST_TIMEOUT_MS + reconcileReserveMs()) {
        throw new EmissionTimeBudgetExhaustedError();
      }
      try {
        response = await submitInvoiceWithRateLimitWait(
          markedPayload, accessToken, partnerId, generateIdempotencyKey(), SIIGO_POST_TIMEOUT_MS, deadline, rateLimitWaits,
        );
      } catch (second) {
        if (provablyCreatedNothing(second)) {
          postRefused = true;
          throw second;
        }
        await sleep(reconcileDelayMs());
        const afterRetry = await reconcileWithinBudget(marker, accessToken, partnerId, deadline, documentKey, second);
        if (afterRetry) return await emitted(claimed, afterRetry);
        if (second instanceof SiigoResponseUnreadableError) throw new EmissionCreatedUnreadableError(second);
        throw second;
      }
    }

    return await emitted(claimed, response);
  } catch (err) {
    if (err instanceof ConsultationAlreadyClaimedError) {
      return NextResponse.json(
        { error: { code: "consultation_already_claimed", message: claimConflictMessage(err.claim) } },
        { status: 409 },
      );
    }

    // C-12. These three all occur BEFORE `acquireInvoiceClaim`, so
    // `attempt` is always null here — nothing to release or mark
    // `unknown`, same as the pre-existing Zod/EmissionTotalMismatch paths
    // right below.
    if (err instanceof NoInvoiceForConsultationError) {
      return NextResponse.json({ error: { code: "no_provet_invoice", message: err.message } }, { status: 409 });
    }
    if (err instanceof AmbiguousConsultationInvoiceError) {
      return NextResponse.json({ error: { code: "ambiguous_consultation_invoice", message: err.message } }, { status: 409 });
    }
    if (err instanceof InvoiceNotFinalizedError) {
      return NextResponse.json({ error: { code: "provet_invoice_not_finalized", message: err.message } }, { status: 409 });
    }
    if (err instanceof EmissionDocumentMismatchError || err instanceof CounterSaleEmissionError) return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: 409 });
    if (err instanceof ProvetTotalMissingError) {
      return NextResponse.json({ error: { code: "provet_total_missing", message: err.message } }, { status: 409 });
    }
    if (err instanceof BeforeBillingStartError) {
      return NextResponse.json({ error: { code: "before_billing_start", message: err.message } }, { status: 409 });
    }
    // F.8 — the live Siigo search could not be trusted (read failed, more FVs
    // than it reads, or one it cannot read). Before the claim: nothing sent,
    // nothing held. Out of request time it is the usual pre-claim 503.
    if (err instanceof ExternalCheckUnavailableError) {
      if (deadline.expired()) return emissionNotStartedTimeBudget();
      console.error(`[invoices] búsqueda en vivo en Siigo no verificable (${err.reason}) para ${consultationId ?? "una venta de mostrador"}:`, err.cause ?? "");
      return NextResponse.json({ error: { code: "external_check_unavailable", message: EXTERNAL_CHECK_UNAVAILABLE_MESSAGE } }, { status: 503 });
    }
    if (err instanceof EmissionFullyReversedError) {
      return NextResponse.json({ error: { code: "consultation_fully_reversed", message: err.message } }, { status: 409 });
    }
    if (err instanceof EmissionCreditNoteConfirmationRequiredError) {
      return NextResponse.json({ error: { code: "credit_note_confirmation_required", message: err.message } }, { status: 409 });
    }
    // Task 2.5 — same 503 as the gate before the claim. `!attempt` is
    // defensive: a held claim must go through the cleanup below, never be
    // reported as "nothing was created".
    if (!attempt && isPreClaimBudgetExhausted(err, deadline)) return emissionNotStartedTimeBudget();
    if (err instanceof EmissionModeUnavailableError) {
      const database = err.kind === "database";
      console.error(
        database
          ? "[invoices] no se pudo leer credentials_config antes del claim:"
          : "[invoices] credentials_config no es válido; se bloquea la emisión:",
        err.reason,
      );
      return NextResponse.json(
        {
          error: database
            ? {
                code: "database_unavailable",
                message: "No se pudo leer el modo de emisión configurado. No se envió la factura a Siigo y la consulta no quedó bloqueada; puede reintentar.",
              }
            : {
                code: "config_corrupt",
                message: "La configuración de emisión almacenada no es válida. Revísela en Ajustes → Credenciales antes de facturar. No se envió la factura a Siigo.",
              },
        },
        { status: 503 },
      );
    }
    // F.3 — only `readBillingStart` and the claim read of the cutoff branch
    // throw it, both before the claim.
    if (err instanceof BillingStartStoreError) {
      const missing = err.code === "row_missing";
      if (missing) console.error("[invoices] falta la fila de app_settings (docs/sql/SQL_F_fecha_corte.sql); se bloquea la emisión.");
      else console.error("[invoices] no se pudo verificar la fecha de corte antes del claim:", err.cause ?? err);
      return NextResponse.json(
        {
          error: missing
            ? {
                code: "settings_missing",
                message:
                  "Falta la configuración de la fecha de corte en la base de datos (docs/sql/SQL_F_fecha_corte.sql). Avise a Administración. " +
                  "No se envió la factura a Siigo y la consulta no quedó bloqueada.",
              }
            : {
                code: "database_unavailable",
                message: "No se pudo verificar la fecha de inicio de la app. No se envió la factura a Siigo y la consulta no quedó bloqueada; puede reintentar.",
              },
        },
        { status: 503 },
      );
    }
    if (err instanceof CatalogMappingUnavailableError) {
      console.error("[invoices] no se pudo leer catalog_mapping (pagos e ítems) antes del claim:", err.dbError);
      return NextResponse.json(
        {
          error: {
            code: "database_unavailable",
            message: "No se pudo leer la configuración de la base de datos. No se envió la factura a Siigo y la consulta no quedó bloqueada; puede reintentar.",
          },
        },
        { status: 503 },
      );
    }
    if (err instanceof ProvetAuthError) {
      return NextResponse.json({ error: { code: err.code, message: "Error de autenticación con Provet." } }, { status: 502 });
    }
    if (err instanceof ProvetApiError) {
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: 502 });
    }

    if (attempt) {
      const reason = errorText(err);
      try {
        // M.2a — fenced: a claim an admin released mid-flight (and maybe
        // another request took) is never deleted or marked from here.
        const updated = postRefused ? await releaseInvoiceClaim(attempt) : await markClaimUnknown(attempt, reason);
        if (!updated) recordFenceMiss(attempt, postRefused ? "released" : "unknown", null);
      } catch (claimErr) {
        console.error("[claims] no se pudo actualizar el claim de la consulta", attempt.consultationId, claimErr);
      }
    }
    // V3.3 — after the release above: thrown before the claim, or after it with the claim released (never sent).
    if (err instanceof DismissalGateError) return NextResponse.json({ error: { code: err.code, message: err.message } }, { status: err.status });

    if (err instanceof AmbiguousReconciliationError) {
      return NextResponse.json(
        {
          error: {
            code: "ambiguous_reconciliation",
            message:
              "Se encontró más de una factura con la misma marca de emisión para esta consulta. " +
              "Revise en Siigo Nube cuál es la correcta y anule la sobrante con una nota crédito antes de continuar.",
          },
        },
        { status: 409 },
      );
    }
    if (err instanceof EmissionTimeBudgetExhaustedError) {
      return NextResponse.json({ error: { code: "emission_time_budget_exhausted", message: err.message } }, { status: 504 });
    }
    if (err instanceof EmissionUnverifiedError) {
      return NextResponse.json({ error: { code: "emission_unverified", message: err.message } }, { status: 502 });
    }
    if (err instanceof EmissionCreatedUnreadableError) {
      console.error("[claims] factura creada (2xx) con respuesta ilegible y aún no listada:", consultationId ?? "venta de mostrador", err.postError);
      return NextResponse.json({ error: { code: "emission_created_unreadable", message: err.message } }, { status: 502 });
    }
    // C-7. Not the same as "no lo encontré, no existe": the search gave up
    // after MAX_RECONCILE_PAGES without reaching the end of the listing, so
    // absence is unconfirmed. Surfaced with its own code/message rather than
    // folded into the generic 500 so staff know NOT to just retry.
    if (err instanceof ReconciliationTruncatedError) return NextResponse.json({ error: { code: "reconciliation_truncated", message: err.message } }, { status: 409 });
    if (err instanceof SiigoAuthError) return NextResponse.json({ error: { code: err.code, message: "Error de autenticación con Siigo." } }, { status: 502 });
    if (err instanceof SiigoApiError) {
      const status = err.status ?? 502;
      return NextResponse.json({ error: { code: err.code, message: err.message } }, { status });
    }
    if (err instanceof EmissionTotalMismatchError) {
      return NextResponse.json({ error: { code: "total_mismatch", message: err.message } }, { status: 400 });
    }
    if (err instanceof z.ZodError) {
      const detail = err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
      console.error("Invoice request failed Zod validation:", detail);
      return NextResponse.json({ error: { code: "invalid_payload", message: `Payload inválido para Siigo: ${detail}` } }, { status: 400 });
    }
    // F-02 — its own text stays in the log and, with a claim held, in its `last_error`.
    return opaqueError(
      "invoices",
      err,
      500,
      "default",
      "Error inesperado al emitir la factura. Antes de reintentar revise la cola: si la consulta quedó bloqueada, un administrador debe verificarla en Siigo Nube.",
    );
  }
}

/** Task 3.3 (§7.2-A8) — the outcome is recorded after the response, from copies; the handler runs unchanged. */
export const POST = withAudit(describeInvoiceEmit, emitInvoice);
