import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConsultationQueue, countByQueueFilter, DateCell, DEFAULT_QUEUE_SORT, effectiveDate, filterByQueueFilter, finalizedDate, formatQueueDate, isOutsideCutoff, nextQueueSort, QUEUE_SORT_CHOICES } from "@/components/ConsultationQueue";
import { nextVerifiedInvoicedIds, partitionQueueRows, type QueueStateWire } from "@/mappers/queueStateWire";
import type { ConsultationQueueRow } from "@/mappers/consultationQueue";
import { ConsultationReadOnlySummary } from "@/components/ConsultationReadOnlySummary";
import { QueueViewButton } from "@/components/QueueViewButton";
import { rowHasActions } from "@/mappers/queueFilters";

const SINCE = "2026-10-05T15:30:00.000Z"; // 10:30 Bogotá

function row(id: string, queueState?: QueueStateWire | null): ConsultationQueueRow {
  return {
    id, clientId: "c", clientName: `Cliente ${id}`, clientDoc: "1", identificationType: "CC", identificationNumber: "1",
    email: "", phone: "", items: [], patientName: "Firulais", total: 1000, paymentMethod: "Efectivo", provetStatus: "closed",
    createdAt: new Date("2026-10-05T12:00:00Z"), totalMismatch: null, fullyReversed: false,
    hasCreditNote: false, queueState,
  };
}

const S = (state: QueueStateWire["state"], reason: QueueStateWire["reason"], message: string | null, extra: Partial<QueueStateWire> = {}): QueueStateWire =>
  ({ state, reason, message, ...extra });

const CASES: Record<string, QueueStateWire> = {
  PENDIENTE: S("PENDIENTE", null, null),
  REBILL: S("PENDIENTE", "rebill", "Factura anulada; puede refacturarse"), // B7
  EDITING: S("EN_EDICION", "editing_elsewhere", "Abierta en otro puesto (recepción)", { since: SINCE }), // 9.2 fila 2
  EMITTING: S("EN_PROCESO", "emitting", "Emitiéndose", { since: SINCE }), // B1
  UNKNOWN: S("ERROR", "unknown", "El resultado de la emisión no se pudo confirmar"), // B2
  ORPHAN: S("ERROR", "orphan_pending", "Emisión sin confirmar; la revisión automática está en curso", { since: SINCE }), // B4
};

function html(rows: ConsultationQueueRow[], props: Record<string, unknown> = {}): string {
  return renderToStaticMarkup(createElement(ConsultationQueue, { rows, ...props }));
}

/** The `<tr>` of one consultation. */
function tr(markup: string, id: string): string {
  const m = markup.split("<tr ").find((chunk) => chunk.includes(`title="${id}"`));
  if (!m) throw new Error(`row ${id} not rendered`);
  return m;
}

const facturarDisabled = (rowHtml: string): boolean => /<button[^>]*disabled=""[^>]*>Facturar</.test(rowHtml);

