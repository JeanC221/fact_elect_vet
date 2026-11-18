/**
 * medir-motivos-nc-siigo.ts — medición de SOLO LECTURA en Siigo (producción) para el Plan NC (P-NC2):
 * ¿qué notas crédito existen en Siigo y con qué motivo? Provet no guarda el motivo DIAN (EVIDENCIA §1.23); lo único
 * que lo puede tener son las NC ya creadas en Siigo (por la app o a mano por el contador).
 *
 * Preguntas: (1) ¿el listado `GET /v1/credit-notes` trae `reason`? (2) si sí, ¿cuántas NC por motivo y por mes?
 * (3) ¿cuántas NC hay en Siigo frente a las 66 de Provet en 12 meses?
 *
 * Solo GET (más `POST /auth`). Serie, sin reintentos, pausa de 1 s, tope de páginas. NO escribe, NO llama a Provet.
 * PRIVACIDAD: imprime recuentos y NOMBRES de campos, nunca valores de texto, nombres, documentos ni importes.
 *
 *   npx tsx --env-file=.env.local scripts/medir-motivos-nc-siigo.ts [--dias=365] | Out-File -Encoding utf8 medicion-motivos-nc.txt
 */

import { siigoApiBaseUrl } from "../src/services/siigoConfig";

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const MAX_PAGES = 40;
const PAGE_SIZE = 100;
const PAUSE_MS = 1_000;

async function http(method: "GET" | "POST", path: string, headers: Record<string, string>, body?: unknown) {
  if (method !== "GET" && path !== "/auth") throw new Error(`Bloqueado: ${method} ${path} no es de solo lectura.`);
  const res = await fetch(`${siigoApiBaseUrl()}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* sin JSON */
  }
  return { status: res.status, json, retryAfter: res.headers.get("retry-after") };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

async function main(): Promise<void> {
  const days = Number(process.argv.find((a) => a.startsWith("--dias="))?.slice(7)) || 365;
  const partnerId = env("SIIGO_PARTNER_ID");
  const auth = await http("POST", "/auth", { "Partner-Id": partnerId }, { username: env("SIIGO_USERNAME"), access_key: env("SIIGO_ACCESS_KEY") });
  const token = isRec(auth.json) && typeof auth.json.access_token === "string" ? auth.json.access_token : null;
  if (auth.status !== 200 || !token) throw new Error(`POST /auth respondió HTTP ${auth.status}.`);
  const h = { "Partner-Id": partnerId, Authorization: `Bearer ${token}` };

  const start = ymd(new Date(Date.now() - days * 86_400_000));
  const end = ymd(new Date(Date.now() + 86_400_000));
  const notes: Rec[] = [];
  let stoppedBy: string | null = null;
  let pages = 0;
  for (let page = 1; page <= MAX_PAGES; page++) {
    if (page > 1) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const r = await http("GET", `/v1/credit-notes?created_start=${start}&created_end=${end}&page=${page}&page_size=${PAGE_SIZE}`, h);
    if (r.status !== 200) {
      stoppedBy = r.status === 429 ? `429 en la página ${page} (Retry-After: ${r.retryAfter ?? "ausente"})` : `HTTP ${r.status} en la página ${page}`;
      break;
    }
    const results = isRec(r.json) && Array.isArray(r.json.results) ? r.json.results.filter(isRec) : [];
    notes.push(...results);
    pages++;
    if (results.length < PAGE_SIZE) break;
    if (page === MAX_PAGES) stoppedBy = `tope de ${MAX_PAGES} páginas alcanzado (faltan NC)`;
  }

  const keys = new Set<string>();
  const byMonth = new Map<string, Map<string, number>>();
  const reasons = new Map<string, number>();
  let withReason = 0;
  for (const n of notes) {
    Object.keys(n).forEach((k) => keys.add(k));
    const reason = n.reason === undefined || n.reason === null ? "(sin campo reason)" : String(n.reason);
    if (reason !== "(sin campo reason)") withReason++;
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    const m = String(n.date ?? "").slice(0, 7) || "(sin fecha)";
    const row = byMonth.get(m) ?? new Map<string, number>();
    row.set(reason, (row.get(reason) ?? 0) + 1);
    byMonth.set(m, row);
  }

  console.log("# NC en Siigo producción (solo lectura, en serie, sin reintentos)");
  console.log(`Fecha: ${new Date().toISOString()} · created ${start} → ${end} (${days} d) · páginas: ${pages} · NC leídas: ${notes.length}`);
  console.log(`Detenida por: ${stoppedBy ?? "—"}`);
  console.log(`Campos del listado: ${[...keys].sort().join(", ") || "(ninguna NC)"}`);
  console.log(`NC con campo \`reason\`: ${withReason} de ${notes.length}`);
  console.log("\n| Motivo | NC |\n| :--- | ---: |");
  for (const [k, v] of [...reasons].sort()) console.log(`| ${k} | ${v} |`);
  console.log("\n| Mes | Motivos (cuántas) |\n| :--- | :--- |");
  for (const [m, row] of [...byMonth].sort()) console.log(`| ${m} | ${[...row].sort().map(([k, v]) => `${k}: ${v}`).join(" · ")} |`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
