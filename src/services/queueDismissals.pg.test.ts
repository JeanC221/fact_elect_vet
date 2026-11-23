import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { Pool } from "pg";
import type { DismissRow } from "@/mappers/queueDismissal";
import { createEmissionSchema, queueDismissalsScript } from "@/test/pgRouteHarness";
import { TEST_JWT_SECRET, ADMIN_SESSION, FIXTURE_STAFF_IDS, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";

/**
 * Plan V · V3.2 — descarte y restauración sobre el SQL REAL de V3.1
 * (`docs/sql/SQL_V_descartes.sql`) en un Postgres real
 * (`TEST_PG_URL=postgres://… npx vitest run queueDismissals.pg`); se omite sin él.
 * Fija: idempotencia (primera persona y fecha), restaurar y volver a
 * descartar en la misma fila, carreras entre puestos (un solo «fresh», las
 * CHECK de V3.1 nunca se violan), el cruce de la cola (DESCARTADA ↔ PENDIENTE,
 * un claim manda) y la ruta de punta a punta con su fila de `audit_events`.
 */
const url = process.env.TEST_PG_URL;
const SCHEMA = "tv32_queue_dismissals";
const pool = url ? new Pool({ connectionString: url, max: 12, idleTimeoutMillis: 0, options: `-c search_path=${SCHEMA}` }) : undefined;
const { audit } = vi.hoisted(() => ({ audit: { inflight: [] as Promise<unknown>[] } }));
vi.mock("@/services/db", () => ({ getPool: () => pool }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => {
    audit.inflight.push(task());
  },
}));

const { dismissQueueRow: dismissOrBlocked, restoreQueueRow, assertNotDismissed } = await import("./queueDismissals");
/** V3.2's cases read the row; V3.3's `{ blockedBy }` (a claim) is compared whole with `toEqual`, so the narrowing is test-only. */
const dismissQueueRow = (key: string, userId: string) => dismissOrBlocked(key, userId) as Promise<DismissRow | undefined>;
const { readQueueState } = await import("./queueStateStore");
const { crossQueueState } = await import("./queueStateCross");
const { createDeadline } = await import("./httpTimeout");
const route = await import("@/app/api/queue-dismissals/route");

const ANDREA = FIXTURE_STAFF_IDS.admin; // descartar y volver a la lista: solo administración
const JEAN = FIXTURE_STAFF_IDS.employee; // otra persona del fixture, solo para la carrera entre dos
const STAFF = [
  { id: ANDREA, name: "Andrea" },
  { id: JEAN, name: "Jean" },
];

async function stateOf(key: string) {
  const { states } = await crossQueueState([key], null, createDeadline(10_000), () => null, "test");
  return states?.get(key);
}

