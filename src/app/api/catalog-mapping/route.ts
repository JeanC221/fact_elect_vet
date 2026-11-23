import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { catalogMappingSchema, type CatalogMapping } from "@/mappers/catalogMapping";
import { requireMapping, requireSession } from "@/services/routeGuard";
import { mappingChangesOutsideItems, mapperScopeMessage } from "@/mappers/catalogMappingScope";
import { withAudit } from "@/services/withAudit";
import { describeCatalogMappingChange } from "@/mappers/auditEvent";
import { opaqueError } from "@/services/routeErrors";
import { readCatalog } from "@/services/siigoCatalogStore";

export const dynamic = "force-dynamic";

const EMPTY_MAPPING: CatalogMapping = {
  items: [],
  payments: [],
  version: 0,
  updatedAt: "1970-01-01T00:00:00.000Z",
  documentTypeId: null,
  creditNoteDocumentTypeId: null,
  sellerId: null,
  defaultCity: null,
  defaultFiscalResponsibility: null,
  invoicePaymentMode: "contado",
  creditPaymentTypeId: null,
  // Plan D · D3b: no row ⇒ «Facturar directo» off.
  directEmissionEnabled: false,
};

/** One list for the GET, the UPDATE's RETURNING and the conflict read (P4/A2 added the two payment-mode columns, Plan D · D3b the switch). */
const COLUMNS =
  "items, payments, version, document_type_id, credit_note_document_type_id, seller_id, default_city, default_fiscal_responsibility, invoice_payment_mode, credit_payment_type_id, direct_emission_enabled, updated_at";

interface CatalogMappingRow {
  items: unknown;
  payments: unknown;
  version: number;
  document_type_id: number | null;
  credit_note_document_type_id: number | null;
  seller_id: number | null;
  default_city: string | null;
  default_fiscal_responsibility: string | null;
  invoice_payment_mode: string | null;
  credit_payment_type_id: number | null;
  direct_emission_enabled: boolean | null;
  updated_at: Date;
}

/** The PUT's RETURNING also carries the pre-image of the two payment-mode columns and the D3b switch (self-joined `old`). */
interface SavedCatalogMappingRow extends CatalogMappingRow {
  previous_invoice_payment_mode?: string | null;
  previous_credit_payment_type_id?: number | null;
  previous_direct_emission_enabled?: boolean | null;
}

const refusal = (status: number, code: string, message: string) =>
  NextResponse.json({ error: { code, message } }, { status });

/**
 * P4/A2 T7 (plan §2.3) — `credito` is saved only with an emittable credit form:
 * in the synced Siigo catalog (`siigo_catalog`, from `/v1/payment-types?document_type=FV`),
 * active and with `due_date: true` ([DOC] `API_SIIGO_REFERENCIA_COMPLETA.md:1003`:
 * the flag that makes `payments[].due_date` mandatory). A catalog never synced
 * (empty) has no such form. Unreadable catalog ⇒ 503: nothing is saved.
 */
async function refuseCreditSetting(id: number | null | undefined): Promise<NextResponse | null> {
  if (id === null || id === undefined) {
    return refusal(400, "credit_payment_type_required", "Elija la forma de pago de crédito en Siigo antes de guardar «Crédito». No se guardó nada.");
  }
  let paymentTypes;
  try {
    paymentTypes = (await readCatalog(getPool())).paymentTypes;
  } catch (err) {
    console.error("[catalog-mapping] no se pudo leer siigo_catalog; el modo crédito no se guarda.", err);
    return refusal(503, "payment_catalog_unavailable", "No se pudo leer el catálogo de Siigo guardado en el servidor. No se guardó nada; reintente en unos minutos.");
  }
  const form = paymentTypes.find((t) => t.id === id);
  if (!form || form.active === false || form.due_date !== true) {
    return refusal(400, "credit_payment_type_invalid", "La forma de pago elegida no está activa con fecha de vencimiento en el catálogo de Siigo. Sincronice el catálogo y elija otra. No se guardó nada.");
  }
  return null;
}

/**
 * The `mapper` role may change `items` only. Reads the saved row and refuses (403) any other field the body would
 * change. No saved row or an unreadable one ⇒ nothing is compared against «nothing»: 503 / 500, nothing written.
 */
