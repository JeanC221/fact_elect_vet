/**
 * verificar-permisos-provet.ts — verificación READ-ONLY de los permisos que
 * Peter (Provet Cloud) dice haber añadido a la plantilla del sandbox `9174`.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo, NO hace un solo
 * POST/PUT/PATCH/DELETE contra Provet. Solo GET, y escribe un informe en
 * stdout listo para pegarle a Peter.
 *
 * ## Qué responde, y qué NO
 *
 * Responde, con evidencia medida: ¿cada endpoint devuelve 200 o sigue en 403?
 * Eso es una pregunta de ACCESO, que una medición sí zanja.
 *
 * NO responde si `partial_refund` está habilitado en la plantilla. Ese es un
 * endpoint de ACCIÓN (POST) sobre una factura: comprobarlo llamándolo
 * significaría crear una reversión real en el tenant. No se hace, ni siquiera
 * en sandbox — el proyecto ya tiene registrado lo que cuesta tratar el sandbox
 * como si fuera inofensivo. Esa confirmación se le pide a Peter por escrito,
 * que es exactamente lo que no contestó en su último correo.
 *
 * ## Lo que hay que mirar con lupa
 *
 * `settings/department` (el que da `financial_period_lock_date`) estaba en la
 * lista de scope que se le mandó a Peter, pero NO aparece en la lista de lo que
 * dice haber añadido. Se prueba igual: si sigue en 403, es el hueco que hay que
 * reclamarle ANTES de que habilite producción con una plantilla incompleta.
 *
 * ## Variables de entorno (las mismas que `medir-h1.ts`)
 *
 *   PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET
 *
 * Ninguna credencial se imprime ni se persiste.
 *
 * ## Uso, desde la raíz del repo, con `.env.local` ya relleno
 *
 *   npx tsx --env-file=.env.local scripts/verificar-permisos-provet.ts
 *
 * `--env-file` es OBLIGATORIO: `tsx` no lee `.env.local` por su cuenta, y sin
 * él el script muere con "Falta la variable de entorno PROVET_BASE_URL" aunque
 * la variable esté ahí. Misma invocación que `medir-h1.ts`, `medir-c18.ts` y
 * `smoke-h11.ts`.
 *
 * Standalone, sin alias `@/` — misma convención que `medir-h1.ts`.
 *
 * Presupuesto de rate limit: una llamada por endpoint con `page_size=1`
 * (peso 1), 9 llamadas en total. Muy por debajo de los 60/min por endpoint.
 * La barra final de la ruta es OBLIGATORIA (`/item/`, no `/item`: sin ella, 301).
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

interface Probe {
  /** Ruta con barra final obligatoria. */
  path: string;
  /** Por qué la app lo necesita — va en el informe para Peter. */
  why: string;
  /** true si Peter afirmó explícitamente haberlo añadido. */
  claimedByPeter: boolean;
}

const PROBES: readonly Probe[] = [
  // Los 7 que Peter dice haber añadido.
  { path: "/item/", why: "catálogo de ítems facturables", claimedByPeter: true },
  { path: "/medicine/", why: "catálogo de medicamentos", claimedByPeter: true },
  { path: "/procedure/", why: "catálogo de procedimientos", claimedByPeter: true },
  { path: "/supply/", why: "catálogo de insumos", claimedByPeter: true },
  { path: "/food/", why: "catálogo de alimentos", claimedByPeter: true },
  { path: "/laboratoryanalysis/", why: "catálogo de análisis de laboratorio", claimedByPeter: true },
  { path: "/laboratoryanalysispanel/", why: "catálogo de paneles de laboratorio", claimedByPeter: true },

  // NO mencionado por Peter — este es el que importa comprobar.
  {
    path: "/settings/department/",
    why: "financial_period_lock_date — sin esto, una NC con fecha anterior al bloqueo de periodo falla en validación sin forma de anticiparlo",
    claimedByPeter: false,
  },

  // Control: uno que ya funcionaba antes. Si este falla, el problema es de
  // credenciales o de red, no de la plantilla de permisos.
  { path: "/consultation/", why: "CONTROL — ya funcionaba antes de este cambio", claimedByPeter: false },
];

interface ProbeResult extends Probe {
  status: number;
  ok: boolean;
  note: string;
}

