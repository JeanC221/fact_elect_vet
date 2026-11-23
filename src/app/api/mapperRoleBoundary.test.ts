import { describe, it, expect, vi, beforeAll } from "vitest";

/**
 * Rol «mapper» (recepción + mapear ítems) — defensa en profundidad: aunque el proxy se saltara, cada handler que
 * pide `requireAdmin` niega al mapper con 403 ANTES de leer el cuerpo o tocar la base, Provet o Siigo. Y el guardado
 * del mapeo, que él sí alcanza, se queda en los ítems (`catalog-mapping/route.test.ts`). Los handlers se importan
 * tal cual; la base se simula solo para comprobar que nadie la consulta.
 */
const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock, connect: vi.fn() }) }));

import { TEST_JWT_SECRET, MAPPER_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";
import { POST as dismissPost, DELETE as dismissDelete } from "./queue-dismissals/route";
import { PUT as emissionModePut } from "./emission-mode/route";
import { POST as catalogsSyncPost } from "./catalogs/sync/route";
import { DELETE as invoiceClaimsDelete } from "./invoice-claims/route";
import { GET as auditEventsGet } from "./audit-events/route";
import { GET as usersGet, POST as usersPost } from "./settings/users/route";
import { POST as credentialsHealthPost } from "./credentials/health/route";
import { PUT as billingStartPut } from "./settings/billing-start/route";

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(MAPPER_SESSION);
});

const call = (handler: (req: never) => Promise<Response>, method: string, path: string) =>
  handler(requestWithCookie(`http://localhost${path}`, cookie, { method, headers: { "content-type": "application/json" }, body: method === "GET" || method === "DELETE" ? undefined : "{}" }) as never);

describe("el rol «mapper» no alcanza las rutas de administración", () => {
  it.each([
    ["POST /api/queue-dismissals", dismissPost, "POST", "/api/queue-dismissals"],
    ["DELETE /api/queue-dismissals", dismissDelete, "DELETE", "/api/queue-dismissals?documentKey=11260000123"],
    ["PUT /api/emission-mode", emissionModePut, "PUT", "/api/emission-mode"],
    ["POST /api/catalogs/sync", catalogsSyncPost, "POST", "/api/catalogs/sync"],
    ["DELETE /api/invoice-claims", invoiceClaimsDelete, "DELETE", "/api/invoice-claims?consultationId=1"],
    ["GET /api/audit-events", auditEventsGet, "GET", "/api/audit-events"],
    ["GET /api/settings/users", usersGet, "GET", "/api/settings/users"],
    ["POST /api/settings/users", usersPost, "POST", "/api/settings/users"],
    ["POST /api/credentials/health", credentialsHealthPost, "POST", "/api/credentials/health"],
    ["PUT /api/settings/billing-start", billingStartPut, "PUT", "/api/settings/billing-start"],
  ] as const)("%s ⇒ 403, sin consultar nada más que la auditoría", async (_name, handler, method, path) => {
    queryMock.mockClear();
    const res = await call(handler as never, method, path);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    // El evento de auditoría de la negativa se escribe después de responder; lo demás no debe consultarse.
    expect(queryMock.mock.calls.filter(([sql]) => !/audit_events/.test(String(sql)))).toEqual([]);
  });
});
