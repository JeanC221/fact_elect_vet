/**
 * medir-numero-devolucion.ts — medición de SOLO LECTURA en Provet (producción): ¿qué número ve el personal en
 * «Devoluciones» de Provet para una nota crédito? La pestaña «Notas crédito» muestra hoy `id` (la clave interna de la
 * URL, p. ej. «#7731»); el número visible que Provet fija al finalizar es `invoice_number` (+ `invoice_prefix`).
 *
 * Pregunta que contesta: en las notas crédito reales, ¿`invoice_number` viene lleno, con qué forma (¿11 dígitos como las
 * facturas?, ¿prefijo?) y cuál es su relación con `id`? Así se decide qué mostrar en lugar de `id`.
 *
 * SOLO GET (más el POST del token). Serie, SIN reintentos; ante el primer 429 se detiene e imprime lo medido.
 * Imprime SOLO identificadores y fechas del documento (id, prefijo, número, estado, fecha, número de la factura original):
 * ningún nombre, documento de identidad, correo, teléfono ni importe.
 *
 * Cómo comprobarlo a ojo: abra en Provet la pantalla «Devoluciones», busque una de las filas de la tabla de abajo por su
 * fecha y compare el número que ve en pantalla con las columnas `invoice_number`, `prefijo + número` e `id`. Anote cuál
 * coincide (o ninguna) y péguelo en el chat junto con la salida.
 *
 * Antes de correrlo: cierre las pestañas de la app y espere 2 minutos (el cupo de Provet es compartido).
 *   npx tsx --env-file=.env.local scripts/medir-numero-devolucion.ts [--max=20] [--max-paginas=8] | Out-File -Encoding utf8 medicion-numero-devolucion.txt
 *
 * Con `credit_note__is=true` (filtro documentado, `EVIDENCIA_APIS.md §2.14`) son pocas notas: ≈ 1-3 páginas.
 * La salida `medicion-*.txt` está ignorada por git (puede describir datos reales de la clínica).
 */

export {}; // módulo: sin esto sus globales (Rec, TIMEOUT_MS, get, main) chocan con otros scripts en `tsc --noEmit`
type Rec = Record<string, unknown>;
const TIMEOUT_MS = 30_000;
const PAGE_SIZE = 50;
const arg = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const MAX_ROWS = Number(arg("max")) || 20; // filas que se imprimen (las más recientes)
const MAX_PAGES = Number(arg("max-paginas")) || 8;
const MAX_ORIGINALS = 20; // facturas originales que se leen para comparar su número con el de la nota
const PAUSE_MS = 1_100; // `/invoice/` admite 60/min: ≈ 55/min, sin acercarse al 429

