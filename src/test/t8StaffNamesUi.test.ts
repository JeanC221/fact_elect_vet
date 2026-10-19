import { describe, expect, it } from "vitest";
import { queueStateDetail } from "@/components/QueueStateBadge";
import { buildInvoiceHistory, type InvoiceHistoryEntry } from "@/mappers/invoiceHistory";
import { rowToEntry, HISTORY_ACTOR_NAMES_SQL, type InvoiceRow } from "@/services/invoiceHistoryStore";
import type { QueueStateWire } from "@/mappers/queueStateWire";

const editing = (name: string | null | undefined): QueueStateWire => ({
  state: "EN_EDICION",
  reason: "editing_elsewhere",
  message: "Abierta en otro puesto (Empleado)",
  canBill: true,
  editing: { mine: false, role: "employee", until: "2026-10-13T15:00:00.000Z", name },
} as unknown as QueueStateWire);

describe("T8 8.14 — «En edición por <nombre>»", () => {
  it("shows the name of the other person", () => {
    expect(queueStateDetail(editing("Ana Pérez"))).toBe("En edición por Ana Pérez");
  });
  it("falls back to the role message without a name", () => {
    expect(queueStateDetail(editing(null))).toBe("Abierta en otro puesto (Empleado)");
    expect(queueStateDetail(editing(undefined))).toBe("Abierta en otro puesto (Empleado)");
  });
});

describe("T8 8.14 — «Emitida por»/«Anulada por»", () => {
  const base: InvoiceHistoryEntry = {
    invoiceId: "i1", cufe: "c", status: "Annulled", consultationId: "1", paymentMethod: "Efectivo", emittedAt: new Date(),
  };
  it("carries the names from the row to the view-model", () => {
    const entry = rowToEntry({ emitted_by_name: "Ana", annulled_by_name: "Luis" } as unknown as InvoiceRow);
    expect(entry.emittedByName).toBe("Ana");
    expect(entry.annulledByName).toBe("Luis");
    const [row] = buildInvoiceHistory([{ ...base, ...entry, emittedAt: base.emittedAt }], []);
    expect(row.emittedByName).toBe("Ana");
    expect(row.annulledByName).toBe("Luis");
  });
  it("previous rows have no names (the table renders «—»)", () => {
    const entry = rowToEntry({ emitted_by_name: null } as unknown as InvoiceRow);
    expect(entry.emittedByName).toBeUndefined();
    expect(entry.annulledByName).toBeUndefined();
  });
  it("selects display_name only, by subquery on the FK columns", () => {
    expect(HISTORY_ACTOR_NAMES_SQL).toContain("invoices.emitted_by");
    expect(HISTORY_ACTOR_NAMES_SQL).toContain("invoices.annulled_by");
    expect(HISTORY_ACTOR_NAMES_SQL).not.toMatch(/email|password/);
  });
});

describe("M.6b — who is emitting", () => {
  const proc = (reason: "emitting" | "annulling", extra: Record<string, unknown> = {}) =>
    ({ state: "EN_PROCESO", reason, message: reason === "emitting" ? "Emitiéndose" : "Anulación en curso", ...extra }) as never;

  it("«Emitiendo · Andrea · desde HH:MM»", () => {
    expect(queueStateDetail(proc("emitting", { attemptName: "Andrea", since: "2026-10-19T15:42:00Z" }))).toBe("Emitiendo · Andrea · desde 10:42");
    expect(queueStateDetail(proc("annulling", { attemptName: "Andrea" }))).toBe("Anulando · Andrea");
  });

  it("without a name the server's message stands", () => {
    expect(queueStateDetail(proc("emitting", { since: "2026-10-19T15:42:00Z" }))).toBe("Emitiéndose desde 10:42");
  });
});