describe("ConsultationQueue — server billing state per row (5.7)", () => {
  const rows = Object.entries(CASES).map(([id, q]) => row(id, q));
  const markup = html(rows);

  it("shows a badge and the server's message for each state", () => {
    // T14 14.5 (Q-03): the badge says who and the line under it says what to do, in 12 px; the server's own texts are untouched.
    expect(tr(markup, "PENDIENTE")).toContain("Lista");
    expect(tr(markup, "PENDIENTE")).not.toContain("Por facturar");
    expect(tr(markup, "REBILL")).toContain("puede refacturarse");
    expect(tr(markup, "EDITING")).toContain("La está revisando otro puesto");
    expect(tr(markup, "EDITING")).toContain("desde las 10:30 · puede abrirla igual");
    expect(tr(markup, "EMITTING")).toContain("Emitiendo");
    expect(tr(markup, "EMITTING")).toContain("desde las 10:30");
    expect(tr(markup, "UNKNOWN")).toContain("Resultado sin confirmar");
    expect(tr(markup, "UNKNOWN")).toContain("No la facture de nuevo");
    expect(tr(markup, "ORPHAN")).toContain("No la facture de nuevo");
    expect(tr(markup, "ORPHAN")).toContain("revisión automática");
  });

  it("never renders the client-invented «Borrador» / invoiceStatus", () => {
    expect(markup).not.toContain("Borrador");
    expect(markup).not.toContain("Estado DIAN");
  });

  it("enables «Facturar» for PENDIENTE (incl. rebill) and EN_EDICION, disables it for EN_PROCESO and ERROR", () => {
    for (const id of ["PENDIENTE", "REBILL", "EDITING"]) expect(facturarDisabled(tr(markup, id)), id).toBe(false);
    for (const id of ["EMITTING", "UNKNOWN", "ORPHAN"]) expect(facturarDisabled(tr(markup, id)), id).toBe(true);
  });

  it("warns on «Facturar» for EN_EDICION", () => {
    expect(tr(markup, "EDITING")).toContain("Otro puesto la tiene abierta");
  });

  it("disables «Facturar» for a FACTURADO row if one reaches the table", () => {
    const m = html([row("DONE", S("FACTURADO", null, null))]);
    expect(facturarDisabled(tr(m, "DONE"))).toBe(true);
  });

  it("M.8 (Q2): a row without server state is «Sin verificar» with «Facturar» disabled and the reason on the row", () => {
    const m = html([row("X", null), row("Y"), row("Z", CASES.PENDIENTE)]);
    for (const id of ["X", "Y"]) {
      expect(tr(m, id)).toContain("Sin verificar");
      expect(facturarDisabled(tr(m, id)), id).toBe(true);
      expect(tr(m, id)).toContain("No se pudo comprobar · espere o recargue");
      expect(tr(m, id)).not.toContain("Verificando estado");
    }
    expect(facturarDisabled(tr(m, "Z"))).toBe(false);
  });

  it("M.8: cached rows (status null/unavailable) reach the table with no state ⇒ none can be billed", () => {
    for (const status of [null, "unavailable"] as const) {
      const part = partitionQueueRows([row("P", CASES.PENDIENTE), row("Q", CASES.REBILL)], status, new Set());
      const m = html(part.rows);
      expect(facturarDisabled(tr(m, "P")), `${status} P`).toBe(true);
      expect(facturarDisabled(tr(m, "Q")), `${status} Q`).toBe(true);
    }
  });

  it("shows the hidden-invoiced counter and the persistent unverified warning only when told to", () => {
    expect(html([row("A", CASES.PENDIENTE)], { hiddenInvoiced: 3 })).toContain("3 ya facturadas");
    expect(html([row("A", CASES.PENDIENTE)], { hiddenInvoiced: 1 })).toContain("1 ya facturada");
    expect(html([row("A", CASES.PENDIENTE)], { hiddenInvoiced: 3, onShowHistory: () => {} })).toContain("ver en el Historial");
    expect(html([row("A", CASES.PENDIENTE)])).not.toContain("ya facturada");
    expect(html([row("A")], { stateUnverified: true })).toContain("No se pudo verificar el estado de facturación");
    expect(html([row("A", CASES.PENDIENTE)])).not.toContain("No se pudo verificar");
  });
});

describe("partitionQueueRows", () => {
  const all = [row("P", CASES.PENDIENTE), row("F", S("FACTURADO", null, null)), row("E", CASES.UNKNOWN), row("H", CASES.PENDIENTE)];
  const history = new Set(["H"]);

  it("ok: hides FACTURADO, counts it, keeps the rest with their state — history is not consulted (B7: rebill stays)", () => {
    const r = partitionQueueRows([...all, row("R", CASES.REBILL)], "ok", new Set(["R"]));
    expect(r.rows.map((x) => x.id)).toEqual(["P", "E", "H", "R"]);
    expect(r.hiddenInvoiced).toBe(1);
    expect(r.unverified).toBe(false);
    expect(r.rows[0].queueState).not.toBeNull();
  });

  it.each(["unavailable", null] as const)("%s: history filter, states dropped, unverified", (status) => {
    const r = partitionQueueRows(all, status, history);
    expect(r.rows.map((x) => x.id)).toEqual(["P", "F", "E"]);
    expect(r.rows.every((x) => x.queueState === null)).toBe(true);
    expect(r.hiddenInvoiced).toBe(0);
    expect(r.unverified).toBe(true);
  });

  it("ok but a row the server could not classify: history filter for that row and unverified", () => {
    const r = partitionQueueRows([row("N", null), row("H", null), row("P", CASES.PENDIENTE)], "ok", history);
    expect(r.rows.map((x) => x.id)).toEqual(["N", "P"]);
    expect(r.unverified).toBe(true);
  });

  describe("M.8 — stale PENDIENTE against the cross-tab invoiced set (E5)", () => {
    const verified = new Set(["P", "R", "E", "ED"]);
    const rows = [row("P", CASES.PENDIENTE), row("R", CASES.REBILL), row("E", CASES.EMITTING), row("ED", CASES.EDITING), row("N", CASES.PENDIENTE)];

    it("ok: a plain PENDIENTE the verified set calls invoiced is hidden and counted", () => {
      const r = partitionQueueRows(rows, "ok", new Set(), verified);
      expect(r.rows.map((x) => x.id)).toEqual(["R", "E", "ED", "N"]);
      expect(r.hiddenInvoiced).toBe(1);
      expect(r.unverified).toBe(false);
    });

    it("keeps rebill (annulled ⇒ billable again), EN_PROCESO and EN_EDICION even when in the set", () => {
      const r = partitionQueueRows(rows, "ok", new Set(), verified);
      expect(r.rows.map((x) => x.id)).toEqual(expect.arrayContaining(["R", "E", "ED"]));
    });

    it("the history set alone (3rd argument) never hides a trusted PENDIENTE", () => {
      const r = partitionQueueRows(rows, "ok", new Set(["P", "R", "N"]));
      expect(r.rows.map((x) => x.id)).toEqual(["P", "R", "E", "ED", "N"]);
      expect(r.hiddenInvoiced).toBe(0);
    });

    it("without the verified set, or an empty one ⇒ unchanged", () => {
      expect(partitionQueueRows(rows, "ok", new Set()).rows).toHaveLength(5);
      expect(partitionQueueRows(rows, "ok", new Set(), new Set()).rows).toHaveLength(5);
    });
  });

  it("does not mutate its input", () => {
    const input = [row("P", CASES.PENDIENTE)];
    partitionQueueRows(input, "unavailable", new Set());
    expect(input[0].queueState).toBe(CASES.PENDIENTE);
  });
});

