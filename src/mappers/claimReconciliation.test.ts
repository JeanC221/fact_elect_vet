import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { DOCUMENT_SEEN, decideClaim, type ClaimScan, type DecisionClaim, type DecisionOptions } from "./claimReconciliation";
import { ambiguousEmissionMessage } from "@/services/claimReconciliationStore";

const NOW = new Date("2026-10-05T12:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

const claim = (extra: Partial<DecisionClaim> = {}): DecisionClaim => ({
  status: "pending",
  invoiceId: "inv-0",
  lastError: null,
  attemptStartedAt: minAgo(60),
  attemptStartReliable: true,
  absentCount: 0,
  firstAbsentAt: null,
  ...extra,
});

const ON: DecisionOptions = { autoRelease: true, minAgeMin: 15, absentGapMin: 10 };
const OFF: DecisionOptions = { ...ON, autoRelease: false };

const ABSENT: ClaimScan = { kind: "absent" };
/** A second absent scan, the first one `gap` minutes ago. */
const second = (gap: number, extra: Partial<DecisionClaim> = {}) => claim({ absentCount: 1, firstAbsentAt: minAgo(gap), ...extra });

const FAILURES = [
  ["truncated", "truncated"],
  ["timeout", "error"],
  ["http", "error"],
  ["budget", "error"],
  ["claim_changed", "claim_changed"],
] as const;

describe("decideClaim — §8.2-D, one test per row", () => {
  it.each(["pending", "unknown"] as const)("%s + 1 invoice → emitted", (status) => {
    expect(decideClaim(claim({ status }), { kind: "invoice_found", invoiceId: "inv-1" }, NOW, OFF)).toEqual({
      action: { kind: "close_invoice", invoiceId: "inv-1" },
      code: "emitted",
    });
  });

  it.each(["pending", "unknown"] as const)("%s + > 1 → unknown with the count (never picks one)", (status) => {
    expect(decideClaim(claim({ status }), { kind: "ambiguous", count: 3 }, NOW, ON)).toEqual({
      action: { kind: "mark_ambiguous", count: 3 },
      code: "ambiguous",
    });
  });

  it.each(["pending", "unknown"] as const)("%s + absent, 1st time → absent", (status) => {
    expect(decideClaim(claim({ status }), ABSENT, NOW, ON)).toEqual({ action: { kind: "record_absent" }, code: "absent" });
  });

  it("absent < 10 min after the 1st → absent, not released", () => {
    expect(decideClaim(second(9), ABSENT, NOW, ON)).toEqual({ action: { kind: "record_absent" }, code: "absent" });
  });

  it.each(["pending", "unknown"] as const)("%s + absent, 2nd time ≥ 10 min → released (on) / absent_proven (off)", (status) => {
    expect(decideClaim(second(10, { status }), ABSENT, NOW, ON)).toEqual({ action: { kind: "release" }, code: "released" });
    expect(decideClaim(second(10, { status }), ABSENT, NOW, OFF)).toEqual({ action: { kind: "record_absent" }, code: "absent_proven" });
  });

  it("annulling + Accepted credit note → annulled", () => {
    expect(
      decideClaim(claim({ status: "annulling" }), { kind: "credit_note_found", creditNoteId: "nc-1", creditNoteStatus: "Accepted" }, NOW, OFF),
    ).toEqual({ action: { kind: "close_annulment", creditNoteId: "nc-1", invoiceId: "inv-0", creditNoteStatus: "Accepted" }, code: "annulled" });
  });

  it.each(["Rejected", "Draft", undefined])("annulling + credit note %s → annulment_unconfirmed (4.9)", (creditNoteStatus) => {
    expect(
      decideClaim(claim({ status: "annulling" }), { kind: "credit_note_found", creditNoteId: "nc-1", creditNoteStatus }, NOW, ON),
    ).toEqual({ action: { kind: "close_annulment", creditNoteId: "nc-1", invoiceId: "inv-0", creditNoteStatus }, code: "annulment_unconfirmed" });
  });

  it("annulling + > 1 credit notes → ambiguous (the store keeps the state)", () => {
    expect(decideClaim(claim({ status: "annulling" }), { kind: "ambiguous", count: 2 }, NOW, ON).code).toBe("ambiguous");
  });

  it("annulling + absent proven → annulment_released (on) / absent_proven (off)", () => {
    expect(decideClaim(second(30, { status: "annulling" }), ABSENT, NOW, ON)).toEqual({ action: { kind: "release" }, code: "annulment_released" });
    expect(decideClaim(second(30, { status: "annulling" }), ABSENT, NOW, OFF)).toEqual({ action: { kind: "record_absent" }, code: "absent_proven" });
  });

  it.each(["pending", "unknown", "annulling"] as const)("%s + truncated/timeout/no-2xx/budget/claim_changed → check only", (status) => {
    for (const [reason, code] of FAILURES) {
      // Even with a proven streak and auto-release on: an error never decides anything.
      expect(decideClaim(second(60, { status }), { kind: "failed", reason }, NOW, ON)).toEqual({ action: { kind: "check" }, code });
    }
  });

  it("annulling with a reason (T11) → not_eligible, whatever the scan", () => {
    const withReason = second(60, { status: "annulling", lastError: "La DIAN rechazó la nota crédito" });
    for (const scan of [ABSENT, { kind: "credit_note_found", creditNoteId: "nc", creditNoteStatus: "Accepted" } as const]) {
      expect(decideClaim(withReason, scan, NOW, ON)).toEqual({ action: { kind: "check" }, code: "not_eligible" });
    }
  });
});

describe("decideClaim — release guards", () => {
  it("1 absence (this one) never releases, however old the attempt", () => {
    expect(decideClaim(claim({ attemptStartedAt: minAgo(60 * 24 * 30) }), ABSENT, NOW, ON).action.kind).toBe("record_absent");
  });

  it("a count without its first-absence time is not proof", () => {
    expect(decideClaim(claim({ absentCount: 5, firstAbsentAt: null }), ABSENT, NOW, ON).code).toBe("absent");
  });

  it("a first-absence time without a recorded absence is not proof", () => {
    expect(decideClaim(claim({ absentCount: 0, firstAbsentAt: minAgo(600) }), ABSENT, NOW, ON).code).toBe("absent");
  });

  it("a first absence in the future (clock skew) is not proof", () => {
    expect(decideClaim(second(-30), ABSENT, NOW, ON).code).toBe("absent");
  });

  it("autoRelease off never releases, for any claim or scan", () => {
    const scans: ClaimScan[] = [ABSENT, { kind: "ambiguous", count: 2 }, ...FAILURES.map(([reason]) => ({ kind: "failed", reason }) as const)];
    for (const status of ["pending", "unknown", "annulling"] as const) {
      for (const scan of scans) {
        expect(decideClaim(second(600, { status, absentCount: 50 }), scan, NOW, OFF).action.kind).not.toBe("release");
      }
    }
  });

  it.each(["pending", "unknown", "annulling"] as const)(
    "%s with an unreliable start (§H 6.1) + absent → never counts or releases",
    (status) => {
      for (const options of [ON, OFF]) {
        for (const c of [claim({ status }), second(600, { status, absentCount: 9 })]) {
          expect(decideClaim({ ...c, attemptStartReliable: false }, ABSENT, NOW, options)).toEqual({
            action: { kind: "check" },
            code: "unreliable_start",
          });
        }
      }
    },
  );

  it("an unreliable start still closes a found document (no fiscal risk)", () => {
    const unreliable = claim({ attemptStartReliable: false });
    expect(decideClaim(unreliable, { kind: "invoice_found", invoiceId: "inv" }, NOW, ON).code).toBe("emitted");
    expect(
      decideClaim({ ...unreliable, status: "annulling" }, { kind: "credit_note_found", creditNoteId: "nc", creditNoteStatus: "Accepted" }, NOW, ON).code,
    ).toBe("annulled");
  });

  it("an attempt younger than minAgeMin (P3) → not_eligible, even with a found document", () => {
    const young = second(30, { attemptStartedAt: minAgo(14) });
    expect(decideClaim(young, ABSENT, NOW, ON)).toEqual({ action: { kind: "check" }, code: "not_eligible" });
    expect(decideClaim(young, { kind: "invoice_found", invoiceId: "inv" }, NOW, ON).code).toBe("not_eligible");
  });

  it("age is strictly older than minAgeMin, like the lease's `attempt_started_at < now() - minAge`", () => {
    expect(decideClaim(claim({ attemptStartedAt: minAgo(15) }), ABSENT, NOW, ON).code).toBe("not_eligible");
    expect(decideClaim(claim({ attemptStartedAt: minAgo(15.01) }), ABSENT, NOW, ON).code).toBe("absent");
  });

  it("fractional settings round up like the store (11 min, not 10.5)", () => {
    const frac = { ...ON, minAgeMin: 12.5, absentGapMin: 10.5 };
    expect(decideClaim(claim({ attemptStartedAt: minAgo(12.9) }), ABSENT, NOW, frac).code).toBe("not_eligible");
    expect(decideClaim(second(10.6), ABSENT, NOW, frac).code).toBe("absent");
    expect(decideClaim(second(11), ABSENT, NOW, frac).code).toBe("released");
  });

  it("an attempt start in the future is never old enough", () => {
    expect(decideClaim(second(60, { attemptStartedAt: minAgo(-5) }), ABSENT, NOW, ON).code).toBe("not_eligible");
  });

  it("settings below the floors are raised to 10 min (age and gap)", () => {
    const low = { ...ON, minAgeMin: 1, absentGapMin: 1 };
    expect(decideClaim(claim({ attemptStartedAt: minAgo(9) }), ABSENT, NOW, low).code).toBe("not_eligible");
    expect(decideClaim(second(9), ABSENT, NOW, low).code).toBe("absent");
    expect(decideClaim(second(10), ABSENT, NOW, low).code).toBe("released");
  });

  it("a longer configured gap is honoured", () => {
    const wide = { ...ON, absentGapMin: 30 };
    expect(decideClaim(second(29), ABSENT, NOW, wide).code).toBe("absent");
    expect(decideClaim(second(30), ABSENT, NOW, wide).code).toBe("released");
  });
});

describe("decideClaim — invalid input throws instead of deciding", () => {
  it.each([
    [{ ...ON, minAgeMin: Number.NaN }],
    [{ ...ON, absentGapMin: Number.POSITIVE_INFINITY }],
  ])("non-finite setting %o", (options) => {
    expect(() => decideClaim(second(60), ABSENT, NOW, options)).toThrow(RangeError);
  });

  it("invalid now", () => {
    expect(() => decideClaim(second(60), ABSENT, new Date(Number.NaN), ON)).toThrow(RangeError);
  });

  it.each([0, 1, 2.5])("ambiguous with count %s", (count) => {
    expect(() => decideClaim(claim(), { kind: "ambiguous", count }, NOW, ON)).toThrow(RangeError);
  });

  it("annulling without the invoice it voids → not_eligible", () => {
    const orphan = claim({ status: "annulling", invoiceId: null });
    expect(decideClaim(orphan, { kind: "credit_note_found", creditNoteId: "nc", creditNoteStatus: "Accepted" }, NOW, ON).code).toBe("not_eligible");
    expect(decideClaim(second(60, { status: "annulling", invoiceId: null }), ABSENT, NOW, ON).code).toBe("not_eligible");
  });

  it("a scan of the wrong document kind", () => {
    expect(() => decideClaim(claim({ status: "annulling" }), { kind: "invoice_found", invoiceId: "inv" }, NOW, ON)).toThrow(TypeError);
    expect(() =>
      decideClaim(claim(), { kind: "credit_note_found", creditNoteId: "nc", creditNoteStatus: "Accepted" }, NOW, ON),
    ).toThrow(TypeError);
  });
});

describe("decideClaim — an absence after Siigo was seen holding the document", () => {
  const SEEN = [
    ["route, CUFE unreadable", "Siigo falló al responder, pero la factura SÍ existe en Siigo (id X); no se pudo leer su CUFE (…)."],
    ["detail unreadable", "La factura sí existe en Siigo (id X, número 7), pero no se pudo leer su detalle: 404"],
    ["budget", "No quedó tiempo en la petición para leer su detalle en Siigo (la factura sí existe: id X)."],
    ["route 409", "La verificación encontró 2 facturas con la misma marca de emisión."],
    ["markAmbiguous", ambiguousEmissionMessage(2, "a".repeat(30))],
    ["markAmbiguous over the route", ambiguousEmissionMessage(3, "b".repeat(30), "Error de red")],
  ] as const;

  it.each(SEEN)("%s → never counts or releases", (_, lastError) => {
    for (const options of [ON, OFF]) {
      expect(decideClaim(second(600, { status: "unknown", lastError, absentCount: 9 }), ABSENT, NOW, options)).toEqual({
        action: { kind: "check" },
        code: "document_seen",
      });
    }
  });

  it("other errors still let an absence count", () => {
    const lastError = "Siigo no respondió a tiempo (timeout 120 s).";
    expect(decideClaim(second(30, { status: "unknown", lastError }), ABSENT, NOW, ON).code).toBe("released");
  });

  it("a found document still closes a claim whose error saw it", () => {
    const seen = claim({ status: "unknown", lastError: SEEN[0][1] });
    expect(decideClaim(seen, { kind: "invoice_found", invoiceId: "X" }, NOW, ON).code).toBe("emitted");
  });

  it.each([
    ["src/app/api/invoices/route.ts", "la factura SÍ existe en Siigo"],
    ["src/services/invoiceReconciliation.ts", "la factura sí existe"],
    ["src/services/invoiceReconciliation.ts", "facturas con la misma marca"],
  ])("the phrase in %s still matches (%s)", (file, phrase) => {
    expect(readFileSync(file, "utf8")).toContain(phrase);
    expect(DOCUMENT_SEEN.test(phrase)).toBe(true);
  });
});
