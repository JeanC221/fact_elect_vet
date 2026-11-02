/**
 * H-17 — the payment methods the clinic accepts.
 *
 * ## What this list is, and what it is NOT
 *
 * It is this app's own vocabulary for a value a receptionist PICKS in the
 * Quick-Edit drawer. It is not read from Provet and does not have to match
 * anything there. The chain is closed:
 *
 *   PROVET_PAYMENT_METHODS
 *     → the mapping screen (an admin maps each one to a Siigo payment type)
 *     → buildPaymentOptions(mapping)          (only the mapped ones)
 *     → the Quick-Edit drawer dropdown
 *     → resolvePaymentTypeId                  → the Siigo invoice
 *
 * So `GET /paymentmethod/` is NOT needed. Measured 2026-09-22: it returns 403
 * (it wants `Settings: Settings page`, a different key from the three Provet
 * granted on 2026-09-18) — and that blocks nothing, because nothing here reads
 * it. Do not ask Provet for that permission on this account.
 *
 * ## Why it lives in its own module
 *
 * Until 2026-09-22 it was an array literal inside
 * `src/app/settings/mapping/page.tsx`. A business decision buried in a UI
 * component gets reviewed by nobody, which is how `Nequi/Daviplata` survived: a
 * payment method the clinic does not accept under that name, offered to staff
 * as if it did. Here it is importable, testable, and its test forces whoever
 * changes it to update `docs/proyecto/PROJECT_REQUIREMENTS.md` too.
 *
 * ## Provenance
 *
 * Confirmed by the clinic owner on **2026-09-22**: cash, or transfer — Nequi and
 * Bancolombia both being transfers, indistinguishable for her and for the
 * invoice. Credit and debit card are kept "just in case" (her words), so both
 * appear even though she did not name them as being in regular use.
 *
 * This is the reason `Nequi/Daviplata` is gone. Splitting the transfer channels
 * would force the receptionist to tell apart two things that are the same
 * document to the clinic and to DIAN, and Daviplata was never accepted at all.
 *
 * ## Update 2026-10-21
 *
 * Jean (owner's side) approved separating the channels by where the money lands,
 * because Siigo keeps one cash/bank account per channel and the clinic wants that
 * control: Efectivo, Transferencia Bancolombia, Transferencia Davivienda and
 * Datáfono (credit and debit together: both map to the same Siigo payment type,
 * so splitting them bought no accounting detail). The old `Transferencia`,
 * `Tarjeta Crédito` and `Tarjeta Débito` entries are gone; their saved mappings
 * are dropped on the next reconcile and the admin maps the new ones.
 *
 * ## Changing this list
 *
 * The payment means travels into the electronic document filed with DIAN, so a
 * change here is a fiscal change, not a label. It needs the owner's word — not
 * an inference from Provet data, and not a developer's guess. Update
 * `docs/proyecto/PROJECT_REQUIREMENTS.md` and `src/mappers/paymentMethods.test.ts` in the
 * same commit.
 *
 * Removing an entry drops its saved mapping on the next reconcile, by design:
 * `reconcileMapping` rebuilds `payments` from this list. Past invoices are
 * unaffected — they carry the method that was chosen when they were issued.
 */
export const PROVET_PAYMENT_METHODS: readonly string[] = [
  "Efectivo",
  "Transferencia Bancolombia",
  "Transferencia Davivienda",
  "Datáfono",
] as const;
