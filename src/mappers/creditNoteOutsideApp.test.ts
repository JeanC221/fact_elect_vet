import { describe, it, expect } from "vitest";
import { provetInvoiceRawSchema } from "@/schemas/provetApi";
import { isInvoicedBeforeAppStart } from "@/mappers/creditNoteOutsideApp";

const B = "https://provet.example/api/0.1";
const START = new Date("2026-11-10T00:00:00Z");
const inv = (over: Record<string, unknown>) =>
  provetInvoiceRawSchema.parse({ id: 50, url: `${B}/invoice/50/`, status: 3, credit_note: false, countersale: false, consultation: `${B}/consultation/7/`, invoice_date: "2026-11-01T10:00:00-05:00", ...over });

describe("isInvoicedBeforeAppStart", () => {
  it("finalized invoice before the start → true", () => {
    expect(isInvoicedBeforeAppStart([inv({})], START)).toBe(true);
  });
  it("finalized at/after the start → false", () => {
    expect(isInvoicedBeforeAppStart([inv({ invoice_date: "2026-11-12T10:00:00-05:00" })], START)).toBe(false);
  });
  it("unreadable or date-only invoice_date → false (fail closed)", () => {
    expect(isInvoicedBeforeAppStart([inv({ invoice_date: "2026-11-01" })], START)).toBe(false);
    expect(isInvoicedBeforeAppStart([inv({ invoice_date: undefined })], START)).toBe(false);
  });
  it("no start saved → false", () => {
    expect(isInvoicedBeforeAppStart([inv({})], null)).toBe(false);
    expect(isInvoicedBeforeAppStart([inv({})], undefined)).toBe(false);
  });
  it("no ordinary invoice, or a draft → false", () => {
    expect(isInvoicedBeforeAppStart([], START)).toBe(false);
    expect(isInvoicedBeforeAppStart([inv({ status: 1 })], START)).toBe(false);
  });
  it("any ordinary invoice after the start → false; exactly at the start is the app's", () => {
    const late = inv({ id: 51, url: `${B}/invoice/51/`, invoice_date: "2026-11-12T10:00:00-05:00" });
    expect(isInvoicedBeforeAppStart([inv({}), late], START)).toBe(false);
    expect(isInvoicedBeforeAppStart([inv({ invoice_date: "2026-11-10T00:00:00Z" })], START)).toBe(false);
  });
});
