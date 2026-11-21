/**
 * medir-nc-parcial.ts — medición READ-ONLY del signo de las líneas de NC parciales de venta de mostrador.
 * Pregunta (hallazgo de V8.8): la NC 22379 trae `sum_total` NO negativo con cantidad negativa. ¿Es positivo o cero?
 * ¿El total de cabecera tiene el mismo signo? ¿`credited_invoicerow` apunta a una fila de la factura original?
 * Solo GET (más el POST del token OAuth2). No escribe nada. Tope: 40 llamadas.
 *
 * PRIVACIDAD: imprime solo ids que usted pasa, signos, importes de línea, cantidades y booleanos. Nunca nombres,
 * documentos, correos ni teléfonos. Revise la salida antes de pegarla.
 *
 * Uso (PowerShell, desde la raíz, con credenciales de PRODUCCIÓN de Provet en `.env.local`):
 *   npx tsx --env-file=.env.local scripts/medir-nc-parcial.ts [--nc=22379,18383,19760,25977] | Out-File -Encoding utf8 medicion-nc-parcial.txt
 * `medicion-*.txt` está en .gitignore. Después: borrar las credenciales de producción de `.env.local`.
 */

export {};

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const out: string[] = [];
const L = (s = "") => out.push(s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const BUDGET = 40;
let calls = 0;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}
const relId = (v: unknown): string | null => {
  if (v == null) return null;
  const m = String(v).trim().match(/\/(\d+)\/?$/);
  return m ? m[1] : /^\d+$/.test(String(v).trim()) ? String(v).trim() : null;
};
const sign = (v: unknown): string => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isNaN(n) ? "ausente" : n < 0 ? "negativo" : n > 0 ? "POSITIVO" : "CERO";
};
const show = (v: unknown): string => (v == null ? "null" : String(v));

async function getToken(): Promise<string> {
  calls++;
  const res = await fetch(requireEnv("PROVET_TOKEN_URL"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: requireEnv("PROVET_CLIENT_ID"), client_secret: requireEnv("PROVET_CLIENT_SECRET") }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Token de Provet: HTTP ${res.status}.`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("La respuesta del token no trae access_token.");
  return data.access_token;
}

async function get(url: string, token: string): Promise<{ status: number; json: unknown }> {
  if (calls >= BUDGET) throw new Error(`Presupuesto de Provet (${BUDGET}) agotado.`);
  calls++;
  await sleep(1_100);
  const res = await fetch(url, { headers: { Accept: "application/json", Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status, json };
}

const rowsOf = async (base: string, token: string, invoiceId: string): Promise<Rec[]> => {
  const r = await get(`${base}/invoicerow/?invoice__in=${invoiceId}&page_size=50`, token);
  return r.status === 200 && isRec(r.json) && Array.isArray(r.json.results) ? r.json.results.filter(isRec) : [];
};

async function main(): Promise<void> {
  const arg = process.argv.slice(2).find((a) => a.startsWith("--nc="))?.slice(5) ?? "22379,18383,19760,25977";
  const ids = arg.split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
  if (ids.length === 0 || ids.length > 8) throw new Error("--nc: de 1 a 8 ids numéricos.");
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  const token = await getToken();
  L(`# medir-nc-parcial — ${ids.length} NC`);

  for (const id of ids) {
    L("");
    L(`## NC ${id}`);
    const head = await get(`${base}/invoice/${id}/`, token);
    if (head.status !== 200 || !isRec(head.json)) {
      L(`  GET /invoice/${id}/ → HTTP ${head.status} (no se pudo leer)`);
      continue;
    }
    const nc = head.json;
    const origId = relId(nc.credit_note_original_invoice);
    L(`  credit_note=${show(nc.credit_note)} · status=${show(nc.status)} · countersale=${show(nc.countersale)} · original=${origId ?? "SIN ENLACE"}`);
    L(`  cabecera total_with_vat=${show(nc.total_with_vat)} (${sign(nc.total_with_vat)}) · total_vat=${show(nc.total_vat)}`);

    const ncRows = await rowsOf(base, token, id);
    L(`  filas de la NC: ${ncRows.length}`);
    const origRows = origId ? await rowsOf(base, token, origId) : [];
    const origById = new Map(origRows.map((r) => [relId(r.url) ?? "", r]));
    const origHead = origId ? await get(`${base}/invoice/${origId}/`, token) : null;
    const orig = origHead && origHead.status === 200 && isRec(origHead.json) ? origHead.json : null;
    if (orig) L(`  original: credit_note=${show(orig.credit_note)} · countersale=${show(orig.countersale)} · total_with_vat=${show(orig.total_with_vat)} (${sign(orig.total_with_vat)}) · filas=${origRows.length}`);

    ncRows.forEach((r, i) => {
      const credited = relId(r.credited_invoicerow);
      const target = credited ? origById.get(credited) : undefined;
      L(`  fila ${i + 1}: quantity=${show(r.quantity)} (${sign(r.quantity)}) · sum_total=${show(r.sum_total)} (${sign(r.sum_total)}) · sum_vat=${show(r.sum_vat)} · price=${show(r.price)}`);
      L(`    credited_invoicerow=${credited ?? "AUSENTE"} · apunta a fila de la original: ${credited ? (target ? "SÍ" : "NO") : "n/a"}`);
      if (target) L(`    fila original: quantity=${show(target.quantity)} · sum_total=${show(target.sum_total)} · |NC| ≤ original: ${Math.abs(Number(r.sum_total)) <= Math.abs(Number(target.sum_total))}`);
    });
    const sumRows = ncRows.reduce((s, r) => s + (Number(r.sum_total) || 0), 0);
    L(`  Σ sum_total filas=${sumRows} · cabecera=${show(nc.total_with_vat)} · coinciden en valor absoluto: ${Math.abs(sumRows) === Math.abs(Number(nc.total_with_vat))}`);
  }
  L("");
  L(`Llamadas a Provet: ${calls}/${BUDGET}`);
  console.log(out.join("\n"));
}

main().catch((e) => {
  console.error(`ERROR: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
