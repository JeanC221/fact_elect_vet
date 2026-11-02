import { describe, expect, it } from "vitest";
import { PROVET_PAYMENT_METHODS } from "@/mappers/paymentMethods";

/**
 * H-17 — las formas de pago que la clínica acepta.
 *
 * Este test existe por lo que el valor ES, no por lo que hace: es una decisión
 * de negocio de la dueña, y hasta el 2026-09-22 vivía como array literal dentro
 * de `settings/mapping/page.tsx`, sin registro de quién la eligió ni cuándo.
 * Así fue como sobrevivió `Nequi/Daviplata`, una forma de pago que la clínica no
 * acepta con ese nombre.
 *
 * Si alguien cambia la lista, este test falla y le obliga a actualizar también
 * `docs/proyecto/PROJECT_REQUIREMENTS.md`. Ese es todo su propósito.
 */
describe("PROVET_PAYMENT_METHODS (H-17)", () => {
  it("son exactamente las cuatro por canal de cobro aprobadas el 2026-10-21", () => {
    expect(PROVET_PAYMENT_METHODS).toEqual([
      "Efectivo",
      "Transferencia Bancolombia",
      "Transferencia Davivienda",
      "Datáfono",
    ]);
  });

  it("no incluye `Nequi/Daviplata`: la clínica no los acepta con ese nombre", () => {
    expect(PROVET_PAYMENT_METHODS).not.toContain("Nequi/Daviplata");
    expect(PROVET_PAYMENT_METHODS).not.toContain("Nequi");
  });

  it("no tiene duplicados ni entradas vacías", () => {
    expect(new Set(PROVET_PAYMENT_METHODS).size).toBe(PROVET_PAYMENT_METHODS.length);
    expect(PROVET_PAYMENT_METHODS.every((m) => m.trim() === m && m.length > 0)).toBe(true);
  });
});
