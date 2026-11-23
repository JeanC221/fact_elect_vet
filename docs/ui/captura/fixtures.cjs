// Fixture data for the UI capture. EVERYTHING here is invented (names, ids, amounts).
// Shapes mirror the parsers in src/hooks, src/mappers and src/schemas.

const NOW = Date.now();
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();
const minsAgo = (m) => iso(NOW - m * MIN);
const daysAgo = (d, h = 10) => {
  const t = new Date(NOW - d * DAY);
  t.setUTCHours(h + 5, 15, 0, 0); // h in Bogotá time
  return t.toISOString();
};

// Fake Siigo-style GUIDs (the real ids are GUIDs, which is what the UI shows).
const guid = (n) => {
  const h = (n * 2654435761 >>> 0).toString(16).padStart(8, "0");
  return `${h}-4b7d-4c1e-9a0f-${String(n).padStart(12, "0")}`;
};
const cufe = (n) => ("c0fe" + String(n).repeat(30)).replace(/[^0-9a-f]/g, "a").slice(0, 96);

// ---- Catalog ------------------------------------------------------------
const PROVET_ITEMS = {
  "1101": { name: "Consulta medicina general", price: 85000 },
  "1102": { name: "Vacuna triple felina", price: 62000 },
  "1103": { name: "Desparasitación interna", price: 28000 },
  "1104": { name: "Hemograma completo", price: 54000 },
  "1105": { name: "Baño medicado", price: 45000 },
  "1106": { name: "Consulta de control", price: 50000 },
  "1107": { name: "Vacuna antirrábica", price: 38000 },
  "1108": { name: "Radiografía de tórax", price: 120000 },
  "1999": { name: "Ecografía abdominal", price: 135000 }, // never mapped
};
const MAPPED_CODES = ["1101", "1102", "1103", "1104", "1105", "1106", "1107", "1108"];

const SIIGO_PRODUCTS = MAPPED_CODES.map((code, i) => ({
  id: `prod-${guid(100 + i)}`,
  code: `SERV-${String(i + 1).padStart(3, "0")}`,
  name: PROVET_ITEMS[code].name,
  tax_classification: "Excluded",
  taxes: [],
  unit: { code: "94", name: "Unidad" },
  prices: [{ currency_code: "COP", price_list: [{ position: 1, name: "Precio de venta 1", value: PROVET_ITEMS[code].price }] }],
}));
SIIGO_PRODUCTS.push({
  id: `prod-${guid(199)}`, code: "CONS-GEN-01", name: "Servicio veterinario general", tax_classification: "Excluded", taxes: [],
  unit: { code: "94", name: "Unidad" }, prices: [{ currency_code: "COP", price_list: [{ position: 1, name: "Precio de venta 1", value: 50000 }] }],
});

const SIIGO_PAYMENT_TYPES = [
  { id: 5636, name: "Efectivo", type: "ENVOICE", active: true, due_date: false },
  { id: 5637, name: "Transferencia bancaria", type: "ENVOICE", active: true, due_date: false },
  { id: 5638, name: "Tarjeta crédito", type: "ENVOICE", active: true, due_date: false },
  { id: 5639, name: "Tarjeta débito", type: "ENVOICE", active: true, due_date: false },
  { id: 5640, name: "Crédito 30 días", type: "ENVOICE", active: false, due_date: true },
];
const SIIGO_DOCUMENT_TYPES = [
  { id: 24446, code: "1", name: "Factura electrónica de venta", description: "FV-1", type: "FV", active: true },
  { id: 24447, code: "2", name: "Factura de venta POS", description: "FV-2", type: "FV", active: false },
  { id: 24450, code: "1", name: "Nota crédito electrónica", description: "NC-1", type: "NC", active: true },
];
const SIIGO_SELLERS = [
  { id: 629, username: "laura.prueba", first_name: "Laura", last_name: "Prueba", email: "admin.prueba@ejemplo.co", active: true, identification: "1000000001" },
  { id: 630, username: "camila.ficticia", first_name: "Camila", last_name: "Ficticia", email: "recepcion.prueba@ejemplo.co", active: true, identification: "1000000002" },
];

