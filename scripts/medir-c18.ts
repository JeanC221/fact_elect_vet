/**
 * medir-c18.ts — medición READ-ONLY para el hueco 1 de C-18.
 *
 * NO emite nada, NO escribe en Postgres, NO llama a Siigo. Solo hace GET
 * contra Provet Cloud y escribe un informe en stdout.
 *
 * Responde cinco preguntas que el diseño de C-18 necesita y que el código
 * actual no puede contestar porque `provetToQueue.ts` descarta la procedencia
 * de cada fila al construir `itemsByConsultation`:
 *
 *   P1. Cada fila con `sum_total < 0`, ¿de qué `invoice` viene, y ese invoice
 *       padre es `credit_note: true` o `false`?
 *   P2. ¿Σ(filas de la factura ordinaria SOLA) == su propio `total_with_vat`?
 *       (hipótesis de Jean: "sin la NC mezclada adentro, cuadra sola")
 *   P3. ¿Alguna consulta tiene MÁS DE UNA nota crédito?
 *   P4. ¿Qué formas de negativo existen? (`quantity` negativa vs `quantity`
 *       positiva con `sum_total` negativo) — EVIDENCIA §2.8(b) y §2.8(d)
 *       documentan las dos.
 *   P5. ¿`discount_amount` sigue en cero en todo el tenant? (§2.1(e))
 *
 * DELIBERADAMENTE sin `modified__gte`: la ventana de sincronización
 * (`PROVET_SYNC_WINDOW_DAYS`) escondería filas viejas y sesgaría el conteo.
 * Esto mide el tenant entero.
 *
 * Presupuesto de rate limit (EVIDENCIA §2.10): el peso de una petición es
 * ceil(page_size / 50). Con page_size=200 cada página pesa 4, y el límite es
 * 60/min por endpoint — este script no se acerca. La barra final de la ruta
 * es obligatoria (`/invoice/`, no `/invoice`: sin ella, 301).
 *
 * Uso, desde la raíz del repo, con `.env.local` ya relleno:
 *   npx tsx --env-file=.env.local scripts/medir-c18.ts
 *
 * Variables que necesita (las mismas de la app, ya en `.env.example`):
 *   PROVET_BASE_URL, PROVET_TOKEN_URL, PROVET_CLIENT_ID, PROVET_CLIENT_SECRET
 *
 * Ninguna credencial se imprime ni se persiste.
 */