describe("13.12 — fallback filter from the last verified server state", () => {
  const LEGACY = S("FACTURADO", "legacy_history", "Facturada"); // B9: no claim
  const INVOICED = S("FACTURADO", null, null);
  const live = [row("P", CASES.PENDIENTE), row("F", INVOICED), row("L", LEGACY), row("R", CASES.REBILL)];
  const ids = (r: { rows: ConsultationQueueRow[] }) => r.rows.map((x) => x.id);

  it.each([
    // [case, status, verified set, history page, listed, unverified]
    ["verified ⇒ unchanged (the set is not consulted)", "ok", new Set(["P", "R"]), new Set<string>(), ["P", "R"], false],
    ["unavailable with set ⇒ hides FACTURADO incl. legacy_history", "unavailable", new Set(["F", "L"]), new Set<string>(), ["P", "R"], true],
    ["unavailable without set ⇒ as today without history: list + unverified", "unavailable", new Set<string>(), new Set<string>(), ["P", "F", "L", "R"], true],
    ["unavailable: set ∪ loaded history page", "unavailable", new Set(["F"]), new Set(["L"]), ["P", "R"], true],
    ["no fetch yet (cached rows) with set ⇒ hides FACTURADO", null, new Set(["F", "L"]), new Set<string>(), ["P", "R"], true],
  ] as const)("%s", (_case, status, verified, page, listed, unverified) => {
    const filter = new Set([...verified, ...page]);
    const r = partitionQueueRows(live, status, filter);
    expect(ids(r)).toEqual(listed);
    expect(r.unverified).toBe(unverified);
  });

  it("verified poll ⇒ next set is exactly its FACTURADO rows (legacy_history included)", () => {
    const next = nextVerifiedInvoicedIds(live, "ok", new Set(["R", "GONE"]));
    // R was annulled and is billable again; GONE left the queue window.
    expect([...next].sort()).toEqual(["F", "L"]);
  });

  it("verified poll, row the server could not classify ⇒ keeps its previous membership", () => {
    const next = nextVerifiedInvoicedIds([row("A", null), row("B", null), row("F", INVOICED)], "ok", new Set(["A"]));
    expect([...next].sort()).toEqual(["A", "F"]);
  });

  it("verified poll with the same verdict ⇒ the same Set object (no write, no re-render)", () => {
    const prev = new Set(["L", "F"]);
    expect(nextVerifiedInvoicedIds(live, "ok", prev)).toBe(prev);
  });

  it.each(["unavailable", null] as const)("%s poll ⇒ the previous set, untouched", (status) => {
    const prev = new Set(["F"]);
    expect(nextVerifiedInvoicedIds([row("F", CASES.PENDIENTE)], status, prev)).toBe(prev);
  });

  it("end to end: verified poll, then the server state goes away ⇒ invoiced rows stay hidden", () => {
    const verified = nextVerifiedInvoicedIds(live, "ok", new Set());
    const r = partitionQueueRows(live, "unavailable", verified);
    expect(ids(r)).toEqual(["P", "R"]);
    expect(r.rows.every((x) => x.queueState === null)).toBe(true);
  });
});