const MAPPING = {
  items: MAPPED_CODES.map((code, i) => ({ provetCode: code, siigoProductId: SIIGO_PRODUCTS[i].id, siigoProductCode: SIIGO_PRODUCTS[i].code, siigoTaxIds: [] })),
  payments: [
    { provetMethod: "Efectivo", siigoPaymentTypeId: 5636 },
    { provetMethod: "Transferencia", siigoPaymentTypeId: 5637 },
    { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: 5638 },
    { provetMethod: "Tarjeta Débito", siigoPaymentTypeId: 5639 },
  ],
  version: 7,
  updatedAt: daysAgo(3),
  documentTypeId: 24446,
  creditNoteDocumentTypeId: 24450,
  sellerId: 629,
  defaultCity: "bogota",
  defaultFiscalResponsibility: "R-99-PN",
};
// Mapping with half the items unmapped and no seller (for the «unmapped» state of /settings/mapping).
const MAPPING_PARTIAL = {
  ...MAPPING,
  items: MAPPING.items.slice(0, 4),
  payments: [{ provetMethod: "Efectivo", siigoPaymentTypeId: 5636 }, { provetMethod: "Transferencia", siigoPaymentTypeId: null }, { provetMethod: "Tarjeta Crédito", siigoPaymentTypeId: null }, { provetMethod: "Tarjeta Débito", siigoPaymentTypeId: 5640 }],
  sellerId: null,
};
const PROVET_CATALOG = Object.entries(PROVET_ITEMS).map(([code, it]) => ({ code, name: it.name, archived: code === "1105" ? true : false, hidden: false }));

// ---- Queue rows -----------------------------------------------------------
const PEOPLE = [
  ["María", "Pérez Prueba", "Max"], ["Juan", "Gómez Ficticio", "Luna"], ["Andrea", "Rojas Demo", "Rocky"],
  ["Carlos", "Martínez Prueba", "Kira"], ["Luisa", "Fernández Ejemplo", "Simón"], ["Jorge", "Ramírez Ficticio", "Mía"],
  ["Paula", "Torres Prueba", "Toby"], ["Andrés", "Castro Demo", "Lola"], ["Natalia", "Vargas Prueba", "Zeus"],
  ["Felipe", "Morales Ficticio", "Nala"], ["Diana", "Herrera Ejemplo", "Bruno"], ["Sebastián", "Ortiz Prueba", "Coco"],
  ["Valentina", "Suárez Demo", "Thor"], ["Camilo", "Jiménez Ficticio", "Canela"], ["Laura", "Mendoza Prueba", "Rex"],
  ["Daniel", "Ríos Ejemplo", "Princesa"], ["Carolina", "Navarro Prueba", "Milo"], ["Santiago", "Guerrero Demo", "Pelusa"],
  ["Sofía", "Cárdenas Ficticio", "Oreo"], ["Mateo", "Salazar Prueba", "Chispa"], ["Isabela", "Medina Ejemplo", "Tango"],
  ["Tomás", "Patiño Prueba", "Frida"], ["Gabriela", "Rincón Demo", "Pancho"], ["Nicolás", "Acosta Ficticio", "Bella"],
  ["Mariana", "Quintero Prueba", "Duque"], ["Alejandro", "Peña Ejemplo", "Kiara"], ["Juliana", "Lozano Prueba", "Rufo"],
  ["Esteban", "Cifuentes Demo", "Maya"], ["Daniela", "Bermúdez Ficticio", "Simba"], ["Ricardo", "Sierra Prueba", "Lupe"],
  ["Lorena", "Valencia Demo", "Gala"], ["Óscar", "Pineda Prueba", "Tobi"], ["Catalina", "Escobar Ficticio", "Nube"],
];
const PAY = ["Efectivo", "Transferencia", "Tarjeta Crédito", "Tarjeta Débito"];

