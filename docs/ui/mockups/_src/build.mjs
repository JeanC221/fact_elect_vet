// Genera los mockups autónomos de docs/ui/mockups/*.html a partir de _src/*.body.html.
// Uso: node docs/ui/mockups/_src/build.mjs [carpetaPublicacion]
// Cada HTML lleva el CSS y el JS en línea (sin dependencias externas: la CSP de la
// app y la del visor de Artifacts lo exigen). Las capturas «antes» se cargan de
// ../antes/ en el repo; con carpetaPublicacion se escribe además una copia que las
// busca en antes/ (para publicarlas junto a la página).
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = dirname(fileURLToPath(import.meta.url));
const OUT = join(SRC, "..");
const PUB = process.argv[2];

export const PAGES = [
  ["index", "Resumen"],
  ["01-login", "Login"],
  ["02-cola", "Cola"],
  ["03-emitir", "Emitir factura"],
  ["04-historial", "Historial y notas crédito"],
  ["05-ajustes", "Ajustes"],
  ["06-admin", "Administración"],
  ["07-mensajes", "Mensajes"],
  ["08-t15", "T15 · Tabla, pestaña y login"],
  ["09-t16", "T16 · Responsive"],
  ["10-pagos", "P · Pagos"],
  ["12-corte-y-siigo", "F · Corte y Siigo"],
  ["13-ayuda", "Ayuda"],
  ["14-emision-directa", "E · Emisión directa"],
  ["15-credito-a2", "A2 · Factura a crédito"],
  ["16-facturar-directo", "D · Facturar directo"],
  ["17-sin-cobro", "O3 · Sin cobro"],
  ["18-recibos", "O8 · Recibos de abono"],
  ["19-pestanas-cola", "O10 · Filtros de la cola"],
  ["20-ventana-cola", "O11 · Días de la cola"],
];
// Páginas publicadas como Artifact principal (sin esqueleto ni menú de páginas).
const MAIN = new Set(["index", "08-t15", "09-t16", "10-pagos", "12-corte-y-siigo", "13-ayuda", "14-emision-directa", "15-credito-a2", "16-facturar-directo", "17-sin-cobro", "18-recibos", "19-pestanas-cola", "20-ventana-cola"]);
// Páginas cuyos estados eligen su ancho (data-sizes): sin botones globales 1366/1920.
const OWN_SIZES = new Set(["09-t16"]);

const css = readFileSync(join(SRC, "app.css"), "utf8") + "\n" + readFileSync(join(SRC, "page.css"), "utf8");
const js = readFileSync(join(SRC, "page.js"), "utf8");
const icons = readFileSync(join(SRC, "icons.svg"), "utf8");

function nav(current) {
  return `<nav class="pg-nav" aria-label="Pantallas">${PAGES.map(([id, label]) =>
    `<a href="${id}.html"${id === current ? ' aria-current="page"' : ""}>${label}</a>`).join("")}</nav>`;
}

function page(id, title, body, beforeBase, fragment = false) {
  const name = id === "index" ? "Pulido de interfaz T14" : id === "08-t15" ? "Pulido T15" : id === "09-t16" ? "Responsive T16" : id === "10-pagos" ? "Pagos fase P" : id === "12-corte-y-siigo" ? "Corte y Siigo fase F" : id === "13-ayuda" ? "Ayuda en la app" : id === "14-emision-directa" ? "Emisión directa fase E" : id === "15-credito-a2" ? "Factura a crédito A2" : id === "16-facturar-directo" ? "Facturar directo plan D" : id === "17-sin-cobro" ? "Sin cobro plan O3" : id === "18-recibos" ? "Recibos de abono O8" : id === "19-pestanas-cola" ? "Filtros de la cola O10" : id === "20-ventana-cola" ? "Días de la cola O11" : `T14 ${title}`;
  const content = `${icons}
<div class="pg" data-before-base="${beforeBase}">
<div class="pg-top">${fragment && id !== "index" ? "<span></span>" : nav(id)}
${OWN_SIZES.has(id) ? "" : `<div class="pg-size" role="group" aria-label="Tamaño de pantalla"><button type="button" data-size="s">1366 × 768</button><button type="button" data-size="l">1920 × 1080</button></div>`}
</div>
${body}
</div>
<script>${js}</script>`;
  // La página principal publicada como Artifact va sin esqueleto propio (el visor lo pone).
  if (fragment) return `<title>${name}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>${css}</style>
${content}
`;
  return `<!doctype html>
<html lang="es-CO">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="claude:viewport-fit-sides" content="cover">
<title>${name}</title>
<style>${css}</style>
</head>
<body>
${content}
</body>
</html>
`;
}

