import { describe, it, expect } from "vitest";
import {
  decideDianTransition,
  formatStampErrors,
  nextCheckAt,
  STAMP_ERRORS_MAX_CHARS,
  STAMP_ERRORS_UNREADABLE,
  type DianDocumentKind,
  type DianStampRead,
} from "./dianStatus";
import type { InvoiceStatus } from "@/mappers/consultationQueue";

const stamp = (statusRaw: string | null, extra: Partial<Exclude<DianStampRead, "absent">> = {}): DianStampRead => ({
  statusRaw, cufe: null, cude: null, ...extra,
});
const decide = (current: InvoiceStatus, s: DianStampRead, kind: DianDocumentKind = "invoice") =>
  decideDianTransition({ current, kind, stamp: s });

describe("decideDianTransition — table of AUDIT_REPORT §10.1-C", () => {
  it.each<InvoiceStatus>(["Draft", "Rejected"])("%s + Accepted with CUFE → write accepted with that CUFE", (current) => {
    expect(decide(current, stamp("Accepted", { cufe: "CUFE-1" }))).toEqual({ write: "accepted", code: "accepted", cufe: "CUFE-1" });
  });

  it.each([null, "", "   "])("Accepted without CUFE (%j) on an invoice → anomaly, no write", (cufe) => {
    expect(decide("Draft", stamp("Accepted", { cufe, cude: "CUDE-ONLY" }))).toEqual({
      write: null, code: "accepted_without_cufe", anomaly: true,
    });
  });

  it("Rejected → Accepted without CUFE (corrected in Siigo Nube) → anomaly, never a blank CUFE", () => {
    expect(decide("Rejected", stamp("Accepted", { cufe: " " }))).toEqual({ write: null, code: "accepted_without_cufe", anomaly: true });
  });

  it("a credit note is accepted with its CUDE, or with a CUFE when Siigo names it so", () => {
    expect(decide("Draft", stamp("Accepted", { cude: "CUDE-1" }), "credit_note")).toEqual({ write: "accepted", code: "accepted", cufe: "CUDE-1" });
    expect(decide("Draft", stamp("Accepted", { cufe: "CUFE-2" }), "partial_credit_note")).toEqual({ write: "accepted", code: "accepted", cufe: "CUFE-2" });
    expect(decide("Draft", stamp("Accepted", { cude: " ", cufe: "CUFE-3" }), "credit_note")).toMatchObject({ cufe: "CUFE-3" });
    expect(decide("Draft", stamp("Accepted"), "credit_note")).toEqual({ write: null, code: "accepted_without_cufe", anomaly: true });
  });

  it("the written identifier is trimmed", () => {
    expect(decide("Draft", stamp("Accepted", { cufe: "  abc  " }))).toMatchObject({ cufe: "abc" });
  });

  it("Draft + Rejected → write rejected; Rejected + Rejected → no write", () => {
    expect(decide("Draft", stamp("Rejected"))).toEqual({ write: "rejected", code: "rejected" });
    expect(decide("Rejected", stamp("Rejected"))).toEqual({ write: null, code: "already_rejected" });
  });

  it.each<InvoiceStatus>(["Draft", "Rejected"])("%s + Draft → no write (a corrected document may sit as draft before resend)", (current) => {
    expect(decide(current, stamp("Draft"))).toEqual({ write: null, code: "still_draft" });
  });

  it.each([null, "", "accepted", "ACCEPTED", " Accepted", "Rejected ", "Pending", "Sent", "Annulled"])(
    "unknown status %j → no write, never inferred",
    (raw) => {
      expect(decide("Draft", stamp(raw, { cufe: "CUFE" }))).toEqual({ write: null, code: "unknown_status" });
      expect(decide("Rejected", stamp(raw, { cufe: "CUFE" }))).toEqual({ write: null, code: "unknown_status" });
    },
  );

  it.each<InvoiceStatus>(["Draft", "Rejected", "Accepted"])("absent stamp on %s → no write", (current) => {
    expect(decide(current, "absent")).toEqual({ write: null, code: "stamp_absent" });
  });

  it("Accepted row: Rejected or Draft read → anomaly, no write", () => {
    expect(decide("Accepted", stamp("Rejected"))).toEqual({ write: null, code: "regression_on_accepted", anomaly: true });
    expect(decide("Accepted", stamp("Draft"))).toEqual({ write: null, code: "regression_on_accepted", anomaly: true });
  });

  it("Accepted row: Accepted again or unknown → no write, no anomaly", () => {
    expect(decide("Accepted", stamp("Accepted", { cufe: "OTHER" }))).toEqual({ write: null, code: "already_accepted" });
    expect(decide("Accepted", stamp("Accepted"))).toEqual({ write: null, code: "already_accepted" });
    expect(decide("Accepted", stamp("Pending"))).toEqual({ write: null, code: "unknown_status" });
  });

  it.each([stamp("Accepted", { cufe: "C", cude: "D" }), stamp("Rejected"), stamp("Draft"), stamp("x"), "absent" as const])(
    "Annulled is never written over (%j)",
    (s) => {
      for (const kind of ["invoice", "credit_note", "partial_credit_note"] as const) {
        expect(decide("Annulled", s, kind)).toEqual({ write: null, code: "annulled_final" });
      }
    },
  );

  it("an unknown current status (corrupt row) throws instead of deciding", () => {
    expect(() => decide("Borrador" as InvoiceStatus, stamp("Accepted", { cufe: "C" }))).toThrow(/estado actual/);
  });
});

