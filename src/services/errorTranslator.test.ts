import { IncompleteCustomerNameError } from "@/mappers/customerNormalizer";
import { MissingCustomerAddressError } from "@/mappers/customerAddress";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  translateSiigoError,
  isRetryable,
  calculateBackoff,
  retryWithBackoff,
  SERVER_RETRIED_CODES,
  EMISSION_OUTCOME_UNKNOWN_MESSAGE,
  CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE,
  advanceEmissionHolds,
  failureError,
  holdsEmission,
  lostResponseError,
  sendOrLost,
  showsOutcomeUnknownText,
} from "./errorTranslator";
import { EmptyConsultationError, UnmappedItemError } from "@/mappers/provetToSiigo";
import { SiigoApiError } from "./siigoApi";
import { SiigoConfigError } from "./siigoConfig";
import { UnmappedPaymentMethodError } from "@/mappers/catalogMapping";

describe("translateSiigoError", () => {
  it("maps invalid_identification to error/edit_identification/non-retryable", () => {
    const r = translateSiigoError(new SiigoApiError("invalid_identification", "raw id msg"));
    expect(r).toMatchObject({ code: "invalid_identification", severity: "error", quickAction: "edit_identification", retryable: false });
    expect(r.message).toContain("identificación");
    expect(r.detail).toBe("raw id msg");
  });

  it("task 1.5 / M.4 — emission_time_budget_exhausted says the outcome is unknown and not to re-emit, never 'intente nuevamente'", () => {
    const r = translateSiigoError(new SiigoApiError("emission_time_budget_exhausted", "server detail"));
    expect(r).toMatchObject({ severity: "error", retryable: false, message: EMISSION_OUTCOME_UNKNOWN_MESSAGE, detail: "server detail" });
    expect(r.message).toContain("No la vuelva a emitir");
    expect(r.message).not.toContain("intente nuevamente");
  });

  it("task 1.5 — emission_not_started_time_budget says nothing was created", () => {
    const r = translateSiigoError(new SiigoApiError("emission_not_started_time_budget", "x"));
    expect(r.message).toContain("No se creó nada");
  });

  it("task 1.6 — credit-note budget codes say the document is blocked and are never retryable", () => {
    for (const code of ["annulment_time_budget_exhausted", "credit_note_time_budget_exhausted"]) {
      const r = translateSiigoError(new SiigoApiError(code, "x"));
      expect(r).toMatchObject({ code, severity: "error", retryable: false });
      expect(r.message).toContain("bloqueada");
      expect(r.message).not.toContain("intente nuevamente");
    }
  });

  it("task 12.2 — annulment_invoice_mismatch says nothing was sent and is not retryable", () => {
    const r = translateSiigoError(new SiigoApiError("annulment_invoice_mismatch", "x"));
    expect(r).toMatchObject({ code: "annulment_invoice_mismatch", severity: "error", retryable: false });
    expect(r.message).toContain("No se envió nada a Siigo");
  });

  it.each([
    "credit_note_source_unverified",
    "credit_note_source_mismatch",
    "credit_note_source_unavailable",
    "credit_note_settings_unavailable",
    "missing_credit_note_document_type",
  ])("task 12.4 — %s has its own Spanish entry, says nothing was sent and is not retryable", (code) => {
    const r = translateSiigoError(new SiigoApiError(code, "x"));
    expect(r).toMatchObject({ code, retryable: false });
    expect(r.message).not.toBe("No se pudo emitir la factura. Verifique los datos e intente nuevamente.");
  });

  it("task 11.10 — source_not_accepted keeps the route's own advice (Draft/Rejected/unreadable)", () => {
    const message = "Solo se puede anular una factura aceptada por la DIAN. La DIAN la rechazó: corríjala y reenvíela desde Siigo Nube. No se envió nada y la factura no quedó bloqueada.";
    const r = translateSiigoError(new SiigoApiError("source_not_accepted", message));
    expect(r).toMatchObject({ code: "source_not_accepted", message, retryable: false });
  });

  it.each(["emission_mode_mismatch", "config_corrupt"])("task 10.14 — %s keeps the route's own advice (reload / Ajustes)", (code) => {
    const message = "El modo de emisión configurado es Producción (timbra ante la DIAN)… Recargue la página y vuelva a emitir.";
    const r = translateSiigoError(new SiigoApiError(code, message));
    expect(r).toMatchObject({ code, message, retryable: false });
  });

  it.each(["billing_start_missing", "before_billing_start", "settings_missing", "external_invoice_match"])("F.3/F.8a — %s keeps the route's own advice", (code) => {
    const message = "La factura de Provet de la consulta #16471 se finalizó antes de la fecha de inicio de la app: se factura en Siigo Nube.";
    const r = translateSiigoError(new SiigoApiError(code, message));
    expect(r).toMatchObject({ code, message, retryable: false, quickAction: "none" });
  });

  it.each(["direct_emission_disabled", "direct_not_eligible"])("E.2 — %s keeps the route's own advice («use Revisar»), not retryable", (code) => {
    const message = "La emisión directa desde la cola no está activada. Use «Revisar» para abrir el panel y emitir desde allí.";
    const r = translateSiigoError(new SiigoApiError(code, message));
    expect(r).toMatchObject({ code, message, severity: "warning", retryable: false, quickAction: "none" });
    expect(holdsEmission(code)).toBe(false);
  });

  it("task 2.7 — queue_time_budget_exhausted says nothing was modified", () => {
    const r = translateSiigoError(new SiigoApiError("queue_time_budget_exhausted", "x"));
    expect(r.code).toBe("queue_time_budget_exhausted");
    expect(r.message).toMatch(/No se modificó nada/);
  });

  it("task 1.6 — credit_note_not_started_time_budget says nothing was created", () => {
    const r = translateSiigoError(new SiigoApiError("credit_note_not_started_time_budget", "x"));
    expect(r.message).toContain("No se creó nada");
  });

  it("maps invalid_total_payments to error/edit_payments/non-retryable", () => {
    const r = translateSiigoError(new SiigoApiError("invalid_total_payments", "x"));
    expect(r).toMatchObject({ severity: "error", quickAction: "none", retryable: false });
    expect(r.message).toContain("redondeo");
    expect(r.message).toContain("área que corresponde");
  });

  it("maps parameter_required to error/edit_email/non-retryable", () => {
    const r = translateSiigoError(new SiigoApiError("parameter_required", "x"));
    expect(r).toMatchObject({ severity: "error", quickAction: "edit_email", retryable: false });
  });

  it("CF3 — customer_settings: se corrige en Siigo Nube y se recarga, no en el cajón (Siigo ignora el correo del cuerpo en un tercero existente)", () => {
    const r = translateSiigoError(new SiigoApiError("customer_settings", "x"));
    expect(r).toMatchObject({ code: "customer_settings", severity: "error", quickAction: "reload", retryable: false });
    expect(r.quickAction).not.toBe("edit_email");
    expect(r.message).toContain("Siigo Nube");
    expect(r.message).toMatch(/corr[ií]jalo|agr[eé]gue|cree/i);
  });

  it("CE6 — un 4xx de cliente (inexistente o inactivo) nombra Siigo Nube y ofrece recargar", () => {
    for (const code of ["invalid_reference", "parameter_inactive"]) {
      const r = translateSiigoError(new SiigoApiError(code, "x"));
      expect(r).toMatchObject({ code, severity: "error", quickAction: "reload", retryable: false });
      expect(r.message).toMatch(/cliente/i);
      expect(r.message).toContain("Siigo Nube");
      expect(r.message).toMatch(/activo/i);
    }
  });

  it("CE6 — customer_id_only_disabled muestra el texto del servidor, sin «verifique los datos»", () => {
    const r = translateSiigoError(new SiigoApiError("customer_id_only_disabled", "Recargue la página."));
    expect(r).toMatchObject({ code: "customer_id_only_disabled", message: "Recargue la página.", quickAction: "none", retryable: false });
  });

  it("10.19 — requests_limit no promete reintento automático", () => {
    const r = translateSiigoError(new SiigoApiError("requests_limit", "x"));
    expect(r).toMatchObject({ severity: "warning", quickAction: "none", retryable: true });
    expect(r.message).not.toMatch(/autom[aá]tico/i);
  });

  it("10.19 — Siigo contract codes have their own non-retryable text and no quick action", () => {
    for (const code of ["unmapped_item", "item_taxes_mismatch", "invalid_partner_id", "header_required", "siigo_base_url_conflict", "catalog_truncated"]) {
      const r = translateSiigoError(new SiigoApiError(code, "raw"));
      expect(r).toMatchObject({ code, severity: "error", quickAction: "none", retryable: false, detail: "raw" });
      expect(r.message).not.toContain("Verifique los datos e intente");
    }
  });

  it("10.19 — SiigoConfigError (conflicting base URLs) is translated, not defaulted", () => {
    const r = translateSiigoError(new SiigoConfigError("siigo_base_url_conflict", "raw"));
    expect(r).toMatchObject({ code: "siigo_base_url_conflict", retryable: false });
    expect(r.message).not.toMatch(/SIIGO_/);
    expect(r.message).toContain("soporte técnico");
  });

  it("maps service_unavailable to warning/save_draft/retryable", () => {
    const r = translateSiigoError(new SiigoApiError("service_unavailable", "x"));
    expect(r).toMatchObject({ severity: "warning", quickAction: "save_draft", retryable: true });
  });

  it("maps auth_failed to error/none/non-retryable", () => {
    const r = translateSiigoError(new SiigoApiError("auth_failed", "Credenciales inválidas"));
    expect(r).toMatchObject({ code: "auth_failed", severity: "error", quickAction: "none", retryable: false });
    expect(r.message).toContain("llaves del servidor");
    expect(r.message).not.toContain("Configuración");
    expect(r.detail).toBe("Credenciales inválidas");
  });

  it("falls back to default for unknown SiigoApiError codes", () => {
    const r = translateSiigoError(new SiigoApiError("unknown_code", "raw unknown"));
    expect(r).toMatchObject({ code: "unknown_code", severity: "error", quickAction: "none", retryable: false });
    expect(r.detail).toBe("raw unknown");
  });

  it("falls back to default for non-SiigoApiError exceptions", () => {
    expect(translateSiigoError(new Error("raw"))).toMatchObject({ code: "default", severity: "error" });
    expect(translateSiigoError(new Error("raw")).detail).toBe("raw");
  });

  it("maps UnmappedPaymentMethodError to error/edit_payments/non-retryable", () => {
    const err = new UnmappedPaymentMethodError("Davivienda");
    const r = translateSiigoError(err);
    expect(r).toMatchObject({ code: "unmapped_payment", severity: "error", quickAction: "edit_payments", retryable: false });
    expect(r.message).toContain("Davivienda");
    expect(r.message).toContain("Ajustes → Catálogo");
    expect(r.message).not.toContain("Mapeo de");
  });

  it("falls back to default for null/undefined", () => {
    expect(translateSiigoError(null).code).toBe("default");
    expect(translateSiigoError(undefined).code).toBe("default");
  });

  it("passes the server's consultation_already_claimed message through verbatim instead of the generic retry advice", () => {
    const serverMessage = "Esta consulta ya fue facturada (factura INV-77). No se emitió una segunda factura.";
    const r = translateSiigoError(new SiigoApiError("consultation_already_claimed", serverMessage, 409));
    expect(r.message).toBe(serverMessage);
    expect(r.retryable).toBe(false);
    expect(r.message).not.toContain("intente nuevamente");
  });

  it("does not claim the invoice was never sent when Siigo is unreachable — that is unknowable and would invite a duplicate", () => {
    const r = translateSiigoError(new SiigoApiError("service_unavailable", "Network failure while reaching the Siigo API."));
    expect(r.message).not.toContain("NO fue enviada");
    expect(r.message).toContain("Siigo Nube");
  });
});