describe("ConsultationQueue — filtro «Por facturar» por defecto (C-UX.3)", () => {
  const pend = (id: string): ConsultationQueueRow => ({ ...row(id), provetStatus: "pending" });
  const mixed = [row("C1"), row("C2"), row("C3"), pend("P1"), pend("P2")];

  it("counts each segment over all rows", () => {
    expect(countByQueueFilter(mixed)).toEqual({ closed: 3, pending: 2, zero: 0, unmapped: 0, siigo: 0, outside: 0, discarded: 0, all: 5 });
    expect(countByQueueFilter([])).toEqual({ closed: 0, pending: 0, zero: 0, unmapped: 0, siigo: 0, outside: 0, discarded: 0, all: 0 });
  });

  it("filters by Provet status; «all» hides nothing", () => {
    expect(filterByQueueFilter(mixed, "closed").map((r) => r.id)).toEqual(["C1", "C2", "C3"]);
    expect(filterByQueueFilter(mixed, "pending").map((r) => r.id)).toEqual(["P1", "P2"]);
    expect(filterByQueueFilter(mixed, "all")).toHaveLength(5);
  });

  it("«Falta mapear»: counted and filtered apart, still inside «Por facturar»; never for open or out-of-cutoff rows", () => {
    const unmapped = new Map([["C1", 2], ["P1", 1]]);
    expect(countByQueueFilter(mixed, unmapped).unmapped).toBe(1);
    expect(countByQueueFilter(mixed, unmapped).closed).toBe(3);
    expect(filterByQueueFilter(mixed, "unmapped", unmapped).map((r) => r.id)).toEqual(["C1"]);
    expect(filterByQueueFilter(mixed, "closed", unmapped).map((r) => r.id)).toEqual(["C1", "C2", "C3"]);
  });

  it("«Falta mapear»: badge on the row with its count in the tooltip, and the segment only when it has rows", () => {
    const out = html([row("C1"), row("C2")], { unmappedByRow: new Map([["C1", 2]]) });
    expect(out).toContain("Falta mapear");
    expect(out).toContain("2 ítems no tienen producto en Siigo");
    expect(html([row("C1")], { unmappedByRow: new Map() })).not.toContain("Falta mapear");
  });

  it("renders «Por facturar» active by default, with the three counts visible and the in-progress rows out of the table", () => {
    const m = html(mixed);
    expect(m).toContain("Listas por facturar (3)");
    expect(m).not.toContain("Otras"); // «Sin finalizar en Provet» ya no es una vista: es un estado del filtro «Estado»
    expect(m).toContain("Todas (5)");
    expect(m).toMatch(/aria-pressed="true"[^>]*>Listas por facturar/);
    expect(m).toContain("3 por facturar");
    expect(m).toContain('title="C1"');
    expect(m).not.toContain('title="P1"');
  });

  it("keeps the in-progress count visible even when nothing is ready to bill", () => {
    const m = html([pend("P1")]);
    expect(m).toContain("Listas por facturar (0)");
    expect(m).not.toContain("Otras");
    expect(m).toContain("No hay consultas por facturar");
    expect(m).toContain("Hay 1 consulta sin finalizar en Provet.");
  });

  it("Q-04: no hay vista «En curso»; «Sin finalizar en Provet» es un estado del filtro «Estado» y sale en «Todas»", () => {
    const m = html(mixed);
    expect(m).not.toContain("En curso");
    expect(m).not.toContain("Otras");
    expect(m).toContain("Estado");
  });

  it("Q-05: «Todas» and «Sin finalizar» empty states never claim «Sin consultas pendientes»", () => {
    expect(html([])).not.toContain("Sin consultas pendientes");
    expect(html([], { refreshSeconds: 20 })).toContain("La lista se actualiza sola cada 20 segundos.");
    expect(html([], { refreshSeconds: 20 })).toContain("avise a Administración");
  });

  it("14.6: con aviso de conexión y sin filas, el vacío no dice «todo facturado»", () => {
    const m = html([], { connectionIssue: true, refreshSeconds: 20 });
    expect(m).toContain("No se pudo traer la lista de consultas");
    expect(m).toContain("No sabemos si hay consultas por facturar");
    expect(m).not.toContain("ya está facturado");
  });

  it("Q-02: while loading with no rows, a skeleton replaces the rows and no «Facturar» button exists yet", () => {
    const m = html([], { isInitialLoading: true });
    expect(m).toContain("Trayendo consultas de Provet…");
    expect(m).toContain("Cargando consultas desde Provet…");
    expect(m).toContain('aria-busy="true"');
    expect(m).not.toContain("Facturar<");
  });
});

describe("formatQueueDate — fecha de la cola en hora de Colombia", () => {
  it("día, mes en letras y año completo; la hora en 24 h aparte", () => {
    expect(formatQueueDate(new Date("2026-10-18T15:12:00Z"))).toEqual({ day: "18 oct 2026", time: "10:12" });
  });
  it("las 21:00 de Colombia siguen siendo el mismo día (no el siguiente en UTC)", () => {
    expect(formatQueueDate(new Date("2026-10-19T02:00:00Z"))).toEqual({ day: "18 oct 2026", time: "21:00" });
  });
});

