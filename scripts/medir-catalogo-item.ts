/**
 * ¿Es `/item/` la unión de los seis catálogos por tipo?
 *
 * ## Por qué existe
 *
 * El 2026-09-18, al abrirse el permiso `settings-items`, los conteos salieron
 * así:
 *
 *   /medicine/ 53 · /procedure/ 82 · /supply/ 36 · /food/ 3 ·
 *   /laboratoryanalysis/ 2 · /laboratoryanalysispanel/ 0   →  suman 176
 *   /item/ 176
 *
 * Suman exacto. Eso SUGIERE que `/item/` es la unión y que basta con una
 * llamada en vez de siete — lo cual importa de verdad, porque H-15 ya mide que
 * la cola se ahoga contra el rate limit y añadir seis llamadas por sincronización
 * empeoraría un problema existente.
 *
 * Pero una suma que cuadra NO es una prueba: 176 puede salir de conjuntos
 * distintos. Este script lo mide en vez de asumirlo, que es lo que exige
 * `docs/proyecto/PROTOCOLO_HALLAZGOS.md §1` antes de escribir código apoyado en la idea.
 *
 * ## La trampa que este script NO da por resuelta
 *
 * Comparar `id` solo tiene sentido si los siete endpoints comparten espacio de
 * identificadores. Puede que `/medicine/` tenga su propia secuencia y que su id
 * 5 no sea el item 5. Por eso el script **vuelca los nombres de campo y un
 * registro de muestra de cada endpoint** antes de comparar, y compara por id y
 * por nombre por separado. Si los nombres casan y los ids no, la conclusión es
 * que los tipos tienen espacio de ids propio — no que no sean la misma cosa.
 *
 * El script REPORTA. No concluye. La conclusión se escribe a mano en
 * `docs/apis/EVIDENCIA_APIS.md` después de leer la salida.
 *
 * ## Presupuesto de rate limit
 *
 * `page_size=100` (peso 2 con el default documentado de 50), paginando hasta
 * agotar. Con 176 registros son 2 páginas por endpoint como mucho: ~4 unidades
 * por endpoint contra un límite de 60/min. Secuencial a propósito — en paralelo,
 * un 429 sería indistinguible de un 403.
 *
 * Solo GET. No escribe nada en Provet.
 *
 * Correr (el flag `--env-file` es OBLIGATORIO; tsx no lee `.env.local` solo):
 *
 *     npx tsx --env-file=.env.local scripts/medir-catalogo-item.ts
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

const MAESTRO = "/item/";
const TIPOS = [
  "/medicine/",
  "/procedure/",
  "/supply/",
  "/food/",
  "/laboratoryanalysis/",
  "/laboratoryanalysispanel/",
] as const;

const PAGE_SIZE = 100;
/** Tope de seguridad: 176 registros son 2 páginas. 50 es holgura absurda. */
const MAX_PAGINAS = 50;

interface Registro {
  id: string;
  nombre: string;
}

interface Recogida {
  path: string;
  registros: Registro[];
  campos: string[];
  muestra: Record<string, unknown> | null;
  error: string | null;
}

/** Normaliza para comparar nombres: sin acentos dobles de espacio, sin caja. */
function clave(nombre: string): string {
  return nombre.trim().toLowerCase().replace(/\s+/g, " ");
}