const QS = {
  P: { state: "PENDIENTE", reason: null, message: null },
  EDIT: { state: "EN_EDICION", reason: "editing_elsewhere", message: "Abierta en otro puesto (recepción)", since: minsAgo(4), editing: { mine: false, role: "employee", until: iso(NOW + 80 * 1000), name: "Camila Ficticia" } },
  EMIT: { state: "EN_PROCESO", reason: "emitting", message: "Emitiéndose", since: minsAgo(1), attemptName: "Camila Ficticia" },
  ANNULLING: { state: "EN_PROCESO", reason: "annulling", message: "Anulación en curso", since: minsAgo(2) },
  DIAN_REJ: { state: "ERROR", reason: "dian_rejected", message: `La DIAN rechazó la factura ${guid(2045)}`, invoiceId: guid(2045) },
  ORPHAN: { state: "ERROR", reason: "orphan_pending", message: "Emisión sin confirmar; la revisión automática está en curso", since: minsAgo(26) },
  UNKNOWN: { state: "ERROR", reason: "unknown", message: "Siigo no respondió (HTTP 504) al crear la factura; el resultado no se pudo confirmar", since: minsAgo(40) },
  ANN_UNCONF: { state: "ERROR", reason: "annulment_unconfirmed", message: "La nota crédito no fue aceptada; la factura sigue vigente", invoiceId: guid(2031) },
  REBILL: { state: "PENDIENTE", reason: "rebill", message: `Factura anulada (nota crédito ${guid(88)}); puede refacturarse`, creditNoteId: guid(88) },
  UNK_STATUS: { state: "ERROR", reason: "unknown_status", message: "Estado desconocido: no la facture; avise a administración" },
  FACT: (n) => ({ state: "FACTURADO", reason: null, message: null, invoiceId: guid(n) }),
};

function lineItems(codes) {
  return codes.map((code) => ({ code, name: PROVET_ITEMS[code].name, quantity: 1, lineTotal: PROVET_ITEMS[code].price }));
}

function makeRow(i, opts = {}) {
  const [first, last, pet] = PEOPLE[i % PEOPLE.length];
  const id = String(48213 + i);
  const items = lineItems(opts.codes ?? [["1101"], ["1101", "1103"], ["1102", "1107"], ["1106"], ["1104", "1101"]][i % 5]);
  const total = opts.total ?? items.reduce((s, it) => s + it.lineTotal, 0);
  const docNum = String(1012345600 + i * 7);
  const row = {
    id,
    clientId: String(9100 + i),
    clientName: `${first} ${last}`,
    clientDoc: `CC ${docNum}`,
    customer: { firstName: first, lastName: last, organizationName: "", customerType: "0", street: `Calle ${60 + i} # ${10 + i}-${20 + i}`, city: i % 3 === 0 ? "Bogotá" : i % 3 === 1 ? "Bogota D.C." : "Chía" },
    identificationType: "CC",
    identificationNumber: docNum,
    email: `${first.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}.prueba${i}@ejemplo.co`,
    phone: `310555${String(1000 + i).slice(-4)}`,
    items,
    patientName: pet,
    total,
    paymentMethod: PAY[i % 4],
    provetStatus: opts.provetStatus ?? "closed",
    createdAt: opts.createdAt ?? daysAgo(Math.floor(i / 4), 8 + (i % 9)),
    totalMismatch: opts.totalMismatch ?? null,
    fullyReversed: opts.fullyReversed ?? false,
    hasCreditNote: opts.hasCreditNote ?? false,
    queueState: opts.queueState === undefined ? QS.P : opts.queueState,
  };
  if (opts.patch) Object.assign(row, opts.patch);
  return row;
}