async function refuseMapperScope(next: CatalogMapping): Promise<NextResponse | null> {
  let current;
  try {
    current = await getPool().query<CatalogMappingRow>(`SELECT ${COLUMNS} FROM catalog_mapping WHERE id = 1`);
  } catch (err) {
    return opaqueError("catalog-mapping", err, 500, "default", "No se pudo guardar el mapeo: la base de datos no respondió. Recargue la página y reintente.");
  }
  if (current.rowCount === 0) {
    return NextResponse.json({ error: { code: "storage_unavailable", message: "No se encontró el registro de mapeo. Avise a soporte técnico." } }, { status: 503 });
  }
  const changed = mappingChangesOutsideItems(next, rowToMapping(current.rows[0]));
  if (changed.length === 0) return null;
  return NextResponse.json({ error: { code: "mapping_scope_forbidden", message: mapperScopeMessage(changed) } }, { status: 403 });
}

function rowToMapping(row: CatalogMappingRow): CatalogMapping {
  return {
    items: row.items as CatalogMapping["items"],
    payments: row.payments as CatalogMapping["payments"],
    version: row.version,
    updatedAt: row.updated_at.toISOString(),
    documentTypeId: row.document_type_id,
    creditNoteDocumentTypeId: row.credit_note_document_type_id,
    sellerId: row.seller_id,
    defaultCity: row.default_city as CatalogMapping["defaultCity"],
    defaultFiscalResponsibility: row.default_fiscal_responsibility as CatalogMapping["defaultFiscalResponsibility"],
    // P4/A2: passed through as read. A value outside the enum (or a NULL) fails
    // the schema parse of GET ⇒ 503 — never an assumed 'contado' (plan §3.3).
    invoicePaymentMode: row.invoice_payment_mode as CatalogMapping["invoicePaymentMode"],
    creditPaymentTypeId: row.credit_payment_type_id,
    // Plan D · D3b: as read. A NULL or non-boolean fails the schema parse of GET ⇒ 503, never an assumed «on».
    directEmissionEnabled: row.direct_emission_enabled as CatalogMapping["directEmissionEnabled"],
  };
}