const PAGE_SIZE = 200;

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta la variable de entorno ${name}.`);
  return v;
}

/** Último segmento numérico de una URI de Provet (`/invoice/42/` -> `42`). */
function extractId(ref: unknown): string | null {
  if (typeof ref === "number") return String(ref);
  if (typeof ref !== "string" || ref.length === 0) return null;
  const parts = ref.split("/").filter(Boolean);
  const last = parts[parts.length - 1];
  return last && /^\d+$/.test(last) ? last : null;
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

/** Trae TODAS las páginas de una colección. `path` lleva barra final. */
async function fetchAll(path: string, token: string): Promise<Record<string, unknown>[]> {
  const base = requireEnv("PROVET_BASE_URL").replace(/\/$/, "");
  let url: string | null = `${base}${path}?page=1&page_size=${PAGE_SIZE}`;
  const out: Record<string, unknown>[] = [];
  let pages = 0;
  while (url) {
    const res: Response = await fetch(url, {
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    if (res.status === 429) {
      const after = Number(res.headers.get("Retry-After") ?? "5");
      console.error(`  429 en ${path} — esperando ${after}s`);
      await new Promise((r) => setTimeout(r, (Number.isFinite(after) ? after : 5) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`GET ${path} falló (HTTP ${res.status}).`);
    const json = (await res.json()) as { results?: unknown[]; next?: string | null };
    out.push(...((json.results ?? []) as Record<string, unknown>[]));
    url = json.next ?? null;
    pages++;
  }
  console.error(`  ${path} -> ${out.length} registros en ${pages} página(s)`);
  return out;
}

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v));
const round2 = (n: number): number => Math.round(n * 100) / 100;

async function main(): Promise<void> {
  console.error("Autenticando contra Provet...");
  const token = await getToken();
  console.error("Descargando tenant completo (sin filtro de ventana)...");
  const invoices = await fetchAll("/invoice/", token);
  const rows = await fetchAll("/invoicerow/", token);

  const invoiceById = new Map<string, Record<string, unknown>>();
  for (const inv of invoices) {
    const id = extractId(inv.url) ?? extractId(inv.id);
    if (id) invoiceById.set(id, inv);
  }

  const L = (s = "") => console.log(s);
  L("=".repeat(78));
  L(`C-18 — medición del hueco 1 · ${new Date().toISOString()}`);
  L(`invoices: ${invoices.length} · invoicerows: ${rows.length}`);
  L("=".repeat(78));

  // ---- P1 + P4: filas negativas, su padre, y la forma del negativo ---------
  L("");
  L("## P1/P4 — filas con sum_total < 0, su invoice padre y su forma");
  L("");
  L("| row | invoice | credit_note | consultation | original_consultation | quantity | sum_total | forma |");
  L("|---|---|---|---|---|---|---|---|");
  let negFromCN = 0;
  let negFromOrdinary = 0;
  let negOrphan = 0;
  let shapeNegQty = 0;
  let shapePosQty = 0;
  for (const r of rows) {
    const sum = num(r.sum_total);
    if (!(sum < 0)) continue;
    const rowId = extractId(r.url) ?? "?";
    const invId = extractId(r.invoice);
    const parent = invId ? invoiceById.get(invId) : undefined;
    const cn = parent ? parent.credit_note === true : null;
    const qty = num(r.quantity);
    const forma = qty < 0 ? "qty<0" : "qty>=0";
    if (qty < 0) shapeNegQty++;
    else shapePosQty++;
    if (parent === undefined) negOrphan++;
    else if (cn) negFromCN++;
    else negFromOrdinary++;
    L(
      `| #${rowId} | #${invId ?? "—"} | ${parent === undefined ? "SIN PADRE" : cn ? "**true**" : "false"} ` +
        `| ${parent ? extractId(parent.consultation) ?? "null" : "—"} ` +
        `| ${parent ? extractId(parent.original_consultation) ?? "null" : "—"} ` +
        `| ${qty} | ${sum} | ${forma} |`,
    );
  }
  L("");
  L(`**Veredicto P1:** padre credit_note=true: **${negFromCN}** · padre credit_note=false: **${negFromOrdinary}** · sin padre: ${negOrphan}`);
  L(`**Veredicto P4:** con quantity<0: **${shapeNegQty}** · con quantity>=0: **${shapePosQty}**`);
  L("");
  L("> Si `credit_note=false` es 0, la clase \"negativo dentro de la misma factura\" no existe en este tenant");
  L("> y el checkbox de C-15 no tiene ningún caso vivo que atender. Si es > 0, sí lo tiene.");

  // ---- P2: ¿cuadra cada factura ordinaria contra SUS PROPIAS filas? --------
  L("");
  L("## P2 — Σ(filas de la factura) vs su propio total_with_vat");
  L("");
  L("Hipótesis a falsificar: \"sin la NC mezclada adentro, la factura cuadra sola\".");
  L("");
  const rowsByInvoice = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) {
    const invId = extractId(r.invoice);
    if (!invId) continue;
    const list = rowsByInvoice.get(invId) ?? [];
    list.push(r);
    rowsByInvoice.set(invId, list);
  }
  L("| invoice | credit_note | consultation | original_consultation | header | Σ filas | Δ centavos | cuadra |");
  L("|---|---|---|---|---|---|---|---|");
  let cuadran = 0;
  let noCuadran = 0;
  for (const [invId, inv] of [...invoiceById.entries()].sort((a, b) => Number(a[0]) - Number(b[0]))) {
    const own = rowsByInvoice.get(invId) ?? [];
    const header = inv.total_with_vat !== undefined && inv.total_with_vat !== null ? num(inv.total_with_vat) : num(inv.total);
    const sigma = round2(own.reduce((s, r) => s + num(r.sum_total), 0));
    const delta = Math.round((sigma - header) * 100);
    const ok = delta === 0;
    if (ok) cuadran++;
    else noCuadran++;
    L(
      `| #${invId} | ${inv.credit_note === true ? "**true**" : "false"} ` +
        `| ${extractId(inv.consultation) ?? "null"} | ${extractId(inv.original_consultation) ?? "null"} ` +
        `| ${header} | ${sigma} | ${delta} | ${ok ? "sí" : "**NO**"} |`,
    );
  }
  L("");
  L(`**Veredicto P2:** cuadran **${cuadran}** · NO cuadran **${noCuadran}** de ${invoiceById.size} facturas.`);
  L("");
  L("> Cualquier fila con Δ≠0 y credit_note=false falsifica la hipótesis: esa factura NO cuadra sola");
  L("> ni siquiera sin la NC, y el descuadre tiene otra causa (candidata: el 4.45/8.90 embebido sin");
  L("> explicar de row #48/#112/#113, PROJECT_STATE \"Abierto sin numerar\").");

  // ---- P3: ¿más de una NC por consulta? -----------------------------------
  L("");
  L("## P3 — notas crédito por consulta");
  L("");
  const cnByConsultation = new Map<string, string[]>();
  for (const inv of invoices) {
    if (inv.credit_note !== true) continue;
    const cid = extractId(inv.original_consultation);
    const invId = extractId(inv.url) ?? extractId(inv.id) ?? "?";
    if (!cid) continue;
    const list = cnByConsultation.get(cid) ?? [];
    list.push(invId);
    cnByConsultation.set(cid, list);
  }
  const multi = [...cnByConsultation.entries()].filter(([, l]) => l.length > 1);
  L(`Consultas con al menos una NC: **${cnByConsultation.size}**`);
  L(`Consultas con MÁS DE UNA NC: **${multi.length}**`);
  for (const [cid, list] of multi) L(`  - consulta #${cid}: NC ${list.map((i) => `#${i}`).join(", ")}`);
  L("");
  L("> Si hay alguna con >1, el diseño \"una factura + una NC\" no alcanza y hay que decidir");
  L("> si se emite una NC por cada una o una sola consolidada. No adivinarlo.");

  // ---- P5: discount_amount ------------------------------------------------
  L("");
  L("## P5 — discount_amount en las filas");
  L("");
  const withDiscount = rows.filter((r) => {
    const d = num(r.discount_amount);
    return Number.isFinite(d) && d !== 0;
  });
  L(`Filas con discount_amount distinto de 0: **${withDiscount.length}** de ${rows.length}`);
  for (const r of withDiscount.slice(0, 20)) {
    L(`  - row #${extractId(r.url)}: discount_amount=${r.discount_amount} sum_total=${r.sum_total} qty=${r.quantity}`);
  }
  L("");
  L("> Si sigue en 0 en todo el tenant, §2.1(e) queda igual: el mecanismo del descuento en Provet");
  L("> sigue SIN VERIFICAR y la fila negativa es la única forma observada de un ajuste.");
  L("");
  L("=".repeat(78));
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});

// Fuerza a TypeScript a tratar este archivo como módulo (ver `medir-t2.ts`): sin esto su `main` choca con otro global.
export {};