function buildRows() {
  const rows = [];
  const spec = [
    {}, // 48213 happy target
    { queueState: QS.EDIT },
    { queueState: QS.EMIT },
    { queueState: QS.DIAN_REJ },
    { queueState: QS.ORPHAN },
    { queueState: QS.UNKNOWN },
    { queueState: QS.REBILL },
    { codes: ["1101", "1104"], total: 150000, totalMismatch: { expectedTotal: 150000, itemsTotal: 139000, deltaCents: -1100000 } },
    { hasCreditNote: true, codes: ["1102", "1103"] },
    { fullyReversed: true, codes: [], total: 85000, patch: { items: [{ code: "1101", name: "Consulta medicina general", quantity: 1, lineTotal: 85000 }, { code: "1101", name: "Consulta medicina general (nota crédito)", quantity: 1, lineTotal: -85000 }] } },
    { codes: ["1101", "1999"] }, // unmapped item
    { patch: { clientName: "Agropecuaria La Prueba S.A.S.", clientDoc: "NIT 900123456", identificationType: "NIT", identificationNumber: "900123456", email: "", customer: { firstName: "", lastName: "", organizationName: "Agropecuaria La Prueba S.A.S.", customerType: "1", street: "", city: "Mosquera" } } },
    { queueState: QS.ANN_UNCONF },
    { queueState: QS.ANNULLING },
    { queueState: QS.UNK_STATUS },
    {}, {}, {}, {}, {}, {}, {},
    { provetStatus: "pending" }, { provetStatus: "pending" }, { provetStatus: "pending" },
    { provetStatus: "pending" }, { provetStatus: "pending", queueState: QS.EDIT }, { provetStatus: "pending" },
    { queueState: QS.FACT(2050) }, { queueState: QS.FACT(2051) }, { queueState: QS.FACT(2052) },
  ];
  spec.forEach((o, i) => rows.push(makeRow(i, o)));
  return rows;
}
const ROWS = buildRows();
const queueBody = (rows = ROWS, meta = {}) => ({
  rows,
  count: rows.length,
  meta: { provetConsultations: rows.length + 4, syncWindowDays: 30, queueState: "ok", serverNow: iso(NOW), ...meta },
});