describe("Ordenar la cola — selector y encabezados", () => {
  it("por defecto: más recientes primero, y el selector lo dice", () => {
    expect(DEFAULT_QUEUE_SORT).toEqual({ column: "finalizedAt", direction: "desc" });
    const out = html([{ ...row("A"), createdAt: new Date("2026-10-01T12:00:00Z") }, { ...row("B"), createdAt: new Date("2026-10-03T12:00:00Z") }]);
    expect(out).toContain("Ordenar por");
    expect(out).toContain('<option value="recent" selected="">Más recientes primero</option>');
    expect(out.indexOf('title="B"')).toBeLessThan(out.indexOf('title="A"'));
  });

  it("el selector ofrece los ocho criterios en palabras", () => {
    expect(QUEUE_SORT_CHOICES.map((c) => c.label)).toEqual([
      "Más recientes primero", "Más antiguas primero", "Creadas: más recientes primero", "Creadas: más antiguas primero", "Cliente A → Z", "Cliente Z → A", "Total: mayor a menor", "Total: menor a mayor",
    ]);
  });

  it("clic en un encabezado: otra columna asc; la misma invierte; la fecha solo alterna y las demás vuelven al defecto", () => {
    expect(nextQueueSort(DEFAULT_QUEUE_SORT, "clientName")).toEqual({ column: "clientName", direction: "asc" });
    expect(nextQueueSort({ column: "clientName", direction: "asc" }, "clientName")).toEqual({ column: "clientName", direction: "desc" });
    expect(nextQueueSort({ column: "clientName", direction: "desc" }, "clientName")).toEqual(DEFAULT_QUEUE_SORT);
    expect(nextQueueSort(DEFAULT_QUEUE_SORT, "finalizedAt")).toEqual({ column: "finalizedAt", direction: "asc" });
    expect(nextQueueSort({ column: "finalizedAt", direction: "asc" }, "finalizedAt")).toEqual(DEFAULT_QUEUE_SORT);
  });

  it("encabezados: ⇅ tenue en las no ordenadas, con tooltip; la ordenada lo explica", () => {
    const out = html([row("A")]);
    expect(out).toContain('title="Ordenar por Cliente"');
    expect(out).toContain("opacity-40");
    expect(out).toContain("Ordenado de mayor a menor");
  });
});

describe("Filas de la cola — nombres, estado y columna Pago", () => {
  const long = { ...row("N1"), clientName: "KARIME ISABEL CARROL VENDRELL DE LA HOZ", patientName: "FROY" };

  it("el nombre largo ya no se corta a 190 px: va completo (hasta 2 líneas) y en minúsculas con inicial", () => {
    const out = html([long]);
    expect(out).toContain("Karime Isabel Carrol Vendrell de la Hoz");
    expect(out).not.toContain("max-w-[190px]");
    expect(out).toContain("line-clamp-2");
    expect(out).toContain('title="KARIME ISABEL CARROL VENDRELL DE LA HOZ"');
  });

  it("«Falta mapear» va en la misma línea que el estado (las filas no crecen)", () => {
    const out = html([row("C1")], { unmappedByRow: new Map([["C1", 1]]) });
    expect(out).toContain("flex flex-wrap items-start gap-x-1.5 gap-y-1");
    expect(out).toContain("Falta mapear");
  });

  it("la columna Pago se oculta mientras todas digan «Pendiente», y vuelve si hay un método real", () => {
    const pend = (id: string) => ({ ...row(id), paymentMethod: "Pendiente" });
    expect(html([pend("A"), pend("B")])).not.toContain(">Pago<");
    expect(html([pend("A"), { ...row("B"), paymentMethod: "Efectivo" }])).toContain(">Pago<");
  });
});