// ---- Macros para no repetir piezas comunes en los .body.html ----
const I = (n, cls = "ic") => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const MODE = {
  prod: `<span class="x-mode prod" title="Las facturas se envían a la DIAN y tienen validez legal.">${I("check")}Producción</span>`,
  test: `<span class="x-mode test" title="Las facturas NO llegan a la DIAN. Solo para practicar.">${I("alert")}Pruebas · no van a la DIAN</span>`,
  unk: `<span class="x-mode unk" title="No se pudo confirmar si la app emite en Pruebas o en Producción.">${I("question")}Modo sin verificar</span>`,
};
function navBar(active = "home", role = "admin", mode = "prod", user = "Laura Prueba") {
  const items = [["home", "home", "Inicio"], ["settings", "gear", "Ajustes"]];
  if (role === "admin") items.push(["creds", "key", "Credenciales"], ["catalog", "list", "Catálogo"]);
  items.push(["profile", "user", "Mi perfil"]);
  return `<header class="x-nav"><span class="brand">Facturación · 38 Plus</span>${items.map(([id, ic, l]) =>
    `<a href="#"${id === active ? ' aria-current="page"' : ""}>${I(ic)}${l}</a>`).join("")}<span class="sp"></span>${MODE[mode] ?? ""}<span class="user">${I("user")}${user}</span><a href="#">${I("logout")}Cerrar sesión</a></header>`;
}
function tabs(active = "queue", nc = "3", ncAlert = true, qc = "37") {
  const t = [["queue", "Cola de consultas", qc], ["history", "Historial de facturas", ""], ["cn", "Notas crédito", nc]];
  return `<div class="x-tabs" role="tablist">${t.map(([id, l, c]) => `<button class="x-tab" role="tab" aria-selected="${id === active}">${l}${c ? `<span class="x-count${id === "cn" && ncAlert ? " alert" : ""}" aria-label="${id === "cn" ? `${c} pendientes${ncAlert ? ", hay vencidas" : ""}` : `${c} por facturar`}">${c}</span>` : ""}</button>`).join("")}</div>`;
}
// Datos ficticios (nunca datos reales de pacientes/clientes).
const PEOPLE = [
  ["María Pérez Prueba", "CC 1.045.678.901", "Max", "Canino"], ["Carlos Gómez Ficticio", "CC 72.345.118", "Luna", "Felino"],
  ["Inversiones Mascota Feliz SAS", "NIT 900.123.456-7", "Rocky", "Canino"], ["Ana Lucía Torres Demo", "CC 22.987.654", "Mía", "Felino"],
  ["Jorge Herrera Ejemplo", "CC 1.143.222.019", "Toby", "Canino"], ["Paola Ríos Muestra", "CE 456.789", "Kiara", "Canino"],
  ["Andrés Molina Prueba", "CC 8.765.432", "Simba", "Felino"], ["Luisa Fernanda Díaz Demo", "CC 1.002.334.556", "Coco", "Ave"],
  ["Ricardo Peña Ficticio", "CC 79.001.234", "Bruno", "Canino"], ["Daniela Castro Ejemplo", "CC 1.140.876.543", "Nala", "Felino"],
  ["Felipe Ortiz Muestra", "CC 3.456.789", "Zeus", "Canino"], ["Valentina Ruiz Prueba", "CC 1.047.112.233", "Lola", "Canino"],
  ["Hernán Vargas Demo", "CC 72.111.909", "Pelusa", "Felino"], ["Clínica Amigos Peludos SAS", "NIT 901.555.222-1", "Thor", "Canino"],
];
const AMTS = [85000, 142500, 60000, 310000, 47000, 95000, 128000, 230500, 75000, 52000, 180000, 66000, 99000, 410000];
const PAY = ["Efectivo", "Tarjeta débito", "Transferencia", "Tarjeta crédito", "Efectivo + tarjeta"];
const cop = (n) => "$ " + n.toLocaleString("es-CO");
function qrows(n = 12, variant = "") {
  let out = "";
  for (let i = 0; i < n; i++) {
    const [c, d, p, sp] = PEOPLE[i % PEOPLE.length];
    const id = 48210 + i * 3;
    let amt0 = null;
    let st = `<span class="x-badge neutral">${I("clock")}Por facturar</span>`;
    let act = `<button class="x-btn primary sm">Facturar</button>`;
    if (variant === "states") {
      if (i === 1) { st = `<span class="x-badge warn">${I("pencil")}La está revisando Camila</span><span class="x-cell-note wide">desde las 10:42 · puede abrirla igual</span>`; }
      if (i === 2) { st = `<span class="x-badge info">${I("loader")}Emitiendo · Camila</span><span class="x-cell-note">desde las 10:44</span>`; act = `<button class="x-btn primary sm" disabled>Facturar</button>`; }
      if (i === 3) { st = `<span class="x-badge ok">${I("check")}Facturada · FE-1-2187</span>`; act = `<button class="x-btn primary sm" disabled>Facturar</button>`; }
      if (i === 4) { st = `<span class="x-badge err">${I("octagon")}Resultado sin confirmar</span><span class="x-cell-note wide">No la facture de nuevo · avise a administración</span>`; act = `<button class="x-btn primary sm" disabled>Facturar</button>`; }
      if (i === 5) { st = `<span class="x-badge neutral">${I("question")}Sin verificar</span><span class="x-cell-note wide">No se pudo comprobar · espere o recargue</span>`; act = `<button class="x-btn primary sm" disabled>Facturar</button>`; }
    }
    if (variant === "pending") { st = `<span class="x-badge warn">${I("clock")}Sin finalizar en Provet</span><span class="x-cell-note wide">Finalícela en Provet para facturar</span>`; act = `<button class="x-btn primary sm" disabled title="Primero finalice la factura en Provet">Facturar</button>`; }
    if (variant === "zerocur" || variant === "zeromix") {
      if (i < 3) {
        amt0 = 0;
        if (variant === "zerocur") { act = `<button class="x-btn primary sm" disabled title="Total $ 0 · nada que facturar">Facturar</button>`; st += `<span class="x-cell-note wide">Total $ 0 · nada que facturar</span>`; }
        else { st = `<span class="x-badge neutral">${I("ban")}Sin cobro</span><span class="x-cell-note wide">Total $ 0 · nada que facturar</span>`; act = `<button class="x-btn primary sm" disabled title="Total $ 0 · nada que facturar">Facturar</button>`; }
      }
    }
    out += `<tr${variant === "sel" && i === 0 ? ' class="sel"' : ""}><td><b>#${id}</b></td><td><span class="clip">${c}</span><span class="x-cell-note">${d}</span></td><td>${p}<span class="x-cell-note">${sp}</span></td><td class="num">${cop(amt0 ?? AMTS[i % AMTS.length])}</td><td>${amt0 === 0 ? "—" : PAY[i % PAY.length]}</td><td>${18 - (i % 3)}/10 <span class="mut">${9 + (i % 8)}:${(i * 7) % 60 < 10 ? "0" : ""}${(i * 7) % 60}</span></td><td>${st}</td><td class="actions">${act}</td></tr>`;
  }
  return out;
}
function hrows(n = 12) {
  const kinds = ["ok", "ok", "wait", "ok", "rej", "cn", "ok", "ann", "ok", "pcn", "ok", "ok", "wait", "ok"];
  let out = "";
  for (let i = 0; i < n; i++) {
    const [c, d, p] = PEOPLE[(i + 3) % PEOPLE.length];
    const k = kinds[i % kinds.length];
    const num = k === "cn" || k === "pcn" ? `NC-1-${310 + i}` : `FE-1-${2190 - i}`;
    const type = k === "cn" ? `<span class="x-cell-note" title="Anula FE-1-2178">Nota crédito</span>` : k === "pcn" ? `<span class="x-cell-note" title="Sobre FE-1-2160">Nota crédito parcial</span>` : `<span class="x-cell-note">Factura</span>`;
    const badge = {
      ok: `<span class="x-badge ok">${I("check")}Aceptada</span>`,
      wait: `<span class="x-badge warn">${I("clock")}Esperando respuesta</span><span class="x-cell-note">consultada hace 12 min</span>`,
      rej: `<span class="x-badge err">${I("octagon")}Rechazada</span><span class="x-cell-note"><a href="#">Ver motivo y qué hacer</a></span>`,
      cn: `<span class="x-badge ok">${I("check")}Aceptada</span>`,
      pcn: `<span class="x-badge ok">${I("check")}Aceptada</span>`,
      ann: `<span class="x-badge neutral">${I("ban")}Anulada</span><span class="x-cell-note">con NC-1-309</span>`,
    }[k];
    const amt = k === "pcn" ? 35000 : AMTS[(i + 2) % AMTS.length];
    out += `<tr><td><b>${num}</b>${type}</td><td><span class="clip">${c}</span><span class="x-cell-note">${d}</span></td><td>${p}</td><td class="num">${k === "cn" || k === "pcn" ? "− " : ""}${cop(amt)}</td><td>${PAY[(i + 1) % PAY.length]}</td><td>${17 - (i % 4)}/10/26</td><td>${i % 3 ? "Camila F." : "Laura P."}</td><td>${k === "ann" ? "Laura P." : '<span class="mut">—</span>'}</td><td>${badge}</td><td class="actions"><span class="row gap4" style="justify-content:flex-end">
<button class="x-btn icon sm" aria-label="Ver lo que se envió">${I("eye")}</button><button class="x-btn icon sm" aria-label="Descargar PDF">${I("file")}</button><button class="x-btn icon sm" aria-label="Descargar XML"${k === "ok" || k === "ann" ? "" : " disabled"}>${I("code")}</button>${k === "wait" ? `<button class="x-btn icon sm" aria-label="Preguntar a la DIAN">${I("refresh")}</button>` : ""}${k === "ok" ? `<span style="width:1px;height:20px;background:var(--line);margin:0 2px"></span><button class="x-btn ghost sm" style="color:var(--danger);padding:0 6px">Anular</button>` : ""}</span></td></tr>`;
  }
  return out;
}
const HHEAD = `<tr><th>Documento</th><th>Cliente</th><th>Paciente</th><th class="num">Total</th><th>Pago</th><th>Emitida</th><th>Emitida por</th><th>Anulada por</th><th>Estado en la DIAN</th><th class="actions">Acciones</th></tr>`;
const QHEAD = `<tr><th>Consulta</th><th>Cliente</th><th>Paciente</th><th class="num">Total</th><th>Pago</th><th>Fecha</th><th>Estado</th><th class="actions"></th></tr>`;

