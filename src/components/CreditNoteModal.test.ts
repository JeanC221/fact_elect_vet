import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CreditNoteModal } from "@/components/CreditNoteModal";
import { PartialCreditNoteDrawer, partialReasonOptions } from "@/components/PartialCreditNoteDrawer";
import { annulmentErrorView, creditNoteErrorBlocksRetry, partialCreditNoteErrorView } from "@/components/creditNoteErrorView";
import type { InvoiceHistoryRow } from "@/mappers/invoiceHistory";
import type { CreditNoteQueueItem } from "@/mappers/creditNoteQueue";
import { CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE, CREDIT_NOTE_RESPONSE_LOST_CODE, isClaimConflict, translateSiigoError } from "@/services/errorTranslator";
import { SiigoApiError } from "@/services/siigoApi";

const row: InvoiceHistoryRow = {
  invoiceId: "8f1c2a7e-0000-4000-8000-000000000001",
  invoiceNumber: "FE-1-2181",
  cufe: "cufe",
  status: "Accepted",
  consultationId: "48211",
  clientName: "Inversiones Mascota Feliz SAS",
  clientDoc: "NIT 900123456",
  patientName: "Rocky",
  total: 310000,
  paymentMethod: "Efectivo",
  emittedAt: new Date("2026-10-17T15:00:00Z"),
  emittedByName: "Camila F.",
};

const modal = (props: Partial<Parameters<typeof CreditNoteModal>[0]> = {}) =>
  renderToStaticMarkup(createElement(CreditNoteModal, { row, isSubmitting: false, error: null, onClose: () => {}, onConfirm: () => {}, ...props }));

/** El botón cuyo texto es exactamente `label`. */
const button = (html: string, label: string) => html.match(new RegExp(`<button[^>]*>(?:<svg.*?</svg>)?${label}</button>`))?.[0] ?? "";

describe("CreditNoteModal (A-01, UX1b)", () => {
  it("«La consulta» / «La venta» van separadas por un espacio (antes salía «Laconsulta»)", () => {
    const html = modal().replace(/<!-- -->/g, "");
    expect(html).toContain("La consulta vuelve a la cola");
    expect(html).not.toContain("Laconsulta");
    const venta = modal({ row: { ...row, consultationId: "VM-1" }, kind: "Venta de mostrador" } as never).replace(/<!-- -->/g, "");
    expect(venta).not.toContain("Laventa");
  });
});

describe("CreditNoteModal (H-07, M-22)", () => {
  it("título con el número legible, resumen completo y consecuencia; sin el código de Siigo ni Ctrl+Enter", () => {
    const html = modal();
    expect(html).toContain('role="alertdialog"');
    for (const t of ["Anular la factura FE-1-2181", "Inversiones Mascota Feliz SAS", "NIT 900123456", "Rocky", "17/10/2026", "por Camila F.", "$310.000", "Esto no se puede deshacer."]) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain(row.invoiceId);
    expect(html).not.toContain("Ctrl+Enter");
  });
  it("el motivo empieza vacío y «Anular factura» (rojo) está deshabilitado hasta elegirlo", () => {
    const html = modal();
    expect(html).toContain("Elija un motivo…");
    const confirm = button(html, "Anular factura");
    expect(confirm).toContain("bg-danger");
    expect(confirm).toContain("disabled");
  });
  it("H-08: mientras anula muestra el intento y pide no cerrar", () => {
    const html = modal({ isSubmitting: true, retryAttempt: 2 });
    expect(html).toContain("Anulando la factura FE-1-2181");
    expect(html).toContain("Enviando la nota crédito a Siigo… intento 2 de 5");
    expect(html).toContain("No cierre esta ventana ni recargue la página.");
    expect(html).toContain("Anulando…");
  });
  it("H-09: tras respuesta perdida solo queda «Entendido, cerrar»", () => {
    const error = annulmentErrorView(translateSiigoError(new SiigoApiError(CREDIT_NOTE_RESPONSE_LOST_CODE, CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE)), undefined);
    const html = modal({ error });
    expect(html).toContain("Entendido, cerrar");
    expect(html).toContain("No sabemos si la nota crédito se creó");
    expect(html).toContain("Qué hacer ahora:");
    expect(button(html, "Anular factura")).toBe("");
  });
  it("un error que no bloquea deja el formulario y el botón", () => {
    const error = annulmentErrorView(translateSiigoError(new SiigoApiError("requests_limit", "x", 429)), 429);
    const html = modal({ error });
    expect(button(html, "Anular factura")).not.toBe("");
    expect(html).toContain('role="alert"');
  });
});

