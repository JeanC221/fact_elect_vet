/**
 * smoke-h11.ts — smoke test de EMISIÓN real para H-11.
 *
 * A DIFERENCIA de `medir-h1.ts`/`medir-c18.ts`, este script NO es read-only:
 * hace un POST real a `/v1/invoices` en el sandbox de Siigo (con
 * `stamp.send: true`) y escribe/borra una fila sintética en la tabla
 * `invoice_claims` de Postgres. Se justifica solo por lo que la sesión 14
 * confirmó con evidencia directa (navegación en vivo del sandbox, capturas):
 * la habilitación de Facturación Electrónica de esta cuenta está ROTA a
 * nivel de NIT ("El NIT registrado en tu proceso de habilitación no
 * coincide con el de la DIAN"), y revisando el tenant completo (todos los
 * documentos, todos los tipos) NINGUNO tiene un envío exitoso a la DIAN. Es
 * decir: es estructuralmente imposible que este POST produzca un documento
 * con validez legal real — cero riesgo de duplicado fiscal. Ver
 * `docs/PROJECT_STATE.md` → `## Last Update` (sesión 14) para el detalle completo.
 *
 * Qué prueba (y qué NO prueba):
 *   Prueba que la app maneja bien un RECHAZO real de Siigo: el claim se
 *   libera (4xx probatorio) o queda `unknown` (fallo ambiguo) exactamente
 *   como hace `POST /api/invoices` (`route.ts` → `provablyCreatedNothing`,
 *   `releaseInvoiceClaim`, `markClaimUnknown`), y que la consulta vuelve a
 *   estar facturable de inmediato tras liberarse (la cola no queda
 *   bloqueada).
 *   NO prueba el camino feliz (`stamp.send: true` → `cufe` real): ningún
 *   documento de ningún tester ha logrado eso en este sandbox. Si este
 *   script alguna vez reporta que SÍ se emitió con timbre real, es la señal
 *   de que la habilitación de la cuenta cambió — deja de ser seguro asumir
 *   lo de arriba y hay que revisar Siigo Nube a mano antes de repetirlo.
 *
 * Por qué es un script aparte y no un test de Vitest: un test de Vitest
 * mockea Siigo y Postgres — eso ya existe (`route.test.ts`,
 * `invoiceClaims.test.ts` si lo hubiera) y prueba la LÓGICA. Esto prueba que
 * el sandbox REAL responde con la forma que esa lógica espera. Como
 * `medir-h1.ts`, es standalone (sin alias `@/`, esquemas/consultas
 * duplicados a propósito) porque corre con `tsx` fuera del test runner, en
 * la máquina de Jean — este contenedor no tiene salida de red hacia Siigo
 * ni hacia Provet (confirmado, `connect_rejected`).
 *
 * Idempotente: usa un `consultationId` sintético `smoke-h11-<timestamp>`
 * que nunca choca con una consulta real, y borra su fila de `invoice_claims`
 * al final sin importar el resultado — se puede correr varias veces.
 *
 * Uso, desde la raíz del repo, con `.env.local` ya relleno:
 *   npx tsx --env-file=.env.local scripts/smoke-h11.ts
 *
 * Variables que necesita (las mismas de la app, ya en `.env.example`):
 *   SIIGO_USERNAME, SIIGO_ACCESS_KEY, SIIGO_PARTNER_ID, DATABASE_URL,
 *   SUPABASE_DB_CA_CERT. Opcional: la URL base de Siigo (ver .env.example).
 *
 * Ninguna credencial se imprime ni se persiste.
 */
import { Pool } from "pg";
import { siigoApiBaseUrl } from "../src/services/siigoConfig";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

function siigoBaseUrl(): string {
  return siigoApiBaseUrl();
}

/** Fecha de hoy en zona Colombia, YYYY-MM-DD — mismo formato que `formatColombiaDate` (schemas/provet.ts). */
function todayColombia(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(new Date());
}

