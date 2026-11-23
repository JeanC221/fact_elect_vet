import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GLOSARIO } from "./glosario";
import { roleLabel } from "@/mappers/staffUsersView";

const src = (p: string): string => readFileSync(`src/${p}`, "utf8");

describe("UX7 — glosario único", () => {
  it("los términos fijos", () => {
    expect(GLOSARIO.devolucion(7729)).toBe("Devolución #7729");
    expect(GLOSARIO.avisarRecepcion).toBe("Avise a Administración");
    expect(roleLabel("admin")).toBe("Administración");
  });

  it("ninguna cadena de la app (salvo la ayuda, UX8) dice «área que corresponde»", () => {
    for (const f of ["services/errorTranslator.ts", "mappers/queueState.ts", "components/QueueStateBadge.tsx", "app/login/page.tsx"]) {
      expect(src(f)).not.toContain("área que corresponde");
    }
  });

  it("G-07/G-08/C-04/C-11: un nombre por objeto", () => {
    expect(src("mappers/creditNoteQueueView.ts")).toContain(GLOSARIO.resultadoSinConfirmar);
    expect(src("components/QueueStateBadge.tsx")).toContain(GLOSARIO.descartadaYaEnSiigo);
    expect(src("mappers/queueReasonView.ts")).toContain(GLOSARIO.posibleFactura);
    expect(src("components/ConsultationQueue.tsx")).toContain(GLOSARIO.colaTitulo);
    expect(src("components/QueueTable.tsx")).toContain(GLOSARIO.colaColumnaProvet);
    expect(src("components/DrawerPaymentLedger.tsx")).toContain(GLOSARIO.medioDePago);
    expect(src("components/PaymentMapping.tsx")).toContain(GLOSARIO.medioDePagoProvet);
    expect(src("app/settings/credentials/page.tsx")).toContain(GLOSARIO.llavesSiigo);
    expect(src("components/DrawerDataAlerts.tsx")).toContain(GLOSARIO.seccionCatalogo);
  });
});