describe("customer identification messages (task 9.11)", () => {
  it.each(["bad_dv", "ambiguous_nit", "unsupported_id_type"])("%s → error/edit_identification with its own message", (code) => {
    const r = translateSiigoError(new SiigoApiError(code, "raw"));
    expect(r).toMatchObject({ code, severity: "error", quickAction: "edit_identification", retryable: false });
    expect(r.message).not.toBe("No se pudo emitir la factura. Verifique los datos e intente nuevamente.");
    expect(r.detail).toBe("raw");
  });

  it("missing_city points at the default-city setting", () => {
    const r = translateSiigoError(new SiigoApiError("missing_city", "raw"));
    expect(r).toMatchObject({ code: "missing_city", severity: "error", quickAction: "none", retryable: false });
    expect(r.message).toContain("Ajustes");
  });

  it("invalid_identification no longer assumes a cédula or NIT", () => {
    const r = translateSiigoError(new SiigoApiError("invalid_identification", "raw"));
    expect(r.message).not.toMatch(/cédula o NIT/i);
    expect(r.message).toMatch(/tipo/i);
  });

  it("IncompleteCustomerNameError keeps its own message and opens the drawer", () => {
    const err = new IncompleteCustomerNameError();
    const r = translateSiigoError(err);
    expect(r).toMatchObject({ code: "incomplete_customer_name", message: err.message, severity: "error", quickAction: "edit_identification", retryable: false });
  });

  it("MissingCustomerAddressError keeps its own message, by field (9.10)", () => {
    for (const [field, code] of [["city", "missing_city"], ["address", "missing_address"]] as const) {
      const err = new MissingCustomerAddressError(field);
      expect(translateSiigoError(err)).toMatchObject({ code, message: err.message, severity: "error", quickAction: "edit_identification", retryable: false });
    }
  });
});