describe("annulmentErrorView (H-09, M-23)", () => {
  const view = (code: string, message: string, status: number) => annulmentErrorView(translateSiigoError(new SiigoApiError(code, message, status)), status);
  it("respuesta perdida = unknown, sin repetir el título en el texto", () => {
    const v = annulmentErrorView(translateSiigoError(new SiigoApiError(CREDIT_NOTE_RESPONSE_LOST_CODE, CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE)), undefined);
    expect(v.kind).toBe("unknown");
    expect(v.body?.startsWith("No la vuelva a emitir")).toBe(true);
    expect(creditNoteErrorBlocksRetry(v)).toBe(true);
  });
  it("un 409 del claim es conflicto y conserva el mensaje del servidor", () => {
    const v = view("annulment_not_allowed", "Esta consulta ya fue anulada con una nota crédito.", 409);
    expect(v.kind).toBe("conflict");
    expect(v.body).toBe("Esta consulta ya fue anulada con una nota crédito.");
  });
  it("lo que la auditoría da por incierto (POST enviado) = unknown: con el texto de la ruta si lo trae", () => {
    expect(view("annulment_time_budget_exhausted", "La anulación quedó bloqueada.", 504)).toMatchObject({ kind: "unknown", body: "La anulación quedó bloqueada." });
    expect(view("ambiguous_reconciliation", "Más de una nota crédito.", 409)).toMatchObject({ kind: "unknown", body: "Más de una nota crédito." });
    const raw = view("default", "Connection terminated unexpectedly", 500);
    expect(raw).toMatchObject({ kind: "unknown", title: "No sabemos si la nota crédito se creó", detail: "Connection terminated unexpectedly" });
    expect(raw.body).not.toContain("Connection");
    expect(view("service_unavailable", "Network failure while reaching the Siigo API.", 502).kind).toBe("unknown");
  });
  it("M-23: rechazada por la ruta antes de Siigo, su mensaje (nota crédito) gana a la traducción genérica (factura)", () => {
    const v = view("credit_note_settings_unavailable", "No se pudo leer la configuración de la nota crédito. No se envió nada; puede reintentar.", 503);
    expect(v).toEqual({ kind: "error", title: "No se pudo leer la configuración de la nota crédito. No se envió nada; puede reintentar." });
    expect(view("missing_credit_note_document_type", "Falta el tipo de documento.", 409).kind).toBe("error");
  });
  it("Siigo rechazó (4xx, nada creado): título sin «factura» y el texto de Siigo plegado; se puede reintentar", () => {
    const v = view("invalid_tax", "The tax is invalid", 400);
    expect(v).toMatchObject({ kind: "error", title: "No se pudo crear la nota crédito.", detail: "The tax is invalid" });
    expect(creditNoteErrorBlocksRetry(v)).toBe(false);
    expect(view("requests_limit", "x", 429).title).toContain("Siigo está recibiendo demasiadas peticiones");
  });
});

describe("partialCreditNoteErrorView (M-26)", () => {
  it("payload / idempotency inválidos y errores técnicos del navegador se envuelven con el detalle plegado", () => {
    for (const f of [{ code: "invalid_payload", message: "Payload inválido: x" }, { code: "invalid_idempotency_key", message: "Idempotency-Key inválido." }, { technical: true, message: "… no está lista para emitir (ready)." }]) {
      const v = partialCreditNoteErrorView(f);
      expect(v.title).toBe("No se pudo emitir la nota crédito.");
      expect(v.body).toBe("No se envió nada a Siigo. Actualice la lista y vuelva a intentarlo.");
      expect(v.detail).toBe(f.message);
    }
  });
  it("ya reclamada = conflicto; perdida o incierta = unknown; el resto conserva el mensaje del servidor", () => {
    expect(partialCreditNoteErrorView({ code: "credit_note_already_claimed", status: 409, message: "otro puesto" }).kind).toBe("conflict");
    expect(partialCreditNoteErrorView({ lost: true, message: CREDIT_NOTE_OUTCOME_UNKNOWN_MESSAGE }).kind).toBe("unknown");
    expect(partialCreditNoteErrorView({ code: "credit_note_unknown", status: 502, message: "Quedó bloqueada." })).toMatchObject({ kind: "unknown", body: "Quedó bloqueada." });
    expect(partialCreditNoteErrorView({ code: "duplicated_document", status: 400, message: "Duplicated" }).kind).toBe("unknown");
    expect(partialCreditNoteErrorView({ code: "provet_unavailable", status: 502, message: "Error al consultar Provet." })).toEqual({ kind: "error", title: "Error al consultar Provet." });
    expect(partialCreditNoteErrorView({ code: "payload_mismatch", status: 409, message: "No coincide." })).toEqual({ kind: "error", title: "No coincide." });
  });
});