describe("Columnas de la cola — Documento y Finalizada (sin Creada)", () => {
  const closed = { ...row("F1"), createdAt: new Date("2026-10-20T14:00:00Z"), finalizedAt: "2026-10-21T21:35:00Z" };
  const open = { ...row("O1"), provetStatus: "pending" as const, createdAt: new Date("2026-10-20T14:00:00Z"), finalizedAt: null };

  it("la finalización es la fecha efectiva de una fila cerrada; abierta o ilegible cae a la creación", () => {
    expect(finalizedDate(closed)?.toISOString()).toBe("2026-10-21T21:35:00.000Z");
    expect(effectiveDate(closed).toISOString()).toBe("2026-10-21T21:35:00.000Z");
    expect(finalizedDate(open)).toBeNull();
    expect(effectiveDate(open).toISOString()).toBe("2026-10-20T14:00:00.000Z");
    expect(finalizedDate({ ...closed, finalizedAt: "no es fecha" })).toBeNull();
  });

  it("orden y títulos: Factura, Cliente, Documento, Paciente, Total, Finalizada y Estado; sin columna Creada", () => {
    const out = html([closed]);
    for (const t of ["N.º Provet", "Cliente", "Documento", "Paciente", "Total", "Finalizada", "Estado"]) expect(out).toContain(t);
    expect(out.indexOf("Documento")).toBeLessThan(out.indexOf("Paciente"));
    expect(out.indexOf("Total")).toBeLessThan(out.indexOf("Finalizada"));
    expect(out).not.toContain(">Creada<");
  });

  it("la hora va en negrita y primero, con el día relativo; «—» en finalizada si la consulta sigue abierta", () => {
    const now = new Date("2026-11-21T15:00:00Z");
    const cell = (d: Date | null) => renderToStaticMarkup(createElement(DateCell, { date: d, now }));
    expect(cell(new Date("2026-11-21T01:07:00Z"))).toBe('<b class="font-semibold">20:07</b> <span>Ayer</span>');
    expect(html([closed])).toContain('<b class="font-semibold">16:35</b>');
    expect(cell(finalizedDate(open))).toContain('title="Aún sin finalizar en Provet">—');
  });
});

describe("Espaciado de la tabla — mismo hueco, columnas cortas centradas, letra más grande", () => {
  it("ancho completo (sin tope), 13/14 px, contenido en el medio de la fila, y Documento, Pago, fechas y botón centrados; nombres a la izquierda y Total a la derecha", () => {
    const out = html([row("A")]);
    expect(out).not.toContain("table-fixed");
    expect(out).toContain("text-[13px] min-[1500px]:text-[14px]");
    expect(out).toContain("align-middle");
    expect(out).not.toContain("align-top");
    expect(out).toContain("text-center");
    expect(out).toContain("pr-5");
    expect(out).toContain("pl-4");
  });
});

describe("formatQueueDate — casos de borde", () => {
  it("medianoche de Colombia es 00:00 (no «24:00») y el día de una cifra va sin cero", () => {
    expect(formatQueueDate(new Date("2026-10-05T05:00:00Z"))).toEqual({ day: "5 oct 2026", time: "00:00" });
  });
  it("otro año y fin de año: el año siempre sale y cambia con el día de Colombia", () => {
    expect(formatQueueDate(new Date("2026-01-01T03:30:00Z"))).toEqual({ day: "31 dic 2025", time: "22:30" });
    expect(formatQueueDate(new Date("2025-09-29T19:30:00Z"))).toEqual({ day: "29 sep 2025", time: "14:30" });
  });
});

describe("ConsultationQueue — filtro «Anterior al inicio de la app» (F.4)", () => {
  const out = (id: string, reason: "before_billing_start" | "finalized_at_unknown" = "before_billing_start"): ConsultationQueueRow =>
    row(id, S("FUERA_DE_CORTE", reason, null));
  const mixed = [row("C1", S("PENDIENTE", null, null)), row("C2", S("PENDIENTE", null, null)), out("O1"), out("O2", "finalized_at_unknown"), { ...row("P1"), provetStatus: "pending" as const }];

  it("las filas fuera del corte no cuentan en «Por facturar» y tienen su propio filtro", () => {
    expect(countByQueueFilter(mixed)).toEqual({ closed: 2, pending: 1, zero: 0, unmapped: 0, siigo: 0, outside: 2, discarded: 0, all: 5 });
    expect(filterByQueueFilter(mixed, "closed").map((r) => r.id)).toEqual(["C1", "C2"]);
    expect(filterByQueueFilter(mixed, "outside").map((r) => r.id)).toEqual(["O1", "O2"]);
    expect(filterByQueueFilter(mixed, "all")).toHaveLength(5);
  });

  it("el segmento aparece con su conteo y la tabla por defecto no lista esas filas", () => {
    const m = html(mixed);
    expect(m).toContain("Listas por facturar (2)");
    // O10/V5.1: vive en «Otras (2)» (las 2 fuera del corte; «Sin finalizar» ya es un estado, no una vista); el menú trae su nombre y contador.
    expect(m).toContain("Otras (2)");
    expect(m).not.toContain("Anterior al inicio de la app (2)</button>");
    expect(m).toContain("Todas (5)");
    expect(m).not.toContain('title="O1"');
  });

  it("sin filas fuera del corte el segmento no se ofrece", () => {
    expect(html([row("C1", S("PENDIENTE", null, null))])).not.toContain("Anterior al inicio de la app");
  });

  it("«Facturar» solo se dibuja en filas que se pueden facturar aquí", () => {
    expect(isOutsideCutoff(mixed[2])).toBe(true);
    expect(isOutsideCutoff(mixed[3])).toBe(true);
    expect(isOutsideCutoff(mixed[0])).toBe(false);
    expect(isOutsideCutoff(row("X", null))).toBe(false); // sin verificar: no es «fuera del corte»
    expect(html([mixed[0]])).toContain(">Facturar<");
  });
});

