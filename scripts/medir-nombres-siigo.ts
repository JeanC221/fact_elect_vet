/**
 * medir-nombres-siigo.ts — medición de SOLO LECTURA (cajón «Facturar», aviso «Cliente existente · nombre distinto»).
 * Pregunta: con los clientes REALES de las consultas recientes de Provet y sus terceros REALES de Siigo,
 * ¿cuántos nombres marca `customerDifferences` como «distinto» y cuáles son falsos positivos (misma persona o
 * empresa escrita distinto)? Sirve para ajustar la regla `sameName` (`src/mappers/siigoCustomerNotice.ts`) con datos.
 *
 * Mismo camino que la app: `fetchConsultations` + `fetchClientsByIds` (Provet), `clientName`/`inferIdentification`,
 * `customerLookupDocument` + `lookupSiigoCustomer` (Siigo, `GET /v1/customers?identification=…&branch_office=0`) y
 * `customerDifferences`. SOLO GET (más los POST de token de Provet y de Siigo). NO escribe en Siigo, Provet ni la
 * base. En serie, pausa de 1 s entre consultas a Siigo, sin reintentos; un 429 detiene la medición.
 *
 * PRIVACIDAD: por defecto imprime SOLO recuentos y la forma de los nombres (nº de palabras, persona/empresa).
 * Con --detalle imprime además cada par «Provet ↔ Siigo» que se marca, para ajustar la regla: son datos personales
 * reales. Envíe la salida a /medicion-nombres.txt (fuera de git, .gitignore), revísela y pegue aquí solo lo que
 * haga falta (o anonimice). Nunca imprime documentos, correos ni teléfonos.
 *
 * Credenciales de producción de Provet y Siigo en `.env.local` (PROVET_*, SIIGO_USERNAME, SIIGO_ACCESS_KEY,
 * SIIGO_PARTNER_ID). Ciérrese la app antes (el cupo de Provet es por cliente API).
 *
 *   npx tsx --env-file=.env.local scripts/medir-nombres-siigo.ts [--dias=30] [--max=60] [--detalle] > medicion-nombres.txt
 *   (todos los clientes de la ventana: --max=1000; ≈ 1 s por cliente)
 */

import { getProvetAccessToken } from "../src/services/provetAuth";
import { fetchClientsByIds, fetchConsultations } from "../src/services/provetApi";
import { clientName, extractId, inferIdentification, queueCustomer } from "../src/mappers/provetToQueue";
import { customerDifferences } from "../src/mappers/siigoCustomerNotice";
import { customerLookupDocument, lookupSiigoCustomer } from "../src/services/siigoCustomerLookup";
import { siigoApiBaseUrl } from "../src/services/siigoConfig";

const PAUSE_MS = 1_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const arg = (name: string): string | undefined => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => process.argv.includes(`--${name}`);
const env = (n: string): string => {
  const v = process.env[n];
  if (!v) throw new Error(`Falta la variable de entorno ${n}.`);
  return v;
};
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const L = (s = "") => console.log(s);

class RateLimited extends Error {}

