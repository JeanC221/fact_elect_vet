import { describe, it, expect } from "vitest";
import {
  canBill,
  MAX_MESSAGE_LENGTH,
  queueRowState,
  type QueueClaimInput,
  type QueueHistoryInput,
  type QueueLockInput,
  type QueueStateInput,
} from "./queueState";

const NOW = new Date("2026-10-05T12:00:00Z");
const minAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);
const inSec = (s: number) => new Date(NOW.getTime() + s * 1000);

const NO_HISTORY: QueueHistoryInput = { hasRows: false, claimRowStatus: null };
const HISTORY_OK: QueueHistoryInput = { hasRows: true, claimRowStatus: "Accepted" };

const claim = (extra: Partial<QueueClaimInput> = {}): QueueClaimInput => ({
  status: "pending",
  invoiceId: null,
  lastError: null,
  attemptStartedAt: minAgo(1),
  ...extra,
});

const OTHER: QueueLockInput = { role: "employee", since: minAgo(2), until: inSec(60), mine: false };
const MINE: QueueLockInput = { ...OTHER, mine: true };

const input = (extra: Partial<QueueStateInput> = {}): QueueStateInput => ({
  claim: null,
  history: NO_HISTORY,
  lock: null,
  now: NOW,
  minAgeMinutes: 15,
  ...extra,
});