/** Extraído de `siigoApi.ts` (`extractSiigoError`) — duplicado a propósito, ver cabecera del archivo. */
function extractSiigoError(body: unknown): { code: string | null; message: string } | null {
  if (typeof body === "string" && body.trim().length > 0) return { code: null, message: body.trim() };
  if (body && typeof body === "object") {
    const obj = body as Record<string, unknown>;
    if (Array.isArray(obj.Errors) && obj.Errors.length > 0) {
      const first = obj.Errors[0];
      const firstCode = first && typeof first === "object" ? (first as Record<string, unknown>).Code : undefined;
      const message = obj.Errors.map((e) => {
        if (e && typeof e === "object") {
          const err = e as Record<string, unknown>;
          return [err.Code, err.Message].filter(Boolean).join(": ");
        }
        return String(e);
      }).join(" | ");
      return { code: typeof firstCode === "string" ? firstCode : null, message };
    }
    if (typeof obj.message === "string") return { code: null, message: obj.message };
  }
  return null;
}

interface SiigoFailure {
  status: number;
  code: string | null;
  message: string;
}

/**
 * Réplica mínima de `provablyCreatedNothing` (`src/app/api/invoices/route.ts`).
 * Esa es la fuente canónica; esta copia existe solo porque los scripts de
 * este proyecto son standalone por convención (ver `migrate-blob-to-postgres.ts`).
 * Cualquier cambio en la lógica real debe reflejarse aquí también.
 */
function provablyCreatedNothing(f: SiigoFailure): boolean {
  if (f.code === "duplicated_document" || f.code === "already_exists") return false;
  return f.status >= 400 && f.status < 500;
}

async function siigoAuth(): Promise<{ accessToken: string; partnerId: string }> {
  const partnerId = requireEnv("SIIGO_PARTNER_ID");
  const res = await fetch(`${siigoBaseUrl()}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: requireEnv("SIIGO_USERNAME"),
      access_key: requireEnv("SIIGO_ACCESS_KEY"),
    }),
  });
  if (!res.ok) throw new Error(`Auth de Siigo falló (HTTP ${res.status}).`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta de auth de Siigo no trae access_token.");
  return { accessToken: data.access_token, partnerId };
}

async function siigoGet(path: string, accessToken: string, partnerId: string): Promise<unknown> {
  const res = await fetch(`${siigoBaseUrl()}${path}`, {
    headers: { "Partner-Id": partnerId, Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`GET ${path} falló (HTTP ${res.status}).`);
  return res.json();
}

interface SiigoPostResult {
  ok: boolean;
  status: number;
  body: unknown;
}

async function siigoPost(
  path: string,
  body: unknown,
  accessToken: string,
  partnerId: string,
  idempotencyKey: string,
): Promise<SiigoPostResult> {
  const res = await fetch(`${siigoBaseUrl()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Partner-Id": partnerId,
      "Idempotency-Key": idempotencyKey,
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body: json };
}

function generateIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, "").substring(0, 30);
}

// ---- invoice_claims — réplica mínima de src/services/invoiceClaims.ts ----
// Fuente canónica: esa es la que corre en producción. Esta copia solo existe
// para que el script sea standalone (misma convención que el resto de
// scripts/), y replica exactamente las mismas cinco declaraciones SQL.

function pool(): Pool {
  return new Pool({
    connectionString: requireEnv("DATABASE_URL"),
    ssl: { rejectUnauthorized: true, ca: requireEnv("SUPABASE_DB_CA_CERT") },
    max: 1,
  });
}

async function acquireClaim(db: Pool, consultationId: string, idempotencyKey: string): Promise<void> {
  const result = await db.query(
    `INSERT INTO invoice_claims (consultation_id, status, idempotency_key)
     VALUES ($1, 'pending', $2)
     ON CONFLICT (consultation_id) DO UPDATE
       SET status = 'pending', idempotency_key = EXCLUDED.idempotency_key,
           invoice_id = NULL, claimed_at = now(), resolved_at = NULL, last_error = NULL
       WHERE invoice_claims.status = 'annulled'
     RETURNING consultation_id`,
    [consultationId, idempotencyKey],
  );
  if (!result.rowCount) throw new Error(`No se pudo tomar el claim de ${consultationId} — ¿ya existe uno de una corrida anterior sin limpiar?`);
}

async function markClaimUnknown(db: Pool, consultationId: string, reason: string): Promise<void> {
  await db.query(
    `UPDATE invoice_claims SET status = 'unknown', resolved_at = now(), last_error = $2 WHERE consultation_id = $1`,
    [consultationId, reason.slice(0, 500)],
  );
}