describe("F.7 — marca de Siigo en la fila", () => {
  const pending: QueueStateWire = { state: "PENDIENTE", reason: null, message: null };
  const one: ConsultationQueueRow = { ...row("A1", pending), externalMatch: { kind: "one", name: "FV-3-20417" } as const };
  const many: ConsultationQueueRow = { ...row("A2", pending), externalMatch: { kind: "many", names: ["FV-3-20422", "FV-3-20425"] } };
  const plain: ConsultationQueueRow = { ...row("A3", pending), externalMatch: { kind: "none" } as const };

  it("«Ya facturada en Siigo · FV» sin botón; «Posible…» conserva «Facturar»", () => {
    const markup = html([one, many, plain]);
    // «Ya facturada» no se lista en «Por facturar»: vive en su filtro.
    expect(markup).not.toContain('title="A1"');
    expect(markup).toContain("Otras (1)"); // O10: su filtro vive en «Otras ▾»
    expect(tr(markup, "A2")).toContain("Revisar en Siigo");
    expect(tr(markup, "A2")).toContain("Mismo valor que FV-3-20422, 20425");
    expect(tr(markup, "A2")).toContain("Facturar");
    expect(tr(markup, "A3")).not.toContain("Siigo");
  });
  it("«Ya facturada» no cuenta como «Por facturar»", () => {
    expect(countByQueueFilter([one, many, plain]).closed).toBe(2);
  });
  it("aviso solo cuando la lectura de Siigo no está completa y fresca", () => {
    const fresh = { state: "fresh", complete: true, unreadable: 0, readAt: new Date().toISOString() } as const;
    expect(html([plain], { siigoIndex: fresh })).not.toContain("No se pudo leer Siigo");
    expect(html([plain], { siigoIndex: { state: "unavailable", complete: null, unreadable: null, readAt: null } })).toContain("No se pudo leer Siigo");
    expect(html([plain], { siigoIndex: { ...fresh, complete: false } })).toContain("Se leyó solo parte de Siigo");
  });
});

describe("ConsultationQueue — filtro «Ya facturadas en Siigo»", () => {
  const pending = S("PENDIENTE", null, null);
  const one = (id: string): ConsultationQueueRow => ({ ...row(id, pending), externalMatch: { kind: "one", name: "FV-3-20417" } as const });
  const many: ConsultationQueueRow = { ...row("M1", pending), externalMatch: { kind: "many", names: ["FV-3-1", "FV-3-2"] } };
  const mixed = [row("C1", pending), one("S1"), one("S2"), many];

  it("las «Ya facturada en Siigo» salen de «Por facturar» y tienen su filtro; «Posible…» se queda", () => {
    expect(countByQueueFilter(mixed)).toEqual({ closed: 2, pending: 0, zero: 0, unmapped: 0, siigo: 2, outside: 0, discarded: 0, all: 4 });
    expect(filterByQueueFilter(mixed, "siigo").map((r) => r.id)).toEqual(["S1", "S2"]);
    expect(filterByQueueFilter(mixed, "closed").map((r) => r.id)).toEqual(["C1", "M1"]);
  });

  it("el filtro solo cuenta en «Otras» con N > 0", () => {
    expect(html(mixed)).toContain("Otras (2)");
    expect(html([row("C1", pending)])).not.toContain("Otras");
  });
});

describe("ConsultationQueue — vacío con fallo de conexión (429 en producción 2026-11-17)", () => {
  it("con connectionIssue y sin filas NO dice «ya está facturado»", () => {
    const m = html([], { connectionIssue: true, isInitialLoading: false });
    expect(m).toContain("No se pudo traer la lista de consultas");
    expect(m).not.toContain("ya está facturado");
  });
  it("sin connectionIssue el vacío «Todo facturado» sigue igual", () => {
    expect(html([], { isInitialLoading: false })).toContain("ya está facturado");
  });
});