describe("queueRowState — §9.2-B, one test per row", () => {
  it("1 · no claim, no history, no lock → PENDIENTE", () => {
    expect(queueRowState(input())).toEqual({ state: "PENDIENTE", reason: null, message: null });
  });

  it("2 · no claim, another workstation's live lock → EN_EDICION with role and since", () => {
    expect(queueRowState(input({ lock: { ...OTHER, role: "admin" } }))).toEqual({
      state: "EN_EDICION",
      reason: "editing_elsewhere",
      message: "Abierta en otro puesto (admin)",
      since: OTHER.since,
      editing: { mine: false, role: "admin", until: OTHER.until, name: null, sameUser: false },
    });
    expect(queueRowState(input({ lock: OTHER })).message).toBe("Abierta en otro puesto (recepción)");
  });

  it("T8: another workstation's lock carries the person's name; our own never does", () => {
    const named = queueRowState(input({ lock: { ...OTHER, name: "Ana Pérez" } }));
    expect(named.editing).toMatchObject({ mine: false, name: "Ana Pérez" });
    const own = queueRowState(input({ lock: { ...MINE, name: "Ana Pérez" } }));
    expect(own.editing).toMatchObject({ mine: true, name: null });
  });

  it("3 · own live lock → PENDIENTE with editing.mine", () => {
    expect(queueRowState(input({ lock: MINE }))).toEqual({
      state: "PENDIENTE",
      reason: null,
      message: null,
      editing: { mine: true, role: "employee", until: MINE.until, name: null, sameUser: false },
    });
  });

  it("4 · history without a claim (B9) → FACTURADO legacy_history, even with a foreign lock", () => {
    const expected = { state: "FACTURADO", reason: "legacy_history", message: "Facturada" };
    for (const claimRowStatus of [null, "Draft", "Annulled"]) {
      expect(queueRowState(input({ history: { hasRows: true, claimRowStatus } }))).toEqual(expected);
      expect(queueRowState(input({ history: { hasRows: true, claimRowStatus }, lock: OTHER }))).toEqual(expected);
    }
  });

  it("5 · pending, attempt within minAge → EN_PROCESO since the attempt start", () => {
    const start = minAgo(15); // exactly minAge: not older, so still in flight
    expect(queueRowState(input({ claim: claim({ attemptStartedAt: start }) }))).toEqual({
      state: "EN_PROCESO",
      reason: "emitting",
      message: "Emitiéndose",
      since: start,
      attemptSameUser: false,
    });
  });

  it("6 · pending, attempt older than minAge (B4) → ERROR orphan_pending", () => {
    const start = minAgo(16);
    expect(queueRowState(input({ claim: claim({ attemptStartedAt: start }) }))).toEqual({
      state: "ERROR",
      reason: "orphan_pending",
      message: "Emisión sin confirmar; la revisión automática está en curso",
      since: start,
      attemptSameUser: false,
    });
  });

  it("7 · unknown (B2) → ERROR with last_error", () => {
    const row = queueRowState(input({ claim: claim({ status: "unknown", lastError: "Siigo no respondió  en 120 s" }) }));
    expect(row).toEqual({ state: "ERROR", reason: "unknown", message: "Siigo no respondió en 120 s" });
    expect(queueRowState(input({ claim: claim({ status: "unknown" }) })).message).toBe(
      "El resultado de la emisión no se pudo confirmar",
    );
  });

  it("8 · emitted with its history row → FACTURADO with invoiceId", () => {
    expect(queueRowState(input({ claim: claim({ status: "emitted", invoiceId: "inv-1" }), history: HISTORY_OK }))).toEqual({
      state: "FACTURADO",
      reason: null,
      message: null,
      invoiceId: "inv-1",
    });
  });

  it("8 · emitted without its history row (B3) → FACTURADO history_missing", () => {
    const expected = {
      state: "FACTURADO",
      reason: "history_missing",
      message: "Facturada (registro pendiente de reparar)",
      invoiceId: "inv-1",
    };
    const emitted = claim({ status: "emitted", invoiceId: "inv-1" });
    expect(queueRowState(input({ claim: emitted }))).toEqual(expected);
    // Rows of an earlier, annulled invoice do not stand in for this one.
    expect(queueRowState(input({ claim: emitted, history: { hasRows: true, claimRowStatus: null } }))).toEqual(expected);
  });

  it("9 · emitted whose history row is Rejected (B8) → ERROR dian_rejected", () => {
    expect(
      queueRowState(input({ claim: claim({ status: "emitted", invoiceId: "inv-1" }), history: { hasRows: true, claimRowStatus: "Rejected" } })),
    ).toEqual({ state: "ERROR", reason: "dian_rejected", message: "La DIAN rechazó la factura inv-1", invoiceId: "inv-1" });
  });

  it("9 · unchanged by 11.13: Rejected stays ERROR dian_rejected even with stamp_requested", () => {
    const emitted = claim({ status: "emitted", invoiceId: "inv-1" });
    for (const claimRowStampRequested of [true, false, null, undefined]) {
      expect(
        queueRowState(input({ claim: emitted, history: { hasRows: true, claimRowStatus: "Rejected", claimRowStampRequested } })),
      ).toEqual({ state: "ERROR", reason: "dian_rejected", message: "La DIAN rechazó la factura inv-1", invoiceId: "inv-1" });
    }
  });

  it("8b · 11.13 — emitted, its row Draft with stamp requested → FACTURADO dian_pending (still not billable)", () => {
    const row = queueRowState(
      input({ claim: claim({ status: "emitted", invoiceId: "inv-1" }), history: { hasRows: true, claimRowStatus: "Draft", claimRowStampRequested: true } }),
    );
    expect(row).toEqual({ state: "FACTURADO", reason: "dian_pending", message: "Facturada (inv-1); pendiente de la DIAN", invoiceId: "inv-1" });
    expect(canBill(row.state)).toBe(false);
    const noId = queueRowState(
      input({ claim: claim({ status: "emitted", invoiceId: null }), history: { hasRows: true, claimRowStatus: "Draft", claimRowStampRequested: true } }),
    );
    expect(noId).toEqual({ state: "FACTURADO", reason: "dian_pending", message: "Facturada; pendiente de la DIAN" });
  });

  it("8b · 11.13 — a Draft without proof of `stamp.send` (false, unknown, absent) is plain FACTURADO", () => {
    const emitted = claim({ status: "emitted", invoiceId: "inv-1" });
    for (const claimRowStampRequested of [false, null, undefined]) {
      expect(
        queueRowState(input({ claim: emitted, history: { hasRows: true, claimRowStatus: "Draft", claimRowStampRequested } })),
      ).toEqual({ state: "FACTURADO", reason: null, message: null, invoiceId: "inv-1" });
    }
    // Accepted with the flag set is plain FACTURADO too: only a Draft waits on the DIAN.
    expect(
      queueRowState(input({ claim: emitted, history: { hasRows: true, claimRowStatus: "Accepted", claimRowStampRequested: true } })).reason,
    ).toBeNull();
  });

  it("8b · 11.13 — dian_pending applies only to `emitted`: annulling/annulled claims ignore the flag", () => {
    const history: QueueHistoryInput = { hasRows: true, claimRowStatus: "Draft", claimRowStampRequested: true };
    expect(queueRowState(input({ claim: claim({ status: "annulling", invoiceId: "inv-1", lastError: "NC Draft" }), history })).reason).toBe(
      "annulment_unconfirmed",
    );
    expect(queueRowState(input({ claim: claim({ status: "annulled", invoiceId: "nc-1" }), history })).reason).toBe("rebill");
  });

  it("10 · annulling without reason, recent → EN_PROCESO", () => {
    const start = minAgo(5);
    expect(
      queueRowState(input({ claim: claim({ status: "annulling", invoiceId: "inv-1", attemptStartedAt: start }), history: HISTORY_OK })),
    ).toEqual({ state: "EN_PROCESO", reason: "annulling", message: "Anulación en curso", since: start, invoiceId: "inv-1", attemptSameUser: false });
  });

  it("11 · annulling without reason, older than minAge → ERROR orphan_annulling", () => {
    const start = minAgo(60);
    expect(
      queueRowState(input({ claim: claim({ status: "annulling", invoiceId: "inv-1", attemptStartedAt: start }), history: HISTORY_OK })),
    ).toEqual({
      state: "ERROR",
      reason: "orphan_annulling",
      message: "Anulación sin confirmar; la revisión automática está en curso",
      since: start,
      invoiceId: "inv-1",
      attemptSameUser: false,
    });
  });

  it("11 · annulling without its invoice: no promise of an automatic review (the reconciler skips it)", () => {
    const row = queueRowState(input({ claim: claim({ status: "annulling", attemptStartedAt: minAgo(60) }) }));
    expect(row).toEqual({
      state: "ERROR",
      reason: "orphan_annulling",
      message: "Anulación sin confirmar; requiere revisión manual en Emisiones bloqueadas",
      since: minAgo(60),
      attemptSameUser: false,
    });
  });

  it("12 · annulling with last_error (B6) → FACTURADO annulment_unconfirmed, whatever its age", () => {
    for (const attemptStartedAt of [minAgo(1), minAgo(600)]) {
      expect(
        queueRowState(
          input({
            claim: claim({ status: "annulling", invoiceId: "inv-1", lastError: "La DIAN no aceptó la NC (Rejected).", attemptStartedAt }),
            history: HISTORY_OK,
          }),
        ),
      ).toEqual({
        state: "FACTURADO",
        reason: "annulment_unconfirmed",
        message: "La DIAN no aceptó la NC (Rejected).",
        invoiceId: "inv-1",
      });
    }
  });

  it("13 · annulled (B7) → PENDIENTE rebill, billable again", () => {
    const row = queueRowState(
      input({ claim: claim({ status: "annulled", invoiceId: "nc-7", attemptStartedAt: minAgo(600) }), history: { hasRows: true, claimRowStatus: "Accepted" } }),
    );
    expect(row).toEqual({
      state: "PENDIENTE",
      reason: "rebill",
      message: "Factura anulada (nota crédito nc-7); puede refacturarse",
      creditNoteId: "nc-7",
    });
    expect(canBill(row.state)).toBe(true);
  });

  it("13 · annulled + foreign lock → EN_EDICION with the warning (credit note kept); own lock → PENDIENTE mine", () => {
    const annulled = claim({ status: "annulled", invoiceId: "nc-7" });
    expect(queueRowState(input({ claim: annulled, lock: OTHER }))).toEqual({
      state: "EN_EDICION",
      reason: "editing_elsewhere",
      message: "Abierta en otro puesto (recepción)",
      creditNoteId: "nc-7",
      since: OTHER.since,
      editing: { mine: false, role: "employee", until: OTHER.until, name: null, sameUser: false },
    });
    expect(queueRowState(input({ claim: annulled, lock: MINE }))).toMatchObject({
      state: "PENDIENTE",
      reason: "rebill",
      editing: { mine: true },
    });
  });

  it.each(["", "editing", "PENDING", "resolved"])("14 · unrecognised status %j → ERROR unknown_status, never «no claim»", (status) => {
    const row = queueRowState(input({ claim: claim({ status }), lock: MINE }));
    expect(row.state).toBe("ERROR");
    expect(row.reason).toBe("unknown_status");
    expect(row.message).toBe("Estado desconocido: no la facture; avise al área que corresponde");
    expect(row.message).not.toContain(status || "\u0000");
    expect(canBill(row.state)).toBe(false);
  });
});