const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const idOf = (v: unknown): string | null => (v == null ? null : (String(v).match(/\/(\d+)\/?$/)?.[1] ?? null));
const txt = (v: unknown): string => (v == null || v === "" ? "" : String(v));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function token(): Promise<string> {
  const res = await fetch(env("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: env("PROVET_CLIENT_ID"), client_secret: env("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  const t = ((await res.json()) as { access_token?: string }).access_token;
  if (!t) throw new Error("La respuesta del token no trae access_token.");
  return t;
}

async function get(url: string, tk: string): Promise<{ status: number; body: unknown; retryAfter: string | null }> {
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${tk}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, body, retryAfter: res.headers.get("retry-after") };
}

/** Forma de un número sin revelarlo del todo: «11 dígitos», «7 dígitos», «con letras»… */
const shape = (v: string): string => (v === "" ? "vacío" : /^\d+$/.test(v) ? `${v.length} dígitos` : "con letras o símbolos");

async function main(): Promise<void> {
  const base = env("PROVET_BASE_URL").replace(/\/$/, "");
  const tk = await token();
  const notes: Rec[] = [];
  let stoppedBy: string | null = null;
  let pages = 0;
  let url: string | null = `${base}/invoice/?page=1&page_size=${PAGE_SIZE}&ordering=-invoice_date&credit_note__is=true`;
  while (url && pages < MAX_PAGES && !stoppedBy) {
    if (pages > 0) await sleep(PAUSE_MS);
    const r = await get(url, tk);
    if (r.status !== 200) {
      stoppedBy = r.status === 429 ? `429 en la página ${pages + 1} (Retry-After: ${r.retryAfter ?? "ausente"})` : `HTTP ${r.status} en la página ${pages + 1}`;
      break;
    }
    const b = r.body as { results?: Rec[]; next?: string | null };
    notes.push(...(Array.isArray(b.results) ? b.results.filter((i) => i.credit_note === true) : []));
    pages++;
    url = b.next ?? null;
  }
  if (url && !stoppedBy) stoppedBy = `tope de ${MAX_PAGES} páginas (la lista sigue)`;

  // Las más recientes primero; de ellas se leen algunas facturas originales para comparar el formato del número.
  const recent = notes.slice(0, MAX_ROWS);
  const originals = new Map<string, Rec | null>();
  for (const n of recent) {
    const oid = idOf(n.credit_note_original_invoice);
    if (!oid || originals.has(oid) || originals.size >= MAX_ORIGINALS || stoppedBy) continue;
    await sleep(PAUSE_MS);
    const r = await get(`${base}/invoice/${oid}/`, tk);
    if (r.status === 200) originals.set(oid, r.body as Rec);
    else {
      originals.set(oid, null);
      if (r.status === 429) stoppedBy = `429 leyendo facturas originales (Retry-After: ${r.retryAfter ?? "ausente"})`;
    }
  }

  const out: string[] = [];
  out.push("# Número visible de las notas crédito en Provet (solo lectura, en serie, sin reintentos)");
  out.push(`Fecha: ${new Date().toISOString()} · base: ${new URL(base).host} · notas crédito leídas: ${notes.length} · páginas: ${pages} · originales leídas: ${originals.size}`);
  out.push(`Detenida por: ${stoppedBy ?? "—"}`, "");

  // Resumen de formas (todas las notas leídas, no solo las impresas).
  const tally = (f: (n: Rec) => string): string => {
    const m = new Map<string, number>();
    for (const n of notes) m.set(f(n), (m.get(f(n)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}: ${v}`).join(" · ");
  };
  out.push("## Resumen (todas las notas leídas)");
  out.push(`- invoice_number: ${tally((n) => shape(txt(n.invoice_number)))}`);
  out.push(`- invoice_prefix: ${tally((n) => (txt(n.invoice_prefix) === "" ? "vacío" : `«${txt(n.invoice_prefix)}»`))}`);
  out.push(`- reference_number: ${tally((n) => shape(txt(n.reference_number)))}`);
  out.push(`- status: ${tally((n) => txt(n.status) || "(sin estado)")}`);
  out.push(`- id con la misma forma que invoice_number: ${notes.filter((n) => txt(n.invoice_number) !== "" && txt(n.invoice_number) === idOf(n.url)).length} de ${notes.length}`);
  out.push("");

  out.push(`## Las ${recent.length} más recientes (compare con «Devoluciones» en Provet)`);
  out.push("| Fecha | id (URL) | invoice_number | prefijo | reference_number | estado | factura original: id | su invoice_number |");
  out.push("| :--- | ---: | ---: | :--- | ---: | :--- | ---: | ---: |");
  for (const n of recent) {
    const oid = idOf(n.credit_note_original_invoice);
    const orig = oid ? originals.get(oid) : undefined;
    out.push(
      `| ${txt(n.invoice_date).slice(0, 10) || "—"} | ${(idOf(n.url) ?? txt(n.id)) || "—"} | ${txt(n.invoice_number) || "—"} | ${txt(n.invoice_prefix) || "—"} | ${txt(n.reference_number) || "—"} | ${txt(n.status) || "—"} | ${oid ?? "—"} | ${orig ? txt(orig.invoice_number) || "—" : oid ? "(no leída)" : "—"} |`,
    );
  }
  console.log(out.join("\n"));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
