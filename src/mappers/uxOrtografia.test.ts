import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as t from "@/mappers/uxOrtografia";
import { mappingText } from "@/mappers/rowBlockNote";
import { stalePendingErrorMessage } from "@/mappers/stalePendingAdmin";
import { PaymentMapping } from "@/components/PaymentMapping";
import { CredentialsForm } from "@/components/CredentialsForm";
import { buildPaymentMappingRows } from "@/mappers/catalogMapping";
import type { SiigoPaymentType } from "@/schemas/siigo";
import fs from "node:fs";

const src = (p: string) => fs.readFileSync(p, "utf8");

describe("UX9 · ortografía y concordancia", () => {
  it("G-13: habla de la cuenta, no del nombre", () => {
    expect(t.accountDeactivatedText("Juan")).toBe("La cuenta de Juan quedó desactivada y sus sesiones se cerraron.");
    expect(t.accountReactivatedText("Juan")).toBe("La cuenta de Juan quedó activa de nuevo.");
    expect(src("src/hooks/useStaffUsers.ts")).toContain("accountDeactivatedText");
  });
  it("C-06: singular y plural", () => {
    expect(t.openInProvetNote(1)).toContain("pasa sola");
    expect(t.openInProvetNote(2)).toContain("Las ventas siguen abiertas");
    expect(t.openInProvetNote(2)).toContain("pasan solas");
  });
  it("C-07: «1 consulta sincronizada»", () => {
    expect(t.syncedToastText(1)).toBe("1 consulta sincronizada desde Provet");
    expect(t.syncedToastText(3)).toBe("3 consultas sincronizadas desde Provet");
    expect(src("src/app/page.tsx")).toContain("syncedToastText");
  });
  it("C-08: «Falta mapear N productos» y el pronombre concuerda", () => {
    expect(mappingText(1)).toBe("Falta mapear 1 producto");
    expect(mappingText(3)).toBe("Falta mapear 3 productos");
    expect(t.unmappedBadgeTitle(1)).toContain("mapearlo antes");
    expect(t.unmappedBadgeTitle(2)).toContain("2 ítems no tienen");
    expect(t.unmappedBadgeTitle(2)).toContain("mapearlos antes");
  });
  it("AJ-03: «No se pudieron…» en las cuatro pantallas", () => {
    expect(stalePendingErrorMessage(500)).toBe("No se pudieron buscar los pendientes antiguos.");
    for (const f of ["src/components/HealthCheckStatus.tsx", "src/components/StalePendingPanel.tsx", "src/app/api/credit-note-claims/route.ts"]) {
      expect(src(f)).not.toMatch(/No se pudo (revisar las conexiones|buscar los pendientes|consultar las notas)/);
    }
    expect(src("src/app/api/credit-note-claims/route.ts")).toContain("No se pudieron consultar las notas crédito bloqueadas");
  });
  it("CR-02: «Ya está en el servidor»", () => {
    const html = renderToStaticMarkup(createElement(CredentialsForm, { initialMode: "sandbox", configuredMap: { partnerId: true, username: true }, onSave: () => undefined, onTestConnection: async () => "ok" as const }));
    expect(html).toContain("Ya está en el servidor");
    expect(html).not.toContain("Configurada");
  });
  it("CA-05: tipo de pago inactivo en masculino", () => {
    const types = [{ id: 2, name: "Crédito 30", type: "Cartera", active: false }] as SiigoPaymentType[];
    const rows = buildPaymentMappingRows(["Fiado"], types, [{ provetMethod: "Fiado", siigoPaymentTypeId: 2 }]);
    const html = renderToStaticMarkup(createElement(PaymentMapping, { rows, siigoPaymentTypes: types, onSelect: () => {} }));
    expect(html).toContain("Está inactivo en Siigo Nube: emitir con él fallará.");
    expect(html).not.toContain("inactiva");
  });
});