describe("queueRowState — the soft lock never changes a claim state", () => {
  const CLAIM_ROWS: Array<[string, QueueClaimInput, QueueHistoryInput]> = [
    ["5", claim({ attemptStartedAt: minAgo(1) }), NO_HISTORY],
    ["6", claim({ attemptStartedAt: minAgo(60) }), NO_HISTORY],
    ["7", claim({ status: "unknown", lastError: "x" }), NO_HISTORY],
    ["8", claim({ status: "emitted", invoiceId: "inv-1" }), HISTORY_OK],
    ["8b", claim({ status: "emitted", invoiceId: "inv-1" }), NO_HISTORY],
    ["9", claim({ status: "emitted", invoiceId: "inv-1" }), { hasRows: true, claimRowStatus: "Rejected" }],
    ["10", claim({ status: "annulling", invoiceId: "inv-1" }), HISTORY_OK],
    ["11", claim({ status: "annulling", invoiceId: "inv-1", attemptStartedAt: minAgo(60) }), HISTORY_OK],
    ["12", claim({ status: "annulling", invoiceId: "inv-1", lastError: "no aceptada" }), HISTORY_OK],
    ["14", claim({ status: "bogus" }), NO_HISTORY],
  ];

  it.each(CLAIM_ROWS)("row %s: identical with no lock, a foreign lock and an own lock", (_, c, history) => {
    const bare = queueRowState(input({ claim: c, history }));
    expect(queueRowState(input({ claim: c, history, lock: OTHER }))).toEqual(bare);
    expect(queueRowState(input({ claim: c, history, lock: MINE }))).toEqual(bare);
    expect(bare.editing).toBeUndefined();
  });

  it("an expired lock (until ≤ now) is ignored", () => {
    const expired = { ...OTHER, until: NOW };
    expect(queueRowState(input({ lock: expired }))).toEqual({ state: "PENDIENTE", reason: null, message: null });
  });
});