async function probe(p: Probe, token: string, base: string): Promise<ProbeResult> {
  const url = `${base}${p.path}?page=1&page_size=1`;
  let status = 0;
  let note = "";
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    status = res.status;
    if (status === 403) {
      note = "403 — el permiso NO está activo";
    } else if (status === 404) {
      note = "404 — la ruta no existe con ese nombre (revisar path, no permisos)";
    } else if (status === 301 || status === 302) {
      note = `${status} — redirección; suele ser la barra final ausente`;
    } else if (res.ok) {
      const json = (await res.json()) as { count?: number };
      note = typeof json.count === "number" ? `200 — OK (count=${json.count})` : "200 — OK";
    } else {
      note = `${status} — inesperado, NO asumir que es permisos`;
    }
  } catch (err) {
    note = `fallo de red: ${err instanceof Error ? err.message : String(err)}`;
  }
  return { ...p, status, ok: status >= 200 && status < 300, note };
}

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();

  console.log("# Verificación de permisos — sandbox Provet Cloud");
  console.log(`# Fecha: ${new Date().toISOString()}`);
  console.log("# Solo GET. Nada se escribe en Provet.\n");

  const results: ProbeResult[] = [];
  for (const p of PROBES) {
    // Secuencial a propósito: en paralelo, un 429 sería indistinguible de un
    // 403 de permisos, que es justo lo que este script mide.
    results.push(await probe(p, token, base));
  }

  console.log("| Endpoint | ¿Peter dijo haberlo añadido? | Resultado |");
  console.log("|---|---|---|");
  for (const r of results) {
    console.log(`| \`${r.path}\` | ${r.claimedByPeter ? "sí" : "no"} | ${r.note} |`);
  }

  const control = results.find((r) => r.path === "/consultation/");
  const claimed = results.filter((r) => r.claimedByPeter);
  const settings = results.find((r) => r.path === "/settings/department/");

  console.log("\n## Veredicto\n");

  if (control && !control.ok) {
    console.log(
      "**INCONCLUSO.** El endpoint de CONTROL (`/consultation/`) tampoco responde 200, " +
        "así que el problema no es la plantilla de permisos: revisar credenciales, " +
        "`PROVET_BASE_URL` o conectividad ANTES de escribirle nada a Peter.",
    );
    process.exitCode = 1;
    return;
  }

  const stillBlocked = claimed.filter((r) => !r.ok);
  if (stillBlocked.length === 0) {
    console.log("- Los 7 endpoints que Peter dice haber añadido responden **200**. Los 403 se resolvieron.");
  } else {
    console.log(
      `- **${stillBlocked.length} de 7 siguen sin acceso** pese a lo que dice el correo: ` +
        stillBlocked.map((r) => `\`${r.path}\` (${r.status})`).join(", "),
    );
  }

  if (settings) {
    if (settings.ok) {
      console.log(
        "- `/settings/department/` responde **200** — quedó habilitado aunque Peter no lo listara. Nada que reclamar.",
      );
    } else {
      console.log(
        `- ⚠️ **\`/settings/department/\` sigue en ${settings.status}.** Estaba en el scope que se le mandó y NO ` +
          "aparece en su lista. Hay que reclamarlo ANTES de confirmarle el re-test, o habilitará " +
          "producción con la plantilla incompleta.",
      );
    }
  }

  console.log(
    "\n- **`partial_refund` sigue SIN verificar y este script no puede verificarlo.** Es un endpoint de " +
      "acción (POST) sobre una factura: comprobarlo llamándolo crearía una reversión real. Esa confirmación " +
      "se le pide a Peter por escrito.",
  );
  console.log(
    "\n> Recordatorio: esto mide ACCESO, no semántica. Que un endpoint responda 200 en sandbox no fija " +
      "cómo se comporta el dato en el tenant real de la clínica (`docs/proyecto/PROTOCOLO_HALLAZGOS.md`, regla de clase A′).",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

// `export {}` convierte el archivo en módulo y le da ámbito propio. Sin esto,
// `tsc` mete todos los `scripts/*.ts` sin import/export en el MISMO ámbito
// global y `requireEnv`/`getToken` chocan con los de `medir-c18.ts`
// ("Duplicate function implementation"). No cambia cómo lo ejecuta `tsx`.
export {};
