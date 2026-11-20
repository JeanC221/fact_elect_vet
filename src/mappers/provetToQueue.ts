import { guessIdentificationType } from "@/mappers/identificationGuess";
import type { ProvetConsultationRaw, ProvetClientRaw, ProvetPatientRaw, ProvetInvoiceRaw, ProvetPhoneNumberRaw, ProvetInvoiceRowRaw } from "@/schemas/provetApi";
import type { ConsultationQueueRow, ProvetStatus, QueueCustomer, QuickEditItem } from "@/mappers/consultationQueue";
import { detectFullReversal, detectTotalMismatch, isQueueCustomerCompany } from "@/mappers/consultationQueue";
import { identificationTypes } from "@/schemas/provet";
import { findFullReversal } from "@/mappers/creditNoteReversal";
import { isFinalizedProvetInvoice } from "@/mappers/provetInvoiceStatus";
import { parseFinalizedAt } from "@/mappers/billingCutoff";
import { consultationRowRef, invoicesByConsultation } from "@/mappers/queueRowKey";

export function extractId(rel: string | null | undefined): string | null {
  if (!rel) return null;
  const trimmed = rel.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const seg = trimmed.replace(/\/+$/, "").split("/").pop();
    return seg && seg.length > 0 ? seg : trimmed;
  }
  return trimmed;
}

/**
 * The mapping key of an invoice row: the Provet item id, not the row id — row
 * ids are regenerated per invoice and would never match a saved mapping twice.
 * A row with no item link gets a synthetic `ROW-` key; `index` (its position
 * among the consultation's rows) stands in only when the row has no URL.
 * Task 10.25 — shared with the emission route, which must derive the same key.
 */
export function invoiceRowItemCode(r: Pick<ProvetInvoiceRowRaw, "item" | "url">, index: number): string {
  return extractId(r.item) || `ROW-${extractId(r.url) ?? index}`;
}

export const clientName = (c: ProvetClientRaw | undefined): string => {
  if (!c) return "Cliente desconocido";
  const org = c.organization_name.trim();
  if (org) return org;
  return `${c.firstname} ${c.lastname}`.trim() || "Cliente sin nombre";
};

export const clientDoc = (c: ProvetClientRaw | undefined): string => {
  if (!c) return "—";
  return c.vat_number?.trim() || c.id_number?.trim() || "—";
};

export function pickPhoneNumber(candidates: ProvetPhoneNumberRaw[] | undefined): string {
  if (!candidates || candidates.length === 0) return "";
  const best = [...candidates].sort((a, b) => {
    if (a.is_secondary_owners_phone_number !== b.is_secondary_owners_phone_number) {
      return a.is_secondary_owners_phone_number ? 1 : -1;
    }
    return b.type_code - a.type_code; // mobile (1) before landline (0)
  })[0];
  return best.phone_number.trim();
}

type IdType = (typeof identificationTypes)[number];

/** Task 9.6 — Provet's client fields, kept apart instead of collapsed into `clientName`. */
export function queueCustomer(c: ProvetClientRaw | undefined): QueueCustomer | undefined {
  if (!c) return undefined;
  return {
    firstName: c.firstname,
    lastName: c.lastname,
    organizationName: c.organization_name,
    customerType: c.customer_type || null,
    street: c.street_address ?? "",
    city: c.city ?? "",
  };
}

/**
 * Suggested document type only: the drawer pre-selects it and the person
 * decides (§11.2-D). Person/Company is NOT derived from it — that comes from
 * `customer_type` / `organization_name` (`isQueueCustomerCompany`).
 */
export function inferIdentification(c: ProvetClientRaw | undefined, customer: QueueCustomer | undefined): { type: IdType; number: string } {
  if (!c || !customer) return { type: "CC", number: "" };
  if (isQueueCustomerCompany(customer)) {
    const nit = c.vat_number?.trim() || c.id_number?.trim() || "";
    return { type: "NIT", number: nit };
  }
  const personal = c.id_number?.trim() || c.vat_number?.trim() || "";
  return { type: guessIdentificationType(personal, "CC"), number: personal }; // O12: Provet has no type; correct the CC guess by the number's shape
}

