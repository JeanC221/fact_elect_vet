import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";

vi.mock("@/services/provetAuth", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetAuth")>("@/services/provetAuth");
  return { ...actual, getProvetAccessToken: vi.fn() };
});

vi.mock("@/services/provetApi", async () => {
  const actual = await vi.importActual<typeof import("@/services/provetApi")>("@/services/provetApi");
  return { ...actual, fetchCatalogItems: vi.fn() };
});

import { GET } from "./route";
import { getProvetAccessToken } from "@/services/provetAuth";
import { fetchCatalogItems, ProvetApiError } from "@/services/provetApi";
import {
  TEST_JWT_SECRET,
  EMPLOYEE_SESSION,
  anonymousRequest,
  issueSessionCookie,
  requestWithCookie,
} from "@/test/sessionRequest";

/**
 * H-16 — `GET /api/provet-catalog`. Diseño en `docs/DISENO_H16_CATALOGO.md`.
 */

let cookie: string;
beforeAll(async () => {
  process.env.JWT_SECRET = TEST_JWT_SECRET;
  cookie = await issueSessionCookie(EMPLOYEE_SESSION);
});

const raw = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  code: `C${id}`,
  name,
  type_code: 1,
  archived: false,
  hide_on_consultation: false,
  ...extra,
});

describe("GET /api/provet-catalog (H-16)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getProvetAccessToken).mockResolvedValue("tok-1");
  });

  it("rechaza sin sesión", async () => {
    const res = await GET(anonymousRequest("/api/provet-catalog"));
    expect(res.status).toBe(401);
    expect(fetchCatalogItems).not.toHaveBeenCalled();
  });

  it("basta la sesión de recepción: es solo lectura", async () => {
    vi.mocked(fetchCatalogItems).mockResolvedValue([]);
    const res = await GET(requestWithCookie("http://localhost/api/provet-catalog", cookie));
    expect(res.status).toBe(200);
  });

  it("usa el ID de Provet como `code`, NO el campo `code` de Provet", async () => {
    // La clave del mapeo guardado es el id del item (provetToQueue.ts). Si esto
    // devolviera el campo `code` (aquí "C7"), ningún mapeo existente casaría y
    // todos aparecerían sin mapear. Es la condición de cero-migración del diseño §3.
    vi.mocked(fetchCatalogItems).mockResolvedValue([raw("7", "Vacuna")] as never);
    const res = await GET(requestWithCookie("http://localhost/api/provet-catalog", cookie));
    const body = await res.json();
    expect(body.items).toEqual([{ code: "7", itemCode: "C7", name: "Vacuna", archived: false, hidden: false, typeCode: 1 }]);
  });

  it("un `code` vacío de Provet llega como itemCode null, no como cadena vacía", async () => {
    vi.mocked(fetchCatalogItems).mockResolvedValue([raw("9", "Sin código", { code: "  " })] as never);
    const body = await (await GET(requestWithCookie("http://localhost/api/provet-catalog", cookie))).json();
    expect(body.items[0].itemCode).toBeNull();
  });

  it("traslada archived y hide_on_consultation, y deja null si Provet no lo dijo", async () => {
    vi.mocked(fetchCatalogItems).mockResolvedValue([
      raw("1", "A", { archived: true }),
      raw("2", "B", { hide_on_consultation: true }),
      raw("3", "C", { archived: null, hide_on_consultation: null, type_code: null }),
    ] as never);
    const body = await (await GET(requestWithCookie("http://localhost/api/provet-catalog", cookie))).json();
    expect(body.items).toEqual([
      { code: "1", itemCode: "C1", name: "A", archived: true, hidden: false, typeCode: 1 },
      { code: "2", itemCode: "C2", name: "B", archived: false, hidden: true, typeCode: 1 },
      { code: "3", itemCode: "C3", name: "C", archived: null, hidden: null, typeCode: null },
    ]);
  });

  it("falla con 502 y código, nunca con una lista vacía disfrazada de éxito", async () => {
    // Un catálogo vacío con 200 haría que reconcileMapping borrara TODOS los
    // mapeos guardados. Es exactamente el fallo silencioso que H-16 cierra.
    vi.mocked(fetchCatalogItems).mockRejectedValue(new ProvetApiError("requests_limit", "429"));
    const res = await GET(requestWithCookie("http://localhost/api/provet-catalog", cookie));
    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error.code).toBe("requests_limit");
    expect(body.items).toBeUndefined();
  });
});