describe("isRetryable", () => {
  it("returns true for transient codes", () => {
    expect(isRetryable("requests_limit")).toBe(true);
    expect(isRetryable("service_unavailable")).toBe(true);
  });

  it("returns false for non-retryable codes", () => {
    expect(isRetryable("invalid_identification")).toBe(false);
    expect(isRetryable("default")).toBe(false);
  });
});

describe("calculateBackoff", () => {
  it("returns ~1000ms for attempt 0 (±500 jitter)", () => {
    const d = calculateBackoff(0);
    expect(d).toBeGreaterThanOrEqual(1000);
    expect(d).toBeLessThanOrEqual(1500);
  });

  it("grows exponentially: attempt 1 ~2000ms, attempt 2 ~4000ms", () => {
    expect(calculateBackoff(1)).toBeGreaterThanOrEqual(2000);
    expect(calculateBackoff(1)).toBeLessThanOrEqual(2500);
    expect(calculateBackoff(2)).toBeGreaterThanOrEqual(4000);
    expect(calculateBackoff(2)).toBeLessThanOrEqual(4500);
  });

  it("returns -1 when attempt >= maxRetries", () => {
    expect(calculateBackoff(5)).toBe(-1);
    expect(calculateBackoff(10)).toBe(-1);
  });

  it("respects custom maxRetries", () => {
    expect(calculateBackoff(3, 3)).toBe(-1);
    expect(calculateBackoff(2, 3)).toBeGreaterThanOrEqual(0);
  });
});

