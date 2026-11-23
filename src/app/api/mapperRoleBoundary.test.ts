import { describe, it, expect, vi, beforeAll } from "vitest";

/**
 * Rol «mapper» — defensa en profundidad: aunque el proxy se saltara, cada handler que pide `requireSession` o
 * `requireAdmin` niega al mapper con 403 ANTES de leer el cuerpo o tocar la base, Provet o Siigo. Los handlers
 * se importan tal cual; la base se simula solo para comprobar que nadie la consulta.
 */
const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@/services/db", () => ({ getPool: () => ({ query: queryMock, connect: vi.fn() }) }));

import { TEST_JWT_SECRET, MAPPER_SESSION, issueSessionCookie, requestWithCookie } from "@/test/sessionRequest";
import { POST as invoicesPost } from "./invoices/route";
import { POST as creditNotesPost } from "./credit-notes/route";
import { POST as partialCreditNotesPost } from "./partial-credit-notes/route";
import { GET as consultationsGet } from "./consultations/route";
import { GET as queueStateGet } from "./queue-state/route";
import { GET as invoiceHistoryGet } from "./invoice-history/route";
import { POST as dismissPost, DELETE as dismissDelete } from "./queue-dismissals/route";
import { PUT as emissionModePut } from "./emission-mode/route";
import { GET as healthGet } from "./health/route";
import { POST as siigoCustomerPost } from "./siigo-customer/route";
import { POST as catalogsSyncPost } from "./catalogs/sync/route";

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(MAPPER_SESSION);
});

const call = (handler: (req: never) => Promise<Response>, method: string, path: string) =>
  handler(requestWithCookie(`http://localhost${path}`, cookie, { method, headers: { "content-type": "application/json" }, body: method === "GET" || method === "DELETE" ? undefined : "{}" }) as never);

describe("el rol «mapper» no alcanza ninguna ruta que no sea de mapeo", () => {
  it.each([
    ["POST /api/invoices", invoicesPost, "POST", "/api/invoices"],
    ["POST /api/credit-notes", creditNotesPost, "POST", "/api/credit-notes"],
    ["POST /api/partial-credit-notes", partialCreditNotesPost, "POST", "/api/partial-credit-notes"],
    ["GET /api/consultations", consultationsGet, "GET", "/api/consultations"],
    ["GET /api/queue-state", queueStateGet, "GET", "/api/queue-state"],
    ["GET /api/invoice-history", invoiceHistoryGet, "GET", "/api/invoice-history"],
    ["POST /api/queue-dismissals", dismissPost, "POST", "/api/queue-dismissals"],
    ["DELETE /api/queue-dismissals", dismissDelete, "DELETE", "/api/queue-dismissals?documentKey=11260000123"],
    ["PUT /api/emission-mode", emissionModePut, "PUT", "/api/emission-mode"],
    ["GET /api/health", healthGet, "GET", "/api/health"],
    ["POST /api/siigo-customer", siigoCustomerPost, "POST", "/api/siigo-customer"],
    ["POST /api/catalogs/sync", catalogsSyncPost, "POST", "/api/catalogs/sync"],
  ] as const)("%s ⇒ 403, sin consultar nada más que la auditoría", async (_name, handler, method, path) => {
    queryMock.mockClear();
    const res = await call(handler as never, method, path);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    // El evento de auditoría de la negativa se escribe después de responder; lo demás no debe consultarse.
    expect(queryMock.mock.calls.filter(([sql]) => !/audit_events/.test(String(sql)))).toEqual([]);
  });
});
