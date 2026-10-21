// Medición de Ajustes → Catálogo con 1.950 productos de Siigo y 50 filas por página (datos ficticios).
// Uso: BASE_URL=http://localhost:3100 node bench-mapeo.cjs [etiqueta]   (necesita `next start` y la BD de capturas)
// Mide: nodos del DOM, tiempo hasta pintar la tabla (mediana de 5 cargas) y tiempo de elegir un producto en una fila.
const L = require("./lib.cjs");
const { open, sleep, BASE } = L;

const WORDS = ["Ketamina", "Vacuna", "Consulta", "Radiografía", "Ecografía", "Antibiótico", "Desparasitante", "Alimento", "Cirugía", "Hemograma", "Suero", "Collar", "Shampoo", "Castración", "Profilaxis"];
const PRODUCTS = Array.from({ length: 1950 }, (_, i) => ({
  id: `prod-bench-${i}`, code: `SKU-${String(i).padStart(4, "0")}`, name: `${WORDS[i % WORDS.length]} ${WORDS[(i * 7) % WORDS.length]} ${i}`,
  tax_classification: "Excluded", taxes: [], unit: { code: "94", name: "Unidad" }, prices: [],
}));
const CATALOG = Array.from({ length: 120 }, (_, i) => ({ code: String(5000 + i), itemCode: `PV-${i}`, name: `${WORDS[(i * 3) % WORDS.length]} ${WORDS[(i * 5) % WORDS.length]} ${i}`, archived: false, hidden: false, typeCode: (i % 6) + 1 }));

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ro = (x) => Math.round(x * 10) / 10;

async function once(label) {
  const { page, ctx } = await open("admin", {
    storage: { catalogs: true, extra: { "fact_vet.siigoProducts": JSON.stringify(PRODUCTS) } },
    api: { "GET /api/provet-catalog": () => ({ json: { items: CATALOG } }), "GET /api/consultations": () => ({ json: { rows: [] } }) },
  });
  await page.goto(BASE + "/settings/mapping");
  await page.getByRole("heading", { name: "Ítems y servicios" }).waitFor();
  await page.locator("[aria-label^='Producto Siigo']").first().waitFor();
  // Tamaño de página 50.
  await page.getByLabel("Filas por página").first().selectOption("50");
  await sleep(1500);
  const t0 = Date.now();
  // Repinta la tabla de 50 filas (cambia de página y vuelve) midiendo hasta el siguiente cuadro.
  const paint = await page.evaluate(async () => {
    const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const btns = [...document.querySelectorAll("button")].filter((b) => /siguiente|página siguiente|›|»/i.test((b.getAttribute("aria-label") || "") + b.textContent));
    const t = performance.now();
    btns[0]?.click();
    await next();
    return performance.now() - t;
  });
  const rows = await page.locator("tbody tr").count();
  const nodes = await page.evaluate(() => document.getElementsByTagName("*").length);
  const options = await page.evaluate(() => document.querySelectorAll("option").length);
  // Elegir un producto en la 1.ª fila visible.
  const pick = await page.evaluate(async () => {
    const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const sel = document.querySelector("tbody select[aria-label^='Producto Siigo']");
    const t = performance.now();
    if (sel) {
      sel.value = sel.options[5].value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
      await next();
      return performance.now() - t;
    }
    return null;
  });
  let pickCombo = null;
  const input = page.locator("tbody input[role='combobox']").first();
  if (await input.count()) {
    await input.click();
    const t = Date.now();
    await input.fill("sku-01");
    await page.locator("[role=listbox] [role=option]").nth(1).waitFor();
    const typed = Date.now() - t;
    const t2 = await page.evaluate(async () => {
      const next = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const t = performance.now();
      document.querySelector("[role=listbox] [role=option]:nth-child(2)")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      await next();
      return performance.now() - t;
    });
    pickCombo = { typed, selected: t2 };
  }
  await ctx.close();
  return { label, rows, nodes, options, paint, pick, pickCombo, wall: Date.now() - t0 };
}

(async () => {
  const label = process.argv[2] || "?";
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await once(label));
  const get = (k) => median(runs.map((r) => r[k]).filter((v) => v != null));
  console.log(JSON.stringify({
    etiqueta: label, filasEnTabla: runs[0].rows, nodosDOM: runs[0].nodes, opcionesEnDOM: runs[0].options,
    repintarTabla50Filas_ms: ro(get("paint")), elegirProductoEnFila_ms: runs[0].pick == null ? null : ro(get("pick")),
    combobox: runs[0].pickCombo ? { escribirYVerOpciones_ms: median(runs.map((r) => r.pickCombo.typed)), elegirOpcion_ms: ro(median(runs.map((r) => r.pickCombo.selected))) } : null,
  }, null, 1));
  process.exit(0);
})();
