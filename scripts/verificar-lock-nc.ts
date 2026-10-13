/**
 * C-19 — verificación de atomicidad de `credit_note_claims` contra un
 * Postgres REAL, no un fake. Ejecuta el código de producción
 * (`acquireCreditNoteClaim`, `acquireAnnulmentClaim`) en carreras.
 *
 * Qué prueba, con latencia aleatoria inyectada entre sentencias para forzar
 * entrelazados:
 *   A. Dos NC parciales distintas contra la misma factura, cuya suma supera el
 *      total → nunca pasan las dos (tope acumulado).
 *   B. NC parcial vs. anulación total (C-10) sobre la misma factura → nunca
 *      pasan las dos (mutex compartido).
 *   C. La misma NC de Provet desde dos dispositivos → exactamente una.
 *
 * SOLO contra una base local desechable. Se niega a correr contra cualquier
 * host que no sea localhost/127.0.0.1: crea y borra el schema `c19_verify`.
 *
 *   VERIFY_PG_URL=postgres://postgres@127.0.0.1:55432/postgres npx tsx scripts/verificar-lock-nc.ts
 *
 * Sale con código 1 si alguna carrera deja pasar a los dos.
 */
import { Pool, type PoolClient } from "pg";

const url = process.env.VERIFY_PG_URL;
if (!url) throw new Error("Falta VERIFY_PG_URL.");
const host = new URL(url).hostname;
if (host !== "127.0.0.1" && host !== "localhost") {
  throw new Error(`Me niego a correr contra ${host}: este script crea y borra tablas. Solo localhost.`);
}

const ITERATIONS = Number(process.env.VERIFY_ITERATIONS ?? 60);
const SCHEMA = "c19_verify";
const real = new Pool({ connectionString: url, max: 10, options: `-c search_path=${SCHEMA}` });
const jitter = () => new Promise<void>((r) => setTimeout(r, Math.floor(Math.random() * 15)));

/** A pool whose transaction clients pause randomly around every statement. */
const jitteryPool = {
  query: (text: string, params?: unknown[]) => real.query(text, params),
  connect: async () => {
    const client: PoolClient = await real.connect();
    return {
      query: async (text: string, params?: unknown[]) => {
        await jitter();
        const res = await client.query(text, params);
        await jitter();
        return res;
      },
      release: () => client.release(),
    };
  },
};
(globalThis as unknown as { __pgPool: unknown }).__pgPool = jitteryPool;

async function setup() {
  await real.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA};`);
  // invoice_claims: DDL real de Supabase (doc "DDL"/"DDL2" del Project).
  await real.query(`
    CREATE TABLE ${SCHEMA}.invoice_claims (
      consultation_id text PRIMARY KEY,
      status          text NOT NULL DEFAULT 'pending',
      invoice_id      text,
      idempotency_key text NOT NULL,
      claimed_at      timestamptz NOT NULL DEFAULT now(),
      resolved_at     timestamptz,
      last_error      text
    );`);
  // credit_note_claims: el SQL que se entrega en docs/DISENO_NOTA_CREDITO.md §4.
  await real.query(`
    CREATE TABLE ${SCHEMA}.credit_note_claims (
      provet_credit_note_id    text PRIMARY KEY,
      original_consultation_id text NOT NULL,
      siigo_invoice_id         text NOT NULL,
      status                   text NOT NULL DEFAULT 'pending',
      siigo_credit_note_id     text,
      dian_reason              smallint NOT NULL,
      idempotency_key          text NOT NULL,
      amount_cents             bigint NOT NULL CHECK (amount_cents > 0),
      claimed_at               timestamptz NOT NULL DEFAULT now(),
      resolved_at              timestamptz,
      last_error               text
    );`);
}

async function reset() {
  await real.query(`TRUNCATE ${SCHEMA}.credit_note_claims, ${SCHEMA}.invoice_claims`);
  await real.query(`INSERT INTO ${SCHEMA}.invoice_claims (consultation_id, status, invoice_id, idempotency_key) VALUES ('7', 'emitted', 'INV-1', 'K')`);
}

async function main() {
  const { acquireCreditNoteClaim } = await import("../src/services/creditNoteClaims");
  const { acquireAnnulmentClaim } = await import("../src/services/invoiceClaims");
  await setup();

  const nc = (id: string, amountCents: number) =>
    acquireCreditNoteClaim({
      provetCreditNoteId: id, consultationId: "7", siigoInvoiceId: "INV-1", dianReason: 1,
      idempotencyKey: `K${id}`, amountCents, invoiceTotalCents: 30000, actorUserId: null,
    });
  const ok = (p: Promise<unknown>) => p.then(() => true, () => false);

  let a = 0, b = 0, c = 0, bNcWins = 0, bAnnulWins = 0;
  for (let i = 0; i < ITERATIONS; i++) {
    await reset();
    const [x, y] = await Promise.all([ok(nc("60", 20000)), ok(nc("61", 20000))]);
    if (x && y) a++;

    await reset();
    const [n, an] = await Promise.all([ok(nc("60", 10000)), ok(acquireAnnulmentClaim("7", "INV-1", null))]);
    if (n && an) b++;
    if (n && !an) bNcWins++;
    if (an && !n) bAnnulWins++;

    await reset();
    const [p, q] = await Promise.all([ok(nc("60", 10000)), ok(nc("60", 10000))]);
    if (p === q) c++;
  }
  const sum = await real.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.credit_note_claims`);
  void sum;
  console.log(`iteraciones: ${ITERATIONS}`);
  console.log(`A. dos NC que suman más que la factura, ambas aceptadas: ${a}`);
  console.log(`B. NC parcial + anulación total, ambas aceptadas: ${b}  (ganó NC: ${bNcWins}, ganó anulación: ${bAnnulWins})`);
  console.log(`C. misma NC desde dos dispositivos, resultado distinto de "exactamente una": ${c}`);
  await real.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await real.end();
  if (a || b || c) {
    console.log("FALLA: hay carreras que dejan pasar a los dos.");
    process.exit(1);
  }
  console.log("OK: ninguna carrera dejó pasar a los dos.");
}

main().catch(async (e) => {
  console.error(e);
  await real.end().catch(() => undefined);
  process.exit(1);
});