describe("queueRowState — minAge, clock and messages", () => {
  it("minAgeMinutes below T6's floor of 10 is clamped, not honoured", () => {
    const at = (m: number) => queueRowState(input({ claim: claim({ attemptStartedAt: minAgo(m) }), minAgeMinutes: 1 })).state;
    expect(at(5)).toBe("EN_PROCESO");
    expect(at(10)).toBe("EN_PROCESO");
    expect(at(11)).toBe("ERROR");
  });

  it("fractional minutes round up like the reconciler", () => {
    const state = queueRowState(input({ claim: claim({ attemptStartedAt: minAgo(15.5) }), minAgeMinutes: 15.2 })).state;
    expect(state).toBe("EN_PROCESO");
  });

  it("invalid inputs throw instead of guessing a state", () => {
    expect(() => queueRowState(input({ now: new Date(NaN) }))).toThrow(RangeError);
    expect(() => queueRowState(input({ minAgeMinutes: Number.NaN }))).toThrow(RangeError);
    expect(() => queueRowState(input({ claim: claim({ attemptStartedAt: new Date(NaN) }) }))).toThrow(RangeError);
  });

  it("a blank last_error falls back to a fixed text", () => {
    expect(queueRowState(input({ claim: claim({ status: "unknown", lastError: "  \n " }) })).message).toBe(
      "El resultado de la emisión no se pudo confirmar",
    );
    expect(queueRowState(input({ claim: claim({ status: "annulling", invoiceId: "inv-1", lastError: "" }) }))).toMatchObject({
      state: "FACTURADO",
      reason: "annulment_unconfirmed",
      message: "La nota crédito no fue aceptada; la factura sigue vigente",
    });
  });

  it("an invalid lock date throws instead of reading as a live lock", () => {
    expect(() => queueRowState(input({ lock: { ...OTHER, until: new Date(NaN) } }))).toThrow(RangeError);
    expect(() => queueRowState(input({ lock: { ...OTHER, since: new Date(NaN) } }))).toThrow(RangeError);
  });

  it("truncation never splits a surrogate pair", () => {
    const text = "x".repeat(MAX_MESSAGE_LENGTH - 2) + "😀".repeat(5);
    const message = queueRowState(input({ claim: claim({ status: "unknown", lastError: text }) })).message ?? "";
    expect(Array.from(message)).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(message).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
    expect(message.endsWith("😀…")).toBe(true);
  });

  it("a long last_error is bounded", () => {
    const row = queueRowState(input({ claim: claim({ status: "unknown", lastError: "x".repeat(1000) }) }));
    expect(row.message).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(row.message?.endsWith("…")).toBe(true);
  });

  it("canBill: only PENDIENTE and EN_EDICION", () => {
    expect((["PENDIENTE", "EN_EDICION", "EN_PROCESO", "FACTURADO", "ERROR"] as const).map(canBill)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
  });
});

describe("queueRowState — M.6a: who started the attempt in flight", () => {
  const named = (extra: Partial<QueueClaimInput>) => claim({ attemptName: "Andrea", ...extra });

  it.each<[string, Partial<QueueClaimInput>, string]>([
    ["pending (emitting)", {}, "EN_PROCESO"],
    ["pending, orphan", { attemptStartedAt: minAgo(60) }, "ERROR"],
    ["annulling, in flight", { status: "annulling", invoiceId: "inv-1" }, "EN_PROCESO"],
    ["annulling, orphan", { status: "annulling", invoiceId: "inv-1", attemptStartedAt: minAgo(60) }, "ERROR"],
  ])("%s → attemptName", (_, extra, state) => {
    const row = queueRowState(input({ claim: named(extra), history: HISTORY_OK }));
    expect(row.state).toBe(state);
    expect(row.attemptName).toBe("Andrea");
  });

  it.each<[string, Partial<QueueClaimInput>]>([
    ["unknown", { status: "unknown", lastError: "x" }],
    ["emitted", { status: "emitted", invoiceId: "inv-1" }],
    ["annulling with a reason (nothing in flight)", { status: "annulling", invoiceId: "inv-1", lastError: "no aceptada" }],
    ["annulled", { status: "annulled", invoiceId: "nc-1" }],
    ["unrecognised status", { status: "bogus" }],
  ])("%s → no attemptName: nobody is emitting it", (_, extra) => {
    expect(queueRowState(input({ claim: named(extra), history: HISTORY_OK }))).not.toHaveProperty("attemptName");
  });

  it.each([null, undefined, "", "   "])("name %j → absent (the desk says «otro puesto»)", (attemptName) => {
    const row = queueRowState(input({ claim: claim({ attemptName }) }));
    expect(row.state).toBe("EN_PROCESO");
    expect(row).not.toHaveProperty("attemptName");
  });

  it("whitespace and line breaks collapse; a long name is bounded like any other cell", () => {
    expect(queueRowState(input({ claim: claim({ attemptName: "  Recepción\n  1 " }) })).attemptName).toBe("Recepción 1");
    const long = queueRowState(input({ claim: claim({ attemptName: "x".repeat(500) }) })).attemptName!;
    expect(Array.from(long)).toHaveLength(MAX_MESSAGE_LENGTH);
    expect(long.endsWith("…")).toBe(true);
  });
});

describe("F.2 — billing cutoff over §9.2-B", () => {
  const BEFORE = { state: "FUERA_DE_CORTE", reason: "before_billing_start" };
  const UNKNOWN = { state: "FUERA_DE_CORTE", reason: "finalized_at_unknown" };

  it("no cutoff class (null/absent) or `after` → exactly today's state", () => {
    for (const cutoff of [undefined, null, "after"] as const) {
      expect(queueRowState(input({ cutoff }))).toEqual({ state: "PENDIENTE", reason: null, message: null });
      expect(queueRowState(input({ cutoff, lock: OTHER })).state).toBe("EN_EDICION");
    }
  });

  it("PENDIENTE before the cutoff → FUERA_DE_CORTE, not billable", () => {
    const r = queueRowState(input({ cutoff: "before" }));
    expect(r).toMatchObject(BEFORE);
    expect(r.message).toMatch(/Siigo Nube/);
    expect(canBill(r.state)).toBe(false);
  });

  it("unknown finalization → FUERA_DE_CORTE with its own reason (fail closed)", () => {
    const r = queueRowState(input({ cutoff: "unknown" }));
    expect(r).toMatchObject(UNKNOWN);
    expect(canBill(r.state)).toBe(false);
  });

  it("a live lock does not bring the button back, but it is still reported", () => {
    const r = queueRowState(input({ cutoff: "before", lock: OTHER }));
    expect(r).toMatchObject(BEFORE);
    expect(r.since).toBeUndefined();
    expect(r.editing).toEqual({ mine: false, role: "employee", until: OTHER.until, name: null, sameUser: false });
    expect(queueRowState(input({ cutoff: "unknown", lock: MINE }))).toMatchObject({ ...UNKNOWN, editing: { mine: true } });
  });

  it("an annulled claim (rebill) outside the cutoff is not offered again; its credit note stays visible", () => {
    const r = queueRowState(input({ cutoff: "before", claim: claim({ status: "annulled", invoiceId: "NC-1" }) }));
    expect(r).toMatchObject({ ...BEFORE, creditNoteId: "NC-1" });
    expect(canBill(r.state)).toBe(false);
    expect(queueRowState(input({ cutoff: "unknown", claim: claim({ status: "annulled", invoiceId: null }) }))).toEqual({
      ...UNKNOWN,
      message: expect.any(String),
    });
  });

  it("claim and history states are never touched by the cutoff", () => {
    const cases: Partial<QueueStateInput>[] = [
      { claim: claim() },
      { claim: claim({ attemptStartedAt: minAgo(60) }) },
      { claim: claim({ status: "unknown" }) },
      { claim: claim({ status: "emitted", invoiceId: "FV-1" }), history: HISTORY_OK },
      { claim: claim({ status: "annulling" }) },
      { claim: claim({ status: "mystery" }) },
      { history: HISTORY_OK },
    ];
    for (const c of cases) {
      for (const cutoff of ["before", "unknown"] as const) {
        expect(queueRowState(input({ ...c, cutoff }))).toEqual(queueRowState(input(c)));
      }
    }
  });

  it("each call returns its own object (the shared template is not handed out)", () => {
    const a = queueRowState(input({ cutoff: "before" }));
    a.message = "x";
    expect(queueRowState(input({ cutoff: "before" })).message).not.toBe("x");
  });
});
