// Fake Provet (port 9101) + Siigo (port 9102) with production-like volumes. Synthetic data only.
const http = require("http");
const N_CONS = Number(process.env.N_CONS || 250), ROWS = Number(process.env.ROWS || 8), N_FV = Number(process.env.N_FV || 200);
const now = Date.now(), iso = (ms) => new Date(ms).toISOString().replace("Z", "-05:00").replace(/\.\d+/, "");
const filler = (i, n) => { const o = {}; for (let k = 0; k < n; k++) o[`extra_field_${k}`] = k % 3 ? `valor-${i}-${k}-xxxxxxxx` : k * i; return o; };
const B = "http://127.0.0.1:9101/api/0";
const cons = [], invs = [], rows = [], clients = [], pats = [], phones = [];
for (let i = 1; i <= N_CONS; i++) {
  const t = now - (i % 120) * 3600e3;
  clients.push({ id: String(i), url: `${B}/client/${i}/`, firstname: `Nombre${i}`, lastname: `Apellido${i}`, organization_name: "", customer_type: "1", id_number: String(10000000 + i), vat_number: null, email: `c${i}@ejemplo.co`, street_address: `Calle ${i} # 1-2`, city: "Bogotá", country: { code: "CO", name: "Colombia" }, ...filler(i, 30) });
  pats.push({ id: String(i), url: `${B}/patient/${i}/`, client: String(i), name: `Mascota${i}`, species: "Canino", breed: "Mestizo", ...filler(i, 30) });
  phones.push({ id: String(i), client: String(i), type_code: 1, phone_number: `30012345${i % 100}`, is_secondary_owners_phone_number: false, ...filler(i, 8) });
  const isNc = i % 10 === 0;
  invs.push({ id: String(i), url: `${B}/invoice/${i}/`, status: "3", total: 100000 + i, total_vat: 0, total_with_vat: 100000 + i, consultation: isNc ? null : String(i), original_consultation: isNc ? String(i - 1) : null, credit_note: isNc, client: String(i), invoice_number: `F-${i}`, modified: iso(t), invoice_date: iso(t), ...filler(i, 35) });
  cons.push({ id: String(i), client: String(i), patients: [String(i)], consultation_items: [], invoice: isNc ? null : String(i), status: "3", started: iso(t - 3600e3), finished: iso(t), ended: iso(t), created: iso(t - 7200e3), modified: iso(t), ...filler(i, 35) });
  for (let r = 0; r < ROWS; r++) rows.push({ url: `${B}/invoicerow/${i * 100 + r}/`, invoice: `${B}/invoice/${i}/`, item: `${B}/item/${1000 + r}/`, name: `Servicio veterinario número ${r}`, quantity: 1, price: 12500, price_with_vat: 12500, vat_percentage: 0, sum_total: isNc ? -12500 : 12500, sum: 12500, sum_vat: 0, credited_invoicerow: isNc ? `${B}/invoicerow/${(i - 1) * 100 + r}/` : null, ...filler(r, 20) });
}
const idOf = (v) => { if (v == null) return ""; const m = String(v).match(/\/(\d+)\/?$/); return m ? m[1] : String(v); };
const sets = { consultation: cons, invoice: invs, invoicerow: rows, client: clients, patient: pats, phonenumber: phones, consultationitem: [], item: [] };
const fv = []; for (let i = 1; i <= N_FV; i++) fv.push({ id: `uuid-${i}`, document: { id: 60345 }, prefix: "FV-3", number: 20000 + i, name: `FV-3-${20000 + i}`, date: new Date(now - (i % 6) * 864e5).toISOString().slice(0, 10), customer: { id: `c-${i}`, identification: String(20000000 + i), branch_office: 0 }, seller: 1, total: 50000 + i, balance: 0, observations: "", items: [{ id: "x", code: "S1", description: "Consulta general", quantity: 1, price: 50000, total: 50000, taxes: [] }], payments: [], stamp: { status: "Accepted" }, mail: { status: "sent" }, metadata: { created: new Date(now).toISOString() } });
const send = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { "content-type": "application/json" }); res.end(b); };
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (req.method === "POST") return send(res, 200, { access_token: "fake-provet-token", token_type: "Bearer", expires_in: 3600 });
  const seg = u.pathname.split("/").filter(Boolean); const name = seg[seg.length - 1];
  let data = sets[name]; if (!data) return send(res, 200, { count: 0, next: null, previous: null, results: [] });
  for (const [k, v] of u.searchParams) {
    const m = k.match(/^(.*)__(in|is)$/); if (!m || m[1] === "modified") continue;
    const want = new Set(v.split(",")); data = data.filter((r) => want.has(m[1] === "id" ? String(r.id) : idOf(r[m[1]])));
  }
  send(res, 200, { count: data.length, next: null, previous: null, results: data });
}).listen(9101);
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/auth") return send(res, 200, { access_token: "fake-siigo-token", expires_in: 86400 });
  if (u.pathname === "/v1/invoices") {
    let d = fv; const doc = u.searchParams.get("customer_identification"); if (doc) d = d.filter((f) => f.customer.identification === doc);
    const page = Number(u.searchParams.get("page") || 1), size = Number(u.searchParams.get("page_size") || 100);
    return send(res, 200, { pagination: { page, page_size: size, total_results: d.length }, results: d.slice((page - 1) * size, page * size) });
  }
  send(res, 200, { pagination: { page: 1, page_size: 100, total_results: 0 }, results: [] });
}).listen(9102);
console.log(`fake up: ${cons.length} cons, ${invs.length} inv, ${rows.length} rows, ${fv.length} FV`);