/**
 * DECISION (fail-loudly review): this fallback is deliberately KEPT, unlike the
 * one in GET /api/emission-mode which was aligned to fail-loudly in the same
 * pass. It is not actually silent, and the difference is worth stating so a
 * later reader does not "fix" it into a hard failure:
 *
 * 1. It already fails loudly at the protocol level — a read failure or a
 *    corrupt row returns 503, not 200. The EMPTY_MAPPING body is a shape
 *    filler so clients can parse the response; the status is the signal.
 * 2. The client acts on that status. `settings/mapping/page.tsx` shows the
 *    user "No se pudo confirmar el mapeo más reciente en el servidor
 *    (almacenamiento no disponible)" and degrades to the last local copy, and
 *    `useEmissionOptions.fetchServerMapping` discards the body on `!res.ok`
 *    rather than adopting an empty mapping.
 * 3. Degrading cannot silently produce a wrong invoice. An empty or stale
 *    mapping has no `documentTypeId`/`sellerId`, so `provetToSiigoInvoice`
 *    throws MissingEmissionSettingError, and an unmapped payment method throws
 *    UnmappedPaymentMethodError. Emission is blocked, never guessed.
 * 4. Writes are still safe while degraded: PUT carries the mapping `version`
 *    and a stale local copy loses the optimistic-concurrency check with a 409.
 *
 * The emission-mode case was different on every one of these points: it
 * returned 200, its default ("sandbox") silently disabled DIAN stamping, and
 * the client trusted it.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  try {
    const pool = getPool();
    const result = await pool.query<CatalogMappingRow>(
      `SELECT ${COLUMNS} FROM catalog_mapping WHERE id = 1`,
    );
    if (result.rowCount === 0) return NextResponse.json(EMPTY_MAPPING);
    const parsed = catalogMappingSchema.safeParse(rowToMapping(result.rows[0]));
    if (!parsed.success) return NextResponse.json(EMPTY_MAPPING, { status: 503 });
    return NextResponse.json(parsed.data);
  } catch {
    return NextResponse.json(EMPTY_MAPPING, { status: 503 });
  }
}

async function putCatalogMapping(req: NextRequest): Promise<NextResponse> {
  // A-1: administration, or the `mapper` role narrowed to `items` below. This is what actually changes
  // documentTypeId/sellerId/catalog mapping; GET above stays read-only for every role (no fiscal consequence).
  // Reception never writes. Policy mirrors proxy.ts's ADMIN_ONLY_RULES entry and `mapperMayReach`.
  const guard = await requireMapping(req);
  if (!guard.ok) return guard.response;
  let parsed;
  try {
    const body = await req.json();
    parsed = catalogMappingSchema.safeParse(body);
  } catch {
    return NextResponse.json({ error: { code: "invalid_payload", message: "JSON inválido en el cuerpo de la petición." } }, { status: 400 });
  }
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
    return NextResponse.json({ error: { code: "invalid_payload", message: `Mapeo inválido: ${detail}` } }, { status: 400 });
  }
  const next = parsed.data;
  // Rol «mapper»: solo `items`. Lo guardado se lee aquí, antes de cualquier escritura; el `version = $6` del
  // UPDATE sigue cerrando la carrera con otra persona que guarde entre esta lectura y la escritura.
  if (guard.payload.role === "mapper") {
    const refused = await refuseMapperScope(next);
    if (refused) return refused;
  }
  // P4/A2 T7 (plan §2.3): `credito` only with a validated credit form.
  if (next.invoicePaymentMode === "credito") {
    const refused = await refuseCreditSetting(next.creditPaymentTypeId);
    if (refused) return refused;
  }

  const pool = getPool();

  let updateResult;
  try {
    // P4/A2 T7: `$9` absent (a mapping saved before A2, or one `reconcileMapping`
    // rebuilt without the fields) keeps the saved mode — never a silent reset to
    // 'contado'. The id is written only with 'credito' (validated above): back to
    // 'contado' always saves and keeps the id, so signal 1 (T4) still recognises
    // the credit invoices already emitted. `old` is the pre-image for the audit.
    updateResult = await pool.query<SavedCatalogMappingRow>(
      `UPDATE catalog_mapping AS c
       SET items = $1, payments = $2, document_type_id = $3, credit_note_document_type_id = $4, seller_id = $5,
           default_city = $7, default_fiscal_responsibility = $8,
           invoice_payment_mode = COALESCE($9::text, c.invoice_payment_mode),
           credit_payment_type_id = CASE WHEN $9::text = 'credito' THEN $10::integer ELSE c.credit_payment_type_id END,
           direct_emission_enabled = COALESCE($11::boolean, c.direct_emission_enabled),
           version = c.version + 1, updated_at = now()
       FROM catalog_mapping AS old
       WHERE c.id = 1 AND old.id = 1 AND c.version = $6
       RETURNING ${COLUMNS.split(", ").map((col) => `c.${col}`).join(", ")},
                 old.invoice_payment_mode AS previous_invoice_payment_mode,
                 old.credit_payment_type_id AS previous_credit_payment_type_id,
                 old.direct_emission_enabled AS previous_direct_emission_enabled`,
      [
        JSON.stringify(next.items),
        JSON.stringify(next.payments),
        next.documentTypeId,
        next.creditNoteDocumentTypeId,
        next.sellerId,
        next.version,
        next.defaultCity ?? null,
        next.defaultFiscalResponsibility ?? null,
        next.invoicePaymentMode ?? null,
        next.invoicePaymentMode === "credito" ? next.creditPaymentTypeId : null,
        // Plan D · D3b: absent (a mapping saved before D3b) keeps the saved switch.
        next.directEmissionEnabled ?? null,
      ],
    );
  } catch (err) {
    return opaqueError("catalog-mapping", err, 500, "default", "No se pudo guardar el mapeo: la base de datos no respondió. Recargue la página y reintente.");
  }

  if (updateResult.rowCount && updateResult.rowCount > 0) {
    const row = updateResult.rows[0];
    // The `previous*` fields feed the audit event (A2 plan §2.3, D plan §2.2); the mapping
    // schema strips them wherever the client parses or stores the 200.
    return NextResponse.json({
      ...rowToMapping(row),
      previousInvoicePaymentMode: row.previous_invoice_payment_mode,
      previousCreditPaymentTypeId: row.previous_credit_payment_type_id,
      previousDirectEmissionEnabled: row.previous_direct_emission_enabled,
    });
  }

  try {
    const current = await pool.query<CatalogMappingRow>(
      `SELECT ${COLUMNS} FROM catalog_mapping WHERE id = 1`,
    );
    if (current.rowCount === 0) {
      return NextResponse.json(
        { error: { code: "storage_unavailable", message: "No se encontró el registro de mapeo. Avise a soporte técnico." } },
        { status: 503 },
      );
    }
    return NextResponse.json(
      {
        error: { code: "version_conflict", message: "Otro dispositivo ya guardó cambios. Recargue la página para ver la versión más reciente." },
        current: rowToMapping(current.rows[0]),
      },
      { status: 409 },
    );
  } catch {
    return NextResponse.json(
      { error: { code: "storage_unavailable", message: "No se pudo verificar el estado actual del mapeo." } },
      { status: 503 },
    );
  }
}

// Task 3.7 (D7): `config.catalog_mapping` — versions only, never the mapping content.
export const PUT = withAudit(describeCatalogMappingChange, putCatalogMapping);