// ---- History -------------------------------------------------------------------
function snap(i, extra = {}) {
  const [first, last] = PEOPLE[i % PEOPLE.length];
  const docNum = String(1012345600 + i * 7);
  return {
    name: `${first} ${last}`, personType: "Person", firstName: first, lastName: last,
    identificationType: "CC", identificationNumber: docNum,
    email: `${first.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")}.prueba${i}@ejemplo.co`, phone: "3105551234",
    address: `Calle ${60 + i} # ${10 + i}-${20 + i}`, cityKey: "bogota", fiscalResponsibility: "R-99-PN",
    paymentMethod: PAY[i % 4], paidAmount: [85000, 113000, 100000, 50000, 139000][i % 5], netConfirmed: false, ...extra,
  };
}
function entry(n, i, o = {}) {
  return {
    invoiceId: guid(n),
    invoiceNumber: o.kind && o.kind !== "invoice" ? `NC-1-${n}` : `FV-1-${n}`,
    cufe: o.status === "Draft" || o.status === "Rejected" ? (o.status === "Rejected" ? cufe(n) : "") : cufe(n),
    status: o.status ?? "Accepted",
    consultationId: String(48100 + i),
    paymentMethod: PAY[i % 4],
    paymentMode: o.paymentMode ?? "contado", // sin modo, «Anular» sale bloqueado («forma de pago sin confirmar»)
    emittedAt: o.emittedAt ?? daysAgo(Math.floor(i / 3), 9 + (i % 8)),
    patientName: PEOPLE[i % PEOPLE.length][2],
    formSnapshot: snap(i, o.snap ?? {}),
    stampRequested: o.stampRequested ?? true,
    documentKind: o.kind ?? "invoice",
    ...(o.target ? { targetInvoiceId: o.target } : {}),
    ...(o.dianErrors ? { dianErrors: o.dianErrors, dianStatusRaw: "Rejected", dianCheckedAt: minsAgo(12), dianStatusChangedAt: minsAgo(12) } : {}),
    ...(o.checked ? { dianCheckedAt: o.checked } : {}),
    emittedByName: o.by ?? (i % 2 ? "Camila Ficticia" : "Laura Prueba"),
    ...(o.annulledBy ? { annulledByName: o.annulledBy } : {}),
  };
}
const HISTORY = [
  entry(2061, 0),
  entry(2060, 1, { status: "Draft", stampRequested: true, emittedAt: minsAgo(95), checked: minsAgo(40) }),
  entry(2059, 2, { status: "Rejected", dianErrors: "Regla FAJ43b: El nombre o razón social del adquiriente no coincide con el registrado en el RUT. Regla FAK24: Correo electrónico del adquiriente no válido." }),
  entry(91, 3, { kind: "credit_note", target: guid(2050), snap: { paidAmount: 85000 } }),
  entry(2058, 4, { status: "Annulled", annulledBy: "Laura Prueba" }),
  entry(92, 5, { kind: "partial_credit_note", target: guid(2047), snap: { paidAmount: 28000 } }),
  entry(2057, 6),
  entry(2056, 7, { status: "Draft", stampRequested: false }),
  entry(2055, 8),
  entry(2054, 9),
  entry(2053, 10),
  entry(2052, 11),
  entry(2051, 12),
  entry(2050, 13, { status: "Annulled", annulledBy: "Camila Ficticia" }),
];
function historyPage(url, entries = HISTORY) {
  const status = url.searchParams.get("status");
  const q = (url.searchParams.get("q") || "").toLowerCase();
  const page = Number(url.searchParams.get("page") || 1);
  const pageSize = Number(url.searchParams.get("pageSize") || 15);
  let list = entries.filter((e) => !status || e.status === status);
  if (q) list = list.filter((e) => (e.formSnapshot.name + " " + e.invoiceNumber + " " + e.formSnapshot.identificationNumber).toLowerCase().includes(q));
  return {
    entries: list.slice((page - 1) * pageSize, page * pageSize),
    total: list.length,
    page,
    pageSize,
    counts: { rejected: entries.filter((e) => e.status === "Rejected").length, receipts: 0, receiptsTotal: 0, receiptsDone: 0 }, // el esquema actual (`historyPageSchema`) exige las tres cuentas de recibos
    skipped: 0,
  };
}

// ---- Credit-note queue ----------------------------------------------------------
const CN_QUEUE = {
  items: [
    { provetCreditNoteId: "7731", consultationId: "48190", state: "ready", message: "La factura de esta consulta está aceptada por la DIAN; la nota crédito se puede emitir.", siigoInvoiceId: guid(2047), totalCents: 2800000, lines: [{ provetRowId: "r-551", creditedRowId: "r-540", itemCode: "1103", name: "Desparasitación interna", quantity: 1, lineTotal: 28000 }], suggestedReason: 1, detectedAt: daysAgo(5), businessDaysPending: 5, alert: "overdue" },
    { provetCreditNoteId: "7735", consultationId: "48196", state: "ready", message: "La factura de esta consulta está aceptada por la DIAN; la nota crédito se puede emitir.", siigoInvoiceId: guid(2049), totalCents: 5400000, lines: [{ provetRowId: "r-561", creditedRowId: "r-558", itemCode: "1104", name: "Hemograma completo", quantity: 1, lineTotal: 54000 }], suggestedReason: null, detectedAt: daysAgo(1), businessDaysPending: 1, alert: "pending" },
    { provetCreditNoteId: "7738", consultationId: "48201", state: "needs_invoice", message: "La consulta todavía no tiene factura electrónica. Emita primero la factura desde la Cola de Consultas.", siigoInvoiceId: null, totalCents: 4500000, lines: [], suggestedReason: null, detectedAt: daysAgo(6), businessDaysPending: 4, alert: "overdue" },
    { provetCreditNoteId: "7740", consultationId: "48203", state: "unknown", message: "No se pudo confirmar si la nota crédito se creó en Siigo. Verifique en Siigo Nube.", siigoInvoiceId: guid(2048), totalCents: 3800000, lines: [], suggestedReason: null, detectedAt: daysAgo(2), businessDaysPending: 2, alert: "pending" },
    { provetCreditNoteId: "7742", consultationId: "48205", state: "full_reversal", message: "La nota crédito revierte la factura completa: use «Anular factura» en el Historial.", siigoInvoiceId: guid(2046), totalCents: 8500000, lines: [], suggestedReason: null, detectedAt: minsAgo(30), businessDaysPending: 0, alert: "pending" },
  ],
  meta: { alertBusinessDays: 3, overdue: 2, currentPaymentMode: "contado" },
};
// Campos que el esquema actual (`creditNoteQueueView.ts`) exige y las filas de arriba no traían.
CN_QUEUE.items = CN_QUEUE.items.map((it, i) => ({ documentKey: `1126000${4500 + i}`, originKind: "consultation", invoicePaymentMode: "contado", creditNoteNumber: `1126000${6100 + i}`, ...it }));
const ORIGINAL_FOR_CN = (id) => ({ entry: { ...entry(2047, 15), invoiceId: id, paymentMethod: "Efectivo" } });