describe("retryWithBackoff", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("returns immediately on first-attempt success", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const onRetry = vi.fn();
    const result = await retryWithBackoff(fn, { maxRetries: 3, onRetry });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });

  it("retries on retryable errors and succeeds", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new SiigoApiError("requests_limit", "rate")).mockResolvedValue("ok");
    const onRetry = vi.fn();
    const promise = retryWithBackoff(fn, { maxRetries: 3, onRetry });
    await vi.advanceTimersByTimeAsync(2000);
    const result = await promise;
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("task 10.9 — nonRetryableCodes makes a retryable code fail at once, others still retry", async () => {
    const limited = vi.fn().mockRejectedValue(new SiigoApiError("requests_limit", "rate"));
    const onRetry = vi.fn();
    await expect(retryWithBackoff(limited, { maxRetries: 5, nonRetryableCodes: ["requests_limit"], onRetry })).rejects.toMatchObject({ code: "requests_limit" });
    expect(limited).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();

    const down = vi.fn().mockRejectedValueOnce(new SiigoApiError("service_unavailable", "down")).mockResolvedValue("ok");
    const promise = retryWithBackoff(down, { maxRetries: 3, nonRetryableCodes: ["requests_limit"] });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toBe("ok");
    expect(down).toHaveBeenCalledTimes(2);
  });

  it("task 10.24 — SERVER_RETRIED_CODES (invoice and annulment in page.tsx): a requests_limit fails at once, service_unavailable still retries", async () => {
    expect(SERVER_RETRIED_CODES).toEqual(["requests_limit"]);
    const limited = vi.fn().mockRejectedValue(new SiigoApiError("requests_limit", "rate"));
    const onRetry = vi.fn();
    await expect(retryWithBackoff(limited, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES, onRetry })).rejects.toMatchObject({ code: "requests_limit" });
    expect(limited).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();

    const down = vi.fn().mockRejectedValueOnce(new SiigoApiError("service_unavailable", "down")).mockResolvedValue("ok");
    const promise = retryWithBackoff(down, { maxRetries: 5, nonRetryableCodes: SERVER_RETRIED_CODES });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toBe("ok");
    expect(down).toHaveBeenCalledTimes(2);
  });

  it("throws immediately on non-retryable errors", async () => {
    const fn = vi.fn().mockRejectedValue(new SiigoApiError("invalid_identification", "bad"));
    await expect(retryWithBackoff(fn, { maxRetries: 3 })).rejects.toMatchObject({ code: "invalid_identification" });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("throws after exhausting max retries", async () => {
    const err = new SiigoApiError("service_unavailable", "down");
    const fn = vi.fn().mockRejectedValue(err);
    const onRetry = vi.fn();
    // Catch immediately to prevent unhandled rejection
    const promise = retryWithBackoff(fn, { maxRetries: 2, onRetry }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(10000);
    const result = await promise;
    expect(result).toMatchObject({ code: "service_unavailable" });
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it("10.10 — surfaces the unmapped items by name as unmapped_item, not as generic advice", () => {
    const r = translateSiigoError(new UnmappedItemError([{ name: "Hemograma", code: "LAB-1", reason: "no_mapping" }]));
    expect(r.code).toBe("unmapped_item");
    expect(r.retryable).toBe(false);
    expect(r.message).toContain("Hemograma");
    expect(r.message).not.toContain("intente nuevamente");
  });

  it("surfaces the empty-consultation remedy verbatim instead of generic retry advice", () => {
    const r = translateSiigoError(new EmptyConsultationError("no_amount"));
    expect(r.code).toBe("empty_consultation");
    expect(r.retryable).toBe(false);
    expect(r.message).toContain("Provet");
    expect(r.message).not.toContain("intente nuevamente");
  });
});


describe("M.4 — emission outcome unknown (§16.3-C)", () => {
  it("emission_unverified and emission_time_budget_exhausted show the unknown-outcome text, not a retry", () => {
    for (const code of ["emission_unverified", "emission_time_budget_exhausted"]) {
      const r = translateSiigoError(new SiigoApiError(code, "x", 502));
      expect(r).toMatchObject({ code, message: EMISSION_OUTCOME_UNKNOWN_MESSAGE, retryable: false, quickAction: "none" });
    }
  });

  it("a lost invoice response shows the fixed text with no detail and is not retryable", () => {
    const r = translateSiigoError(lostResponseError("invoice"));
    expect(r).toMatchObject({ code: "emission_response_lost", message: EMISSION_OUTCOME_UNKNOWN_MESSAGE, retryable: false, quickAction: "none" });
    expect(r.detail).toBeUndefined();
  });

  it("a lost credit-note response names the credit note and says where to look", () => {
    const r = translateSiigoError(lostResponseError("credit_note"));
    expect(r).toMatchObject({ code: "credit_note_response_lost", message: CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE, retryable: false });
    expect(r.message).toContain("Siigo Nube");
  });

  it("sendOrLost turns a rejected fetch into the lost-response error and passes answers through", async () => {
    await expect(sendOrLost("invoice", async () => { throw new TypeError("Failed to fetch"); })).rejects.toMatchObject({ code: "emission_response_lost" });
    await expect(sendOrLost("credit_note", async () => { throw new TypeError("Failed to fetch"); })).rejects.toMatchObject({ code: "credit_note_response_lost" });
    await expect(sendOrLost("invoice", async () => 7)).resolves.toBe(7);
  });

  it("failureError: the server's code and message win; a 5xx without JSON is a lost response; a 4xx without JSON stays default", () => {
    expect(failureError("invoice", 502, { error: { code: "emission_unverified", message: "m" } }, "f")).toMatchObject({ code: "emission_unverified", message: "m", status: 502 });
    expect(failureError("invoice", 504, null, "f")).toMatchObject({ code: "emission_response_lost", message: EMISSION_OUTCOME_UNKNOWN_MESSAGE, status: 504 });
    expect(failureError("credit_note", 502, null, "f")).toMatchObject({ code: "credit_note_response_lost", message: CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE });
    expect(failureError("invoice", 400, null, "fallback")).toMatchObject({ code: "default", message: "fallback" });
    expect(failureError("invoice", 500, {}, "fallback")).toMatchObject({ code: "default", message: "fallback" });
  });

  it("holdsEmission covers the five cases of the plan and nothing that proves 'not created'", () => {
    for (const code of ["emission_response_lost", "emission_unverified", "emission_time_budget_exhausted", "consultation_already_claimed"]) expect(holdsEmission(code)).toBe(true);
    for (const code of ["emission_not_started_time_budget", "invalid_identification", "requests_limit", "default"]) expect(holdsEmission(code)).toBe(false);
  });

  it("consultation_already_claimed keeps the server's per-state text (who/what), only the outcome-unknown ones force the fixed text", () => {
    expect(showsOutcomeUnknownText("consultation_already_claimed")).toBe(false);
    expect(showsOutcomeUnknownText("emission_response_lost")).toBe(true);
    expect(showsOutcomeUnknownText("emission_unverified")).toBe(true);
  });

  it("F-03 — a document created with an unreadable answer: the server's «SÍ existe» text, never a retry, and the button stays off", () => {
    for (const code of ["emission_created_unreadable", "annulment_created_unreadable", "credit_note_created_unreadable"]) {
      const r = translateSiigoError(new SiigoApiError(code, "la factura SÍ existe en Siigo (id X). NO la reemita.", 502));
      expect(r).toMatchObject({ code, message: "la factura SÍ existe en Siigo (id X). NO la reemita.", retryable: false, quickAction: "none" });
      expect(r.message).not.toContain("intente nuevamente");
    }
    expect(holdsEmission("emission_created_unreadable")).toBe(true);
    expect(showsOutcomeUnknownText("emission_created_unreadable")).toBe(false);
  });

  it("F-05 — provet_total_missing shows the server's text (revise en Provet), never a retry", () => {
    const r = translateSiigoError(new SiigoApiError("provet_total_missing", "La factura de Provet de la consulta #9 no trae su total con IVA…", 409));
    expect(r).toMatchObject({ code: "provet_total_missing", retryable: false, quickAction: "none" });
    expect(r.message).toContain("consulta #9");
  });

  it("advanceEmissionHolds: the first verified poll may predate the claim, the second releases", () => {
    const held = new Map([["c1", 0]]);
    const afterFirst = advanceEmissionHolds(held);
    expect(afterFirst.get("c1")).toBe(1);
    expect(advanceEmissionHolds(afterFirst).has("c1")).toBe(false);
  });

  it("advanceEmissionHolds tracks each consultation separately and returns the same map when nothing is held", () => {
    const empty = new Map<string, number>();
    expect(advanceEmissionHolds(empty)).toBe(empty);
    const next = advanceEmissionHolds(new Map([["a", 1], ["b", 0]]));
    expect([...next]).toEqual([["b", 1]]);
  });
});
