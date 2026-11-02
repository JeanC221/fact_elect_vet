/**
 * ¿Está `financial_period_lock_date` realmente legible?
 *
 * Existe porque `verificar-permisos-provet.ts` NO responde esta pregunta y su
 * veredicto lo daba por hecho. Ese script mira el status HTTP de
 * `GET /settings/department/` y nada más; un 200 ahí confirma el permiso
 * `settings-department`, pero los campos financieros del departamento cuelgan de
 * `settings-department-finance`, que es una CLAVE DISTINTA
 * (`docs/apis/API_PROVET_CLOUD_GUIAS.md §7`). Un 200 en la lista era compatible con el
 * campo ausente, y el script concluía "nada que reclamar" sin haberlo mirado.
 *
 * Aquí se comprueba el campo, no el status: se imprimen las claves del objeto de
 * cada departamento y se pide además el detalle, porque el 403 histórico se midió
 * sobre `GET /settings/department/<id>/`, no sobre el listado.
 *
 * Solo GET. No escribe nada en Provet. Coste: 1 + N llamadas con `page_size=5`.
 *
 * Correr (el flag `--env-file` es OBLIGATORIO; tsx no lee `.env.local` solo):
 *
 *     npx tsx --env-file=.env.local scripts/verificar-lock-date.ts
 *
 * Standalone, sin alias `@/` — misma convención que `medir-h1.ts`.
 *
 * Resultado del 2026-09-18 contra el sandbox (Provet Cloud ID 9174): el campo
 * está presente en lista y detalle, con valor `null` en los departamentos 1 y 3.
 * Eso es clase A′: `null` es lo que tiene ESTE tenant, no un hecho sobre el de
 * la clínica. Ver `docs/apis/EVIDENCIA_APIS.md §2.11-bis`.
 */

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

async function getToken(): Promise<string> {
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: requireEnv("PROVET_CLIENT_ID"),
      client_secret: requireEnv("PROVET_CLIENT_SECRET"),
    }),
  });
  if (!res.ok) throw new Error(`Auth de Provet falló (HTTP ${res.status}).`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta de auth no trae access_token.");
  return data.access_token;
}

const CAMPO = "financial_period_lock_date";

function reportar(etiqueta: string, obj: Record<string, unknown>): void {
  const presente = CAMPO in obj;
  console.log(`  ${CAMPO} en ${etiqueta}: ${presente ? `SÍ (${String(obj[CAMPO])})` : "NO"}`);
}

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };

  const list = await fetch(`${base}/settings/department/?page=1&page_size=5`, { headers });
  console.log(`LISTA /settings/department/ -> ${list.status}`);
  if (!list.ok) {
    console.log(
      list.status === 403
        ? "403 — `settings-department` NO está activo. No se puede evaluar el campo financiero."
        : `${list.status} — inesperado. NO asumir que es permisos.`,
    );
    process.exitCode = 1;
    return;
  }

  const rows = ((await list.json()) as { results?: Record<string, unknown>[] }).results ?? [];
  if (rows.length === 0) {
    console.log("El listado vino vacío: no hay departamento sobre el que medir.");
    process.exitCode = 1;
    return;
  }

  for (const row of rows) {
    const id = row.id;
    console.log(`\n  depto ${String(id)}: campos = ${Object.keys(row).join(", ")}`);
    reportar("la lista", row);

    const det = await fetch(`${base}/settings/department/${String(id)}/`, { headers });
    console.log(`  DETALLE /settings/department/${String(id)}/ -> ${det.status}`);
    if (det.ok) {
      reportar("el detalle", (await det.json()) as Record<string, unknown>);
    } else if (det.status === 403) {
      console.log("  403 — el detalle sigue bloqueado aunque la lista responda 200.");
    }
  }

  console.log(
    "\nRecordatorio: esto mide ACCESO al campo, no su semántica. Un `null` aquí " +
      "no dice nada sobre el tenant real de la clínica (regla de clase A′, " +
      "`docs/proyecto/PROTOCOLO_HALLAZGOS.md`). Y ojo con " +
      "`automatic_financial_period_lock_enabled`: si está activo, la fecha se " +
      "mueve sola cada mes y cachearla es incorrecto.",
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

export {};