async function markClaimEmitted(db: Pool, consultationId: string, invoiceId: string): Promise<void> {
  await db.query(
    `UPDATE invoice_claims SET status = 'emitted', invoice_id = $2, resolved_at = now(), last_error = NULL WHERE consultation_id = $1`,
    [consultationId, invoiceId],
  );
}

async function releaseClaim(db: Pool, consultationId: string): Promise<void> {
  await db.query(`DELETE FROM invoice_claims WHERE consultation_id = $1`, [consultationId]);
}

async function getClaim(db: Pool, consultationId: string): Promise<{ status: string; invoice_id: string | null } | null> {
  const result = await db.query<{ status: string; invoice_id: string | null }>(
    `SELECT status, invoice_id FROM invoice_claims WHERE consultation_id = $1`,
    [consultationId],
  );
  return result.rowCount ? result.rows[0] : null;
}

/** Puede reclamarse de inmediato = la cola no queda bloqueada. No deja el claim tomado. */
async function canReclaimImmediately(db: Pool, consultationId: string): Promise<boolean> {
  try {
    await acquireClaim(db, consultationId, generateIdempotencyKey());
    await releaseClaim(db, consultationId);
    return true;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const L = (s = "") => console.log(s);
  const consultationId = `smoke-h11-${Date.now()}`;
  L("=".repeat(78));
  L(`H-11 — smoke test de manejo de rechazo de Siigo · ${new Date().toISOString()}`);
  L(`consultationId sintético: ${consultationId}`);
  L("=".repeat(78));

  console.error("Autenticando contra Siigo...");
  const { accessToken, partnerId } = await siigoAuth();

  console.error("Trayendo catálogo real (tipo de documento FV, producto, vendedor, forma de pago)...");
  const docTypes = (await siigoGet("/v1/document-types?type=FV", accessToken, partnerId)) as Array<{ id: number; active: boolean; name: string }>;
  const products = ((await siigoGet("/v1/products", accessToken, partnerId)) as { results: Array<{ code: string; name: string }> }).results;
  const sellers = ((await siigoGet("/v1/users", accessToken, partnerId)) as { results: Array<{ id: number; active: boolean }> }).results;
  const paymentTypes = (await siigoGet("/v1/payment-types?document_type=FV", accessToken, partnerId)) as Array<{ id: number; active: boolean }>;

  const docType = docTypes.find((d) => d.active);
  const product = products[0];
  const seller = sellers.find((s) => s.active);
  const paymentType = paymentTypes.find((p) => p.active);
  if (!docType || !product || !seller || !paymentType) {
    throw new Error(
      "Falta algún elemento de catálogo activo en el sandbox (tipo de documento FV / producto / vendedor / forma de pago) — no se puede construir un payload realista. Revisar el sandbox a mano.",
    );
  }
  L("");
  L(`Tipo de documento: #${docType.id} (${docType.name})`);
  L(`Producto: ${product.code} (${product.name})`);
  L(`Vendedor: #${seller.id}`);
  L(`Forma de pago: #${paymentType.id}`);

  const idempotencyKey = generateIdempotencyKey();
  const payload = {
    document: { id: docType.id },
    date: todayColombia(),
    customer: {
      person_type: "Person" as const,
      id_type: "13",
      identification: "222222222",
      branch_office: 0 as const,
      name: ["SMOKE", "H11"],
    },
    seller: seller.id,
    items: [{ code: product.code, description: "smoke-h11 — prueba de manejo de rechazo, NO factura real", quantity: 1, taxed_price: 1000 }],
    payments: [{ id: paymentType.id, value: 1000 }],
    observations: `smoke-h11 ${consultationId} — prueba de manejo de rechazo de Siigo (H-11), no representa un servicio real prestado.`,
    stamp: { send: true },
    mail: { send: false },
  };

  const db = pool();
  try {
    L("");
    L("## Paso 1 — tomar el claim (mismo orden que route.ts: ANTES de tocar Siigo)");
    await acquireClaim(db, consultationId, idempotencyKey);
    L(`Claim tomado para ${consultationId}. Estado: pending.`);

    L("");
    L("## Paso 2 — POST /v1/invoices con stamp.send: true");
    const result = await siigoPost("/v1/invoices", payload, accessToken, partnerId, idempotencyKey);

    if (result.ok) {
      const body = result.body as { id?: string; stamp?: { cufe?: string; status?: string } };
      await markClaimEmitted(db, consultationId, body.id ?? "sin-id");
      L("");
      L("*".repeat(78));
      L("¡ATENCIÓN! Siigo devolvió HTTP 200/201 — el documento SÍ se creó.");
      L(`id: ${body.id ?? "(ausente)"} · stamp: ${JSON.stringify(body.stamp ?? null)}`);
      if (body.stamp?.cufe) {
        L("");
        L("CUFE PRESENTE — esto NUNCA se ha visto en este sandbox (ver H-11 en");
        L("docs/PROJECT_STATE.md). La premisa de seguridad de este script (habilitación");
        L("DIAN rota a nivel de cuenta) ya NO aplica. NO correr este script otra vez");
        L("sin revisar Siigo Nube a mano primero — puede haber emitido un documento");
        L("con validez legal real. Revisar el comprobante en el portal antes de nada.");
      } else {
        L("");
        L("Sin CUFE (consistente con la habilitación rota medida en sesión 14): se creó");
        L("el borrador pero no se timbró ante la DIAN. Igual queda un documento en Siigo");
        L("Nube — revisarlo y anularlo a mano si molesta en el tenant compartido.");
      }
      L("*".repeat(78));
      L("");
      L("RESULTADO: INCONCLUSO — camino feliz inesperado, ver arriba. Limpiando claim local igualmente.");
      return;
    }

    const failure: SiigoFailure = {
      status: result.status,
      code: extractSiigoError(result.body)?.code ?? null,
      message: extractSiigoError(result.body)?.message ?? JSON.stringify(result.body),
    };
    L(`Siigo rechazó la petición: HTTP ${failure.status} — code=${failure.code ?? "(sin code)"} — ${failure.message}`);

    L("");
    L("## Paso 3 — clasificar el rechazo (misma lógica que provablyCreatedNothing en route.ts)");
    if (provablyCreatedNothing(failure)) {
      L("4xx probatorio (y no duplicated_document/already_exists) → el documento NO se creó.");
      L("Acción esperada: releaseInvoiceClaim.");
      await releaseClaim(db, consultationId);
      const afterRelease = await getClaim(db, consultationId);
      const reclaimable = await canReclaimImmediately(db, consultationId);
      L("");
      L(`Claim tras liberar: ${afterRelease === null ? "no existe (correcto)" : JSON.stringify(afterRelease)}`);
      L(`¿Se puede reclamar de inmediato (cola NO bloqueada)?: ${reclaimable ? "SÍ" : "NO — FALLO"}`);
      L("");
      L(afterRelease === null && reclaimable
        ? "RESULTADO: PASA — rechazo manejado igual que route.ts: claim liberado, consulta vuelve a estar facturable de inmediato."
        : "RESULTADO: FALLA — el claim no quedó en el estado esperado tras el rechazo.");
    } else {
      L("Fallo AMBIGUO (5xx, timeout, o duplicated_document/already_exists) → no prueba que no se creó nada.");
      L("Acción esperada: markClaimUnknown (bloquea reintento, requiere revisión manual — la reconciliación");
      L("por marcador es lógica ya cubierta por los tests mockeados de route.test.ts, no por este script).");
      await markClaimUnknown(db, consultationId, failure.message);
      const afterUnknown = await getClaim(db, consultationId);
      L("");
      L(`Claim tras marcar unknown: ${JSON.stringify(afterUnknown)}`);
      L("");
      L(afterUnknown?.status === "unknown"
        ? "RESULTADO: PASA (camino ambiguo) — el claim quedó en `unknown`, bloqueando un reintento ciego, como debe."
        : "RESULTADO: FALLA — el claim no quedó en `unknown` tras un fallo ambiguo.");
      L("");
      L("Nota: este es un resultado válido de H-11 pero distinto al esperado por la");
      L("investigación de sesión 14 (que preveía un 4xx probatorio, no un fallo ambiguo).");
      L("Si esto se repite en corridas sucesivas, vale la pena revisar por qué Siigo está");
      L("devolviendo 5xx/timeout en vez del rechazo de habilitación DIAN esperado.");
    }
  } finally {
    L("");
    console.error("Limpiando fila sintética de invoice_claims...");
    await releaseClaim(db, consultationId).catch((e) => console.error("No se pudo limpiar:", e));
    await db.end();
    L("=".repeat(78));
  }
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

export {};