async function recoger(path: string, token: string, base: string): Promise<Recogida> {
  const registros: Registro[] = [];
  let campos: string[] = [];
  let muestra: Record<string, unknown> | null = null;

  for (let page = 1; page <= MAX_PAGINAS; page++) {
    const url = `${base}${path}?page=${page}&page_size=${PAGE_SIZE}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      return { path, registros, campos, muestra, error: `HTTP ${res.status} en la página ${page}` };
    }
    const json = (await res.json()) as {
      results?: Record<string, unknown>[];
      next?: string | null;
    };
    const filas = json.results ?? [];
    if (page === 1 && filas.length > 0) {
      campos = Object.keys(filas[0]);
      muestra = filas[0];
    }
    for (const fila of filas) {
      registros.push({
        id: String(fila.id ?? ""),
        // `name` es el campo esperado; si el endpoint usara otro, queda vacío y
        // la comparación por nombre lo dirá en vez de inventar una coincidencia.
        nombre: typeof fila.name === "string" ? fila.name : "",
      });
    }
    if (!json.next) break;
    if (page === MAX_PAGINAS) {
      return { path, registros, campos, muestra, error: "se agotó el tope de páginas" };
    }
  }

  return { path, registros, campos, muestra, error: null };
}

function seccion(titulo: string): void {
  console.log(`\n## ${titulo}\n`);
}

function muestraDe(conjunto: Set<string>, n = 8): string {
  const arr = [...conjunto].slice(0, n);
  return arr.length === 0 ? "(ninguno)" : arr.join(", ") + (conjunto.size > n ? ", …" : "");
}

async function main(): Promise<void> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();

  console.log("# ¿`/item/` es la unión de los catálogos por tipo?");
  console.log(`# Fecha: ${new Date().toISOString()}`);
  console.log("# Solo GET. Nada se escribe en Provet.");

  const todos: Recogida[] = [];
  for (const path of [MAESTRO, ...TIPOS]) {
    todos.push(await recoger(path, token, base));
  }

  const fallos = todos.filter((r) => r.error !== null);
  if (fallos.length > 0) {
    seccion("ABORTADO — alguna recogida falló");
    for (const f of fallos) console.log(`- \`${f.path}\`: ${f.error}`);
    console.log("\nNo se compara nada con datos incompletos.");
    process.exitCode = 1;
    return;
  }

  seccion("Conteos");
  console.log("| Endpoint | Registros |");
  console.log("|---|---|");
  for (const r of todos) console.log(`| \`${r.path}\` | ${r.registros.length} |`);

  const maestro = todos.find((r) => r.path === MAESTRO)!;
  const tipos = todos.filter((r) => r.path !== MAESTRO);
  const sumaTipos = tipos.reduce((acc, r) => acc + r.registros.length, 0);
  console.log(`\nSuma de los tipos: **${sumaTipos}** · \`/item/\`: **${maestro.registros.length}**`);
  console.log(
    sumaTipos === maestro.registros.length
      ? "Cuadran. Sigue sin ser prueba: hay que ver si son los MISMOS registros."
      : "**No cuadran.** La hipótesis de la unión ya se cae por aquí.",
  );

  seccion("Forma de cada endpoint — ¿comparten espacio de ids?");
  for (const r of todos) {
    console.log(`\n\`${r.path}\` — campos: ${r.campos.join(", ") || "(sin registros)"}`);
    if (r.muestra) {
      const id = r.muestra.id;
      const name = r.muestra.name;
      console.log(`  muestra: id=${String(id)} name=${JSON.stringify(name)}`);
    }
  }
  console.log(
    "\n**Léelo antes de creerte la comparación de ids de abajo.** Si un tipo " +
      "expone un campo que apunta al item (algo tipo `item`, `item_id` o una " +
      "URI), entonces sus `id` son de su propia secuencia y compararlos contra " +
      "los de `/item/` no significa nada.",
  );

  const idsMaestro = new Set(maestro.registros.map((r) => r.id));
  const idsTipos = new Set(tipos.flatMap((r) => r.registros.map((x) => x.id)));
  const nomMaestro = new Set(maestro.registros.map((r) => clave(r.nombre)).filter((s) => s !== ""));
  const nomTipos = new Set(
    tipos.flatMap((r) => r.registros.map((x) => clave(x.nombre))).filter((s) => s !== ""),
  );

  const diff = (a: Set<string>, b: Set<string>): Set<string> =>
    new Set([...a].filter((x) => !b.has(x)));

  seccion("Comparación por `id`");
  const soloMaestroId = diff(idsMaestro, idsTipos);
  const soloTiposId = diff(idsTipos, idsMaestro);
  console.log(`- ids únicos en \`/item/\`: ${idsMaestro.size}`);
  console.log(`- ids únicos en los seis tipos: ${idsTipos.size}`);
  console.log(`- en \`/item/\` y NO en los tipos: ${soloMaestroId.size} → ${muestraDe(soloMaestroId)}`);
  console.log(`- en los tipos y NO en \`/item/\`: ${soloTiposId.size} → ${muestraDe(soloTiposId)}`);

  seccion("Comparación por `name` (normalizado)");
  const soloMaestroNom = diff(nomMaestro, nomTipos);
  const soloTiposNom = diff(nomTipos, nomMaestro);
  console.log(`- nombres únicos en \`/item/\`: ${nomMaestro.size}`);
  console.log(`- nombres únicos en los seis tipos: ${nomTipos.size}`);
  console.log(`- en \`/item/\` y NO en los tipos: ${soloMaestroNom.size} → ${muestraDe(soloMaestroNom)}`);
  console.log(`- en los tipos y NO en \`/item/\`: ${soloTiposNom.size} → ${muestraDe(soloTiposNom)}`);

  seccion("Cómo leer esto");
  console.log(
    [
      "| Qué ves | Qué significa |",
      "|---|---|",
      "| ids iguales por ambos lados (0 y 0) | `/item/` ES la unión y comparten ids. **Una sola llamada basta.** |",
      "| ids no casan pero los nombres sí (0 y 0 abajo) | Mismos registros, espacios de id distintos. `/item/` sigue bastando para el catálogo; si hace falta el id del tipo, hay que mapear por otro campo |",
      "| hay nombres solo en los tipos | `/item/` NO lo cubre todo. Hacen falta las siete llamadas, y H-15 se agrava |",
      "| hay nombres solo en `/item/` | `/item/` es un superconjunto — probablemente incluye tipos que no se consultaron |",
    ].join("\n"),
  );
  console.log(
    "\nNada de esto fija la semántica del tenant real de la clínica: es el " +
      "sandbox, o sea clase A′ (`docs/proyecto/PROTOCOLO_HALLAZGOS.md`). Un catálogo de " +
      "pruebas puede no tener un tipo que en producción sí exista.",
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

export {};