export function buildQueueFromProvet(
  consultations: ProvetConsultationRaw[],
  clients: ProvetClientRaw[],
  patients: ProvetPatientRaw[],
  invoices: ProvetInvoiceRaw[],
  phoneNumbers: ProvetPhoneNumberRaw[] = [],
  invoiceRows: ProvetInvoiceRowRaw[] = [],
): ConsultationQueueRow[] {
  // `consultationitem` is the CLINICAL record and is no longer the source of
  // billing amounts — see provetInvoiceRowRawSchema for the measured evidence
  // (19 of 33 consultations mis-billed, in both directions). The queue does not
  // download it; the dose detail it carries (usage_size, usage_type), wanted
  // for the invoice description in a follow-up change, will be requested by id
  // when that change exists.
  const clientById = new Map<string, ProvetClientRaw>();
  for (const c of clients) {
    clientById.set(c.id, c);
    const urlId = extractId(c.url);
    if (urlId) clientById.set(urlId, c);
  }
  const patientById = new Map<string, ProvetPatientRaw>();
  for (const p of patients) {
    patientById.set(p.id, p);
    const urlId = extractId(p.url);
    if (urlId) patientById.set(urlId, p);
  }
  const invoicesOf = invoicesByConsultation(invoices); // header: last one wins, as before; key: V2.2
  const phonesByClient = new Map<string, ProvetPhoneNumberRaw[]>();
  for (const ph of phoneNumbers) {
    const cid = extractId(ph.client);
    if (!cid) continue;
    const list = phonesByClient.get(cid) ?? [];
    list.push(ph);
    phonesByClient.set(cid, list);
  }
  // Line items are built from the INVOICE rows, joined to the consultation
  // through the invoice. `sum_total` is read verbatim: it is the amount Provet
  // itself charges, already accounting for dosage units, package sizes and
  // dispensing rules that cannot be reconstructed from quantity * price.
  //
  // C-1: a Provet credit note is a separate `invoice` record that always
  // carries `consultation: null`, so joining on `consultation` alone dropped
  // every credit note on the floor and queued the consultation at its gross
  // amount. The reversed consultation is named by `original_consultation`.
  //
  // Measured 2026-09-11 over the 52 invoices of the tenant: 8 credit notes;
  // `original_consultation` appears on credit notes only and never on an
  // ordinary invoice, so this fallback cannot steal a row from a consultation
  // that owns it; and in the 6 notes that reach a consultation it agrees with
  // walking `credit_note_original_invoice -> invoice -> consultation`, while
  // the other 2 are null by both routes because they credit documents with no
  // consultation. Hence one hop and no fallback chain.
  //
  // Deliberately NOT applied to `invoicesOf` above: that map feeds
  // the queue row's `total`, and a credit note's header is not the
  // consultation's invoice. Letting it in would overwrite 1699.04 with 125.00.
  const consultationByInvoiceId = new Map<string, string>();
  for (const inv of invoices) {
    const cid = extractId(inv.consultation) ?? extractId(inv.original_consultation);
    const invId = extractId(inv.url) ?? inv.id;
    if (cid && invId) consultationByInvoiceId.set(invId, cid);
  }
  // C-18 — the header (`invoicesOf` above) already excludes credit
  // notes; `items` below must too, or the two disagree by construction (a
  // credit note IS its own document, not a correction inside the ordinary
  // one). Tracked separately from `consultationByInvoiceId` because that map
  // still has to resolve a credit note row to ITS consultation before we can
  // decide to skip it — dropping the map entry instead would just make the
  // row silently vanish into the `if (!cid) continue` below with no way to
  // tell "no consultation" apart from "a credit note's rows, on purpose".
  const invoiceIsCreditNoteById = new Map<string, boolean>();
  for (const inv of invoices) {
    const invId = extractId(inv.url) ?? inv.id;
    if (invId) invoiceIsCreditNoteById.set(invId, inv.credit_note);
  }
  // C-18 — a consultation with a real credit note stays flagged even after
  // the fix above makes its items/total agree perfectly (they are the
  // ordinary invoice alone): agreeing is not the same as safe to bill.
  // Provet already refunded part of this consultation, and emitting the
  // ordinary invoice at its gross amount would silently ignore that. Same
  // join as `hasRealCreditNote` (consultationInvoiceTotal.ts): only
  // `original_consultation`, never `consultation` — a credit note's own
  // `consultation` is always null per measured evidence, so there is no
  // fallback to fall back to.
  const creditNoteConsultationIds = new Set<string>();
  for (const inv of invoices) {
    if (!inv.credit_note) continue;
    const cid = extractId(inv.original_consultation);
    if (cid) creditNoteConsultationIds.add(cid);
  }
  const itemsByConsultation = new Map<string, QuickEditItem[]>();
  for (const r of invoiceRows) {
    const invId = extractId(r.invoice);
    if (!invId) continue;
    const cid = consultationByInvoiceId.get(invId);
    if (!cid) continue; // row belongs to an invoice with no linked consultation
    // C-18 — the structural bug this finding fixes: mixing a credit note's
    // rows into the SAME `items` array as the ordinary invoice's rows made
    // `items` disagree with `total` (which was always ordinaria-only), and
    // that disagreement was what used to (falsely) block these consultations
    // via `totalMismatch`. `hasCreditNote` above is the correct, honestly
    // named block now — this row simply never enters the payload.
    if (invoiceIsCreditNoteById.get(invId)) continue;
    const lineTotal = r.sum_total;
    // C-2. The old guard was `!Number.isFinite(lineTotal) || lineTotal <= 0`,
    // which collapsed three unrelated cases into one silent `continue`:
    //
    //  NEGATIVE — real money. These are the credit-note lines that C-1 now
    //    routes here, and dropping them makes the rest reconcile with the
    //    header again, so the C-11 guard sees nothing and the consultation is
    //    billed gross. Measured 2026-09-11 on the tenant: consulta #1 emits
    //    2870.00 instead of 2682.50, #9 115.00 instead of 100.00, #10 24.11
    //    instead of 0.00, #20 3344.38 instead of 2513.24. 1057.75 overbilled
    //    across four consultations, all of it DIAN-stamped. Kept from now on.
    //
    //  ZERO — used to be dropped here unconditionally. Ten consultations
    //    (#18, #23, #24, #28, #30, #32, #33, #34, #35, #36) carry a 0.00 line,
    //    always the same item (PureVax DH2PP Vaccine). Kept from now on
    //    (H-18): `provetToSiigo.ts` can now represent it as a Siigo gift line
    //    (`price: 0` + `tax_base`/`taxpayer`, §3.8), deriving `tax_base` from
    //    the mapped product's Siigo list price. Whether that succeeds depends
    //    on the mapped product actually having one — this layer must not
    //    decide that (must not throw, C-11 layer 1), so the zero line is kept
    //    unconditionally and the payload-boundary guard in `provetToSiigo.ts`
    //    throws by name if the product has no usable price.
    //
    //  NON-FINITE — corrupt data, and dropping it silently is the failure this
    //    project forbids. The value is kept so the consultation stops
    //    reconciling and `buildInvoicePayloadFromQuickEdit` throws by name. The
    //    throw is NOT here: `buildQueueFromProvet` must not throw, or a single
    //    bad row blanks the queue for every consultation (C-11, layer 1).
    //    Only `Infinity` reaches this point; `NaN` is already rejected by
    //    `provetInvoiceRowRawSchema`, which fails the whole page fetch.
    const list = itemsByConsultation.get(cid) ?? [];
    // F-05 — the quantity is display-only here: `toSiigoLine` bills every line as one unit at
    // `sum_total` and `payloadLineBinding` binds quantity 1. A row Provet sent without one
    // is shown as that one unit; the amount is still `sum_total`, verbatim.
    list.push({ code: invoiceRowItemCode(r, list.length), name: r.name, quantity: r.quantity ?? 1, lineTotal });
    itemsByConsultation.set(cid, list);
  }

  return consultations.map((con): ConsultationQueueRow => {
    const clientKey = extractId(con.client);
    const client = clientKey ? clientById.get(clientKey) ?? undefined : undefined;
    const patientKey = extractId(con.patients[0]);
    const patient = patientKey ? patientById.get(patientKey) : undefined;
    const invoice = invoicesOf.get(con.id)?.at(-1);
    // Corte C — billable only once Provet's invoice is Finalized (status 3): a Draft/Open invoice is a sale
    // still in progress (a running hospitalisation account), whatever `finished` says about the consultation.
    const provetStatus: ProvetStatus = invoice && isFinalizedProvetInvoice(invoice) ? "closed" : "pending";
    const customer = queueCustomer(client);
    const { type: identificationType, number: identificationNumber } = inferIdentification(client, customer);
    const items = itemsByConsultation.get(con.id) ?? [];
    // F-05 — never `total` (WITHOUT VAT). Missing ⇒ 0 here, so the row reads as not
    // matching its lines (C-11) and the emission refuses it by name (`provet_total_missing`).
    const total = invoice?.total_with_vat ?? 0;
    const hasCreditNote = creditNoteConsultationIds.has(con.id);
    return {
      ...consultationRowRef(con.id, invoicesOf.get(con.id)), // V2.2 — `id` = invoice number (D-1), ids apart (D-2)
      clientId: con.client ?? "",
      clientName: clientName(client),
      clientDoc: clientDoc(client),
      identificationType,
      identificationNumber,
      ...(customer ? { customer } : {}),
      email: client?.email?.trim() || "",
      phone: clientKey ? pickPhoneNumber(phonesByClient.get(clientKey)) : "",
      items,
      patientName: patient?.name ?? "Paciente desconocido",
      total,
      paymentMethod: "Pendiente",
      provetStatus,
      createdAt: new Date(con.created),
      // F.2 — only a Finalized invoice has a finalization instant; a Draft's `invoice_date` is an editable business date.
      finalizedAt: provetStatus === "closed" && invoice ? parseFinalizedAt(invoice.invoice_date) : null,
      totalMismatch: detectTotalMismatch(total, items),
      // C-16 sees a reversal INSIDE the ordinary invoice (Σ items == 0);
      // `findFullReversal` sees a NATIVE Provet credit note reversing all of
      // it, which C-18(a) keeps out of `items` (§8.2 — nothing is emitted).
      fullyReversed: detectFullReversal(total, items) || (hasCreditNote && findFullReversal(con.id, invoices, invoiceRows) !== null),
      hasCreditNote,
    };
  });
}