const EMITTED = new Date("2026-10-06T10:00:00.000Z");
const MIN = 60_000;
const H = 60 * MIN;
const D = 24 * H;
const at = (ms: number) => new Date(EMITTED.getTime() + ms);
const next = (status: InvoiceStatus, lastCheckedAt: Date | null, now: Date, statusChangedAt: Date | null = null) =>
  nextCheckAt({ emittedAt: EMITTED, lastCheckedAt, statusChangedAt, status, now });

describe("nextCheckAt — calendar of §10.1-E", () => {
  it("Draft never checked → due 5 min after emission", () => {
    expect(next("Draft", null, at(MIN))).toEqual(at(5 * MIN));
  });

  it.each([
    [5 * MIN, 15 * MIN],
    [15 * MIN, H],
    [H, 6 * H],
    [6 * H, D],
    [D, 2 * D],
  ])("Draft last checked at +%i ms → next point +%i ms", (last, due) => {
    expect(next("Draft", at(last), at(last))).toEqual(at(due));
  });

  it("the schedule follows the last check, not a counter: a manual check moves it, a missed pass does not stack", () => {
    expect(next("Draft", at(4 * MIN), at(4 * MIN))).toEqual(at(5 * MIN));
    expect(next("Draft", at(20 * MIN), at(20 * MIN))).toEqual(at(H));
    // A pass that was down: checked once at +7 h, the next point is +24 h, not the missed +1 h.
    expect(next("Draft", at(7 * H), at(7 * H))).toEqual(at(D));
  });

  it("Draft stops being a candidate at 72 h from emission, whatever was checked", () => {
    expect(next("Draft", at(2 * D), at(2 * D))).toBeNull();
    expect(next("Draft", null, at(72 * H - 1))).toEqual(at(5 * MIN));
    expect(next("Draft", null, at(72 * H))).toBeNull();
    expect(next("Draft", null, at(4 * D))).toBeNull();
  });

  it("Rejected in the POST (no change time): 24 h after emission, then 24 h after each check", () => {
    expect(next("Rejected", null, at(H))).toEqual(at(D));
    expect(next("Rejected", at(3 * D + 5 * MIN), at(3 * D + 5 * MIN))).toEqual(at(4 * D + 5 * MIN));
  });

  it("Rejected later: the 30 days run from the change to Rejected, not from emission", () => {
    const changed = at(70 * H);
    expect(next("Rejected", changed, changed, changed)).toEqual(at(94 * H));
    expect(next("Rejected", at(70 * H + 29 * D - 1), at(70 * H + 29 * D), changed)).toEqual(at(70 * H + 30 * D - 1));
    expect(next("Rejected", at(70 * H + 29 * D), at(70 * H + 29 * D), changed)).toBeNull();
    expect(next("Rejected", at(70 * H + 20 * D), at(70 * H + 30 * D), changed)).toBeNull();
  });

  it.each<InvoiceStatus>(["Accepted", "Annulled"])("%s is final → null", (status) => {
    expect(next(status, null, at(MIN))).toBeNull();
  });

  it("invalid inputs throw instead of scheduling", () => {
    const base = { emittedAt: EMITTED, lastCheckedAt: null, statusChangedAt: null, status: "Draft" as const, now: at(MIN) };
    expect(() => nextCheckAt({ ...base, emittedAt: new Date("x") })).toThrow();
    expect(() => nextCheckAt({ ...base, now: new Date("x") })).toThrow();
    expect(() => nextCheckAt({ ...base, lastCheckedAt: new Date("x") })).toThrow();
    expect(() => nextCheckAt({ ...base, status: "Rejected", statusChangedAt: new Date("x") })).toThrow();
    expect(() => nextCheckAt({ ...base, status: "Borrador" as InvoiceStatus })).toThrow();
  });
});