// Panel de emisión (QuickEditDrawer): piezas reutilizables.
const DHEAD = `<div class="x-drawer-h"><div class="grow"><h3>Facturar consulta #48210</h3><div class="t13 mut">María Pérez Prueba · Max (canino) · 18/10/2026 9:00</div></div><button class="x-btn icon" aria-label="Cerrar">${I("x")}</button></div>`;
function dform(v = "") {
  const err = (f) => v.includes(f);
  const fe = (f, msg) => err(f) ? `<span class="x-ferr">${I("alert")}${msg}</span>` : "";
  return `<div class="x-sec"><div class="x-sec-t">Cliente</div>
  <div class="row gap16 t14"><label class="row gap4"><span class="x-radio" style="border:5px solid var(--blue)"></span>Persona</label><label class="row gap4"><span class="x-radio"></span>Empresa</label></div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <div class="x-field"><label class="x-label">Nombres</label><div class="x-input">María</div></div>
    <div class="x-field"><label class="x-label">Apellidos</label><div class="x-input">Pérez Prueba</div></div>
    <div class="x-field"><label class="x-label">Tipo de documento</label><div class="x-input" style="justify-content:space-between">Cédula de ciudadanía ${I("chev-r")}</div></div>
    <div class="x-field"><label class="x-label">Número de documento</label><div class="x-input${err("id") ? " err" : ""}">${err("id") ? "" : "1045678901"}</div>${fe("id", "Escriba el número de documento")}${err("id") ? "" : `<span class="x-help">Solo números, sin puntos.</span>`}</div>
    <div class="x-field"><label class="x-label">Correo</label><div class="x-input${err("mail") ? " err" : ""}">${err("mail") ? "maria.perez@correo" : "maria.perez@correo.example"}</div>${fe("mail", "Revise el correo: le falta algo después de la arroba")}</div>
    <div class="x-field"><label class="x-label">Teléfono <span class="opt">(opcional)</span></label><div class="x-input">300 000 0000</div></div>
  </div>
  <details class="t13"><summary class="mut" style="cursor:pointer">Dirección, ciudad y responsabilidad fiscal <span class="t12">(solo para clientes nuevos en Siigo)</span></summary></details>
</div>
<div class="x-sec"><div class="x-sec-t">Pago</div>
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
    <div class="x-field"><label class="x-label">Forma de pago</label>${err("payro") ? `<div class="x-input ro" style="justify-content:space-between">Crédito — abono en Siigo Nube ${I("lock")}</div><span class="x-help">La factura sale con vencimiento el mismo día. El abono se registra en Siigo Nube.</span>` : `<div class="x-input${err("pay") ? " err" : ""}" style="justify-content:space-between">${err("pay") ? '<span class="mut">Elija la forma de pago…</span>' : "Efectivo"} ${I("chev-r")}</div>${fe("pay", "Elija la forma de pago")}`}</div>
    <div class="x-field"><label class="x-label">Valor pagado</label><div class="x-input${err("amt") ? " err" : ""}" style="justify-content:space-between"><b>${err("amt") ? "$ 80.000" : "$ 85.000"}</b><span class="mut row gap4" style="font-size:12px">${I("pencil")}Cambiar</span></div></div>
  </div>
</div>
<div class="x-sec"><div class="x-sec-t">Lo que se factura</div>
  <table class="x-table" style="border:1px solid var(--line)"><tbody>
    <tr><td style="height:36px">Consulta general</td><td class="num mut">1</td><td class="num">$ 60.000</td></tr>
    <tr><td style="height:36px">Desparasitante oral${err("unmapped") ? ` <span class="x-badge err" style="margin-left:6px">${I("alert")}Sin producto en Siigo</span>` : ""}</td><td class="num mut">1</td><td class="num">$ 25.000</td></tr>
    <tr><td style="height:36px" class="b">Total de la consulta</td><td></td><td class="num b">$ 85.000</td></tr>
  </tbody></table>
</div>`;
}
function dfoot({ btn = "primary", label = "Emitir factura de $ 85.000", disabled = false, note = "", sum = true, spin = false } = {}) {
  const summary = sum ? `<div class="row t13" style="justify-content:space-between"><span class="mut">Total $ 85.000 · Pagado $ 85.000</span><span class="x-fok b">${I("check")}Cuadra</span></div>` : "";
  return `<div class="x-drawer-f">${summary}${note}<button class="x-btn ${btn} lg block"${disabled ? " disabled" : ""}>${spin ? I("loader", "ic x-spin") : I("send")}${label}</button><div class="row t12 mut" style="justify-content:space-between;white-space:nowrap"><span class="row gap4">Modo: ${MODE.prod.replace('class="x-mode prod"', 'class="x-mode prod" style="height:20px;font-size:12px"')}</span><span>Esc cierra</span></div></div>`;
}
const DBG = `{{NAV}}{{TABS:queue}}<main class="x-main"><section class="x-panel fill"><div class="x-panel-h"><h2>Cola de consultas</h2></div><div class="x-tablewrap"><table class="x-table"><thead>{{QHEAD}}</thead><tbody>{{QROWS:12:sel}}</tbody></table></div></section></main><div class="x-backdrop"></div>`;

