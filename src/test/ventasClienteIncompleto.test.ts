import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { provetInvoiceRawSchema, provetInvoiceRowRawSchema, provetClientRawSchema } from "@/schemas/provetApi";
import { buildCounterSaleQueue } from "@/mappers/counterSaleToQueue";
import { buildQuickEditDetailFromQueueRow } from "@/mappers/consultationQueue";
import { directEmissionBlockers, emissionBlockers, initialValues, formErrors, type Blocker } from "@/mappers/emissionEligibility";
import { SRC } from "@/test/importGraph";
import type { EmissionGate } from "@/mappers/emissionModeState";

/**
 * Plan V · V4.1 (docs/PLAN_VENTAS_MOSTRADOR.md) — a counter sale whose Provet client is incomplete (7 % have no
 * e-mail and no street [MEDIDO]): which blockers come out, and that the drawer lets the cashier complete them.
 * The app never writes to Provet: a source-level watch over every Provet service.
 *
 * Evidence gate (no new guard — this only fixes what D20/D22 already do): 1 documented: the Siigo customer needs
 * mail and address (EVIDENCIA_APIS §1.14); 2 no native Provet field replaces them; 3 the shape is measured on
 * real counter sales (7 %), not demo data; 4 nothing new can fire wrongly: no production code changes.
 */
const B = "https://api.provet.test/api/0.1";
const GATE: EmissionGate = { mode: "sandbox", modeConfirmed: true, canEmit: true, reason: "confirmed" };
const CTX = { gate: GATE, documentTypeId: 2372, sellerId: 62, fallbackItemCode: "999" };

function saleFor(client: Record<string, unknown>) {
  const invoice = provetInvoiceRawSchema.parse({
    id: "7001", url: `${B}/invoice/7001/`, status: "3", total: 30000, total_vat: 0, total_with_vat: 30000,
    consultation: null, original_consultation: null, credit_note: false, countersale: true,
    client: `${B}/client/9/`, invoice_number: "11260000999", invoice_date: "2026-11-19T15:00:00Z", modified: "2026-11-19T15:05:00Z",
  });
  const rows = [provetInvoiceRowRawSchema.parse({
    url: `${B}/invoicerow/70010/`, invoice: `${B}/invoice/7001/`, item: `${B}/item/311/`, name: "Ítem 311", quantity: 1, price: 30000, sum_total: 30000,
  })];
  const clients = [provetClientRawSchema.parse({
    id: "9", url: `${B}/client/9/`, firstname: "Ana", lastname: "Mostrador", organization_name: "", customer_type: null,
    id_number: "1020304050", vat_number: null, email: null, street_address: null, city: null, ...client,
  })];
  const [row] = buildCounterSaleQueue({ finalized: [invoice], drafts: [], clients, phones: [], rows });
  return row;
}

const codes = (bs: readonly Blocker[]) => bs.map((b) => b.code);

describe("V4.1 — cliente nuevo con datos de Provet incompletos", () => {
  it("sin correo ni calle: «Facturar» directo sale bloqueado con D20 y D22 (nunca un dato inventado)", () => {
    const row = saleFor({});
    const detail = buildQuickEditDetailFromQueueRow(row);
    expect(detail.email).toBe("");
    expect(initialValues(detail).email).toBe("");
    expect(initialValues(detail).address).toBe("");
    const blockers = directEmissionBlockers({ ...row, queueState: { state: "LISTA", message: null } as never }, { ...CTX, paymentMode: "contado" });
    expect(codes(blockers)).toEqual(expect.arrayContaining(["D20", "D22"]));
    expect(blockers.filter((b) => b.code === "D20" || b.code === "D22").every((b) => b.rowText.includes("Revisar"))).toBe(true);
  });

  it("el cajón nombra qué falta y a qué campo ir (correo, dirección, ciudad dentro del bloque fiscal)", () => {
    const detail = buildQuickEditDetailFromQueueRow(saleFor({}));
    const bs = emissionBlockers({ ...CTX, detail, values: { ...initialValues(detail), paymentMethod: "Efectivo", paidAmount: detail.total } });
    const mail = bs.find((b) => b.code === "D20");
    expect(mail).toMatchObject({ label: "correo válido", target: "qe-email" });
    const fiscal = bs.filter((b) => b.code === "D22");
    expect(fiscal.length).toBeGreaterThan(0);
    expect(fiscal.every((b) => b.fiscal === true && b.target?.startsWith("qe-"))).toBe(true);
  });

  it("el cajón deja completarlos: con correo, dirección y ciudad tecleados, D20 y D22 desaparecen", () => {
    const detail = buildQuickEditDetailFromQueueRow(saleFor({}));
    const filled = { ...initialValues(detail), paymentMethod: "Efectivo", paidAmount: detail.total, email: "ana@example.com", address: "Calle 1 # 2-3", cityKey: "bogota", fiscalResponsibility: "R-99-PN" };
    expect(formErrors(filled)).not.toHaveProperty("email");
    expect(formErrors(filled)).not.toHaveProperty("address");
    expect(codes(emissionBlockers({ ...CTX, detail, values: filled }))).toEqual([]);
  });

  it("solo falta el correo (con calle): un único bloqueo D20", () => {
    const row = saleFor({ street_address: "Calle 1 # 2-3", city: "Bogotá" });
    const detail = buildQuickEditDetailFromQueueRow(row);
    const values = { ...initialValues(detail, { defaultCity: "bogota" }), paymentMethod: "Efectivo", paidAmount: detail.total };
    expect(codes(emissionBlockers({ ...CTX, detail, values }))).toEqual(["D20"]);
  });

  it("un correo con formato inválido bloquea igual que uno vacío", () => {
    const detail = buildQuickEditDetailFromQueueRow(saleFor({ street_address: "Calle 1", city: "Bogotá", email: "sin-arroba" }));
    const values = { ...initialValues(detail, { defaultCity: "bogota" }), paymentMethod: "Efectivo", paidAmount: detail.total };
    expect(codes(emissionBlockers({ ...CTX, detail, values }))).toContain("D20");
  });
});

describe("V4.1 — la app no escribe en Provet", () => {
  const services = readdirSync(join(SRC, "services")).filter((f) => /^provet.*\.ts$/.test(f) && !f.endsWith(".test.ts"));

  it("hay servicios de Provet que vigilar", () => {
    expect(services).toEqual(expect.arrayContaining(["provetRequest.ts", "provetApi.ts", "provetCounterSales.ts", "provetInvoiceDetail.ts"]));
  });

  it("ningún servicio de Provet declara un método distinto de GET, salvo el token OAuth (provetAuth)", () => {
    for (const f of services) {
      const src = readFileSync(join(SRC, "services", f), "utf8");
      const methods = [...src.matchAll(/method:\s*["'`](\w+)["'`]/g)].map((m) => m[1]);
      if (f === "provetAuth.ts") expect(methods, f).toEqual(["POST"]);
      else expect(methods, f).toEqual([]);
    }
  });

  it("todo el tráfico de datos pasa por `provetGetJson` (solo GET) y el tercero se lee, no se escribe", () => {
    const req = readFileSync(join(SRC, "services", "provetRequest.ts"), "utf8");
    expect(req).toMatch(/export async function provetGetJson/);
    expect(req).not.toMatch(/\b(PUT|PATCH|DELETE|POST)\b/);
    for (const f of services.filter((s) => s !== "provetAuth.ts" && s !== "provetRequest.ts")) {
      expect(readFileSync(join(SRC, "services", f), "utf8"), f).not.toMatch(/fetchWithTimeout\(|\bfetch\(/);
    }
  });
});