describe("formatStampErrors — permissive, text for a person only", () => {
  it("1. plain text", () => {
    expect(formatStampErrors("  Regla FAD06: NIT inválido ")).toBe("Regla FAD06: NIT inválido");
  });
  it("2. array of texts", () => {
    expect(formatStampErrors(["Error A", " ", "Error B"])).toBe("Error A\nError B");
  });
  it("3. array of objects with message (and code when present)", () => {
    expect(formatStampErrors([{ code: "FAD06", message: "NIT inválido" }, { message: "Fecha" }])).toBe("FAD06: NIT inválido\nFecha");
  });
  it("4. array of objects with description", () => {
    expect(formatStampErrors([{ description: "Sin resolución" }])).toBe("Sin resolución");
  });
  it("5. array of objects with only a code", () => {
    expect(formatStampErrors([{ code: "FAU04" }, { code: 99 }])).toBe("FAU04\n99");
  });
  it("Siigo's documented error envelope {Status, Errors:[{Code, Message}]} (PascalCase)", () => {
    expect(formatStampErrors({ Status: 400, Errors: [{ Code: "FAD06", Message: "NIT inválido", Params: ["x"] }] })).toBe("FAD06: NIT inválido");
    expect(formatStampErrors([{ Code: "FAU04", Description: "Sin resolución" }])).toBe("FAU04: Sin resolución");
    expect(formatStampErrors({ errors: ["uno", "dos"] })).toBe("uno\ndos");
  });
  it("a single object with message is read like a one-element array", () => {
    expect(formatStampErrors({ code: "X", message: "Y" })).toBe("X: Y");
  });

  it("unknown shape → fixed message plus the keys that came, never the values", () => {
    const out = formatStampErrors({ Errors: [{ Detail: "dato del cliente 123" }], Status: 400 });
    expect(out).toBe(`${STAMP_ERRORS_UNREADABLE} (claves: Errors, Status, Detail)`);
    expect(out).not.toContain("123");
    expect(formatStampErrors([{ Detail: "secreto" }, { Other: 1 }])).toBe(`${STAMP_ERRORS_UNREADABLE} (claves: Detail, Other)`);
  });
  it.each([null, undefined, 42, true, "", "   ", [], [""]])("nothing readable (%j) → fixed message", (v) => {
    expect(formatStampErrors(v)).toBe(STAMP_ERRORS_UNREADABLE);
  });

  it("truncates to 2000 code points, without splitting a surrogate pair", () => {
    const long = formatStampErrors("é".repeat(1999) + "😀😀");
    expect(Array.from(long)).toHaveLength(STAMP_ERRORS_MAX_CHARS);
    expect(long.endsWith("…")).toBe(true);
    expect(long).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(formatStampErrors("a".repeat(2000))).toBe("a".repeat(2000));
  });
  it("strips NUL and control characters (Postgres text rejects NUL), keeps newlines", () => {
    expect(formatStampErrors("a\u0000b\u0007c\nd")).toBe("a b c\nd");
  });
  it("caps the key list of an unknown shape", () => {
    const obj = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    expect(formatStampErrors(obj)).toBe(`${STAMP_ERRORS_UNREADABLE} (claves: ${Array.from({ length: 10 }, (_, i) => `k${i}`).join(", ")}, +20 sin listar)`);
  });
  it("keys that look like data (a NIT, a name, non-ASCII) are counted, never echoed", () => {
    const out = formatStampErrors({ "900123456-7": "x", "Juan Pérez": "y", ["a".repeat(39) + "😀"]: 1, Status: 400 });
    expect(out).toBe(`${STAMP_ERRORS_UNREADABLE} (claves: Status, +3 sin listar)`);
  });
});
