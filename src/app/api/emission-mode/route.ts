import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getPool } from "@/services/db";
import { credentialsConfigSchema, emissionModeWriteSchema, type CredentialsConfig, type EnvironmentMode } from "@/mappers/credentials";
import { EmissionModeWriteError, writeEmissionMode } from "@/services/emissionModeStore";
import { requireAdmin, requireSession } from "@/services/routeGuard";
import { withAudit } from "@/services/withAudit";
import { describeEmissionModeChange } from "@/mappers/auditEvent";
import { opaqueError } from "@/services/routeErrors";
import { customerIdOnlyEnabled } from "@/services/idOnlyFlag";

export const dynamic = "force-dynamic";

const DEFAULT_CONFIG: CredentialsConfig = {
  mode: "sandbox",
  configured: {},
  updatedAt: "1970-01-01T00:00:00.000Z",
};

interface CredentialsConfigRow {
  mode: string;
  configured: unknown;
  updated_at: Date;
}

function rowToConfig(row: CredentialsConfigRow): CredentialsConfig {
  return {
    mode: row.mode as CredentialsConfig["mode"],
    configured: row.configured as CredentialsConfig["configured"],
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * DECISION (fail-loudly review): this fallback is NOT acceptable as
 * configuration-with-a-safe-default, and was aligned to the project's
 * "fail loudly, never silently" rule. Rationale, in order of weight:
 *
 * 1. The default is not neutral. `DEFAULT_CONFIG.mode` is "sandbox", and
 *    `stampSendFor("sandbox")` is false — so answering "sandbox" when the read
 *    actually failed makes the app emit invoices that are never stamped at the
 *    DIAN. A clinic invoice that skips DIAN stamping is not a degraded read,
 *    it is a legally void document.
 * 2. The 200 actively destroys good state. `useEmissionOptions.fetchServerMode`
 *    discards a response only when `!res.ok`; a 200 is trusted, so every device
 *    overwrites its correctly cached "production" with "sandbox".
 * 3. The client already expected this. `settings/credentials/page.tsx` has
 *    handled `res.status === 503` since it was written ("do NOT treat this as
 *    confirmed sandbox") — the handler simply never produced it.
 *
 * A missing ROW is different and stays a 200: no row means nobody has ever
 * configured the account, which genuinely is sandbox. The distinction is
 * between "not configured" (a fact) and "could not be read" (an unknown).
 *
 * Contrast with GET /api/catalog-mapping, whose fallback was reviewed in the
 * same pass and deliberately KEPT — see the note in that file.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSession(req);
  if (!guard.ok) return guard.response;
  let result;
  try {
    result = await getPool().query<CredentialsConfigRow>(
      "SELECT mode, configured, updated_at FROM credentials_config WHERE id = 1",
    );
  } catch {
    return NextResponse.json(
      {
        error: {
          code: "storage_unavailable",
          message:
            "No se pudo leer el modo de emisión configurado. No se asume Sandbox: emitir en el modo equivocado produciría facturas sin timbrar ante la DIAN.",
        },
      },
      { status: 503 },
    );
  }

  // Plan CE · CE2 — `customerIdOnly`: the «solo documento» switch (P-CE1), read by the drawer through emissionModeSync.ts.
  const customerIdOnly = customerIdOnlyEnabled();
  if (result.rowCount === 0) return NextResponse.json({ ...DEFAULT_CONFIG, customerIdOnly });

  const parsed = credentialsConfigSchema.safeParse(rowToConfig(result.rows[0]));
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
    console.error("credentials_config row failed Zod validation:", detail);
    return NextResponse.json(
      {
        error: {
          code: "config_corrupt",
          message:
            "La configuración de emisión almacenada no es válida. Revísela en Ajustes › Credenciales antes de facturar.",
        },
      },
      { status: 503 },
    );
  }
  return NextResponse.json({ ...parsed.data, customerIdOnly });
}

async function putEmissionMode(req: NextRequest): Promise<NextResponse> {
  const guard = await requireAdmin(req);
  if (!guard.ok) return guard.response;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: { code: "invalid_payload", message: "JSON inválido en el cuerpo de la petición." } }, { status: 400 });
  }
  const parsed = emissionModeWriteSchema.safeParse(body);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(" | ");
    return NextResponse.json({ error: { code: "invalid_payload", message: `Configuración inválida: ${detail}` } }, { status: 400 });
  }
  try {
    // Plan PC · PC4 (H-2): compare-then-write under FOR UPDATE; `updated_at` is the server's clock
    // (the body's `updatedAt` is accepted and ignored). The 200 echoes what was stored plus `previousMode`.
    const { mode, configured, expectedMode } = parsed.data;
    const { config, previousMode } = await writeEmissionMode({ mode, configured, expected: expectedMode });
    return NextResponse.json({ ...config, previousMode });
  } catch (err) {
    if (err instanceof EmissionModeWriteError) return writeRefusal(err);
    return opaqueError("emission-mode", err, 500, "default", "No se pudo guardar el modo de emisión: la base de datos no respondió. Recargue la página y reintente.");
  }
}

const MODE_LABEL: Record<EnvironmentMode, string> = { production: "Producción", sandbox: "Pruebas" };

/** Both refusals rolled back: nothing was written. */
function writeRefusal(err: EmissionModeWriteError): NextResponse {
  if (err.code === "corrupt") {
    console.error("emission-mode: credentials_config.mode outside the enum; PUT refused");
    return NextResponse.json({
      error: {
        code: "config_corrupt",
        message: "El modo de emisión guardado no es válido y no se puede comparar. No se cambió nada: corrija la fila credentials_config en Supabase.",
      },
    }, { status: 503 });
  }
  const now = err.current === null ? "no hay ningún modo guardado" : `ahora está en ${MODE_LABEL[err.current]}`;
  return NextResponse.json({
    error: {
      code: "emission_mode_conflict",
      message: `El modo de emisión cambió desde otra pestaña o puesto: ${now}. No se cambió nada. Recargue la página y vuelva a elegir el modo.`,
    },
    currentMode: err.current,
  }, { status: 409 });
}

// Task 3.7 (D7): `config.emission_mode` — the mode now in force.
export const PUT = withAudit(describeEmissionModeChange, putEmissionMode);