// T15: el «antes» es el estado tras T14 (capturas de docs/ui/despues/14.21, posteriores al último cambio de src/).
// {{SHOTS}} = raíz de docs/ui relativa a la página; {{LOGO}} = logo en data URI (sin peticiones externas).
const LOGO = "data:image/png;base64," + readFileSync(join(SRC, "..", "..", "marca", "logo-38plus.png")).toString("base64");

// Filas de la cola tal como las capturó docs/ui/captura (fixtures.cjs), para comparar fila por fila.
const T15 = [
  ["48213", "María Pérez Prueba", "CC 1012345600", "Max", 85000, "Efectivo", "20/10", "08:15", "neutral:clock:Por facturar", "", false, true],
  ["48214", "Juan Gómez Ficticio", "CC 1012345607", "Luna", 113000, "Transferencia", "20/10", "09:15", "warn:pencil:La está revisando Camila Ficticia", "desde las 23:05 · puede abrirla igual", false, true],
  ["48215", "Andrea Rojas Demo", "CC 1012345614", "Rocky", 100000, "Tarjeta Crédito", "20/10", "10:15", "info:loader:Emitiendo · Camila Ficticia", "desde las 23:08", false, false],
  ["48216", "Carlos Martínez Prueba", "CC 1012345621", "Kira", 50000, "Tarjeta Débito", "20/10", "11:15", "err:alert:Rechazada por la DIAN", "Corríjala en Siigo Nube · no la emita de nuevo aquí", true, false],
  ["48217", "Luisa Fernández Ejemplo", "CC 1012345628", "Simón", 139000, "Efectivo", "19/10", "12:15", "err:alert:Resultado sin confirmar", "No la facture de nuevo · la revisión automática está en curso", false, false],
  ["48218", "Jorge Ramírez Ficticio", "CC 1012345635", "Mía", 85000, "Transferencia", "19/10", "13:15", "err:alert:Resultado sin confirmar", "No la facture de nuevo · avise a administración", true, false],
  ["48219", "Paula Torres Prueba", "CC 1012345642", "Toby", 113000, "Tarjeta Crédito", "19/10", "14:15", "neutral:clock:Por facturar", "Factura anulada · puede refacturarse", true, true],
  ["48220", "Andrés Castro Demo", "CC 1012345649", "Lola", 150000, "Tarjeta Débito", "19/10", "15:15", "neutral:clock:Por facturar", "", false, true, "err:Líneas: $139.000"],
  ["48221", "Natalia Vargas Prueba", "CC 1012345656", "Zeus", 90000, "Efectivo", "18/10", "16:15", "neutral:clock:Por facturar", "", false, true, "err:Nota crédito asociada"],
  ["48222", "Felipe Morales Ficticio", "CC 1012345663", "Nala", 85000, "Transferencia", "18/10", "08:15", "neutral:clock:Por facturar", "", false, false, "warn:Revertida (nota crédito)"],
  ["48223", "Diana Herrera Ejemplo", "CC 1012345670", "Bruno", 220000, "Tarjeta Crédito", "18/10", "09:15", "neutral:clock:Por facturar", "", false, true],
  ["48224", "Agropecuaria La Prueba SAS", "NIT 900123456", "Coco", 113000, "Tarjeta Débito", "18/10", "10:15", "neutral:clock:Por facturar", "", false, true],
];
function t15rows(n = 6, hover = -1, focus = -1) {
  return T15.slice(0, n).map(([id, c, d, p, amt, pay, day, time, badge, note, tech, ok, flag], i) => {
    const [tone, ic, label] = badge.split(":");
    const [ft, fl] = flag ? [flag.slice(0, flag.indexOf(":")), flag.slice(flag.indexOf(":") + 1)] : [];
    const cls = i === hover ? ' class="hov"' : i === focus ? ' class="foc"' : "";
    return `<tr${cls}><td class="b">#${id}</td><td><span class="clip">${c}</span><span class="x-cell-note">${d}</span></td><td>${p}</td><td class="num">${cop(amt).replace("$ ", "$")}${flag ? `<span class="t15-flag ${ft}">${I("alert")}${fl}</span>` : ""}</td><td>${pay}</td><td>${day} <span class="mut">${time}</span></td><td><span class="x-badge ${tone}">${I(ic)}${label}</span>${note ? `<span class="t15-note">${note}</span>` : ""}${tech ? `<span class="t15-tech${i === focus ? " foc-el" : ""}">▸ Detalle técnico</span>` : ""}</td><td class="actions"><button class="x-btn primary sm"${ok ? "" : " disabled"}>Facturar</button></td></tr>`;
  }).join("");
}