const item: CreditNoteQueueItem = {
  provetCreditNoteId: "7731",
  creditNoteNumber: "11240007731",
  consultationId: "48211",
  documentKey: "10000048211",
  originKind: "consultation",
  state: "ready",
  message: "",
  siigoInvoiceId: row.invoiceId,
  totalCents: 3500000,
  lines: [{ provetRowId: "r1", name: "Vacuna triple felina", quantity: 1, lineTotal: 35000 } as CreditNoteQueueItem["lines"][number]],
  suggestedReason: 1,
  detectedAt: null,
  businessDaysPending: 1,
  alert: "pending",
  invoicePaymentMode: "contado",
};

const drawer = (props: Partial<Parameters<typeof PartialCreditNoteDrawer>[0]> = {}) =>
  renderToStaticMarkup(createElement(PartialCreditNoteDrawer, { item, isSubmitting: false, error: null, onClose: () => {}, onConfirm: () => {}, ...props }));

describe("CreditNoteModal · V8.6 tipo de factura", () => {
  it("una venta de mostrador vuelve «la venta» a la cola; una consulta, «la consulta»; sin tipo conocido no se afirma venta", () => {
    expect(modal({ kind: "Venta de mostrador" })).toMatch(/La\s*(<!-- -->)?venta(<!-- -->)? vuelve a la cola/);
    expect(modal({ kind: "Consulta" })).toMatch(/consulta(<!-- -->)? vuelve a la cola/);
    expect(modal({})).not.toMatch(/venta(<!-- -->)? vuelve/);
  });
});

describe("PartialCreditNoteDrawer (H-13, M-29)", () => {
  it("resumen con la factura por su número, motivo con el texto DIAN y botón rojo con el valor", () => {
    const html = drawer({ original: { ...row, total: 142500 } });
    for (const t of ["Nota crédito parcial para FE-1-2181", "Devolución 11240007731 registrada en Provet", "Lo que se devuelve", "Total de la nota crédito", "Motivo", "código 1", "Sugerido según las líneas devueltas. Confírmelo: Provet no guarda el motivo.", "Esto no se puede deshacer."]) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain(row.invoiceId);
    expect(html).not.toContain("Motivo DIAN (obligatorio)");
    expect(html).not.toContain("1 — ");
    expect(button(html, "Emitir nota crédito de \\$35\\.000")).toContain("bg-danger");
  });
  it("sin la factura en el historial cargado, titula por el número de factura de Provet (V8.6)", () => {
    expect(drawer()).toContain("Nota crédito parcial para factura 10000048211");
    expect(drawer()).not.toContain("consulta #");
  });
  it("V8.6 · venta de mostrador: «Origen» con el tipo y el número; nunca «consulta #null»", () => {
    const h = drawer({ item: { ...item, consultationId: null, documentKey: "11260004513", originKind: "counter_sale" } });
    expect(h).toContain("Nota crédito parcial para factura 11260004513");
    expect(h).toContain("Venta de mostrador · 11260004513");
    expect(h).not.toMatch(/consulta #|null/);
  });
  it("el motivo 2 dice qué hacer y está deshabilitado; los demás, el texto DIAN tal cual", () => {
    const opts = partialReasonOptions();
    expect(opts.find((o) => o.code === 2)).toEqual({ code: 2, text: "Anulación total: use Anular en el historial", disabled: true });
    expect(opts.find((o) => o.code === 3)).toEqual({ code: 3, text: "Rebaja o descuento parcial o total", disabled: false });
  });
  it("conflicto: solo «Entendido, cerrar»", () => {
    const html = drawer({ error: partialCreditNoteErrorView({ code: "credit_note_already_claimed", message: "otro puesto" }) });
    expect(html).toContain("Entendido, cerrar");
    expect(html).not.toContain("Emitir nota crédito de");
  });
});

describe("isClaimConflict (M.9)", () => {
  it("is true only for a 409 SiigoApiError", () => {
    expect(isClaimConflict(new SiigoApiError("credit_note_already_claimed", "x", 409))).toBe(true);
    expect(isClaimConflict(new SiigoApiError("default", "x", 500))).toBe(false);
    expect(isClaimConflict(new Error("409"))).toBe(false);
    expect(isClaimConflict(null)).toBe(false);
  });
});
