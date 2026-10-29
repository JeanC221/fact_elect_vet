// Load profile. "normal" = 5 PCs polling like the real UI; "pico" = 25 clients at 4x the rate.
const fs = require("fs");
const [tAdmin, tEmp] = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const BASE = "http://127.0.0.1:3100", PHASE = process.argv[3], SECS = Number(process.argv[4]);
const ids = Array.from({ length: 30 }, (_, i) => String(i + 1)).join(",");
const stats = {};
let errors = 0;
async function hit(path, tok) {
  const t0 = Date.now();
  try {
    const r = await fetch(BASE + path, { headers: { cookie: `vet_session=${tok}` } });
    await r.arrayBuffer();
    const k = path.split("?")[0];
    stats[k] ??= { n: 0, ms: 0, codes: {} };
    stats[k].n++;
    stats[k].ms += Date.now() - t0;
    stats[k].codes[r.status] = (stats[k].codes[r.status] || 0) + 1;
  } catch {
    errors++;
  }
}
const every = (ms, fn) => {
  fn();
  return setInterval(fn, ms);
};
const timers = [];
const pcs = PHASE === "pico" ? 25 : 5;
const f = PHASE === "pico" ? 0.25 : 1;
for (let p = 0; p < pcs; p++) {
  const tok = p === 0 ? tAdmin : tEmp;
  setTimeout(() => {
    hit("/", tok);
    timers.push(every(20000 * f, () => hit("/api/consultations", tok)));
    timers.push(every(5000 * f, () => hit(`/api/queue-state?ids=${ids}`, tok)));
    timers.push(every(10000 * f, () => hit(`/api/queue-state?ids=${ids}`, tok)));
    timers.push(every(60000 * f, () => hit("/api/health", tok)));
    timers.push(every(60000 * f, () => hit("/api/catalogs", tok)));
    timers.push(every(60000 * f, () => hit("/api/catalog-mapping", tok)));
    timers.push(every(30000 * f, () => hit("/api/emission-mode", tok)));
    if (p === 1 || PHASE === "pico") timers.push(every(20000 * f, () => hit("/api/invoice-history", tok)));
    if (p === 0 || PHASE === "pico") timers.push(every(60000 * f, () => hit("/api/credit-note-queue", tok)));
  }, p * 700);
}
setTimeout(() => {
  timers.forEach(clearInterval);
  setTimeout(() => {
    for (const v of Object.values(stats)) v.avgMs = Math.round(v.ms / v.n);
    console.log(JSON.stringify({ phase: PHASE, errors, stats }));
    process.exit(0);
  }, 5000);
}, SECS * 1000);