// T16: mismas filas de la cola que T15, más tarjetas de móvil. Clases r16-*: ver 09-t16.body.html.
// .r16-d = columna que se oculta bajo 1024; .r16-t = dato que aparece bajo otra celda bajo 1024.
// Barra superior T16: enlaces en línea desde 1024; «Menú» debajo (ver .r16-* en 09-t16.body.html).
function r16nav(active = "home", open = false) {
  const items = [["home", "home", "Inicio", ""], ["settings", "gear", "Ajustes", ""], ["creds", "key", "Credenciales", " r16-pc-only"], ["catalog", "list", "Catálogo", " r16-pc-only"], ["profile", "user", "Mi perfil", ""]];
  const link = ([id, ic, l, cls]) => `<a href="#" class="${cls.trim()}"${id === active ? ' aria-current="page"' : ""}>${I(ic)}${l}</a>`;
  const menu = open ? `<div class="r16-menu" role="menu">${items.map(link).join("")}<p class="r16-menu-note">${I("info")}Credenciales y Catálogo: solo en computador o tablet.</p><hr><span class="r16-menu-user">${I("user")}Laura Prueba · Administración</span><button class="x-btn secondary block r16-touch">${I("logout")}Cerrar sesión</button></div>` : "";
  return `<header class="x-nav r16-nav"><span class="brand"><span class="r16-not-m">Facturación · </span>38 Plus</span><nav class="r16-links" aria-label="Principal">${items.map(link).join("")}</nav><span class="sp"></span>${MODE.prod}<button class="x-btn secondary sm r16-links">${I("logout")}Cerrar sesión</button><button class="x-btn secondary r16-menu-b r16-touch${open ? " on" : ""}" aria-expanded="${open}">${I(open ? "x" : "menu")}Menú</button></header>${menu}`;
}
function r16tabs(active = "queue") {
  const t = [["queue", "Cola", " de consultas", "", ""], ["history", "Historial", " de facturas", "", ""], ["cn", "Notas crédito", "", `<span class="x-count alert">5</span>`, " r16-not-m"]];
  return `<div class="x-tabs r16-tabs" role="tablist">${t.map(([id, a, b, c, cls]) => `<button class="x-tab${cls}" role="tab" aria-selected="${id === active}">${a}${b ? `<span class="r16-not-m">&nbsp;${b.trim()}</span>` : ""}${c}</button>`).join("")}</div>`;
}
function r16badge(badge, note, tech) {
  const [tone, ic, label] = badge.split(":");
  return `<span class="x-badge ${tone}">${I(ic)}${label}</span>${note ? `<span class="t15-note">${note}</span>` : ""}${tech ? `<span class="t15-tech">▸ Detalle técnico</span>` : ""}`;
}
function r16flag(flag) {
  if (!flag) return "";
  const k = flag.indexOf(":");
  return `<span class="t15-flag ${flag.slice(0, k)}">${I("alert")}${flag.slice(k + 1)}</span>`;
}
function r16qrows(n = 8) {
  return T15.slice(0, n).map(([id, c, d, p, amt, pay, day, time, badge, note, tech, ok, flag]) =>
    `<tr><td class="b">#${id}<span class="x-cell-note r16-t">${day} ${time}</span></td><td><span class="clip">${c}</span><span class="x-cell-note">${d}</span><span class="x-cell-note r16-t">Paciente: ${p}</span></td><td class="r16-d">${p}</td><td class="num">${cop(amt).replace("$ ", "$")}${r16flag(flag)}<span class="x-cell-note r16-l" style="text-align:right">${pay}</span></td><td class="r16-ld">${pay}</td><td class="r16-d">${day} <span class="mut">${time}</span></td><td>${r16badge(badge, note, tech)}</td><td class="actions"><button class="x-btn primary sm r16-touch"${ok ? "" : " disabled"}>Facturar</button></td></tr>`).join("");
}
function r16qcards(n = 6) {
  return T15.slice(0, n).map(([id, c, d, p, amt, pay, day, time, badge, note, tech, , flag]) =>
    `<li><a class="r16-card" href="#"><span class="r16-card-h"><b>#${id}</b><span class="mut">${day} · ${time}</span><span class="sp"></span><b class="num">${cop(amt).replace("$ ", "$")}</b></span><span class="r16-card-c">${c}</span><span class="r16-card-m">${d} · ${p} · ${pay}</span>${flag ? r16flag(flag).replace("t15-flag", "t15-flag r16-left") : ""}<span class="r16-card-s">${r16badge(badge, note, tech)}</span><svg class="ic r16-chev" aria-hidden="true"><use href="#i-chev-r"/></svg></a></li>`).join("");
}
// Historial: filas como las capturas de 16.1 (fixtures de docs/ui/captura).
const H16 = [
  ["FV-1-2061", "Factura", "María Pérez Prueba", "CC 1012345600", "Max", 85000, "Efectivo", "20/10/26", "Laura Prueba", "", "ok"],
  ["FV-1-2060", "Factura", "Juan Gómez Ficticio", "CC 1012345607", "Luna", 113000, "Transferencia", "19/10/26", "Camila Ficticia", "", "wait"],
  ["FV-1-2059", "Factura", "Andrea Rojas Demo", "CC 1012345614", "Rocky", 100000, "Tarjeta Crédito", "20/10/26", "Laura Prueba", "", "rej"],
  ["NC-1-63", "Nota crédito · anula FV-1-2052", "Carlos Martínez Prueba", "CC 1012345621", "Kira", -50000, "Tarjeta Débito", "18/10/26", "Laura Prueba", "", "ok"],
  ["FV-1-2052", "Factura", "Carlos Martínez Prueba", "CC 1012345621", "Kira", 50000, "Tarjeta Débito", "17/10/26", "Camila Ficticia", "Laura Prueba", "ann"],
  ["FV-1-2050", "Factura", "Agropecuaria La Prueba SAS", "NIT 900123456", "Coco", 113000, "Efectivo", "17/10/26", "Laura Prueba", "", "ok"],
];
const H16B = {
  ok: `<span class="x-badge ok">${I("check")}Aceptada</span>`,
  wait: `<span class="x-badge warn">${I("clock")}Esperando respuesta</span><span class="t15-note">consultada hace 43 min</span>`,
  rej: `<span class="x-badge err">${I("alert")}Rechazada</span><span class="t15-note"><a href="#">Ver motivo</a></span>`,
  ann: `<span class="x-badge neutral">${I("ban")}Anulada</span><span class="t15-note">con NC-1-63</span>`,
};
function r16hrows(n = 6) {
  return H16.slice(0, n).map(([num, type, c, d, p, amt, pay, date, by, ann, k]) => {
    const total = (amt < 0 ? "− " : "") + cop(Math.abs(amt)).replace("$ ", "$");
    const xml = k === "ok" || k === "ann";
    const anular = k === "ok" && amt > 0;
    return `<tr><td class="b">${num}<span class="x-cell-note">${type}</span><span class="x-cell-note r16-l">${date}</span><span class="x-cell-note r16-t">por ${by}${ann ? ` · anuló ${ann}` : ""}</span></td><td><span class="clip">${c}</span><span class="x-cell-note">${d}</span><span class="x-cell-note r16-l">Paciente: ${p}</span></td><td class="r16-ld">${p}</td><td class="num">${total}<span class="x-cell-note r16-l" style="text-align:right">${pay}</span></td><td class="r16-ld">${pay}</td><td class="r16-ld">${date}</td><td class="r16-d">${by}${ann ? `<span class="x-cell-note r16-l">Anuló: ${ann}</span>` : ""}</td><td class="r16-ld">${ann || '<span class="mut">—</span>'}</td><td>${H16B[k]}</td><td class="actions r16-stick"><span class="r16-acts"><button class="x-btn icon sm r16-touch" aria-label="Ver lo que se envió">${I("eye")}</button><button class="x-btn icon sm r16-touch" aria-label="Descargar PDF">${I("file")}</button><span class="r16-lgacts"><button class="x-btn icon sm" aria-label="Descargar XML"${xml ? "" : " disabled"}>${I("code")}</button>${k === "wait" ? `<button class="x-btn icon sm" aria-label="Preguntar a la DIAN">${I("refresh")}</button>` : ""}${anular ? `<button class="x-btn ghost sm" style="color:var(--danger);padding:0 6px">Anular</button>` : ""}</span><button class="x-btn icon sm r16-more r16-touch" aria-label="Más acciones de ${num}" aria-haspopup="menu">${I("dots")}</button></span></td></tr>`;
  }).join("");
}
function r16hcards(n = 5) {
  return H16.slice(0, n).map(([num, type, c, d, p, amt, , date, , , k]) => {
    const total = (amt < 0 ? "− " : "") + cop(Math.abs(amt)).replace("$ ", "$");
    return `<li><div class="r16-card"><span class="r16-card-h"><b>${num}</b><span class="mut">${date}</span><span class="sp"></span><b class="num">${total}</b></span><span class="r16-card-c">${c}</span><span class="r16-card-m">${type} · ${d} · ${p}</span><span class="r16-card-s">${H16B[k]}</span><span class="r16-card-a"><button class="x-btn secondary r16-touch">${I("eye")}Ver</button><button class="x-btn secondary r16-touch">${I("file")}PDF</button></span></div></li>`;
  }).join("");
}