describe.skipIf(!url)("queue dismissals on Postgres (V3.2)", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    process.env.JWT_SECRET = TEST_JWT_SECRET;
    await createEmissionSchema(pool!, SCHEMA, STAFF);
    await pool!.query(`
      CREATE TABLE ${SCHEMA}.consultation_edit_locks (
        consultation_id text PRIMARY KEY, editing_by text NOT NULL, editing_role text NOT NULL,
        editing_since timestamptz NOT NULL DEFAULT now(), editing_until timestamptz NOT NULL,
        editing_user_id uuid REFERENCES ${SCHEMA}.staff_users (id))`);
    await pool!.query(queueDismissalsScript(SCHEMA));
  });
  afterEach(async () => {
    await Promise.allSettled(audit.inflight.splice(0));
  });
  afterAll(async () => {
    await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
    await pool?.end();
  });

  it("descartar: fila nueva con la persona y la hora del servidor; el cruce la ve DESCARTADA", async () => {
    const key = "11260000001";
    expect(await stateOf(key)).toMatchObject({ state: "PENDIENTE" });
    const row = await dismissQueueRow(key, ANDREA);
    expect(row).toEqual({ dismissed_at: expect.any(Date), dismissed_name: "Andrea", fresh: true });
    expect(await stateOf(key)).toEqual({ state: "DESCARTADA", reason: null, message: "Descartada por Andrea", since: row!.dismissed_at });
  });

  it("descartar de nuevo (otra persona) no reescribe: la primera persona y fecha se conservan", async () => {
    const key = "11260000002";
    const first = await dismissQueueRow(key, ANDREA);
    const again = await dismissQueueRow(key, JEAN);
    expect(again).toEqual({ dismissed_at: first!.dismissed_at, dismissed_name: "Andrea", fresh: false });
  });

  it("restaurar ⇒ vuelve a PENDIENTE; restaurar otra vez es idempotente; volver a descartar reescribe la misma fila", async () => {
    const key = "11260000003";
    await dismissQueueRow(key, ANDREA);
    const restored = await restoreQueueRow(key, JEAN);
    expect(restored).toEqual({ restored_at: expect.any(Date), fresh: true });
    expect(await stateOf(key)).toMatchObject({ state: "PENDIENTE", reason: null });
    expect(await restoreQueueRow(key, ANDREA)).toEqual({ restored_at: restored!.restored_at, fresh: false });
    const back = await dismissQueueRow(key, JEAN);
    expect(back).toMatchObject({ dismissed_name: "Jean", fresh: true });
    const { rows } = await pool!.query(`SELECT dismissed_by, restored_at, restored_by FROM queue_dismissals WHERE document_key = $1`, [key]);
    expect(rows).toEqual([{ dismissed_by: JEAN, restored_at: null, restored_by: null }]);
  });

  it("restaurar una factura nunca descartada ⇒ nada (404 en la ruta) y no crea fila", async () => {
    expect(await restoreQueueRow("11260000004", ANDREA)).toBeUndefined();
    const { rows } = await pool!.query(`SELECT count(*)::int AS n FROM queue_dismissals WHERE document_key = '11260000004'`);
    expect(rows[0].n).toBe(0);
  });

  it("carrera: 8 puestos descartan la misma factura a la vez ⇒ exactamente un «fresh», todos ven la misma fecha y persona", async () => {
    const key = "11260000005";
    const people = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? ANDREA : JEAN));
    const results = await Promise.all(people.map((p) => dismissQueueRow(key, p)));
    expect(results.filter((r) => r!.fresh)).toHaveLength(1);
    const winner = results.find((r) => r!.fresh)!;
    for (const r of results) expect(r).toMatchObject({ dismissed_at: winner.dismissed_at, dismissed_name: winner.dismissed_name });
  });

  it("carrera: descartes y restauraciones mezclados nunca violan las CHECK de V3.1 y el cruce siempre da un estado", async () => {
    const key = "11260000006";
    await dismissQueueRow(key, ANDREA);
    for (let round = 0; round < 20; round++) {
      const ops = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? restoreQueueRow(key, JEAN) : dismissQueueRow(key, ANDREA)));
      await expect(Promise.all(ops)).resolves.toHaveLength(12);
      expect(["DESCARTADA", "PENDIENTE"]).toContain((await stateOf(key))?.state);
    }
  });

  it("un claim manda sobre el descarte: una factura emitida y descartada se ve FACTURADO", async () => {
    const key = "11260000007";
    // V3.3 refuses to dismiss an emitted invoice, so the (older) dismissal is written straight to the table.
    await pool!.query(`INSERT INTO queue_dismissals (document_key, dismissed_by) VALUES ($1, $2)`, [key, ANDREA]);
    await pool!.query(`INSERT INTO invoice_claims (consultation_id, status, idempotency_key, invoice_id) VALUES ($1, 'emitted', 'k7', 'inv-7')`, [key]);
    const snap = await readQueueState([key], null, createDeadline(10_000));
    expect(snap.rows.get(key)!.dismissal).toMatchObject({ name: "Andrea" });
    expect(await stateOf(key)).toMatchObject({ state: "FACTURADO", invoiceId: "inv-7" });
  });

  it.each(["pending", "emitted", "unknown", "annulling"])("V3.3 — claim %s ⇒ no descarta (blockedBy) y no escribe fila", async (status) => {
    const key = `1126000${["pending", "emitted", "unknown", "annulling"].indexOf(status) + 2000}`;
    await pool!.query(`INSERT INTO invoice_claims (consultation_id, status, idempotency_key) VALUES ($1, $2, 'k')`, [key, status]);
    expect(await dismissQueueRow(key, ANDREA)).toEqual({ blockedBy: status });
    const { rows } = await pool!.query(`SELECT count(*)::int AS n FROM queue_dismissals WHERE document_key = $1`, [key]);
    expect(rows[0].n).toBe(0);
  });

  it("V3.3 — claim annulled ⇒ se puede descartar (volver a facturar a mano es legítimo)", async () => {
    const key = "11260003000";
    await pool!.query(`INSERT INTO invoice_claims (consultation_id, status, idempotency_key) VALUES ($1, 'annulled', 'k')`, [key]);
    expect(await dismissQueueRow(key, ANDREA)).toMatchObject({ dismissed_name: "Andrea", fresh: true });
  });

  it("V3.3 — assertNotDismissed: sin descarte pasa; descartada lanza 409 con el nombre; restaurada pasa", async () => {
    const key = "11260003001";
    await expect(assertNotDismissed(key)).resolves.toBeUndefined();
    await dismissQueueRow(key, JEAN);
    await expect(assertNotDismissed(key)).rejects.toMatchObject({ status: 409, code: "queue_row_dismissed", message: expect.stringContaining("por Jean") });
    await restoreQueueRow(key, ANDREA);
    await expect(assertNotDismissed(key)).resolves.toBeUndefined();
  });

  it("claves que no son de factura (consulta-, borrador-) nunca coinciden con un descarte", async () => {
    const snap = await readQueueState(["consulta-5321", "borrador-77"], null, createDeadline(10_000));
    expect(snap.rows.get("consulta-5321")).not.toHaveProperty("dismissal");
    expect(snap.rows.get("borrador-77")).not.toHaveProperty("dismissal");
  });

  it("ruta de punta a punta: POST y DELETE con sesión escriben la fila y su evento de auditoría con la persona", async () => {
    const key = "11260000008";
    const cookie = await issueSessionCookie(ADMIN_SESSION);
    const post = await route.POST(
      requestWithCookie("http://localhost/api/queue-dismissals", cookie, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ documentKey: key }),
      }),
    );
    expect(post.status).toBe(200);
    expect(await post.json()).toMatchObject({ documentKey: key, dismissedBy: "Andrea", alreadyDismissed: false });
    const del = await route.DELETE(requestWithCookie(`http://localhost/api/queue-dismissals?documentKey=${key}`, cookie, { method: "DELETE" }));
    expect(del.status).toBe(200);
    await Promise.all(audit.inflight.splice(0));
    const { rows } = await pool!.query(
      `SELECT event, outcome, code, consultation_id, actor_role, actor_user_id, detail FROM audit_events WHERE consultation_id = $1 ORDER BY id`,
      [key],
    );
    expect(rows).toEqual([
      { event: "queue.dismiss", outcome: "ok", code: "dismissed", consultation_id: key, actor_role: "admin", actor_user_id: ANDREA, detail: null },
      { event: "queue.restore", outcome: "ok", code: "restored", consultation_id: key, actor_role: "admin", actor_user_id: ANDREA, detail: null },
    ]);
  });
});
