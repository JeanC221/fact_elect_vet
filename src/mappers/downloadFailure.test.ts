import { describe, expect, it } from "vitest";
import { downloadFailureHint } from "@/mappers/downloadFailure";

describe("downloadFailureHint — qué decir cuando falla un PDF o un XML", () => {
  it("aceptada: el aviso de siempre", () => {
    expect(downloadFailureHint("Accepted", "pdf")).toBe("Intente de nuevo en un minuto.");
  });
  it("esperando respuesta: el PDF puede no estar listo hasta que la DIAN acepte; sin prometer", () => {
    const t = downloadFailureHint("Draft", "pdf");
    expect(t).toContain("Intente de nuevo en un minuto.");
    expect(t).toContain("puede no estar listo");
    expect(t).toContain("Siigo Nube");
  });
  it("rechazada y anulada: remite a Siigo Nube", () => {
    expect(downloadFailureHint("Rejected", "pdf")).toContain("Siigo Nube");
    expect(downloadFailureHint("Annulled", "pdf")).toContain("Siigo Nube");
  });
  it("estado desconocido (la fila ya no está en la página): el aviso de siempre", () => {
    expect(downloadFailureHint(undefined, "pdf")).toBe("Intente de nuevo en un minuto.");
  });
});
