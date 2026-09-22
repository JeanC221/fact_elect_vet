import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchCatalogItems, ProvetApiError } from "./provetApi";

/**
 * H-16 — `fetchCatalogItems`. Lo que se prueba es la URL, porque las dos
 * decisiones de diseño que importan viven ahí y en ningún otro sitio:
 *
 *  - SIN `modified__gte`. Filtrar un catálogo por fecha reproduce el defecto
 *    que H-16 elimina (diseño §6): un ítem no editado en N días saldría de
 *    `provetItems` y `reconcileMapping` borraría su mapeo.
 *  - `page_size=100`, no 1000. Con el peso documentado un 1000 cuesta 20
 *    peticiones; H-15 ya mide la cola ahogándose contra el rate limit.
 */

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

beforeEach(() => {
  process.env.PROVET_BASE_URL = "https://api.provet.test";
});
afterEach(() => {
  delete process.env.PROVET_BASE_URL;
  fetchMock.mockReset();
});

const fakeRes = (body: unknown, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    headers: { get: () => null },
  }) as unknown as Response;

const item = (id: number, extra: Record<string, unknown> = {}) => ({
  url: `https://api.provet.test/item/${id}/`,
  id,
  code: `C${id}`,
  name: `Item ${id}`,
  type_code: 1,
  archived: false,
  hide_on_consultation: false,
  polymorphic_ctype: 42,
  ...extra,
});

describe("fetchCatalogItems (H-16)", () => {
  it("pide /item/ sin ventana de fechas", async () => {
    fetchMock.mockResolvedValue(fakeRes({ count: 0, next: null, previous: null, results: [] }));
    await fetchCatalogItems("tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("/item/");
    expect(url).not.toContain("modified__gte");
  });

  it("pide con page_size=100, no con el 1000 de las rutas de la cola", async () => {
    fetchMock.mockResolvedValue(fakeRes({ count: 0, next: null, previous: null, results: [] }));
    await fetchCatalogItems("tok");
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain("page_size=100&");
    expect(url).not.toContain("page_size=1000");
  });

  it("sigue la paginación hasta el final", async () => {
    fetchMock
      .mockResolvedValueOnce(
        fakeRes({ count: 3, next: "https://api.provet.test/item/?page=2", previous: null, results: [item(1), item(2)] }),
      )
      .mockResolvedValueOnce(fakeRes({ count: 3, next: null, previous: null, results: [item(3)] }));
    const rows = await fetchCatalogItems("tok");
    expect(rows.map((r) => r.id)).toEqual(["1", "2", "3"]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("normaliza el id numérico a string — la clave del mapeo es texto", async () => {
    fetchMock.mockResolvedValue(fakeRes({ count: 1, next: null, previous: null, results: [item(74)] }));
    const [row] = await fetchCatalogItems("tok");
    expect(row.id).toBe("74");
  });

  it("deja null un archived ausente en vez de inventar false", async () => {
    const sinFlags = item(5);
    delete (sinFlags as Record<string, unknown>).archived;
    delete (sinFlags as Record<string, unknown>).hide_on_consultation;
    fetchMock.mockResolvedValue(fakeRes({ count: 1, next: null, previous: null, results: [sinFlags] }));
    const [row] = await fetchCatalogItems("tok");
    expect(row.archived).toBeNull();
    expect(row.hide_on_consultation).toBeNull();
  });

  it("propaga el 403 como error con nombre, no como catálogo vacío", async () => {
    // Si el permiso settings-items se revocara, un [] haría que reconcileMapping
    // borrara todos los mapeos. Tiene que reventar.
    fetchMock.mockResolvedValue(fakeRes({ detail: "forbidden" }, 403));
    await expect(fetchCatalogItems("tok")).rejects.toBeInstanceOf(ProvetApiError);
  });
});
