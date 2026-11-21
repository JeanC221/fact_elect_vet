import { describe, it, expect, vi, afterEach } from "vitest";
import { opaqueError, provetFailureMessage } from "./routeErrors";
import { ProvetApiError } from "./provetApi";
import { ProvetAuthError } from "./provetAuth";
import { DocumentKeyError } from "@/mappers/documentKey";

afterEach(() => vi.restoreAllMocks());

describe("opaqueError (audit 2026-11-04, F-02)", () => {
  it("answers the route's Spanish message and code, never the raw error text, and logs the error server-side", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const raw = new Error('duplicate key value violates unique constraint "invoice_claims_pkey"');
    const res = opaqueError("invoice-claims", raw, 500, "default", "No se pudo consultar las emisiones bloqueadas.");
    const json = await res.json();
    expect(res.status).toBe(500);
    expect(json).toEqual({ error: { code: "default", message: "No se pudo consultar las emisiones bloqueadas." } });
    expect(JSON.stringify(json)).not.toContain("invoice_claims_pkey");
    expect(log).toHaveBeenCalledWith("[invoice-claims]", raw);
  });
});

describe("provetFailureMessage (audit 2026-11-04, F-02)", () => {
  it("keeps the Spanish message this app wrote for a Provet error", () => {
    expect(provetFailureMessage("cola", new ProvetApiError("parse_failed", "Respuesta de Provet /x/ con formato inesperado."))).toBe(
      "Respuesta de Provet /x/ con formato inesperado.",
    );
    expect(provetFailureMessage("cola", new ProvetAuthError("missing_credentials", "Variable de entorno X no configurada."))).toBe(
      "Variable de entorno X no configurada.",
    );
  });

  it("V2.2 — keeps the Spanish text of a document-key error (names the invoices to fix in Provet) and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const err = new DocumentKeyError("La consulta 17219 tiene 2 facturas finalizadas en Provet (11260000101, 11260000102).");
    expect(provetFailureMessage("cola", err)).toBe(err.message);
    expect(log).toHaveBeenCalled();
  });

  it("replaces anything else (a bug, a TypeError) with a Spanish text and logs it", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const message = provetFailureMessage("cola", new TypeError("Cannot read properties of undefined (reading 'id')"));
    expect(message).toBe("Error inesperado al consultar Provet. Reintente; si persiste, avise al área que corresponde.");
    expect(log).toHaveBeenCalled();
  });
});
