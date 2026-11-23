import { describe, it, expect } from "vitest";
import { claimReleaseAvailability, type InvoiceClaimWire } from "./invoiceClaimsAdmin";
import { inFlightMessage, minutesAgo } from "./claimReleaseMessages";
import {
  parseClaimsResponse,
  claimStatusPresentation,
  formatClaimAge,
  releaseConfirmationMessage,
  interpretReleaseResponse,
  extractErrorMessage,
  parseHeartbeat,
  heartbeatNotice,
  claimReconcileLines,
  needsReinforcedRelease,
  interpretReconcileResponse,
  REINFORCED_RELEASE_WARNING,
  HEARTBEAT_STALE_MS,
} from "./invoiceClaimsAdmin";

const claim = {
  consultationId: "CON-4821",
  status: "unknown" as const,
  invoiceId: null,
  claimedAt: "2026-09-05T10:00:00.000Z",
  lastError: "Siigo timeout",
};

describe("parseClaimsResponse", () => {
  it("returns the claims array from a well-formed response", () => {
    const claims = parseClaimsResponse({ claims: [claim], count: 1 });
    expect(claims).toHaveLength(1);
    expect(claims?.[0].consultationId).toBe("CON-4821");
  });

  it("returns an EMPTY ARRAY for a valid response with no claims — nothing is blocked", () => {
    expect(parseClaimsResponse({ claims: [], count: 0 })).toEqual([]);
  });

  /**
   * The distinction below is the whole point of returning null instead of [].
   * "Nothing is blocked" and "I could not read the list" must never render the
   * same, or an admin will conclude a wedged consultation is fine.
   */
  it("returns NULL — not an empty array — when the response is unreadable", () => {
    expect(parseClaimsResponse({ error: { code: "default", message: "boom" } })).toBeNull();
    expect(parseClaimsResponse(null)).toBeNull();
    expect(parseClaimsResponse("[]")).toBeNull();
  });

  it("returns null when a claim carries a status the app does not model", () => {
    expect(parseClaimsResponse({ claims: [{ ...claim, status: "weird" }], count: 1 })).toBeNull();
  });

  it("accepts a claim carrying an invoiceId and no error", () => {
    const claims = parseClaimsResponse({
      claims: [{ ...claim, status: "pending", invoiceId: "INV-9", lastError: null }],
      count: 1,
    });
    expect(claims?.[0].invoiceId).toBe("INV-9");
  });
});

describe("claimStatusPresentation", () => {
  it("marks pending and unknown as releasable — those are the wedged states", () => {
    expect(claimStatusPresentation("pending").releasable).toBe(true);
    expect(claimStatusPresentation("unknown").releasable).toBe(true);
  });

  it("marks annulling as releasable too — same wedged-process reasoning as pending", () => {
    expect(claimStatusPresentation("annulling").releasable).toBe(true);
    expect(claimStatusPresentation("annulling", null).releasable).toBe(true);
    // Same predicate as the server and the reconciler: `last_error IS NOT NULL`.
    expect(claimStatusPresentation("annulling", "").releasable).toBe(false);
  });

  it("task 11.9b — an `annulling` with a reason (credit note without DIAN `Accepted`) is NOT releasable", () => {
    const p = claimStatusPresentation("annulling", "La DIAN rechazó la nota crédito NC-1: la factura F-1 sigue vigente.");
    expect(p).toMatchObject({ label: "Nota crédito sin aceptación de la DIAN", tone: "danger", releasable: false });
    expect(p.hint).toMatch(/se cierra solo cuando la DIAN la acepte/);
    // The reason only matters on `annulling`.
    expect(claimStatusPresentation("unknown", "timeout").releasable).toBe(true);
    expect(claimStatusPresentation("pending", "x").releasable).toBe(true);
  });

  it("REFUSES to mark an emitted claim as releasable — that guard prevents a duplicate DIAN document", () => {
    expect(claimStatusPresentation("emitted").releasable).toBe(false);
    expect(claimStatusPresentation("emitted").hint).toMatch(/nota crédito/i);
  });

  it("does not offer release for an annulled claim either (the consultation is already billable)", () => {
    expect(claimStatusPresentation("annulled").releasable).toBe(false);
  });

  it("gives every modelled status a non-empty Spanish label", () => {
    for (const s of ["pending", "unknown", "annulling", "emitted", "annulled"] as const) {
      expect(claimStatusPresentation(s).label.length).toBeGreaterThan(0);
    }
  });
});