describe("«Ver consulta» (ojo) en el escritorio", () => {
  it("las filas con botones (Facturar / Revisar y facturar) no traen el ojo", () => {
    const markup = html([row("A", S("PENDIENTE", null, null)), row("B", S("ERROR", "unknown", "El resultado de la emisión no se pudo confirmar"))]);
    for (const id of ["A", "B"]) expect(tr(markup, id)).not.toContain("Ver consulta #");
  });
  it("el ojo es solo para la fila sin acciones: anterior al inicio de la app o ya facturada en Siigo", () => {
    const outside = row("O", S("FUERA_DE_CORTE", "before_billing_start", null));
    const siigo = { ...row("S", S("PENDIENTE", null, null)), externalMatch: { kind: "one", name: "FV-3-1" } as const };
    expect(rowHasActions(outside)).toBe(false);
    expect(rowHasActions(siigo)).toBe(false);
    expect(rowHasActions(row("A", S("PENDIENTE", null, null)))).toBe(true);
    expect(rowHasActions({ ...row("M", S("PENDIENTE", null, null)), externalMatch: { kind: "many", names: ["FV-1", "FV-2"] } })).toBe(true);
  });
  it("V2.5: con el número de Provet el ojo dice «Ver factura <número>»", () => {
    const markup = renderToStaticMarkup(createElement(QueueViewButton, { id: "11260004512", onView: () => {} }));
    expect(markup).toContain('aria-label="Ver factura 11260004512"');
  });
  it("el botón es de solo lectura: no emite, solo avisa cuál abrir", () => {
    const markup = renderToStaticMarkup(createElement(QueueViewButton, { id: "17195", onView: () => {} }));
    expect(markup).toContain('aria-label="Ver consulta #17195"');
    expect(markup).toContain('title="Ver el detalle de la consulta"');
    expect(markup).toContain('type="button"');
  });
  it("el cajón: en el celular dice que se factura en un computador; en el escritorio no", () => {
    const r = row("X", S("FUERA_DE_CORTE", "before_billing_start", null));
    const open = (mobile: boolean) => renderToStaticMarkup(createElement(ConsultationReadOnlySummary, { row: r, isAdmin: false, mobile, onClose: () => {} }));
    expect(open(true)).toContain("Para facturar, abra esta consulta en un computador o una tablet.");
    expect(open(false)).not.toContain("Para facturar, abra esta consulta");
  });
});

describe("V2.5 — número de factura en la cola", () => {
  const num = (id: string) => ({ ...row(id, S("PENDIENTE", null, null)) });
  it("la columna se llama «N.º Provet», muestra el número sin «#» y el buscador lo dice", () => {
    const m = html([num("11260004512")]);
    expect(m).toContain(">N.º Provet<");
    expect(m).toContain("11260004512");
    expect(m).not.toContain("#11260004512");
    expect(m).toContain('placeholder="Cliente, paciente o n.º de factura"');
    expect(m).toContain("Ventas por facturar");
  });
});

describe("ConsultationQueue — «Descartadas» y la barra del plan V (V5.1)", () => {
  const withState = (id: string, state: "DESCARTADA" | "FUERA_DE_CORTE", over: Partial<ConsultationQueueRow> = {}): ConsultationQueueRow => ({ ...row(id), ...over, queueState: { state, reason: null, message: null } });
  const mixed = [row("C1"), withState("D1", "DESCARTADA"), withState("D2", "DESCARTADA", { total: 0 }), withState("O1", "FUERA_DE_CORTE"), { ...row("P1"), provetStatus: "pending" as const }];

  it("una descartada sale de «Listas», «Sin cobro» y «Falta mapear» y va a «Descartadas»; «Todas» no oculta nada", () => {
    const unmapped = new Map([["D1", 1], ["C1", 1]]);
    expect(filterByQueueFilter(mixed, "discarded", unmapped).map((r) => r.id)).toEqual(["D1", "D2"]);
    expect(filterByQueueFilter(mixed, "closed", unmapped).map((r) => r.id)).toEqual(["C1"]);
    expect(filterByQueueFilter(mixed, "zero", unmapped)).toEqual([]);
    expect(filterByQueueFilter(mixed, "unmapped", unmapped).map((r) => r.id)).toEqual(["C1"]);
    expect(filterByQueueFilter(mixed, "all", unmapped)).toHaveLength(5);
  });

  it("los conteos son disjuntos: closed + pending + zero + siigo + outside + discarded = todas", () => {
    const c = countByQueueFilter(mixed);
    expect(c).toEqual({ closed: 1, pending: 1, zero: 0, unmapped: 0, siigo: 0, outside: 1, discarded: 2, all: 5 });
    expect(c.closed + c.pending + c.zero + c.siigo + c.outside + c.discarded).toBe(c.all);
  });

  it("una pendiente descartada cuenta solo en «Descartadas»", () => {
    const d = withState("DP", "DESCARTADA", { provetStatus: "pending" });
    expect(countByQueueFilter([d, row("C1")])).toMatchObject({ closed: 1, pending: 0, discarded: 1 });
    expect(filterByQueueFilter([d], "pending")).toEqual([]);
  });
});