function expand(s, shots = "../") {
  return s
    .replace(/\{\{R16NAV(?::([a-z]*))?(?::(open))?\}\}/g, (_, a, o) => r16nav(a || "home", !!o))
    .replace(/\{\{R16TABS(?::([a-z]*))?\}\}/g, (_, a) => r16tabs(a || "queue"))
    .replace(/\{\{R16Q:(\d+)\}\}/g, (_, n) => r16qrows(Number(n)))
    .replace(/\{\{R16QC:(\d+)\}\}/g, (_, n) => r16qcards(Number(n)))
    .replace(/\{\{R16H:(\d+)\}\}/g, (_, n) => r16hrows(Number(n)))
    .replace(/\{\{R16HC:(\d+)\}\}/g, (_, n) => r16hcards(Number(n)))
    .replace(/\{\{SHOTS\}\}/g, shots)
    .replace(/\{\{LOGO\}\}/g, LOGO)
    .replace(/\{\{T15ROWS:(\d+):(-?\d+):(-?\d+)\}\}/g, (_, n, h, f) => t15rows(Number(n), Number(h), Number(f)))
    .replace(/\{\{DBG\}\}/g, DBG)
    .replace(/\{\{DHEAD\}\}/g, DHEAD)
    .replace(/\{\{DFORM(?::([a-z,]*))?\}\}/g, (_, v) => dform(v || ""))
    .replace(/\{\{DFOOT(?::(\{[^}]*\}))?\}\}/g, (_, j) => dfoot(j ? JSON.parse(j) : {}))
    .replace(/\{\{QROWS(?::(\d+))?(?::([a-z]+))?\}\}/g, (_, n, v) => qrows(Number(n || 12), v || ""))
    .replace(/\{\{HROWS(?::(\d+))?\}\}/g, (_, n) => hrows(Number(n || 12)))
    .replace(/\{\{HHEAD\}\}/g, HHEAD).replace(/\{\{QHEAD\}\}/g, QHEAD)
    .replace(/\{\{COP:(\d+)\}\}/g, (_, n) => cop(Number(n)))
    .replace(/\{\{SKEL:(\d+):(\d+)\}\}/g, (_, r, c) => Array.from({ length: Number(r) }, () => `<tr>${Array.from({ length: Number(c) }, (_, j) => `<td><div class="x-skel" style="width:${[60, 80, 55, 50, 65, 45, 70, 40, 75, 35][j % 10]}%"></div></td>`).join("")}</tr>`).join(""))
    .replace(/\{\{PAG(?::([^}]*))?\}\}/g, (_, t) => `<div class="x-pag"><span>${t || "Mostrando <b>1–15</b> de <b>37</b>"}</span><span class="sp"></span><label class="row">Filas por página <span class="x-select row">15 ${I("chev-r")}</span></label><button class="x-btn icon sm" aria-label="Página anterior" disabled>${I("chev-l")}</button><span>Página 1 de 3</span><button class="x-btn icon sm" aria-label="Página siguiente">${I("chev-r")}</button></div>`)
    .replace(/\{\{MODE:([a-z]+)\}\}/g, (_, m) => MODE[m])
    .replace(/\{\{I:([a-z-]+)(?::([a-z0-9 -]+))?\}\}/g, (_, n, c) => I(n, c ? `ic ${c}` : "ic"))
    .replace(/\{\{NAV(?::([a-z]*))?(?::([a-z]*))?(?::([a-z]*))?(?::([^}]*))?\}\}/g, (_, a, r, m, u) => navBar(a || "home", r || "admin", m || "prod", u || undefined))
    .replace(/\{\{TABS(?::([a-z]*))?(?::([0-9!]*))?(?::([a-z]*))?(?::([0-9]+))?\}\}/g, (_, a, n, al, q) => tabs(a || "queue", n ?? "3", al !== "no", q || "37"));
}

const bodies = new Set(readdirSync(SRC).filter((f) => f.endsWith(".body.html")).map((f) => f.replace(".body.html", "")));
for (const [id, title] of PAGES) {
  if (!bodies.has(id)) continue;
  const src = readFileSync(join(SRC, `${id}.body.html`), "utf8");
  writeFileSync(join(OUT, `${id}.html`), page(id, title, expand(src), "../antes/"));
  if (PUB) {
    mkdirSync(PUB, { recursive: true });
    writeFileSync(join(PUB, `${id}.html`), page(id, title, expand(src, ""), "antes/", MAIN.has(id)));
  }
}
console.log("ok", [...bodies].join(", "));
