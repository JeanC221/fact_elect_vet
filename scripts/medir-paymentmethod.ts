/**
 * H-17 — ¿existe un catálogo real de formas de pago en Provet, y lo podemos leer?
 *
 * ## Por qué
 *
 * `src/app/settings/mapping/page.tsx` tiene cinco cadenas literales
 * (`Efectivo`, `Tarjeta Crédito`, `Tarjeta Débito`, `Transferencia`,
 * `Nequi/Daviplata`) que NO salen de ninguna API. La referencia capturada
 * (`docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md:1264` y :2551) publica
 * `GET /paymentmethod/`, y ya anotaba que el mapeo se configura a mano sin
 * contrastarlo contra ese catálogo.
 *
 * Ese endpoint pide el permiso **`Settings: Settings page`**, que es una clave
 * DISTINTA de las tres que Provet concedió el 2026-09-18 (`settings-items`,
 * `settings-department`, `settings-department-finance`). Puede dar 403, y en ese
 * caso el siguiente paso no es código sino un correo.
 *
 * ## Qué mide, y qué NO decide
 *
 * Imprime el estado, los campos y los registros de `/paymentmethod/`, y los
 * valores de `payment_type` realmente usados en `/invoicepayment/`. Con eso se
 * puede contestar la pregunta que de verdad importa: **si las cinco cadenas
 * inventadas se parecen a algo real**. Este script NO concluye: no toca el
 * código de mapeo ni afirma que esté roto. Una cadena que no case aquí podría
 * casar por otra vía; eso se verifica leyendo `provetToSiigo.ts`, no desde aquí.
 *
 * Solo GET. No escribe nada en Provet. Coste: 2 llamadas con `page_size=100`.
 *
 * Correr (el flag `--env-file` es OBLIGATORIO):
 *
 *     npx tsx --env-file=.env.local scripts/medir-paymentmethod.ts
 */

const CADENAS_HARDCODEADAS = [
  "Efectivo",
  "Tarjeta Crédito",
  "Tarjeta Débito",
  "Transferencia",
  "Nequi/Daviplata",
];

/** Enum publicado de `invoicepayment.payment_type` (GUIAS §1.6). */
const ENUM_PAYMENT_TYPE: Record<number, string> = {
  0: "tarjeta",
  1: "efectivo",
  2: "transferencia bancaria",
  3: "redondeo",
  4: "cheque",
  5: "vale",
  6: "factura consolidada",
  7: "pago móvil",
  9: "tarjeta regalo",
  10: "financiera",
  11: "otro",
  12: "factura de crédito",
  15: "reclamación de seguro",
};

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

const norma = (s: string): string =>
  s.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();
  const headers = { Accept: "application/json", Authorization: `Bearer ${token}` };

  console.log("# H-17 — formas de pago de Provet");
  console.log(`# Fecha: ${new Date().toISOString()}`);
  console.log("# Solo GET. Nada se escribe en Provet.\n");

  // ---------------------------------------------------------------- /paymentmethod/
  console.log("## `GET /paymentmethod/` — permiso `Settings: Settings page`\n");
  const pm = await fetch(`${base}/paymentmethod/?page=1&page_size=100`, { headers });
  console.log(`Estado: **${pm.status}**`);

  let nombresProvet: string[] = [];
  if (pm.status === 403) {
    console.log(
      "\n**403 — el permiso NO está activo.** Es otra clave distinta de las tres\n" +
        "concedidas el 2026-09-18. El siguiente paso es pedírselo a Provet por\n" +
        "escrito, no escribir código. Sin este catálogo, H-17 no se puede cerrar\n" +
        "sustituyendo la lista: como mucho, documentar de dónde salieron las cinco\n" +
        "cadenas.",
    );
  } else if (!pm.ok) {
    console.log(`\n**${pm.status} inesperado.** NO asumir que es permisos.`);
  } else {
    const json = (await pm.json()) as { count?: number; results?: Record<string, unknown>[] };
    const filas = json.results ?? [];
    console.log(`Registros: **${filas.length}** (count=${String(json.count)})`);
    if (filas.length > 0) {
      console.log(`\nCampos: ${Object.keys(filas[0]).join(", ")}`);
      console.log("\n| id | name | resto |");
      console.log("|---|---|---|");
      for (const f of filas) {
        const resto = Object.entries(f)
          .filter(([k]) => k !== "id" && k !== "name" && k !== "url")
          .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
          .join(" · ");
        console.log(`| ${String(f.id)} | ${JSON.stringify(f.name)} | ${resto} |`);
      }
      nombresProvet = filas
        .map((f) => (typeof f.name === "string" ? f.name : ""))
        .filter((s) => s !== "");
    }
  }

  // ------------------------------------------------------------- /invoicepayment/
  console.log("\n## `GET /invoicepayment/` — qué `payment_type` se usa de verdad\n");
  const ip = await fetch(`${base}/invoicepayment/?page=1&page_size=100`, { headers });
  console.log(`Estado: **${ip.status}**`);
  if (ip.ok) {
    const json = (await ip.json()) as { results?: Record<string, unknown>[] };
    const filas = json.results ?? [];
    console.log(`Registros: **${filas.length}**`);
    if (filas.length > 0) {
      console.log(`\nCampos: ${Object.keys(filas[0]).join(", ")}`);
      const cuenta = new Map<string, number>();
      for (const f of filas) {
        const t = String(f.payment_type);
        cuenta.set(t, (cuenta.get(t) ?? 0) + 1);
      }
      console.log("\n| payment_type | significado (enum publicado) | nº de pagos |");
      console.log("|---|---|---|");
      for (const [t, n] of [...cuenta.entries()].sort()) {
        console.log(`| ${t} | ${ENUM_PAYMENT_TYPE[Number(t)] ?? "**no está en el enum publicado**"} | ${n} |`);
      }
    } else {
      console.log("\nSin pagos en el tenant: no se puede decir qué tipos se usan de verdad.");
    }
  }

  // ---------------------------------------------------------------- contraste
  console.log("\n## Las cinco cadenas del código contra lo que existe\n");
  if (nombresProvet.length === 0) {
    console.log(
      "No hay catálogo legible, así que el contraste no se puede hacer. **No** " +
        "concluir de aquí que las cadenas estén mal: no se midió.",
    );
  } else {
    const set = new Set(nombresProvet.map(norma));
    console.log("| Cadena en el código | ¿existe en `/paymentmethod/`? |");
    console.log("|---|---|");
    for (const c of CADENAS_HARDCODEADAS) {
      console.log(`| ${JSON.stringify(c)} | ${set.has(norma(c)) ? "sí" : "**NO**"} |`);
    }
    const sobran = nombresProvet.filter((n) => !CADENAS_HARDCODEADAS.some((c) => norma(c) === norma(n)));
    console.log(`\nEn Provet y NO en el código: ${sobran.length === 0 ? "(ninguna)" : sobran.join(" · ")}`);
  }

  console.log(
    "\n> Clase A′: el tenant sandbox no fija la configuración del de la clínica " +
      "(`docs/proyecto/PROTOCOLO_HALLAZGOS.md`). Las formas de pago son configurables por " +
      "tenant, así que esto describe el sandbox, no la veterinaria.",
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

export {};