async function siigoGetter(): Promise<(path: string) => Promise<unknown>> {
  const partnerId = env("SIIGO_PARTNER_ID");
  const auth = await fetch(`${siigoApiBaseUrl()}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Partner-Id": partnerId },
    body: JSON.stringify({ username: env("SIIGO_USERNAME"), access_key: env("SIIGO_ACCESS_KEY") }),
    signal: AbortSignal.timeout(30_000),
  });
  const authBody = (await auth.json().catch(() => null)) as { access_token?: unknown } | null;
  if (auth.status !== 200 || typeof authBody?.access_token !== "string") throw new Error(`POST /auth respondió HTTP ${auth.status}.`);
  const headers = { "Partner-Id": partnerId, Authorization: `Bearer ${authBody.access_token}` };
  return async (path) => {
    if (!path.startsWith("/v1/customers?")) throw new Error(`Bloqueado: ${path} no es la consulta de terceros.`);
    const res = await fetch(`${siigoApiBaseUrl()}${path}`, { method: "GET", headers, signal: AbortSignal.timeout(30_000) });
    if (res.status === 429) throw new RateLimited("Siigo respondió 429.");
    if (res.status !== 200) throw new Error(`GET respondió HTTP ${res.status}.`);
    return res.json();
  };
}

async function main(): Promise<void> {
  const dias = arg("dias");
  if (dias) process.env.PROVET_SYNC_WINDOW_DAYS = dias; // `syncWindowDays()` lo lee al pedir la ventana
  const max = Number(arg("max") ?? 60);
  const detalle = flag("detalle");

  const token = await getProvetAccessToken();
  const consultations = await fetchConsultations(token);
  const clients = await fetchClientsByIds(consultations.map((c) => extractId(c.client)), token);
  const byId = new Map(clients.map((c) => [String(c.id), c]));

  // Un cliente por documento (varias consultas del mismo cliente no repiten la consulta a Siigo).
  const seen = new Set<string>();
  const targets: { name: string; email: string; document: string; company: boolean }[] = [];
  for (const con of consultations) {
    const client = byId.get(extractId(con.client) ?? "");
    if (!client) continue;
    const customer = queueCustomer(client);
    const { type, number } = inferIdentification(client, customer);
    const document = customerLookupDocument(number, type === "NIT");
    if (!document || seen.has(document)) continue;
    seen.add(document);
    targets.push({ name: clientName(client), email: client.email?.trim() ?? "", document, company: type === "NIT" });
  }

  L(`# Medición de nombres Provet ↔ Siigo (${new Date().toISOString().slice(0, 10)})`);
  L(`Consultas leídas: ${consultations.length} · clientes distintos con documento consultable: ${targets.length} · se consultan como máximo ${max} (≈ ${Math.ceil(Math.min(max, targets.length) / 60)} min).`);

  const get = await siigoGetter();
  const c = { asked: 0, notFound: 0, found: 0, same: 0, flagged: 0, unavailable: 0, noEmailSiigo: 0, emailDiffers: 0, provetNoEmail: 0 };
  const flaggedRows: { company: boolean; provet: string; siigo: string }[] = [];
  let stopped: string | null = null;

  for (const t of targets.slice(0, max)) {
    c.asked++;
    try {
      const read = await lookupSiigoCustomer(t.document, get);
      if (read.kind === "none") c.notFound++;
      else {
        c.found++;
        const diffs = customerDifferences({ name: t.name, email: t.email }, read);
        const diff = diffs.find((d) => d.field === "name");
        // Igual que `drawerCustomerView`: sin correo en Siigo no se cuenta como «correo distinto».
        if (read.emails.length === 0) c.noEmailSiigo++;
        else if (!t.email) c.provetNoEmail++;
        else if (diffs.some((d) => d.field === "email")) c.emailDiffers++;
        if (diff) {
          c.flagged++;
          flaggedRows.push({ company: t.company, provet: t.name, siigo: read.name });
        } else c.same++;
      }
    } catch (err) {
      const cause = (err as { cause?: unknown }).cause;
      if (cause instanceof RateLimited) {
        stopped = "429 de Siigo: medición detenida (no se reintenta).";
        break;
      }
      c.unavailable++;
    }
    if (c.asked % 25 === 0) console.error(`  ... ${c.asked}/${Math.min(max, targets.length)}`);
    await sleep(PAUSE_MS);
  }

  L();
  L("## Resultado");
  L(`- Consultados en Siigo: ${c.asked} · no existen (cliente nuevo): ${c.notFound} · no se pudo leer: ${c.unavailable}`);
  L(`- Existen en Siigo: ${c.found} → mismo nombre: ${c.same} · MARCADOS «nombre distinto»: ${c.flagged}`);
  if (stopped) L(`- ${stopped}`);
  if (c.found > 0) L(`- Tasa de marcado entre los que existen: ${((c.flagged / c.found) * 100).toFixed(1)} %`);
  L(`- Correo (de los que existen): sin correo en Siigo ${c.noEmailSiigo} · Provet sin correo ${c.provetNoEmail} · correo de Provet distinto de todos los de Siigo ${c.emailDiffers} (no se imprimen correos)`);
  L();
  L("## Forma de los marcados (sin nombres)");
  for (const r of flaggedRows) L(`- ${r.company ? "empresa" : "persona"}: Provet ${words(r.provet)} palabra(s) · Siigo ${words(r.siigo)} palabra(s)`);
  if (detalle) {
    L();
    L("## Pares marcados (DATOS PERSONALES: no subir a git ni al chat completos)");
    for (const r of flaggedRows) L(`- ${r.company ? "empresa" : "persona"}: «${r.provet}» ↔ «${r.siigo}»`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