// ---- Settings: health + admin panels ------------------------------------------------
const HEALTH = {
  services: [
    { name: "provet", label: "Provet Cloud", state: "online", latencyMs: 312, detail: "Operativo", checkedAt: iso(NOW) },
    { name: "siigo", label: "Siigo Nube", state: "degraded", latencyMs: 2140, detail: "Respuesta lenta (>2 s)", checkedAt: iso(NOW) },
    { name: "dian", label: "DIAN (vía Siigo)", state: "offline", latencyMs: null, detail: "Sin respuesta del servicio de validación", checkedAt: iso(NOW) },
  ],
  overall: "degraded",
  checkedAt: iso(NOW),
};
const CLAIMS = {
  claims: [
    { consultationId: "48177", status: "pending", invoiceId: null, claimedAt: minsAgo(55), lastError: null, reconcile: { checkedAt: minsAgo(5), absentCount: 2, firstAbsentAt: minsAgo(30), absentProven: true } },
    { consultationId: "48181", status: "unknown", invoiceId: null, claimedAt: minsAgo(140), lastError: "Siigo respondió HTTP 504 Gateway Timeout tras 3 intentos (timeout)", reconcile: { checkedAt: minsAgo(8), absentCount: 1, firstAbsentAt: minsAgo(8), absentProven: false } },
    { consultationId: "48186", status: "annulling", invoiceId: guid(2039), claimedAt: minsAgo(300), lastError: null, reconcile: null },
  ],
  count: 3,
  heartbeat: { status: "ok", lastRunAt: minsAgo(12), outcome: "completed", code: null },
};
const CN_CLAIMS = {
  claims: [
    { provetCreditNoteId: "7729", originalConsultationId: "48170", siigoInvoiceId: guid(2040), status: "unknown", siigoCreditNoteId: null, dianReason: 1, amountCents: 3800000, claimedAt: minsAgo(180), resolvedAt: null, lastError: "Siigo no respondió (HTTP 502)" },
  ],
  count: 1,
};
const ORPHANS = {
  orphans: [
    { kind: "invoice", documentId: guid(2044), consultationId: "48160", resolvedAt: minsAgo(400) },
    { kind: "annulment", documentId: guid(87), consultationId: "48151", resolvedAt: daysAgo(2) },
  ],
  count: 2,
};
const ANNUL = {
  candidates: [
    { consultationId: "48144", localInvoiceId: guid(2033), provetCreditNoteId: "7701", detectedAt: daysAgo(1) },
    { consultationId: "48139", localInvoiceId: guid(2029), provetCreditNoteId: "7695", detectedAt: null },
  ],
  count: 2,
  meta: { syncWindowDays: 30 },
};
const STALE = {
  stale: [
    { consultationId: "47980", created: daysAgo(45), modified: daysAgo(40), finished: true, provetInvoice: { id: "pv-5512", number: "5512", total: 95000 }, multipleProvetInvoices: false, hasCreditNote: false, claimStatus: null },
    { consultationId: "47955", created: daysAgo(52), modified: daysAgo(50), finished: true, provetInvoice: { id: "pv-5490", number: null, total: 140000 }, multipleProvetInvoices: true, hasCreditNote: true, claimStatus: "annulled" },
  ],
  openClaims: [
    { consultationId: "47901", created: daysAgo(58), modified: daysAgo(57), finished: true, provetInvoice: { id: "pv-5450", number: "5450", total: 62000 }, multipleProvetInvoices: false, hasCreditNote: false, claimStatus: "unknown", claimedAt: daysAgo(57), lastError: "Siigo no respondió (HTTP 504)" },
  ],
  count: 3,
  meta: { syncWindowDays: 30, rangeDays: 90, from: daysAgo(90), to: daysAgo(30), provetConsultations: 412 },
};
const AUDIT = {
  events: [
    { id: "9041", occurredAt: minsAgo(3), event: "invoice.emit", outcome: "ok", actorRole: "employee", httpStatus: 200, code: null, consultationId: "48210", documentId: guid(2061), relatedId: null, amountCents: 8500000, detail: { actorName: "Camila Ficticia" } },
    { id: "9040", occurredAt: minsAgo(17), event: "invoice.emit", outcome: "failed", actorRole: "employee", httpStatus: 409, code: "consultation_already_claimed", consultationId: "48177", documentId: null, relatedId: null, amountCents: null, detail: null },
    { id: "9039", occurredAt: minsAgo(44), event: "annulment.emit", outcome: "ok", actorRole: "admin", httpStatus: 200, code: null, consultationId: "48190", documentId: guid(91), relatedId: guid(2050), amountCents: 8500000, detail: null },
    { id: "9038", occurredAt: minsAgo(70), event: "auth.login", outcome: "ok", actorRole: "admin", httpStatus: null, code: null, consultationId: null, documentId: null, relatedId: null, amountCents: null, detail: null },
    { id: "9037", occurredAt: minsAgo(95), event: "claim.admin_release", outcome: "ok", actorRole: "admin", httpStatus: 200, code: null, consultationId: "48150", documentId: null, relatedId: null, amountCents: null, detail: { previousStatus: "pending" } },
  ],
  count: 5,
  nextCursor: null,
};
const DIAN_VIEW = {
  entries: HISTORY.filter((e) => e.status === "Rejected" || e.status === "Draft").concat([
    { ...entry(2043, 16, { status: "Draft", stampRequested: true, emittedAt: iso(NOW - 3 * HOUR) }) },
  ]),
  truncated: false,
  skipped: 0,
};

const EMISSION_MODE = (mode) => ({ mode, configured: { partnerId: true, username: true, accessKey: true, clientId: true, clientSecret: true }, updatedAt: daysAgo(10) });

const CATALOG_SYNC = { paymentTypes: SIIGO_PAYMENT_TYPES, products: SIIGO_PRODUCTS, documentTypes: SIIGO_DOCUMENT_TYPES, sellers: SIIGO_SELLERS };

module.exports = {
  NOW, iso, minsAgo, daysAgo, guid, cufe, ROWS, QS, makeRow, queueBody, HISTORY, historyPage, entry, CN_QUEUE, ORIGINAL_FOR_CN,
  HEALTH, CLAIMS, CN_CLAIMS, ORPHANS, ANNUL, STALE, AUDIT, DIAN_VIEW, MAPPING, MAPPING_PARTIAL, PROVET_CATALOG,
  SIIGO_PRODUCTS, SIIGO_PAYMENT_TYPES, SIIGO_DOCUMENT_TYPES, SIIGO_SELLERS, EMISSION_MODE, CATALOG_SYNC,
};