describe("formatClaimAge", () => {
  const now = new Date("2026-09-05T12:00:00.000Z");

  it.each([
    ["2026-09-05T11:59:40.000Z", "hace menos de un minuto"],
    ["2026-09-05T11:30:00.000Z", "hace 30 min"],
    ["2026-09-05T09:00:00.000Z", "hace 3 h"],
    ["2026-09-03T12:00:00.000Z", "hace 2 d"],
  ])("formats %s as %s", (claimedAt, expected) => {
    expect(formatClaimAge(claimedAt, now)).toBe(expected);
  });

  it("never renders a negative age when the server clock is ahead", () => {
    expect(formatClaimAge("2026-09-05T12:05:00.000Z", now)).toBe("hace un momento");
  });

  it("degrades to a readable string on an unparseable timestamp instead of NaN", () => {
    expect(formatClaimAge("not-a-date", now)).toBe("fecha desconocida");
  });
});

describe("releaseConfirmationMessage", () => {
  it("V2.6: con un número de factura dice «factura <número>», no «consulta #»", () => {
    const msg = releaseConfirmationMessage("11260004512");
    expect(msg).toContain("factura 11260004512");
    expect(msg).not.toMatch(/consulta #/i);
    expect(msg).toMatch(/Siigo Nube/);
  });
  it("names the consultation and demands a check in Siigo Nube before releasing", () => {
    const msg = releaseConfirmationMessage("CON-4821");
    expect(msg).toContain("CON-4821");
    expect(msg).toMatch(/Siigo Nube/);
    expect(msg).toMatch(/segundo documento/i);
  });
});

describe("interpretReleaseResponse", () => {
  it("reports success on 200", () => {
    const out = interpretReleaseResponse(200, { released: true, consultationId: "CON-1" }, "CON-1");
    expect(out.kind).toBe("released");
    // UX5 (T-02): el identificador va con el nombre del documento, no «Consulta CON-1» crudo.
    expect(out.kind === "released" && out.message).toMatch(/^Consulta #CON-1 desbloqueada/);
    expect(out.message).toContain("CON-1");
  });

  it("ignores the fields task 3.5 added to the 200 (previousStatus, previousInvoiceId)", () => {
    const body = { released: true, consultationId: "CON-1", previousStatus: "annulling", previousInvoiceId: "INV-9" };
    expect(interpretReleaseResponse(200, body, "CON-1")).toEqual(
      interpretReleaseResponse(200, { released: true, consultationId: "CON-1" }, "CON-1"),
    );
  });

  it("surfaces the server's 409 claim_emitted message verbatim, without offering to force it", () => {
    const serverMessage =
      "Esta consulta ya tiene una factura emitida ante la DIAN. Desbloquearla permitiría emitir un documento duplicado.";
    const out = interpretReleaseResponse(409, { error: { code: "claim_emitted", message: serverMessage } }, "CON-1");
    expect(out.kind).toBe("blocked");
    expect(out.message).toBe(serverMessage);
  });

  it("still explains a 409 that arrives without a usable body", () => {
    const out = interpretReleaseResponse(409, null, "CON-1");
    expect(out.kind).toBe("blocked");
    expect(out.message).toMatch(/nota crédito/i);
  });

  it("treats 404 as already-resolved rather than as a failure", () => {
    const out = interpretReleaseResponse(404, { error: { code: "claim_not_found", message: "No hay bloqueo." } }, "CON-1");
    expect(out.kind).toBe("gone");
  });

  it("explains a 403 as a role problem, not a database error", () => {
    expect(interpretReleaseResponse(403, { error: { code: "forbidden", message: "x" } }, "CON-1").message)
      .toMatch(/administración/i);
  });

  it("14.20d (AD-04/AD-06): the release text names the action and the consequence; the credit-note one names the devolución", () => {
    const m = releaseConfirmationMessage("48230");
    expect(m).toContain("#48230");
    expect(m).toContain("Siigo Nube");
    expect(m).toContain("segundo documento");
    expect(m).toContain("no se puede deshacer");
    expect(m).not.toMatch(/la marca|ausencia/i);
    expect(REINFORCED_RELEASE_WARNING).not.toMatch(/la marca|ausencias|reconciliaci/i);
    expect(REINFORCED_RELEASE_WARNING).toContain("segundo documento");
    expect(creditNoteReleaseConfirmationMessage("7731")).toContain("devolución #7731");
  });

  it("14.20d (AD-03): the status pills use reception words", () => {
    expect(claimStatusPresentation("pending").label).toBe("Emisión sin terminar");
    expect(claimStatusPresentation("unknown").label).toBe("Resultado sin confirmar");
    expect(creditNoteClaimPresentation("pending").label).toBe("Devolución sin terminar");
    expect(creditNoteClaimPresentation("unknown").label).toBe("Resultado sin confirmar");
    expect(claimReleaseAvailability({ ...claim, status: "pending", reconcile: undefined } as never).blockedReason).toContain("10 minutos");
  });

  it("explains a 401 as an expired session", () => {
    expect(interpretReleaseResponse(401, null, "CON-1").message).toMatch(/sesión/i);
  });

  it("falls back to a generic error on 500, carrying the server message when there is one", () => {
    const out = interpretReleaseResponse(500, { error: { code: "default", message: "connection terminated" } }, "CON-1");
    expect(out.kind).toBe("error");
    expect(out.message).toBe("connection terminated");
  });

  it("never reports success for any non-200 status", () => {
    for (const status of [400, 401, 403, 404, 409, 500, 503]) {
      expect(interpretReleaseResponse(status, null, "CON-1").kind).not.toBe("released");
    }
  });
});

describe("extractErrorMessage", () => {
  it("pulls the Spanish message out of the project's standard error envelope", () => {
    expect(extractErrorMessage({ error: { code: "claim_emitted", message: "No se puede." } })).toBe("No se puede.");
  });

  it("returns null for a body that is not an error envelope", () => {
    expect(extractErrorMessage({ released: true })).toBeNull();
    expect(extractErrorMessage(undefined)).toBeNull();
  });
});

// C-19 — credit-note claims share the panel.
import {
  parseCreditNoteClaimsResponse,
  creditNoteClaimPresentation,
  creditNoteReleaseConfirmationMessage,
} from "./invoiceClaimsAdmin";

describe("credit-note claims (C-19)", () => {
  const wire = { provetCreditNoteId: "60", originalConsultationId: "7", siigoInvoiceId: "GUID-50", status: "unknown", siigoCreditNoteId: null, dianReason: 1, amountCents: 10000, claimedAt: "2026-09-22T10:00:00.000Z", resolvedAt: null, lastError: "timeout" };

  it("parses the route's shape and returns null on anything else", () => {
    expect(parseCreditNoteClaimsResponse({ claims: [wire], count: 1 })?.[0].provetCreditNoteId).toBe("60");
    expect(parseCreditNoteClaimsResponse({ claims: "x" })).toBeNull();
  });

  it("task 4.10 — a `rejected` claim parses (otherwise the whole list would read as an error) and is shown as such", () => {
    expect(parseCreditNoteClaimsResponse({ claims: [{ ...wire, status: "rejected", siigoCreditNoteId: "NC-S-1" }], count: 1 })?.[0].status).toBe("rejected");
    const p = creditNoteClaimPresentation("rejected");
    expect(p).toMatchObject({ label: "Rechazada por la DIAN", tone: "danger", releasable: true });
    expect(p.hint).toMatch(/Siigo no devolvió ningún documento/);
  });

  it("task 11.9b — a `rejected` pinned to a Siigo document is NOT releasable (the server refuses it too)", () => {
    const p = creditNoteClaimPresentation("rejected", "NC-S-1");
    expect(p).toMatchObject({ label: "Rechazada por la DIAN", tone: "danger", releasable: false });
    expect(p.hint).toMatch(/NC-S-1.*se cierra solo cuando la DIAN la acepte/);
  });

  it("task 4.10 — an `unknown` pinned to a Siigo document is NOT releasable (the server refuses it too)", () => {
    const p = creditNoteClaimPresentation("unknown", "NC-S-1");
    expect(p.releasable).toBe(false);
    expect(p.hint).toMatch(/NC-S-1.*El documento existe/);
    expect(creditNoteClaimPresentation("unknown", null).releasable).toBe(true);
  });

  it("pending and unknown are releasable; resolved never is", () => {
    expect(creditNoteClaimPresentation("pending").releasable).toBe(true);
    expect(creditNoteClaimPresentation("unknown").releasable).toBe(true);
    expect(creditNoteClaimPresentation("resolved").releasable).toBe(false);
  });

  it("the release confirmation names the credit note and tells the admin to check Siigo first", () => {
    const msg = creditNoteReleaseConfirmationMessage("60");
    expect(msg).toMatch(/#60/);
    expect(msg).toMatch(/Siigo Nube/);
  });
});

describe("Task 6.11 — reconciliation status", () => {
  const NOW = new Date("2026-10-05T12:00:00.000Z");
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
  const ok = (lastRunAt: string, outcome = "ok", code: string | null = null) => ({ status: "ok" as const, lastRunAt, outcome, code });

  describe("heartbeatNotice", () => {
    it("is silent only for a recent pass that did not fail", () => {
      expect(heartbeatNotice(ok(ago(60 * 60_000)), NOW)).toBeNull();
      expect(heartbeatNotice(ok(ago(HEARTBEAT_STALE_MS)), NOW)).toBeNull();
    });

    it("warns as an error once the last cron pass is older than 3 h", () => {
      const n = heartbeatNotice(ok(ago(HEARTBEAT_STALE_MS + 60_000)), NOW);
      expect(n?.tone).toBe("bad");
      expect(n?.text).toContain("3 h");
    });

    it("never reads a missing, unreadable or invalid heartbeat as healthy", () => {
      expect(heartbeatNotice({ status: "none" }, NOW)?.tone).toBe("warn");
      expect(heartbeatNotice({ status: "unreadable" }, NOW)?.tone).toBe("warn");
      expect(heartbeatNotice(ok("not a date"), NOW)?.tone).toBe("warn");
    });

    it("14.20d (AD-03): the stale notice has no «cron», «workflow» or «GitHub»; the scheduled task name is a last line for support", () => {
      const stale = heartbeatNotice(ok(ago(HEARTBEAT_STALE_MS + 60_000)), NOW)?.text ?? "";
      expect(stale).toContain("Revisar ahora en Siigo");
      expect(stale).toContain("área que corresponde");
      for (const t of [stale, heartbeatNotice({ status: "none" }, NOW)?.text, heartbeatNotice({ status: "unreadable" }, NOW)?.text, heartbeatNotice(ok("not a date"), NOW)?.text]) {
        expect(t).not.toMatch(/\bcron\b|workflow|GitHub|reconciliaci/i);
      }
    });

    it("reports a failed pass even when it is recent", () => {
      expect(heartbeatNotice(ok(ago(60_000), "failed", "database_unavailable"), NOW)?.text).toContain("database_unavailable");
    });
  });

  describe("parseHeartbeat", () => {
    it("falls back to unreadable when the body has none or a malformed one", () => {
      expect(parseHeartbeat({ claims: [], count: 0 })).toEqual({ status: "unreadable" });
      expect(parseHeartbeat({ heartbeat: { status: "bogus" } })).toEqual({ status: "unreadable" });
      expect(parseHeartbeat({ heartbeat: { status: "none" } })).toEqual({ status: "none" });
    });
  });

  describe("claim rows", () => {
    const base = { ...claim, status: "pending" as const };
    const withState = (reconcile: unknown) => parseClaimsResponse({ claims: [{ ...base, reconcile }], count: 1 })![0];

    it("still parses a claim without reconciliation state (older server / unreadable state)", () => {
      expect(parseClaimsResponse({ claims: [base], count: 1 })).toHaveLength(1);
      expect(claimReconcileLines(withState(null), NOW)).toBeNull();
    });

    it("shows the last check, the absences and the proven label only when proven", () => {
      const lines = claimReconcileLines(
        withState({ checkedAt: ago(5 * 60_000), absentCount: 2, firstAbsentAt: ago(20 * 60_000), absentProven: true }),
        NOW,
      );
      expect(lines).toEqual({
        checked: "Revisión automática hace 5 min",
        absent: "No encontró la factura en Siigo (2 búsquedas, desde hace 20 min)",
        provenLabel: "Se puede desbloquear",
      });
      const unproven = claimReconcileLines(
        withState({ checkedAt: ago(5 * 60_000), absentCount: 2, firstAbsentAt: ago(6 * 60_000), absentProven: false }),
        NOW,
      );
      expect(unproven?.provenLabel).toBeNull();
    });

    it("says so when nothing was ever checked and has no absence line", () => {
      const lines = claimReconcileLines(withState({ checkedAt: null, absentCount: 0, firstAbsentAt: null, absentProven: false }), NOW);
      expect(lines).toEqual({ checked: "Aún sin revisión automática", absent: null, provenLabel: null });
    });

    it("singular for one absence", () => {
      const lines = claimReconcileLines(withState({ checkedAt: ago(60_000), absentCount: 1, firstAbsentAt: ago(60_000), absentProven: false }), NOW);
      expect(lines?.absent).toBe("No encontró la factura en Siigo (1 búsqueda, desde hace 1 min)");
    });
  });

  describe("reinforced release warning", () => {
    const base = { ...claim, status: "pending" as const };
    const state = (absentCount: number) => ({ checkedAt: null, absentCount, firstAbsentAt: null, absentProven: false });

    it("applies with absent_count = 0 and with unknown state; not with ≥ 1 absence", () => {
      expect(needsReinforcedRelease({ ...base, reconcile: state(0) })).toBe(true);
      expect(needsReinforcedRelease({ ...base, reconcile: null })).toBe(true);
      expect(needsReinforcedRelease(base)).toBe(true);
      expect(needsReinforcedRelease({ ...base, reconcile: state(1) })).toBe(false);
    });

    it("is appended to the confirmation only when requested", () => {
      expect(releaseConfirmationMessage("c-1")).not.toContain(REINFORCED_RELEASE_WARNING);
      expect(releaseConfirmationMessage("c-1", true)).toContain(REINFORCED_RELEASE_WARNING);
    });
  });

  describe("interpretReconcileResponse", () => {
    const body = (over: Record<string, unknown> = {}) => ({
      throttled: false, trigger: "admin", candidates: 3, decided: 2, skipped: 1, siigoRequests: 4, stop: null, codes: {}, ...over,
    });

    it("ok for a pass that ran to the end", () => {
      expect(interpretReconcileResponse(200, body())).toMatchObject({ kind: "ok" });
    });

    it("ok with 0 candidates says nothing was old enough — only when no stop code is present", () => {
      const r = interpretReconcileResponse(200, body({ candidates: 0, decided: 0, skipped: 0 }));
      expect(r.kind).toBe("ok");
      expect(r.message).toContain("No había");
    });

    it.each(["database_unavailable", "siigo_error", "siigo_auth"])("a pass stopped by %s is an ERROR, never «sin pendientes»", (stop) => {
      const r = interpretReconcileResponse(200, body({ stop, candidates: 0, decided: 0, skipped: 0 }));
      expect(r.kind).toBe("error");
      expect(r.message).not.toContain("No había");
    });

    it.each(["deadline", "siigo_cap"])("a pass cut short by %s is a warning", (stop) => {
      expect(interpretReconcileResponse(200, body({ stop })).kind).toBe("warn");
    });

    it("14.20d (AD-05): the summary speaks of «bloqueos» reviewed in Siigo, not «pasada/tope/revisadas»", () => {
      expect(interpretReconcileResponse(200, body({ candidates: 12, decided: 1, skipped: 0 })).message)
        .toBe("Revisión terminada. Se revisaron 12 bloqueos en Siigo: 1 se resolvió solo y 11 siguen igual.");
      expect(interpretReconcileResponse(200, body({ candidates: 3, decided: 2, skipped: 0 })).message).toContain("2 se resolvieron solos y 1 siguen igual");
      const cut = interpretReconcileResponse(200, body({ stop: "deadline", candidates: 12, decided: 1, skipped: 7 }));
      expect(cut.kind).toBe("warn");
      expect(cut.message).toContain("5 de 12 revisados");
      for (const stop of ["deadline", "siigo_cap", "siigo_error", "siigo_auth", "database_unavailable", "other"]) {
        expect(interpretReconcileResponse(200, body({ stop })).message).not.toMatch(/pasada|tope|revisadas|resueltas/i);
      }
    });

    it("an unknown stop code is a warning, not success", () => {
      expect(interpretReconcileResponse(200, body({ stop: "something_new" })).kind).toBe("warn");
    });

    it("history repairs (6.12) are reported even with no blocked claims", () => {
      const r = interpretReconcileResponse(200, body({ candidates: 0, decided: 0, skipped: 0, historyRepairs: { repaired: 2 } }));
      expect(r.kind).toBe("ok");
      expect(r.message).toContain("2 documentos agregados al historial");
    });

    it("already_present alone adds nothing; a failed repair turns a clean pass into a warning", () => {
      expect(interpretReconcileResponse(200, body({ historyRepairs: { already_present: 1 } })).message).not.toContain("Historial");
      expect(interpretReconcileResponse(200, body({ historyRepairs: { claim_changed: 1 } }))).toMatchObject({ kind: "ok" });
      const r = interpretReconcileResponse(200, body({ historyRepairs: { repaired: 1, mismatch: 1 } }));
      expect(r.kind).toBe("warn");
      expect(r.message).toContain("1 documento agregado al historial");
      expect(r.message).toContain("1 sin agregar");
    });

    it("a stopped pass keeps its own severity and still reports the repairs", () => {
      const r = interpretReconcileResponse(200, body({ stop: "siigo_error", historyRepairs: { repaired: 1 } }));
      expect(r.kind).toBe("error");
      expect(r.message).toContain("1 documento agregado al historial");
    });

    it("an unreadable historyRepairs makes the body unreadable", () => {
      expect(interpretReconcileResponse(200, body({ historyRepairs: { repaired: -1 } })).kind).toBe("error");
    });

    it("throttled is a warning and claims no result", () => {
      const r = interpretReconcileResponse(200, { throttled: true, trigger: "admin" });
      expect(r.kind).toBe("warn");
      expect(r.message).toContain("2 minutos");
    });

    it("a 200 with an unreadable body is an error", () => {
      expect(interpretReconcileResponse(200, null).kind).toBe("error");
      expect(interpretReconcileResponse(200, { ok: true }).kind).toBe("error");
    });

    it("HTTP failures are errors, with the server's message when there is one", () => {
      const failed = { error: { code: "reconcile_failed", message: "La reconciliación no pudo completarse." } };
      expect(interpretReconcileResponse(503, failed)).toEqual({ kind: "error", message: "La reconciliación no pudo completarse." });
      expect(interpretReconcileResponse(500, null).kind).toBe("error");
      expect(interpretReconcileResponse(401, null).kind).toBe("error");
      expect(interpretReconcileResponse(403, null).message).toContain("administración");
    });
  });
});

describe("M.3 — release availability and wording", () => {
  const claim = (over: Partial<InvoiceClaimWire> = {}): InvoiceClaimWire => ({
    consultationId: "c-1", status: "unknown", invoiceId: null, claimedAt: "2026-10-01T10:00:00Z", lastError: null,
    reconcile: { checkedAt: null, absentCount: 0, firstAbsentAt: null, absentProven: false }, ...over,
  });
  const proven = { checkedAt: null, absentCount: 2, firstAbsentAt: null, absentProven: true };

  it("pending / unknown / dead annulment are offered only once the absence is proven", () => {
    for (const status of ["pending", "unknown", "annulling"] as const) {
      expect(claimReleaseAvailability(claim({ status })).releasable).toBe(false);
      expect(claimReleaseAvailability(claim({ status })).blockedReason).toContain("revisión automática");
      expect(claimReleaseAvailability(claim({ status, reconcile: proven })).releasable).toBe(true);
    }
    // No reconciliation state at all (unreadable) → not offered.
    expect(claimReleaseAvailability(claim({ reconcile: null })).releasable).toBe(false);
  });

  it("an ambiguous unknown (both wordings) is the manual exception", () => {
    expect(claimReleaseAvailability(claim({ lastError: "Siigo tiene 2 facturas con la marca X; no se eligió ninguna." })).releasable).toBe(true);
    expect(claimReleaseAvailability(claim({ lastError: "La verificación encontró 2 facturas con la misma marca." })).releasable).toBe(true);
  });

  it("emitted, annulled and an unconfirmed annulment are never offered, without a reason line", () => {
    expect(claimReleaseAvailability(claim({ status: "emitted", reconcile: proven }))).toEqual({ releasable: false, blockedReason: null });
    expect(claimReleaseAvailability(claim({ status: "annulled" }))).toEqual({ releasable: false, blockedReason: null });
    expect(claimReleaseAvailability(claim({ status: "annulling", lastError: "Rechazada", reconcile: proven }))).toEqual({
      releasable: false, blockedReason: null,
    });
  });

  it("a restored annulment says the consultation stays billed", () => {
    const out = interpretReleaseResponse(200, { released: true, restoredToEmitted: true }, "c-9");
    expect(out).toMatchObject({ kind: "released" });
    expect(out.message).toContain("sigue facturada");
    expect(interpretReleaseResponse(200, { released: true }, "c-9").message).toContain("Ya puede facturarse de nuevo");
  });

  it("in-flight wording: invoices point to the reconciler, credit notes to Siigo Nube", () => {
    expect(minutesAgo(0)).toBe("hace menos de un minuto");
    expect(minutesAgo(1)).toBe("hace 1 minuto");
    expect(minutesAgo(4)).toBe("hace 4 minutos");
    expect(inFlightMessage(2, 6, "invoice")).toContain("revisión automática");
    const cn = inFlightMessage(2, 6, "credit_note");
    expect(cn).toContain("Siigo Nube");
    expect(cn).not.toContain("revisión automática");
  });
});

describe("UX5 (T-02) — no development note on screen", () => {
  it("the annulled credit-note claim has no «Reservado…» line", () => {
    expect(JSON.stringify(creditNoteClaimPresentation("annulled"))).not.toContain("Reservado");
  });
});
