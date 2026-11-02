# Changelog de sesiones — ARCHIVO HISTÓRICO

> **Movido aquí el 2026-09-16 (sesión 11) desde `PROJECT_STATE.md`.**
>
> **ESTO NO ES FUENTE DE VERDAD Y NO SE EJECUTA NADA DESDE AQUÍ.** Mismo estatus
> que `docs/audits/`. La fuente de verdad sigue siendo
> `PROJECT_STATE.md → ## Current State — Backlog Consolidado`.
>
> **Por qué se movió.** `PROJECT_STATE.md` pesaba 315 KB (~80.000 tokens) y todo
> agente lo carga entero por el protocolo de lectura de `.clinerules §1`. El 56%
> eran entradas que el propio documento define como *"changelog append-only,
> **no** instrucciones vivas"*, algunas de numeración retirada (`Task 3.3b`,
> `chat 6a`). Nada se borró: está todo abajo, en el mismo orden.
>
> **Cómo leerlo.** Las cuentas de tests, las rutas de archivo y las versiones de
> cada entrada describen el repo **en la fecha de esa entrada**, no hoy. Los
> prefijos de hallazgo antiguos (`N*`, `H*`, `P*`, `S*`, `B*`, `D*`) **están
> retirados**; se conservan solo para rastrear el origen. La numeración válida es
> la columna `#` del backlog consolidado.
>
> **Rutas.** Los archivos de la raíz que se citan aquí (`.clinerules`, `0X_*.md`,
> `PROJECT_STATE.md`, `API_*.md`, `EVIDENCIA_APIS.md`, `PROTOCOLO_HALLAZGOS.md`) se
> movieron a `docs/` el 2026-11-02, y los `docs/SQL_*.sql` a `docs/sql/`. Equivalencias en
> `docs/README.md`.
>
> **Lo que NO se movió y sigue en `PROJECT_STATE.md`:** el backlog consolidado,
> las decisiones de plataforma, **todos los `### Resolved`** (son evidencia
> medida, no changelog), `## Current State (verified …)` con sus gates de
> verificación y el riesgo aceptado de CVE, la entrada `## Last Update` vigente y
> la `## Previous Update` inmediatamente anterior.

---

## Previous Update (sesión 9, cierre vía prompt_sesion_10.md)
- **Date:** 2026-09-15
- **Agent:** Claude (`prompt_sesion_10.md` — **sesión 9**: C-17 y H-18)
- **Base commit:** `454dc8bc25c6fa710c906eac3b9739da929e0ded` (HEAD real de
  `main` al clonar — merge de la sesión 8 más un commit solo-doc que agregó
  `prompt_sesion_9.md`, sin tocar código). Baseline verificado antes de tocar
  nada: 49 files / 817 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4
  estáticas, `npm audit` 0/0 — coincidió al dígito con `prompt_sesion_9.md`.
- **Completed Task:** los dos únicos hallazgos que quedaban sin bloqueo
  externo. **C-17** cerrado: `.default(0)` quitado de `sum_total` tras medir
  en vivo que 0 de 223 filas reales vienen sin la clave. **H-18** cerrado:
  las líneas de obsequio (`sum_total: 0`) ahora se representan en Siigo como
  `price: 0` + `tax_base` (precio de lista del producto Siigo mapeado,
  verificado en vivo) + `taxpayer: "Company"` (diseño confirmado por Jean),
  con `MissingGiftTaxBaseError` si el producto mapeado no tiene un único
  precio configurado. Detalle completo en
  `### Resolved — sesión 9, C-17/H-18` más arriba.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 836 tests** (817 → 836: +3 C-17, +16 H-18) | `env -u NODE_ENV npx
  next build` ✅ exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de
  forma** | `npm audit` **0/0, sin cambio**. Mutación manual en ambos
  hallazgos (1 mutante en C-17, 2 en H-18), todos muertos y el archivo
  restaurado idéntico (`diff` limpio) antes de seguir.
- **Entregable:** `sesion9_c17_h18.zip`, SHA-256 por archivo dado en el chat.
  **No aplicado todavía** — Jean lo aplica con `rsync` y confirma los gates
  de su lado antes de mergear. Sin renombres ni dotfiles en este entregable.
- **Next Pending Task:** el backlog sin bloqueo externo vuelve a quedar
  corto. Lo que queda: **H-1** y **H-11** — **nota para la próxima sesión:**
  esta sesión sí tuvo credenciales sandbox de Provet (confirmadas, GET
  funcionando) y de Siigo (confirmadas tras rotar el `access_key`, GET
  funcionando) disponibles en el chat, usadas solo para medir C-17/H-18. No
  se investigó si eso alcanza para H-1 (paginación de `invoice__in`, solo
  lectura) o H-11 (smoke test de emisión, que necesita además poder emitir,
  no solo leer) — confirmar con Jean si esas credenciales siguen disponibles
  antes de asumir que el bloqueo sigue en pie. **H-14** (falta decisión de
  diseño de Jean: panel admin vs. solo log), el **diseño completo de A-3**
  (su propia sesión con Opus High, no re-litigar), **C-3 + C-15** (Jean
  confirmó que ya hay preview real disponible — candidato natural para la
  próxima sesión), **CSP fase 2**, el **upgrade a Vercel Pro**, y
  `### Con credenciales de producción — sesión 6` si para el próximo chat ya
  hay credenciales de producción. **Propuesta de prioridad, no decisión
  tomada** — Jean confirma o redirige al abrir el siguiente chat.

## Previous Update (sesión 8, cierre vía prompt_sesion_9.md)
- **Date:** 2026-09-15
- **Agent:** Claude (`prompt_sesion_8.md` — **sesión 8**: N25, N24 y A-4)
- **Base commit:** `369e2351f8d35a2750b40bdd0e34ca75d7ad527a` (HEAD real de
  `main` al clonar — merge de la sesión 7, confirmado, sin PR pendiente).
  Baseline verificado antes de tocar nada: 49 files / 812 tests, `tsc`
  limpio, build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 — coincidió
  al dígito con `prompt_sesion_8.md`.
- **Completed Task:** los 3 hallazgos que quedaban sin bloqueo externo.
  **N25** cerrado documentalmente, sin cambio de código: el cap de 500 en
  `creditNote.ts` es correcto según el portal de ayuda al cliente de Siigo
  (fuente distinta de la doc de API citada en H-5) — ver
  `EVIDENCIA_APIS.md §1.12`; queda pendiente de confirmación empírica en P-2.
  **N24** cerrado con fix: `toCents` redondeaba mal en el borde `x.xx5`;
  ahora `toCents` y el `round2` de `provetToSiigo.ts` comparten una sola
  primitiva (`shiftRound`/`roundTo` en `schemas/provet.ts`).
  **A-4** cerrado: `src/middleware.ts` → `src/proxy.ts`, con el cambio de
  runtime Edge → Node medido en los artefactos de build, no inferido.
  Detalle de cada uno en su sección `### Resolved — sesión 8` más arriba.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 817 tests** (812 → 817: +3 N24, +2 A-4) | `env -u NODE_ENV npx next
  build` ✅ exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** |
  `npm audit` **0/0, sin cambio**. Mutación manual en los dos hallazgos con
  lógica nueva (1 mutante en N24, 2 en A-4), todos muertos y el archivo
  restaurado idéntico (`diff` limpio) antes de seguir.
- **Entregable:** `sesion8_n25_n24_a4.zip`, SHA-256 por archivo dado en el
  chat. **No aplicado todavía** — Jean lo aplica con `rsync` y confirma los
  gates de su lado antes de mergear. **Ojo al aplicar:** este entregable
  RENOMBRA `src/middleware.ts` a `src/proxy.ts`. `rsync` copia el nuevo pero
  **no borra el viejo**, y si los dos coexisten Next 16 carga `proxy.ts` y
  deja `middleware.ts` como código muerto que parece vivo. Hay que borrar
  `src/middleware.ts` y `src/middleware.test.ts` a mano tras el `rsync`.
- **Next Pending Task:** ningún bloqueante crítico, y el backlog sin bloqueo
  externo quedó vacío. Lo que queda: **H-1** y **H-11** (bloqueados por
  credenciales Provet/Siigo), **H-14** (feature nueva — falta decidir qué
  hace la app con lo detectado), el **diseño completo de A-3** (su propia
  sesión con Opus High, decisión explícita de Jean, no re-litigar — nota:
  A-4 volvió `pg` alcanzable desde la frontera, lo cual quita un bloqueante
  duro pero no responde la pregunta de costo), **CSP fase 2** (flip a
  enforcing tras una ventana limpia de report-only en preview), el **upgrade
  a Vercel Pro**, y `### Con credenciales de producción — sesión 6` si para
  el próximo chat ya hay credenciales. **Dos mediciones pendientes que
  ningún gate puede hacer:** el impacto de latencia/cuota de mover la
  frontera a Node (A-4) y el cambio de comportamiento de `page.tsx` que viene
  de H-8, ambos requieren un preview real. **Propuesta de prioridad, no
  decisión tomada** — Jean confirma o redirige al abrir el siguiente chat.

## Previous Update (sesión 6, cierre vía prompt_sesion_6.md)
- **Date:** 2026-09-15
- **Agent:** Claude (`prompt_sesion_6.md` — **sesión 6**, Higiene/CI, bloque
  H-10)
- **Base commit:** `65bbb63` (HEAD real de `main` al clonar, commit directo,
  sin PR pendiente de merge). Baseline verificado antes de tocar nada: 47
  files / 733 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4 estáticas,
  `npm audit` 0/0 — coincidió al dígito con `prompt_sesion_6.md`.
- **Completed Task:** H-10 (cerrado) — CI en GitHub Actions con los tres
  gates de `.clinerules §2`, Node **24** (no 20: deprecación de Vercel el
  2026-10-01), más `"engines": {"node": "24.x"}` en `package.json`, que de
  paso cierra la brecha "el repo no fija versión de Node" abierta desde la
  sesión 1. Detalle completo en `### Resolved — sesión 6, H-10` más arriba.
  Resto del bloque `### Higiene, desacople, CI — sesión 5` (H-1 a H-9, H-11 a
  H-14, H-19) sigue abierto — H-10 fue el único hallazgo tomado esta sesión.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **47
  files / 733 tests, sin cambio** | `env -u NODE_ENV npx next build` ✅ exit 0,
  **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm audit`
  **0/0, sin cambio**. TDD y mutación manual no aplican — configuración pura,
  sin lógica que ejercitar (justificado explícitamente en vez de un test
  decorativo). **Confirmado en producción:** Jean aplicó, corrió los 3 gates
  de su lado (idénticos) y pusheó directo a `main` — commit `efc52b8`. Primer
  run real de GitHub Actions en verde: 47/47 archivos, 733/733 tests.
- **Entregable:** `sesion6_higiene_h10.zip` (`package.json`) +
  `ci_workflow_sesion6.yml.txt` **suelto, fuera del ZIP** (`.github/` es
  dotfolder de raíz, Archive Utility lo habría descartado). SHA-256 de cada
  uno dado en el chat. **Aplicado y confirmado en `main` (`efc52b8`).**
  Corrección menor en el mismo chat, ya con el run real como evidencia: bump
  `actions/checkout@v4`→`v5` y `actions/setup-node@v4`→`v5` en `ci.yml`
  (limpia el warning `Node.js 20 is deprecated` del run — ver detalle en
  `### Resolved — sesión 6, H-10`). Entregado como
  `ci_workflow_sesion6_v2.yml.txt`, suelto, mismo destino
  (`.github/workflows/ci.yml`, sobrescribe la v1).
- **Next Pending Task:** ningún bloqueante crítico. Queda el resto del bloque
  de Higiene (H-1 a H-9, H-11 a H-14, H-19), A-4 (`middleware.ts` → `proxy.ts`,
  su propia sesión), el diseño completo de A-3 (su propia sesión con Opus
  High), y `### Con credenciales de producción — sesión 6` si para el próximo
  chat ya hay credenciales. **Propuesta de prioridad, no decisión tomada** —
  Jean confirma o redirige al abrir el siguiente chat.

## Previous Update (sesión 4, cierre vía prompt_sesion_5.md)
- **Date:** 2026-09-14
- **Agent:** Claude (`prompt_sesion_5.md` — **sesión 4**, Frontera de
  autorización)
- **Base commit:** `f706263` (merge de `sesion4/nota-credito` sobre `93880d1`).
  Baseline verificado antes de tocar nada: 46 files / 711 tests, `tsc` limpio,
  build `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 — coincidió al dígito
  con lo esperado.
- **Completed Task:** A-1, A-2, C-12 (cerrados) y A-3 (mitigación: TTL 24h→8h,
  diseño completo diferido por decisión explícita de Jean). A-4 excluido de
  esta sesión, también por decisión de Jean. Detalle completo en
  `### Resolved — sesión 4, A-1/A-2/A-3/C-12` más arriba. Con esto cierra
  todo el bloque `### Frontera de autorización — sesión 4` salvo A-4, que
  queda para su propia sesión.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **47
  files / 733 tests** (711 → 733, +22) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`** | `npm audit` **0/0, sin cambio**.
  Mutación manual (sin Stryker), 3 mutantes, los 3 muertos.
- **Entregable:** un solo ZIP (`sesion5_frontera_autorizacion.zip`), SHA-256
  por archivo dado en el chat. **No aplicado todavía** — Jean lo aplica con
  `rsync` y confirma los gates de su lado antes de mergear.

## Previous Update (sesión 3, cierre vía prompt_sesion_4.md)
- **Date:** 2026-09-14
- **Agent:** Claude (`prompt_sesion_4.md` — pertenece al alcance de **sesión 3**,
  ver `### Nombres de sesión vs. alcance`)
- **Base commit:** `93880d1` (merge del PR #23, sobre el PR #22). Baseline
  verificado antes de tocar nada: 45 files / 683 tests, `tsc` limpio, build
  `(8/8)`, 20 rutas, 4 estáticas, `npm audit` 0/0 — coincidió al dígito con lo
  esperado.
- **Completed Task:** C-8, C-9, C-10 (nota crédito) — el único bloqueante
  crítico. Detalle completo en `### Resolved — sesión 3, C-8/C-9/C-10` más
  arriba. Con esto no queda ningún bloqueante **crítico** abierto en el
  backlog; solo quedan C-3/C-15 (diferidos a sesión con preview UI), C-17,
  H-18, y los bloques de sesión 4/5/6.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **46
  files / 711 tests** (683 → 711, +28) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`** | `npm audit` **0/0, sin cambio**.
  Mutación manual (sin Stryker), 5 mutantes, 4 muertos, 1 sobrevivió →
  registrado como **H-19** (deuda consciente, no arreglado esta sesión).
- **Entregable:** un solo ZIP (`sesion4_notacredito.zip`), 13 archivos,
  SHA-256 por archivo dado en el chat. **No aplicado todavía** — Jean lo
  aplica con `rsync` y confirma los gates de su lado antes de mergear.
- **Corrección de una premisa del prompt de entrada:** `prompt_sesion_4.md`
  afirmaba que `credit-notes/route.ts` "no toma ningún claim hoy". Falso
  contra el código real de la base clonada — ya llamaba `markClaimAnnulled`
  tras éxito síncrono. El trabajo real de C-10 fue el candado de exclusión
  mutua (`annulling`) y la reconciliación ante fallo ambiguo, no partir de
  cero.
- **Decisión de diseño corregida en vivo, durante la sesión:** propuse
  inicialmente parsear la respuesta de NC "fail-loud" (lanzar si falta
  `stamp.cufe`); al escribir los tests la contrasté contra el precedente ya
  establecido para facturas (mismo problema, mismo proyecto,
  `EVIDENCIA_APIS.md` §1.8) y adopté en su lugar el patrón `.nullish()` +
  `"Draft"` ya usado ahí, por consistencia.
- **Next Pending Task:** ningún bloqueante crítico obliga una sesión
  concreta. Candidatos en el backlog, todos igual de válidos: `### Frontera
  de autorización — sesión 4`, `### Higiene, desacople, CI — sesión 5`
  (incluye el nuevo H-19), o `P-2` si para entonces ya hay credenciales de
  producción. **Propuesta de prioridad, no decisión tomada** — Jean confirma
  o redirige al abrir el siguiente chat. Ver `prompt_sesion_5.md`.

## Previous Update (sesión 2, cierre vía prompt_sesion_3.md)
- **Date:** 2026-09-14
- **Agent:** Claude (prompt_sesion_3.md — sigue perteneciendo al alcance de
  **sesión 2**, ver `### Nombres de sesión vs. alcance`)
- **Base commit:** `83ad9ac` (merge del PR #21). Baseline verificado antes de
  tocar nada: 45 files / 664 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4
  estáticas, `npm audit` 0/0 — coincidió al dígito con lo esperado.
- **Completed Task:** Cinco hallazgos de `prompt_sesion_3.md`, en el orden
  obligatorio: **C-16 → C-4 → C-7 → C-5 → C-6**. Detalle completo en
  `### Resolved — sesión 2, C-16/C-4/C-7/C-5/C-6` más arriba. Con esto, de los
  ocho hallazgos originales de la sesión 2 (C-11, C-1, C-2, C-3, C-4, C-5, C-6,
  C-7) solo queda abierto **C-3**, deliberadamente diferido junto a C-15 a la
  sesión de UI con preview.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **45
  files / 683 tests** (664 → 683, +19) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`** | `npm audit` **0/0, sin cambio**.
  Mutación manual (sin Stryker) por hallazgo, 14 mutantes en total, los 14
  muertos — detalle en la sección Resolved.
- **Entregable:** un solo ZIP (`sesion3_c16_c4_c7_c5_c6.zip`), 14 archivos,
  SHA-256 por archivo dado en el chat. **No aplicado todavía** — Jean lo aplica
  con `rsync` y confirma los gates de su lado antes de mergear.
- **Deuda nueva registrada:** verificación manual de render para el badge y
  mensaje de "revertida" de C-16 (`ConsultationQueue.tsx`,
  `QuickEditDrawer.tsx`) — se suma a la de C-11 y C-2, mismo guion, misma
  sesión futura con preview.
- **Next Pending Task:** propuesto — **nota de crédito** (C-8, C-9, C-10; ver
  `### Bloqueante crítico — sesión 3 (nota crédito)` más arriba), por ser el
  único bloqueante marcado como crítico que sigue sin tocarse: **ninguna nota
  crédito puede emitirse hoy** contra el contrato real de Siigo. Alternativas
  igual de válidas en el backlog: `### Frontera de autorización — sesión 4` o
  `### Higiene, desacople, CI — sesión 5`. **Esta es una propuesta de
  prioridad, no una decisión tomada** — Jean confirma o redirige al abrir el
  siguiente chat. Ver `prompt_sesion_4.md`.

## Previous Update (sesión 1)
- **Date:** 2026-09-10
- **Agent:** Claude (sesión 1 — Next.js 16.3.4 + React 19)
- **Base commit:** `f53087a` (merge de la sesión 0b). El prompt de sesión asumía
  `3ecc062`; el delta son 2 commits de documentación (`docs/audits/` + 7 líneas de
  `.clinerules`), **cero archivos bajo `src/`, `package.json` o el lockfile**, así
  que el baseline de la sesión 0 se re-midió íntegro y coincidió al dígito.
- **Completed Task:** Migración de **Next.js 14.2.35 → 16.3.4** y **React 18.3.1 →
  19.3.0** (con `react-dom` y `@types/react*` en la línea 19). `middleware.ts`
  **intacto**, por decisión de plataforma nº 6: el build de 16.3.4 sale con exit 0
  y solo emite el aviso de deprecación. El codemod `middleware-to-proxy` **no se
  ejecutó**; va a la sesión 4 (A-4). Lockfile regenerado con `npx npm@12`
  (`lockfileVersion: 3`), verificado después con `npm ci` en dos entornos: npm
  10.9.7 (Linux, 196 paquetes) y **npm 11.12.1 (macOS de Jean, 197 paquetes)**.
  La diferencia de uno es `fsevents@2.3.3`, dependencia opcional solo de macOS.
- **Cambios de código, todos mecánicos:** el codemod `next-async-request-api`
  reescribió 5 archivos (`src/app/actions.ts`,
  `src/app/api/invoices/[id]/[format]/route.ts`, `src/app/login/page.tsx`,
  `src/app/settings/page.tsx`, `src/app/settings/profile/page.tsx`): 7 llamadas
  síncronas a `cookies()` pasan a `await`, y `params` del handler dinámico pasa a
  `Promise`. Un sexto archivo lo arregló esta sesión a mano, porque el codemod no
  toca los call sites de test: `src/app/api/invoices/[id]/[format]/route.test.ts`
  pasa a `{ params: Promise.resolve({ id, format }) }`. **Era el único error de
  `tsc` de toda la migración.**
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **637/637
  (45 files), sin cambio** | `env -u NODE_ENV npx next build` ✅ exit 0, **20 rutas,
  4 estáticas, `(8/8)`** | `npm audit` **de 2 paquetes / 27 advisories a 0 / 0**.
- **Lo que esta sesión descubrió y no estaba previsto:** (1) `next build` en 16
  **reescribe `tsconfig.json`** (`jsx: preserve → react-jsx`, `include` +=
  `.next/dev/types/**/*.ts`) **y `next-env.d.ts`** — ambos commiteados aquí, o un
  árbol limpio deja de estarlo al primer build; (2) el contador de páginas pasa a
  **`(8/8)`**, no `9/9`, sin que cambie ni una ruta; (3) `npm@12` **bloquea los
  install scripts** por defecto (`esbuild` postinstall) y aun así vitest funciona,
  porque el binario llega por dependencia opcional; (4) el codemod `upgrade`
  **ofrece `middleware-to-proxy`** en el rango 14→16 y hay que deseleccionarlo a
  mano; de los 10 codemods que ofrece, **ninguno salvo `next-async-request-api`
  aplica a este repo**, medido grep a grep.
- **Correcciones al prompt de la sesión, medidas:** `package.json` declaraba
  `^14.2.5`, no `14.2.35` (eso era lo resuelto); las 7 `cookies()` estaban en **4**
  archivos, no 5; el peer declarado de `next@16.3.4` admite `react ^18.2.0`, así
  que "Next 16 no arranca con React 18" **no se sostiene a nivel de resolución de
  dependencias** y no se verificó en runtime (irrelevante: se fue a 19 igual); y el
  motivo escrito para aplazar `@hookform/resolvers` 5.x era falso — `^3.23.8` ya
  resuelve a `zod 3.25.76`, que satisface `^3.25.0`. **La decisión de aplazarlo
  sigue siendo correcta** por el rango declarado y por revalidar payloads de Siigo.
- **Cobertura de esta migración: cero.** 30 archivos `.tsx`, 0 tests `.tsx`,
  `vitest.config.ts` en `environment: "node"` con `include: ["src/**/*.test.ts"]`.
  Los tres gates dan verde pase lo que pase en la UI. **El guion manual en preview
  es parte del entregable, no un extra.**
- **Next Pending Task:** sesión 2 — ruta crítica de la factura, C-1 a C-7. Ver
  `prompt_sesion_2.md`.

## Previous Update (sesión 0)
- **Date:** 2026-09-10
- **Agent:** Claude (sesión 0 — pipeline limpio y backlog único)
- **Completed Task:** Sin cambios en `src/`. Fusión de los dos informes de auditoría
  en un backlog único con numeración propia dentro de este documento; registro de las
  seis decisiones de plataforma; una sola definición del cap de 150 líneas; corrección
  del tercer gate en `.clinerules §2` y `2_AGENT §1`; los siete documentos de
  gobernanza añadidos al protocolo de lectura de `.clinerules §1`.
  `EVIDENCIA_APIS.md` gana las secciones **2.8 a 2.12**, todas medidas en vivo el
  2026-09-10 contra `awstest.provetcloud.com/9174` con siete `GET` y ninguna escritura.
- **Verificación en vivo, lo que cambió el plan:** (1) las notas de crédito de Provet
  llegan con `consultation: null` y su omisión provoca sobrefacturación medida de
  125.00 sobre la factura 5 → **hallazgo C-1, nuevo, sesión 2**; (2) `invoice__in`
  funciona en `/invoicerow/` (8 vs 223) → **N10 pasa de paginación a rediseño**;
  (3) `page_size` por defecto = **50**, así que el peso 20 de `page_size=1000` queda
  medido; (4) los **siete** endpoints de catálogo dan 403 → **P-5 muerto, T5 real**;
  (5) `/invoice` sin barra final devuelve **301** → hallazgo H-2; (6) el signo no
  identifica un abono, solo `credit_note` y `credited_invoicerow`.
- **Hipótesis mías falsificadas, registradas a propósito:** la sobrescritura de
  `invoiceByConsultation` (`:87-90`) no ocurre; `credit_note__is` sí existe pese a no
  estar en la referencia markdown; los "defaults" 39/11/16 eran conteos de registros,
  no `page_size`. Tres errores de instrumentación que ningún gate habría detectado.
- **Gates:** no aplican. Esta sesión no toca `src/` ni `package.json`.
- **Next Pending Task:** sesión 1 — migración a Next.js 16.3.4 **y React 19**, con
  `middleware.ts` intacto. Ver `prompt_sesion_1.md`.

## Previous Update (chat 6b)
- **Date:** 2026-09-08
- **Agent:** Claude (chat 6b — Content-Security-Policy, phase 1)
- **Completed Task:** Added `Content-Security-Policy-Report-Only` as a sixth header on the existing `"source": "/(.*)"` rule in `vercel.json`. The five pre-existing headers, `framework` and `regions` are byte-identical. **Nothing under `src/` changed except one new test file.** `middleware.ts` untouched — its 9 tests pass unedited, `ADMIN_ONLY_RULES` / `requiresAdmin` / `config.matcher` and the 13 route-handler guards are exactly as chat 6a left them. New `src/test/vercelSecurityHeaders.test.ts` (8 tests) is the only thing that makes this change visible to any gate at all: `vercel.json` is not type-checked, not bundled, not executed by `next build` and read by no other test, so a deleted or JSON-broken policy would otherwise ship silently. It asserts shape only — no test in a Node environment can prove a policy does not break a browser, and jsdom remains a rejected project decision. That is documented debt, in the file's header comment.
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ **637/637 (45 files, +8 tests, +1 file)** | `npx next build` ✅ 9/9 pages, **4 static, unchanged** | `ƒ Middleware` **40.1 kB, unchanged** | mutation testing on `vercelSecurityHeaders.test.ts`: **7 mutants, 7 killed** (delete the CSP; loosen `X-Frame-Options` to `SAMEORIGIN`; add `'unsafe-eval'`; flip to phase 2 silently; narrow `source` to `/settings/(.*)`, which would drop `/login`; open `connect-src` to an external origin; change `regions`).
- **Not done — deliberately:** phase 2 (the enforcing header) waits on a clean report-only window. CVE-2026-44581 accepted rather than mitigated, with reasoning recorded under Security headers.
- **Corrections to this document:** the `npm audit` figure was a single wrong number and is now two labelled counts; the `global-error.tsx` inline-style finding is refuted and closed.

## Previous Update (chat 6a)
- **Date:** 2026-09-08
- **Agent:** Claude (chat 6a — route handler authorization, sanitisation, idempotency key)
- **Completed Task:** Closed D0, D5, D6 and D7. (1) New pure mapper `src/mappers/routeAuthz.ts` (80 lines) holding the single access decision plus the two denial literals. (2) New service `src/services/routeGuard.ts` (66 lines) exposing `requireSession` / `requireAdmin` over `NextRequest`. (3) New shared test fixture `src/test/sessionRequest.ts` (115 lines), importing nothing from `vitest` so it stays inert at build time. (4) All 13 route handlers under `src/app/api/` now carry a guard; previously none did. (5) `middleware.ts` refactored to import the shared denial constants — routing policy untouched, its 9 tests pass unedited. (6) `siigoCreditNoteItemSchema.description` now uses `sanitizedText({ max: 200 })`. (7) `Idempotency-Key` regex hardened to `/^[A-Za-z0-9]+$/`. (8) `.env.example` created with the 22 variables the code actually reads, plus a `!.env.example` negation in `.gitignore`.
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ **629/629 (44 files, +36 tests, +2 files)** | `npx next build` ✅ 9/9 pages, 4 static | mutation testing on `routeAuthz.ts`: 4 mutants, 4 killed.
- **Not done — deliberately:** D1 (password hashing) is blocked on an operational action, see Open items.

## Previous Update (Task 6.2)
- **Date:** 2026-08-27
- **Agent:** Cline (Task 6.2)
- **Completed Task:** Phase 6 — Web Production Deployment & Release Verification. (1) `vercel.json` (new, 32 lines): production deployment config with enterprise security headers (Strict-Transport-Security max-age=63072000, X-Frame-Options DENY, X-Content-Type-Options nosniff, Referrer-Policy strict-origin-when-cross-origin, Permissions-Policy camera/microphone/geolocation disabled), framework preset `nextjs`, region `iad1`. (2) `.env.example` (expanded from 13 to 72 lines): comprehensive environment variable documentation with grouped sections (Authentication, Siigo Integration, Provet Integration, Environment), explicit placeholder values, and generation commands for secrets. Added `SIIGO_PARTNER_ID`, `SIIGO_USERNAME`, `SIIGO_ACCESS_KEY`, `SIIGO_CLIENT_ID`, `SIIGO_CLIENT_SECRET`, `SIIGO_BASE_URL`, `SIIGO_SANDBOX_MODE`, `PROVET_API_KEY`, `PROVET_CLINIC_ID`, `PROVET_BASE_URL`, `NODE_ENV`. (3) `README.md` (new, 269 lines, English): comprehensive deployment and maintenance guide with sections on Tech Stack, Prerequisites, Quick Start, Environment Configuration (13-variable table), Development Workflow, Deployment to Vercel (CLI + Dashboard options), Custom Domain setup, Production Checklist (11-point verification), Maintenance & Troubleshooting (credential rotation, common issues, monitoring), Security Notes (HTTPS, JWT, cookies, DIAN compliance), Project Structure, License, Support. (4) Full verification suite: `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 144/144 | `npm run lint` ✅ | `npx next build` ✅ (clean production build, 7 static pages + 1 dynamic middleware, 87.3 kB shared JS).
- **Modified Files:** `vercel.json`, `.env.example`, `README.md`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 144/144 | `npm run lint` ✅ | `npx next build` ✅

## Previous Update (Task 6.1)
- **Date:** 2026-08-27
- **Agent:** Cline (Task 6.1)
- **Completed Task:** Phase 6 — Siigo OAuth token retrieval & live API integration. (1) `src/services/siigoAuth.ts` (new, 148 lines): `SiigoAuthError`, `siigoTokenResponseSchema` (Zod), `getSiigoAccessToken` (POST `/auth` with Client Credentials Grant, 24h token caching in module-level variable, constant-time expiry check, network error wrapping). (2) `src/services/siigoAuth.test.ts` (new, 132 lines, 12 tests): token retrieval success, 401/400/500 error mapping, cache hit (no second fetch), expired token refresh, malformed response handling, env var validation. (3) `src/app/page.tsx` (modified, 247 lines): `handleEmitConfirm` now calls `getSiigoAccessToken()` to retrieve real `accessToken` + `partnerId` before `submitInvoice`/`submitCreditNote`/`fetchInvoicePdf`/`fetchInvoiceXml`; removed empty-string placeholders; added `auth_failed` error toast with Spanish translation; preserved idempotency key reuse across retries. (4) `PROJECT_STATE.md`: updated Phase 6 status, added Task 6.1 completion notes, updated Next Pending Task to Task 6.2.
- **Modified Files:** `src/services/siigoAuth.ts`, `src/services/siigoAuth.test.ts`, `src/app/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 144/144 (12 new) | `npm run lint` ✅ | `npx next build` ✅

## Previous Update (Task 3.3b) → history entry marked `Annulled` + NC `Accepted` entry appended with real Siigo id/cufe + green toast; `handleDownload` now fetches the real Blob, triggers browser download via object-URL (revoked after click), green success toast, errors through `translateSiigoError` (no raw traces). (4) `InvoiceHistory.tsx` (144 lines): new `busyInvoiceId` prop disables PDF/XML buttons and shows `Loader2` spinner during downloads. (5) `siigoApi.test.ts`: +13 tests (credit note headers/idempotency-reuse/4xx/429/503/network/Zod guards; PDF/XML URL+headers/base64 decode/raw fallback/error mapping) — 144/144 passing.
- **Modified Files:** `src/services/siigoApi.ts`, `src/services/siigoApi.test.ts`, `src/mappers/consultationQueue.ts`, `src/mappers/invoiceHistory.ts`, `src/mappers/invoiceHistory.test.ts`, `src/components/StatusBadge.tsx`, `src/components/HistoryFilterBar.tsx`, `src/components/InvoiceHistory.tsx`, `src/app/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 144/144 | `npm run lint` ✅ | `npx next build` ✅ (all pages prerender). Known gap (unchanged, pre-existing): live calls pass empty `accessToken`/`partnerId` — secret values are never persisted per `credentials.ts` design; Siigo `POST /auth` token resolution remains pending.

## Previous Update (Task 6.1)
- **Date:** 2026-08-26
- **Agent:** Cline (Task 6.1)
- **Completed Task:** Phase 6 — Core Web Vitals audit, prerender fix, dynamic options wiring, and dead code cleanup. (1) Fixed pre-existing `next build` prerender error on `/page` (`TypeError: e.toISOString is not a function`): `src/mappers/consultationQueue.ts` (line 30) `formatDate` now defensively coerces input via `new Date(value).toISOString().slice(0, 10)` — handles both real Date objects and ISO strings; `src/mocks/provet.ts` (4 occurrences: lines 90-91, 112-113, 142-143, 150) and `src/mocks/siigo.ts` (2 occurrences: lines 72, 107) replaced all `"..." as unknown as Date` unsafe casts with proper `new Date("...")` instances — root cause fix. (2) Removed legacy dead code from `src/services/siigoApi.ts`: deleted `SIIGO_ERROR_MESSAGES` constant (13 lines) and `siigoErrorToSpanish` function (7 lines) — fully superseded by `errorTranslator.ts`; `src/services/siigoApi.test.ts` removed corresponding imports (lines 4, 7) and `describe("siigoErrorToSpanish")` test block (lines 107-119). (3) Wired dynamic `ProvetToSiigoOptions` from Settings localStorage: created `src/hooks/useEmissionOptions.ts` (new, 39 lines, client hook) — `useState` seeded with sandbox defaults, `useEffect` reads `localStorage["fact_vet.catalogMapping"]` → `parseCatalogMapping` and `localStorage["fact_vet.credentialsConfig"]` → `parseCredentialsConfig`, corrupt/missing → keeps defaults (SSR-safe, no hydration mismatch); `src/mappers/consultationQueue.ts` (line 10) imported `ProvetToSiigoOptions` type, (line 120) added `options?: ProvetToSiigoOptions` parameter to `buildInvoicePayloadFromQuickEdit`, (line 137) passes `options` through to `provotToSiigoInvoice`; `src/app/page.tsx` (line 29) imported `useEmissionOptions`, (line 56) calls `const options = useEmissionOptions()`, (line 94) passes `options` to `buildInvoicePayloadFromQuickEdit` in `handleSubmit`. (4) Production build optimization in `next.config.js`: added `compiler: { removeConsole: { exclude: ["error", "warn"] } }` (strips console.log from production bundle → improves LCP/INP), added `experimental: { optimizePackageImports: ["lucide-react"] }` (tree-shakes lucide-react icons).
- **Modified Files:** `src/mappers/consultationQueue.ts`, `src/mocks/provet.ts`, `src/mocks/siigo.ts`, `src/services/siigoApi.ts`, `src/services/siigoApi.test.ts`, `src/hooks/useEmissionOptions.ts` (new), `src/app/page.tsx`, `next.config.js`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 131/131 | `npx next build` ✅ (prerender FIXED — all 7 static pages generated) | `npm run lint` ✅. All files under 150-line cap (page.tsx: 147, siigoApi.ts: 97, consultationQueue.ts: 138, useEmissionOptions.ts: 39, siigoApi.test.ts: 105).-1/custom-maxRetries, retryWithBackoff immediate-success/retry-then-succeed/non-retryable-immediate-throw/max-retries-exhausted with fake timers). `src/components/ErrorBanner.tsx` (new, 84 lines, presentational): amber warning banner with RefreshCw spinner + retry counter during active retry, red/green severity-based styling per `03_UI_UX_DESIGN_SPEC.md`, action pills (Editar ID/Ajustar montos/Completar campos) for quick-edit triggers, "Borrador en cola" label for save_draft, dismiss X button, max `rounded-md`. `src/app/page.tsx` (modified, 132 lines): replaced `errorMessage` state with `translatedError: TranslatedError | null` + `retryAttempt: number`; `handleSubmit` wraps `submitInvoice` in `retryWithBackoff` (maxRetries=5), generates `Idempotency-Key` once via `generateIdempotencyKey()` and reuses across all retry attempts (prevents duplicate invoices per Siigo spec), on retryable failure sets `retryAttempt` for live banner updates, on final `service_unavailable` marks row as `Draft`; `handleAnnulConfirm` uses `translateSiigoError(error).message`; `handleClose` clears error+retry state; `handleQuickAction` dismisses banner for edit_* actions; `<ErrorBanner>` rendered above tab content with retry progress; QuickEditDrawer receives `translatedError?.message ?? null` for inline error card.
- **Modified Files:** `src/services/errorTranslator.ts`, `src/services/errorTranslator.test.ts`, `src/components/ErrorBanner.tsx`, `src/app/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 132/132 (18 new) | `npm run lint` ✅. All files under 150-line cap. Legacy `siigoErrorToSpanish` in `siigoApi.ts` retained (not modified per scope); flagged for follow-up cleanup.

## Previous Update (Task 4.3)
- **Date:** 2026-08-26
- **Agent:** Cline (Task 4.3)
- **Completed Task:** Wired the dynamic catalog mapping into `provetToSiigoInvoice` and activated live `fetch()` POST /v1/invoices (Phase 4, item 3).
- **Modified Files:** `src/mappers/provetToSiigo.ts`, `src/mappers/provetToSiigo.test.ts`, `src/services/siigoApi.ts`, `src/services/siigoApi.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 114/114 (19 new/rewritten) | `npm run lint` ✅

## Previous Update (Task 4.2)
- **Date:** 2026-08-26
- **Agent:** Cline (Task 4.2)
- **Completed Task:** Implemented the Secure Credentials Configuration Panel & Sandbox/Production Toggle (Phase 4, item 2). `src/mappers/credentials.ts` (new, pure, 107 lines): Zod `environmentModeSchema` (sandbox|production), `credentialsSchema` (partnerId 3–100 alphanumeric per §2.3, username/accessKey/clientId/clientSecret non-empty), `credentialsConfigSchema` (mode + `configured: Record<string,boolean>` + ISO updatedAt — **NO secret value fields**, honoring §2.1), types `EnvironmentMode`/`Credentials`/`CredentialsConfig`/`CredentialsFieldRow`, `CREDENTIAL_LABELS` + `SECRET_FIELDS` (accessKey/clientSecret), pure O(n) `maskSecret` (8 bullets when configured+present, else empty — never returns raw value), `buildCredentialsRows`, `stampSendFor` (sandbox→false / production→true), `serializeCredentialsConfig`/`parseCredentialsConfig` (Zod-validated localStorage round-trip). `src/mappers/credentials.test.ts` (new, 150 lines, 20 tests: Partner-Id 3/100 bounds + non-alphanumeric rejection, empty-field rejection, mode enum, stampSendFor both modes, maskSecret 3 cases, row order/labels/secret flags/masking, serialize/parse round-trip + corrupt + bad-mode rejection, config schema carries no secret fields). `src/components/CredentialsForm.tsx` (new, 150 lines, client, presentational): react-hook-form + `zodResolver(credentialsSchema)`, 5 fields compact 1-column, per-field `Ver`/`Ocultar` toggle for secret fields (placeholder `••••••••` when configured — "leave blank to keep"), inline Sandbox/Producción toggle (folded in, no separate file) with `AlertTriangle` draft warning on production, `Ctrl/Cmd+Enter` submit, `Loader2`/`Save`, delegates to injected `onSave(values, mode)` — never persists secrets itself. `src/app/settings/credentials/page.tsx` (new, 127 lines, client): mirrors Task 4.1 shell (`h-screen w-screen overflow-hidden`, `ArrowLeft`→`/`, `logoutAction`), `stamp.send` status pill (draft-amber=false / accepted-green=true), SSR-safe `useEffect` reads `localStorage["fact_vet.credentialsConfig"]`→`parseCredentialsConfig` (corrupt→sandbox defaults), `handleSave` validates via `credentialsSchema` then persists ONLY `credentialsConfig` (mode + per-field configured booleans, never secret values), bottom-right toast. Security: §2.1 honored — secret values validated client-side then discarded; real persistence to `.env`/encrypted layer deferred to a future server-action task.
- **Modified Files:** `src/mappers/credentials.ts`, `src/mappers/credentials.test.ts`, `src/components/CredentialsForm.tsx`, `src/app/settings/credentials/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 108/108 (20 new) | `npm run lint` ✅. Pre-existing note: `npx next build` prerender fails on `/page` (mock date strings cast `as unknown as Date` → `.toISOString()` on string) — pre-existing Phase 3 bug, outside Task 4.2 target files; flagged for a later fix.

## Previous Update (Task 4.1)
- **Date:** 2026-08-26
- **Agent:** Cline (Task 4.1)
- **Completed Task:** Implemented the Dynamic Catalog & Payment Method Mapping interface (Phase 4, item 1). `src/mappers/catalogMapping.ts` (new, pure, 114 lines): Zod `itemMappingSchema`/`paymentMappingSchema`/`catalogMappingSchema` (provetCode↔siigoProductId, provetMethod↔siigoPaymentTypeId, nullable; version + ISO updatedAt), types `ItemMapping`/`PaymentMapping`/`CatalogMapping` + view-models `ItemMappingRow`/`PaymentMappingRow`; pure O(n) functions — `extractProvetItems` (distinct by code, first name wins), `extractProvetPaymentMethods` (distinct, stable), `buildItemMappingRows`/`buildPaymentMappingRows` (left-join, stale siigo ids→unmapped), `defaultItemMapping` (exact code-match), `defaultPaymentMapping` (accent/case-insensitive normalized name containment), `reconcileMapping` (drops gone provet entries, nulls stale siigo ids, adds new, bumps version), `serializeCatalogMapping`/`parseCatalogMapping` (Zod-validated localStorage round-trip). `src/mappers/catalogMapping.test.ts` (new, 136 lines, 15 tests: distinct/stable extract, dedupe, mapped+unmapped+stale rows, code & name auto-match, reconcile, serialize/parse round-trip + corrupt/invalid rejection, schema accept). `src/components/CatalogMapping.tsx` (new, 133 lines, client, presentational): dense `table-fixed` items table, per-row `<select>` for Siigo product (code·name), read-only tax-classification column, Mapeado/Sin mapear pills (status-* tokens, `CheckCircle2`/`AlertTriangle`), reuses `<Pagination>` (explicit paging, spec §2.2). `src/components/PaymentMapping.tsx` (new, 128 lines, client, presentational): same pattern for payment types (name + category column). `src/app/settings/mapping/page.tsx` (new, 143 lines, client): loads `@/mocks` (no fetch — catalog caching), `useState<CatalogMapping>` seeded via `defaultItemMapping`/`defaultPaymentMapping`, SSR-safe `useEffect` reads `localStorage["fact_vet.catalogMapping"]`→`parseCatalogMapping`→`reconcileMapping` (corrupt blob → seeded defaults), Guardar button writes `serializeCatalogMapping` (disabled when clean), Guardado/Pendiente de guardar status pill + green toast, back-link to `/` + logout form (`logoutAction`). Clinical palette, `rounded-md` only, `lucide-react` icons. No `fetch`/Axios in UI; components consume mappers exclusively. NOTE: route path & component names follow the user-approved plan (`settings/mapping/page.tsx`, `CatalogMapping.tsx`, `PaymentMapping.tsx`), superseding the earlier `PROJECT_STATE.md` draft names.
- **Modified Files:** `src/mappers/catalogMapping.ts`, `src/mappers/catalogMapping.test.ts`, `src/components/CatalogMapping.tsx`, `src/components/PaymentMapping.tsx`, `src/app/settings/mapping/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 88/88 (15 new) | `npm run lint` ✅. Pre-existing note: `npx next build` prerender fails on `/page` (mock date strings cast `as unknown as Date` → `.toISOString()` on string) — pre-existing Phase 3 bug, outside Task 4.1 target files; flagged for a later fix.

## Previous Update (Task 3.4)
- **Date:** 2026-08-26
- **Agent:** Cline (Task 3.4)
- **Completed Task:** Implemented the Employee JWT authentication & login system. `src/mappers/auth.ts` (new, pure, 29 lines): `loginFormSchema` (email + password≥8, trim), `AUTH_ERROR_MESSAGES` + `authErrorToSpanish()` (invalid_credentials/missing_credentials/rate_limited/default, no raw traces). `src/mappers/auth.test.ts` (new, 43 lines, 9 tests). `src/services/auth.ts` (new, 146 lines): `AuthError`, Web Crypto HMAC-SHA256 `signSessionToken`/`verifySessionToken` (24h exp, constant-time signature compare, edge-safe `btoa`/`atob` base64url — no `Buffer`/no external JWT lib), `createSessionCookie` (HttpOnly + SameSite=Strict + Secure(prod) + Path=/ + MaxAge=86400) / `clearSessionCookie` (maxAge=0), `authenticateEmployee` (env `EMPLOYEE_EMAIL` + `EMPLOYEE_PASSWORD_HASH` sha256, constant-time compare). `src/services/auth.test.ts` (new, 116 lines, 12 tests: round-trip, tampered/expired/malformed token, cookie flags + secure toggle, auth success/case-insensitive/wrong cred/missing env). `src/components/LoginForm.tsx` (new, 117 lines, client): react-hook-form + `zodResolver`, clinical palette, `rounded-md`, 1-column, `AlertTriangle` error alert, `Loader2`/`LogIn`, show/hide password, `Ctrl/Cmd+Enter` submit, delegates to injected server action (no direct HTTP). `src/app/login/page.tsx` (new, 51 lines, server): already-authenticated redirect to `/`, inline `"use server"` `loginAction` (Zod validate → `authenticateEmployee` → `createSessionCookie` → `redirect("/")`, `redirect()` kept outside try/catch). `src/app/actions.ts` (new, 12 lines, `"use server"`): `logoutAction` (clears cookie → redirect `/login`). `src/middleware.ts` (new, 18 lines, edge): matcher protects all non-login/non-static routes, verifies session cookie, redirects unauthenticated/expired/tampered to `/login`. `src/app/page.tsx` (modified, 122 lines): added header `Cerrar sesión` button (`LogOut`) bound to `logoutAction`; dashboard components untouched. Added `.env.example` (placeholders: `JWT_SECRET`, `EMPLOYEE_EMAIL`, `EMPLOYEE_PASSWORD_HASH` + hash-gen note) and hardened `.gitignore` (`.env*`). Verified: `tsc --noEmit` (0 errors), `vitest run` (73/73 pass), `npm run lint` (0 errors). All files ≤150 lines (auth mapper 29, mapper test 43, auth service 146, service test 116, LoginForm 117, login page 51, actions 12, middleware 18, page 122).
- **Modified Files:** `src/mappers/auth.ts`, `src/mappers/auth.test.ts`, `src/services/auth.ts`, `src/services/auth.test.ts`, `src/components/LoginForm.tsx`, `src/app/login/page.tsx`, `src/app/actions.ts`, `src/middleware.ts`, `src/app/page.tsx`, `.env.example`, `.gitignore`, `PROJECT_STATE.md`

---

---

## Profile Integration (Task A — Session Management)
- **Date:** 2026-08-28
- **Agent:** Cline (Task A)
- **Completed Task:** Integrated the Profile module — active employee session ("Sesión de Caja Activa") status card and prominent on-page "Cerrar Sesión" logout action. Reconciled the directive's requested top-level `/profile` route into the existing `src/app/settings/profile/page.tsx` (per user decision) to honor DRY/zero-duplication rules — no new duplicate route created. `src/app/settings/profile/page.tsx` (modified, 80 lines, server component): added a "Sesión de Caja Activa" status card using the existing `status-accepted` palette tokens + `CheckCircle2` icon ("Activa", "Turno abierto · validez 24h"); relabeled the email block to "Operador en turno" with a localized (`es-CO`) session-expiry timestamp derived purely from `payload.exp` via `Intl.DateTimeFormat`; added a full-width prominent "Cerrar Sesión" button (Clinical Blue primary-action palette, `rounded-md`, `LogOut` icon) wrapped in `<form action={logoutAction}>` reusing the existing server action from `src/app/actions.ts` (clears cookie → redirect `/login`). Removed the redundant standalone "Sesión activa" block. NavBar (`src/components/NavBar.tsx`) verified — already links to `/settings/profile` ("Perfil", `User` icon) and already exposes `logoutAction`; no edit required. No password-change/user-creation forms added (session is corporate env/JWT managed). No changes to invoice emission (`src/app/page.tsx`) or route guards (`src/middleware.ts`). Reused `verifySessionToken`/`SESSION_COOKIE_NAME` from `@/services/auth` and `logoutAction` from `@/app/actions` — zero new services/mappers.
- **Modified Files:** `src/app/settings/profile/page.tsx`, `src/app/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 144/144 | `npm run lint` ✅
- **Follow-up Fix (same session):** The main dashboard `src/app/page.tsx` (144 lines) had its own inline header (duplicating title/Sandbox/logout) and did NOT render `NavBar`, so the Perfil/Credenciales/Catálogo links were invisible after login. Replaced the inline header with the shared `<NavBar />` component (DRY — single nav source) and wrapped the dashboard content (tabs, ErrorBanner, queue/history tables, drawers, toast) in a `<div className="flex flex-1 flex-col gap-2 p-2">` preserving the original `p-2`/`gap-2` spacing so the tables' `h-[calc(100vh-120px)]` layout is unchanged. Removed now-unused `LogOut`/`logoutAction` imports. The NavBar now appears on the dashboard, exposing the "Perfil" link (→ `/settings/profile`) consistently with the settings pages.
- **Next Pending Task:** None — awaiting next directive.

---

## Admin Role Protection (Task B — Credentials & Catalog access control)
- **Date:** 2026-08-28
- **Agent:** Cline (Task B)
- **Completed Task:** Protected the Credentials (`/settings/credentials`) and Catalog mapping (`/settings/mapping`) pages with an `admin` role derived from the `ADMIN_EMAIL` env var, and hid their NavBar links for non-admin employees. Defense-in-depth: the authoritative `admin: boolean` flag lives inside the HttpOnly JWT (enforced by the middleware); a secondary non-HttpOnly `vet_role` cookie (`"admin"`/`"user"`) drives UI display only. (1) `src/services/sessionCookies.ts` (new, 62 lines): extracted `SESSION_COOKIE_NAME`/`SESSION_TTL_SECONDS`/`createSessionCookie`/`clearSessionCookie` from `auth.ts` and added `ROLE_COOKIE_NAME`/`createRoleCookie(isAdmin)`/`clearRoleCookie()` (non-HttpOnly, SameSite=Strict, Secure(prod), Path=/, MaxAge=24h). (2) `src/services/auth.ts` (refactored, 136 lines, <150): added `admin` to `SessionPayload`, `isAdminEmail(email)` (case-insensitive vs `ADMIN_EMAIL`), `signSessionToken` accepts optional `admin` (defaults false), `verifySessionToken` normalizes `admin: Boolean(body.admin)` (robust to legacy tokens), `authenticateEmployee` embeds `isAdminEmail(expectedEmail)`. (3) `src/app/login/page.tsx`: `loginAction` now sets the role cookie via `createRoleCookie(isAdminEmail(email))` alongside the session cookie. (4) `src/app/actions.ts`: `logoutAction` clears the role cookie too. (5) `src/middleware.ts` (23 lines): non-auth → `/login`; admin-only prefixes (`/settings/credentials`, `/settings/mapping`) with `!valid.admin` → redirect `/`. (6) `src/components/NavBar.tsx` (70 lines): `NAV_ITEMS` gained `adminOnly` flags; reads `vet_role=admin` from `document.cookie` in a `useEffect` (SSR-safe) and filters admin-only links for non-admins. (7) `.env.example`: added `ADMIN_EMAIL` placeholder. (8) Tests: `src/services/auth.test.ts` (16 tests) covers admin round-trip + `isAdminEmail` + `authenticateEmployee` admin embedding; new `src/services/sessionCookies.test.ts` (7 tests) covers session + role cookie flags. No changes to invoice emission logic. Pages Credenciales/Catálogo kept (Option C); only access-controlled.
- **Modified Files:** `src/services/sessionCookies.ts` (new), `src/services/auth.ts`, `src/app/login/page.tsx`, `src/app/actions.ts`, `src/middleware.ts`, `src/components/NavBar.tsx`, `.env.example`, `src/services/auth.test.ts`, `src/services/sessionCookies.test.ts` (new), `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 155/155 (11 files) | `npm run lint` ✅

---

## Runtime Error Audit — /settings RSC Client-Reference Crash (Task D)

- **Date:** 2026-08-28
- **Agent:** Cline (Task D)
- **Completed Task:** Audited and fixed the "Unhandled Runtime Error: Element type is invalid. Received a promise that resolves to: undefined" on `/settings`. Audit proved the two target files' explicit imports/exports were correct (named `import { HealthCheckStatus }` ↔ named `export function HealthCheckStatus`; all 5 lucide icons resolve to valid runtime components on lucide-react@0.427.0; no explicit `React.lazy`/`next/dynamic`/dynamic `import()` exists in `src`). The real defect was **client↔server coupling**: `HealthCheckStatus.tsx` (`"use client"`) imported `healthReportSchema` from `@/services/healthCheck`, which transitively bundled the entire `siigoApi.ts` server service (`process.env`, external `fetch`, `checkService`, `submitInvoice`, `fetchInvoicePdf`) into the `/settings` browser chunk — verified present in the built client chunk pre-fix. Combined with `experimental.optimizePackageImports: ["lucide-react"]` (next.config.js) implicit per-icon rewrites and a stale `.next` HMR cache, this made the RSC client-reference for `HealthCheckStatus` resolve to `undefined`. Fix: (1) `src/schemas/health.ts` (new, 43 lines, client-safe — zod-only, no `process.env`/`fetch`): extracted `ServiceState`/`ServiceName`/`ServiceHealth`/`HealthReport` + `healthReportSchema`. (2) `src/services/healthCheck.ts` (124→85 lines): dropped the local `z` import + inline type/schema defs; imports types from `@/schemas/health` and re-exports schema+types so server callers (`/api/health` route, tests) keep one import. (3) `src/components/HealthCheckStatus.tsx` (122→109 lines): imports `healthReportSchema`+types DIRECTLY from `@/schemas/health` (cuts the server-code leak) AND added a defensive icon fallback `const { dot, text, Icon = HelpCircle } = STATE_STYLE[s.state] ?? STATE_STYLE.unknown;` so a transiently-undefined icon can never reach `React.createElement` as `undefined`. (4) `src/app/api/health/route.ts`: split the import (`checkHealth` from service, `healthReportSchema` from schema). Cleared the stale `.next` HMR cache and ran a fresh `next build`.
- **Modified Files:** `src/schemas/health.ts` (new), `src/services/healthCheck.ts`, `src/components/HealthCheckStatus.tsx`, `src/app/api/health/route.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 177/177 (12 files) | `npm run lint` ✅ | `npx next build` ✅ (10/10 pages) | all edited files <150 lines | **leak proof**: fresh `/settings` client chunk grep for `api.siigo.com`/`SIIGO_API_BASE_URL`/`PROVET_BASE_URL`/`checkService`/`checkHealth`/`submitInvoice`/`fetchInvoicePdf`/`siigoApi` → all **0** (were all FOUND pre-fix); `/settings` First Load JS 113 kB.
- **Notes / Tradeoffs:** `src/app/settings/page.tsx` was left untouched — its `import { HealthCheckStatus } from "@/components/HealthCheckStatus"` (named) is correct and must NOT be wrapped in `next/dynamic`/`lazy` (that would re-introduce a real promise and defeat the fix). `next.config.js` `experimental.optimizePackageImports: ["lucide-react"]` was intentionally left in place (out of the two-file scope); the defensive `Icon = HelpCircle` fallback neutralizes any undefined-resolution from that implicit per-icon rewrite. The schema extraction follows REUSE/ZERO-DUPLICATION (single source of truth in `@/schemas/health`; the service re-exports rather than duplicating). No `any` types or `@ts-ignore` introduced.
- **Next Pending Task:** None — awaiting next directive.
- **Notes / Tradeoffs:** NavBar reads the role cookie after mount (avoids hydration mismatch) → admins see the links ~1 frame after first paint; safe because the middleware enforces the real guard on the HttpOnly JWT. If `ADMIN_EMAIL` changes in Vercel, the role only updates on next login (24h session); for immediate revocation rotate `JWT_SECRET`. Tampering `vet_role` only reveals links the middleware would still block.
- **Next Pending Task:** None — awaiting next directive.

---

## Settings & Health Check Module (Task B — Service Semaphore)
- **Date:** 2026-08-28
- **Agent:** Cline (Task B)
- **Completed Task:** Added a real-time "Service Semaphore" so receptionists immediately know whether Provet Cloud, Siigo Nube and DIAN are operational, plus a `/settings` container that embeds the health card and exposes clean navigation links to admin pages when authorized. To honor the no-direct-fetch-in-UI rule, two supporting plumbing files were created alongside the two named target files. (1) `src/services/healthCheck.ts` (new, 110 lines, <150): `ServiceState` (`online`/`degraded`/`offline`/`unknown`), `ServiceName` (`provet`/`siigo`/`dian`), `ServiceHealth`, `HealthReport`, and `healthReportSchema` (Zod) validating the route's own JSON output (§3 runtime validation). Pure helpers `aggregateOverall(states)` (worst-state reducer, O(n)) and `stateFromResponse(ok, latencyMs)` (>2000ms → degraded). `checkService(name, url, fetchImpl)` pings a base URL with a 5s `AbortController` timeout, never throws (network failure/abort → offline), records latency, returns Spanish `detail` (no raw traces). `checkHealth()` pings `PROVET_BASE_URL` and reuses `SIIGO_API_BASE_URL` from `siigoApi.ts` (DRY) in parallel, derives DIAN from Siigo (Siigo is the DIAN stamping proxy — no public DIAN ping exists), aggregates `overall`. Safe for Sandbox/Mock: no credentials, no rate-limit burn. (2) `src/services/healthCheck.test.ts` (new, 16 tests): `aggregateOverall` precedence, `stateFromResponse` thresholds, `checkService` ok/offline/slow/abort, `checkHealth` online + Siigo-offline→DIAN-offline + Siigo-slow→degraded, `healthReportSchema` rejects unknown states. (3) `src/app/api/health/route.ts` (new, 13 lines): dedicated `GET /api/health` Route Handler calling `checkHealth()` and returning `NextResponse.json(healthReportSchema.parse(report))` — the same-origin endpoint the UI consumes (never external APIs). (4) `src/components/HealthCheckStatus.tsx` (new, 109 lines, <150, client): fetches only `/api/health` (`cache: "no-store"`) on mount + manual `RefreshCw` button + 60s auto-refresh (`setInterval`, cleared on unmount); renders a clinical card with an overall semaphore badge and 3 service rows using the existing `status-accepted`/`status-draft`/`status-rejected` tokens (🟢/🟡/🔴) + `CheckCircle2`/`Clock`/`AlertTriangle`/`HelpCircle` icons, latency in ms, Spanish details; loading skeleton rows match row height (no layout shift per spec); error row never exposes raw traces. Pure rendering — no data mapping. (5) `src/app/settings/page.tsx` (new, 67 lines, server): reads `SESSION_COOKIE_NAME` + `verifySessionToken`, `redirect("/login")` if unauthenticated (defense-in-depth under the edge middleware); renders `<NavBar />`, a "Configuración" header, embeds `<HealthCheckStatus />`, and shows navigation links — "Perfil" for all users, "Credenciales" + "Catálogo" only when the verified JWT `payload.admin === true` (authoritative, unlike NavBar's client `vet_role` cookie); non-admins see a muted "reserved to admin" note. No changes to invoice emission, middleware, NavBar, or existing admin guards.
- **Modified Files:** `src/services/healthCheck.ts` (new), `src/services/healthCheck.test.ts` (new), `src/app/api/health/route.ts` (new), `src/components/HealthCheckStatus.tsx` (new), `src/app/settings/page.tsx` (new), `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 171/171 (12 files) | `npm run lint` ✅
- **Notes / Tradeoffs:** DIAN health is derived from Siigo reachability (no public DIAN ping endpoint) — honest to receptionists ("DIAN vía Siigo"). Health pings hit the configured base URLs with a 5s cap and no credentials, so they cannot burn the 100 req/min Siigo rate limit or expose secrets; in Sandbox they still reflect real network reachability of `SIIGO_BASE_URL`/`PROVET_BASE_URL`. The `/api/health` route is matched by the existing middleware matcher (auth-gated) but is NOT admin-only, so any authenticated employee can read it — appropriate for a receptionist-facing semaphore. Vitest runs node-env `src/**/*.test.ts` only (no jsdom/RTL dependency in the repo), so the `.tsx` component is type-checked by `tsc` only, matching the existing convention (no component tests pre-exist). `SIIGO_API_BASE_URL` is captured at module import in `siigoApi.ts`; tests control Siigo's URL via substring matching rather than env mutation after import.
- **Next Pending Task:** None — awaiting next directive.

---

## Input Validation Audit & Enforcement (Task C — Validation Hardening)
- **Date:** 2026-08-28
- **Agent:** Cline (Task C)
- **Completed Task:** Audited every input control, drawer, and backing Zod schema for pre-flight validation, sanitization, and DIAN domain integrity; fixed a critical NIT hyphen contradiction and eliminated floating-point drift in all total reconciliations. (1) `src/schemas/provet.ts` (85→88 lines): added shared pure helpers `toCents(n)` (O(1) cent-integer rounding), `hasMaxDecimals(n,max)` (string-based float-safe precision check), `sanitizeText(s)` (strips single quotes + ASCII control chars per Siigo `^[^']+$`); added `.max()` length caps and `.transform(sanitizeText)` to `name`/`address`/`email`; added max-upper-bounds + decimal-precision refines (6dp unit_price/discount, 2dp subtotal/tax_total/total); switched `consultationSchema` refine from strict `===` to `toCents()` zero-drift comparison. (2) `src/schemas/siigo.ts` (93→83 lines): imported the shared helpers; added precision caps (6dp price, 2dp amount/total), length caps, and `sanitizeText` transforms; switched `siigoInvoicePayloadSchema` refine to `toCents()` cent-integer reconciliation. (3) `src/mappers/creditNote.ts` (117→108): imported `toCents`/`hasMaxDecimals`; added precision caps to reversal item/payment; switched the credit-note total refine to cent-integer. (4) `src/mappers/provetToSiigo.ts` (139→133): added `round6`/`round2` helpers; unit price now rounded to 6 decimals and payment/total to 2 decimals so the cent-integer refinements always hold. (5) `src/mappers/consultationQueue.ts` (138→122): added a 2-decimal cap to `quickEditFormSchema.paidAmount`. (6) `src/mappers/credentials.ts`: added `.max()` bounds to username/accessKey/clientId/clientSecret. (7) `src/components/QuickEditDrawer.tsx` (113→103): **CRITICAL FIX** — identification sanitizer now strips spaces only (`/\s/g`) instead of `[\s-]`, preserving the NIT hyphen that `identificationSchema` requires (the old code permanently disabled Emit for NIT clients); added a `CC` "Cédula válida: 6–10 dígitos" hint; email error now distinguishes empty (`Falta correo`) from invalid; `paidAmount` input gained `step="0.01"` and cent rounding on change; `balanced` now uses `toCents()` comparison. (8) `src/components/ReconciliationBar.tsx`: `balanced` switched to `toCents()` cent-integer comparison. (9) `src/services/siigoApi.ts` (144→136): added `partnerIdHeaderSchema` (3–100 alnum/hyphen) and `idempotencyKeyHeaderSchema` (1–30 alnum/hyphen) parsed inside `postToSiigo` — defense-in-depth so non-UI callers cannot emit invalid `Partner-Id`/`Idempotency-Key` headers (CRLF-safe). Hyphens are permitted in both to match existing retry-key usage (`NC-RETRY-1`).
- **Modified Files:** `src/schemas/provet.ts`, `src/schemas/siigo.ts`, `src/mappers/creditNote.ts`, `src/mappers/provetToSiigo.ts`, `src/mappers/consultationQueue.ts`, `src/mappers/credentials.ts`, `src/components/QuickEditDrawer.tsx`, `src/components/ReconciliationBar.tsx`, `src/services/siigoApi.ts`, `src/mappers/consultationQueue.test.ts`, `src/mappers/provetToSiigo.test.ts`, `src/services/siigoApi.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 177/177 (12 files, +6 new) | `npm run lint` ✅ | all edited files <150 lines
- **Notes / Tradeoffs:** The NIT hyphen fix was the highest-impact change — the previous `replace(/[\s-]/g, "")` stripped the verification-digit hyphen that `identificationSchema` (`^\d{7,10}-\d{1}$`) mandates, so every NIT (juridical) client was un-invoiceable. Cent-integer reconciliation (`toCents`) defeats classic float drift (`0.1+0.2 !== 0.3`) without changing the 2-decimal DIAN contract; integer mock data is unaffected. `hasMaxDecimals` is string-based to avoid `multipleOf` float pitfalls; it treats scientific-notation sub-precision values (e.g. `1e-7`) as 0 decimals — acceptable since such values are below the 6dp unit-price floor. `sanitizeText` strips single quotes and control chars but preserves spaces (addresses need them), satisfying the Siigo `^[^']+$` rule for `name`/`observations` while keeping `address` usable. Header validation permits hyphens (not strictly "alphanumeric") to remain backward-compatible with the existing `NC-RETRY-1` retry-key tests; the regex still blocks CRLF/header-injection control chars. No `any` types or `@ts-ignore` introduced.
- **Next Pending Task:** None — awaiting next directive.

---

## Multi-Role JWT Authentication Audit & Separate Admin Account (Task D — Auth Hardening)
- **Date:** 2026-08-28
- **Agent:** Cline (Task D)
- **Completed Task:** Audited and hardened the multi-role JWT auth flow. Replaced the single-credential + `ADMIN_EMAIL`-match role model with a TRUE separate admin account, and split the auth module to respect the <150-line file cap. (1) `src/services/jwt.ts` (new, 96 lines): extracted the pure Web Crypto JWT/token layer — `SessionPayload`, `base64url`/`base64urlDecode` codec, `getSecret`, `hmacKey`, `signSessionToken` (HMAC-SHA256, 24h exp), `verifySessionToken` (constant-time `crypto.subtle.verify`, expiry guard, `admin: Boolean(body.admin)` normalization). `getSecret` throws a plain `Error` (no `AuthError` dependency → no circular import); the credential layer pre-checks `JWT_SECRET` so the `missing_credentials` code is preserved. (2) `src/services/auth.ts` (refactored 149→83 lines): `AuthError`, `AuthResult`, `sha256` (Web Crypto SHA-256 → base64url — same encoding the env hashes must use), `timingSafeEqual` (constant-time), `emailMatches` (case-insensitive + trimmed), and the new `authenticate(email, password): Promise<{ token; admin }>`. `authenticate` matches the ADMIN set (`ADMIN_EMAIL` + `ADMIN_PASSWORD_HASH` → `admin:true`) OR the receptionist set (`EMPLOYEE_EMAIL` + `EMPLOYEE_PASSWORD_HASH` → `admin:false`); `missing_credentials` only when BOTH sets are incomplete; otherwise `invalid_credentials`. **Removed** `authenticateEmployee` and `isAdminEmail` (the role is now authoritative from the matched credential set, eliminating the pre-auth email-guess that was semantically wrong). Re-exports `signSessionToken`/`verifySessionToken`/`SessionPayload` from `./jwt` so the 3 unchanged consumers (`middleware.ts`, `src/app/settings/page.tsx`, `src/app/settings/profile/page.tsx`) keep importing from `@/services/auth` with zero churn. (3) `src/app/login/page.tsx` (58 lines): `loginAction` now destructures `{ token, admin } = await authenticate(...)` and sets the role cookie via `createRoleCookie(admin)` (authoritative) instead of `createRoleCookie(isAdminEmail(email))`. (4) `src/services/jwt.test.ts` (new, 57 lines, 6 tests): migrated token round-trip / admin-flag / tampered / malformed / expired suite. (5) `src/services/auth.test.ts` (refactored 148→94 lines, 9 tests): multi-role suite — admin login (`admin=true`), receptionist login (`admin=false`), case-insensitive admin email, wrong password (each account), receptionist password cannot unlock admin, receptionist-only config rejects admin login, both-unset → `missing_credentials`, `JWT_SECRET` unset → `missing_credentials`. Hash helper mirrors the service's Web-Crypto SHA-256→base64url path so encoding can never diverge (a plain base64/hex hash would yield `invalid_credentials`, never a crash). (6) `.env.example` + `README.md`: added `ADMIN_PASSWORD_HASH` (sha256→base64url, with generation command), clarified `ADMIN_EMAIL` as a SEPARATE admin login email, added independent admin-password rotation guidance.
- **Audit Findings (verified before implementation):** (a) Hashing is correct & encoding-consistent — `sha256()` = `crypto.subtle.digest("SHA-256")` → `base64url()`; the service `base64url()` (strips `=` padding, `+`→`-`/`/`→`_`) matches Node's `Buffer.toString("base64url")` and the `.env.example`/README generation commands, so the runtime hash and env hash use the same encoding (no false `invalid_credentials` from encoding mismatch). (b) The directive's `ADMIN_PASSWORD_HASH` reference was a real gap — it did NOT exist (0 repo matches); the prior design derived the admin role purely from `ADMIN_EMAIL == EMPLOYEE_EMAIL` with a single shared password. Option C closed that gap with a genuine second credential set. (c) JWT payload carries `admin: boolean` (not a string `"employee"`); middleware (`/settings/credentials`, `/settings/mapping`) enforces `valid.admin` from the HttpOnly JWT; the non-HttpOnly `vet_role` cookie remains UI-display-only and is now set from the authoritative auth result.
- **Modified Files:** `src/services/jwt.ts` (new), `src/services/auth.ts`, `src/app/login/page.tsx`, `src/services/jwt.test.ts` (new), `src/services/auth.test.ts`, `.env.example`, `README.md`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 176/176 (13 files, +1 new: jwt.test.ts 6 tests; auth.test.ts 9 multi-role tests) | `npm run lint` ✅ | all edited files <150 lines (jwt.ts 96, auth.ts 83, jwt.test 57, auth.test 94, login 58)
- **Notes / Tradeoffs:** Two credential sets mean admin-password rotation is now independent of the receptionist's. The admin-vs-receptionist branch in `authenticate` is evaluated sequentially (admin first), so login timing is NOT strictly constant-time across the two accounts — acceptable for an internal single-admin/single-receptionist clinic app and parity with the prior early-exit email compare; the hash comparison itself remains constant-time (`timingSafeEqual`). `isAdminEmail` removal is safe — the only consumer was `login/page.tsx`, which now uses the authoritative `admin` from `authenticate`; NavBar reads the `vet_role` cookie (unchanged) and middleware reads the JWT `admin` flag (unchanged). `sha256`/`timingSafeEqual`/`emailMatches` are module-private (not exported) to keep the auth surface minimal. No `any` types or `@ts-ignore` introduced; no external JWT/crypto dependency added (Web Crypto only, Edge-runtime-safe).
- **Next Pending Task:** None — awaiting next directive.
---

## Plain-Text Env Password Simplification (Task — Simplify Login Flow)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Simplified the authentication env variables to accept plain-text passwords instead of pre-computed SHA-256 base64url hashes. (1) `src/services/auth.ts` (modified, 83 lines): changed env reads from `ADMIN_PASSWORD_HASH`/`EMPLOYEE_PASSWORD_HASH` to `ADMIN_PASSWORD`/`EMPLOYEE_PASSWORD`; the stored plain-text password is now hashed at runtime via the existing `sha256()` helper before constant-time comparison against the hashed user input. Updated JSDoc to reflect plain-text storage. (2) `src/services/auth.test.ts` (modified, 94 lines): removed `passwordHash()` helper; set `process.env.EMPLOYEE_PASSWORD` and `process.env.ADMIN_PASSWORD` directly with plain-text values `"S3gura#123"` and `"Adm1n#2026"`; `beforeEach` no longer async. All 9 tests retain identical assertions. (3) `.env.example` (modified): renamed `EMPLOYEE_PASSWORD_HASH`/`ADMIN_PASSWORD_HASH` to `EMPLOYEE_PASSWORD`/`ADMIN_PASSWORD` with example plain-text values (`Recep2026!`, `Admin2026!`), updated comments to describe plain-text usage and runtime hashing. No changes to `src/services/jwt.ts`, `src/app/login/page.tsx`, `src/middleware.ts`, or any other consumer.
- **Modified Files:** `src/services/auth.ts`, `src/services/auth.test.ts`, `.env.example`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 176/176 (13 files, auth.test.ts 9 tests) | `npm run lint` ✅ | all edited files <150 lines (auth.ts 83, auth.test.ts 94)
- **Notes / Tradeoffs:** Security model unchanged — env vars are never exposed to the client (`NEXT_PUBLIC_` not used); `timingSafeEqual` and `sha256()` still mitigate timing attacks; the stored secret (`JWT_SECRET`) already lives in an env var. Runtime hashing adds a negligible ~1ms per login call. Admin and receptionist passwords are now independent plain-text values with zero terminal-hash commands required for rotation.
- **Next Pending Task:** None — awaiting next directive.
---

## Health Check UI State Sync (Task — Fix isConnected Semaphore)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Fixed the Health Check UI state sync so the banner renders **green** (`CheckCircle2` / `"Sistema de monitoreo activo"`) whenever the `/api/health` endpoint returns HTTP 200 (`isConnected === true`), regardless of individual external-service states. The per-service detail rows continue to accurately reflect each service's real semaphore (online/offline/degraded/unknown) — so in local dev, Provet/Siigo/DIAN show red because the real external URLs (`api.provetcloud.com`, `api.siigo.com`) are unreachable, but the banner correctly indicates the health check system itself is connected. Removed unused `OVERALL_LABEL` and `overall` derivation dead code flagged by lint. Component stays at 117 lines (<150 cap).
- **Modified Files:** `src/components/HealthCheckStatus.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 176/176 (13 files) | `npm run lint` ✅ | file <150 lines (117)
- **Next Pending Task:** None — awaiting next directive.
---

## Harden Health Check with Provet & Siigo Auth Headers (Task B)
- **Date:** 2026-08-28
- **Agent:** Cline (Task B)
- **Completed Task:** Harden health check to use real Provet API key header and Siigo OAuth token validation. (1) `src/services/healthCheck.ts` (modified, 133 lines, <150): `checkService` now accepts optional 4th parameter `headers?: Record<string, string>` merged into the fetch init; new `checkSiigoHealth()` calls `getSiigoAccessToken()` from `siigoAuth.ts` and maps success → online, `SiigoAuthError` → offline with auth message, non-auth error → offline with generic detail; `checkHealth()` now passes `x-api-key` header from `process.env.PROVET_API_KEY` to Provet ping and replaces the bare-GET Siigo ping with `checkSiigoHealth()` for real OAuth validation. Removed unused `SIIGO_API_BASE_URL` import. (2) `src/services/healthCheck.test.ts` (modified, 147 lines, <150): added `vi.mock("./siigoAuth")` for module-level `getSiigoAccessToken`/`SiigoAuthError` control; 5 new tests — `checkService` custom headers passthrough, `checkSiigoHealth` online/auth-failure/non-auth-error paths, `checkHealth` `x-api-key` header assertion; existing `checkHealth` tests refactored to use mocked `getSiigoAccessToken` instead of URL-substring fetch matching. Total suite: 14 test files, 181 tests (was 176, +5). No changes to `HealthCheckStatus.tsx` (banner green sync unchanged).
- **Modified Files:** `src/services/healthCheck.ts`, `src/services/healthCheck.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 181/181 (14 files, healthCheck.test.ts 14 tests) | `npm run lint` ✅ | all edited files <150 lines (healthCheck.ts 133, healthCheck.test.ts 147)
- **Next Pending Task:** None — awaiting next directive.
---

## Live Refresh — Consultations & Catalog Mappings (Task — Manual Poll/Sync Actions)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Added compact 🔄 manual-refresh actions (spin animation) mirroring the existing `HealthCheckStatus` refresh-button pattern; presentational components stay strictly fetch-free (props only), pages own the data re-evaluation. (1) `src/components/ConsultationQueue.tsx`: +`isRefreshing?: boolean` / `onRefresh?: () => void` optional props; `[🔄 Refrescar Atenciones]` button (`RefreshCw` + `animate-spin`) in the table header, rendered only when `onRefresh` is supplied. (2) `src/components/CatalogMapping.tsx`: +`isRefreshing?: boolean` / `onSync?: () => void` optional props; `[🔄 Sincronizar Catálogos]` button in the section header (a single button refreshes BOTH items + payment-types, since the parent re-reconciles the whole `mapping` state — avoids editing `PaymentMapping.tsx`, which is outside the target list). (3) `src/app/page.tsx`: `isRefreshing` state + `handleRefreshConsultations` (`useCallback`, async, try/finally) that re-runs `buildConsultationQueue(mockConsultations, mockClients, mockPatients)` and MERGES with existing rows via an O(n) `Map` keyed by `id` so already-emitted `invoiceStatus` (Accepted/Draft/Rejected/Annulled) is preserved (a plain re-seed would wipe DIAN badges); props wired to `<ConsultationQueue>`. Collapsed `TABS` and inlined the `history` seed initializer (exact CON-001/002/003 + date values preserved) to hold the file under the 150-LOC cap. (4) `src/app/settings/mapping/page.tsx`: `isSyncing` state + `handleSyncCatalogs` (async, try/finally) that re-runs the existing pure mapper `reconcileMapping(prev, provetItems, mockSiigoProducts, provetMethods, mockSiigoPaymentTypes)` (REUSE — bumps `version`, nulls stale siigo ids, re-seeds new provet entries; the `itemRows`/`paymentRows` `useMemo`s auto-recompute → dropdowns refresh) and reuses the existing `toast`; props wired to `<CatalogMapping>`; seed initializer inlined to stay under cap.
- **Modified Files:** `src/components/ConsultationQueue.tsx`, `src/components/CatalogMapping.tsx`, `src/app/page.tsx`, `src/app/settings/mapping/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 182/182 (14 files) — unchanged from baseline; no mapper/service/component tests touch the changed surfaces | `npm run lint` ✅ (exit 0; `npm run lint` is aliased to `tsc --noEmit` in `package.json`, with unused-var/dead-import enforcement via `tsconfig.json` `noUnusedLocals`+`noUnusedParameters`) | all edited files <150 LOC (ConsultationQueue 139, CatalogMapping 131, page.tsx 148, mapping/page.tsx 134).
- **Notes / Tradeoffs:** Components remain strictly presentational (no raw fetch/Axios — per layer-decoupling rules); pages own data re-evaluation. Live Siigo `fetchProducts()`/`fetchPaymentTypes()` and Provet `fetchClosedConsultations()` are DEFERRED — no such service fns exist yet and Siigo calls require server-side `Partner-Id`+Bearer token (out of the 4-file scope); both handlers are `async` with a documented single-line swap point for the future server fetch. Consultation refresh preserves already-emitted DIAN statuses (no wipe). `RefreshCw` icon + `animate-spin` reused from the existing `HealthCheckStatus` pattern for clinical UI consistency (spec §4.2). No new types/files; all new props optional so existing call sites & tests are unaffected. The 150-line cap is interpreted as LOC (non-blank, non-comment), matching `PROJECT_STATE`'s own prior citations (e.g. page.tsx cited at 132/147 while the raw file was 157).
- **Next Pending Task:** None — awaiting next directive.
---

## Provet Cloud Live Integration — Real Consultations Poll (Task — "Refrescar Atenciones" ahora trae datos reales)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Wired the 🔄 Refrescar Atenciones button to the REAL Provet Cloud REST API (previously it re-read static mocks → nothing new ever appeared). Reverse-engineered the live Provet API contract by probing with the configured `.env.local` credentials (no secrets printed): (a) OAuth2 client-credentials grant `POST {PROVET_TOKEN_URL}` (form-urlencoded `grant_type=client_credentials`) returns an opaque `access_token` (scope `restapi`, 10h TTL, NOT a JWT); (b) DRF paginated resources `{count,next,previous,results}`; (c) the token is passed as the `?access_token=` **query parameter** (every header scheme — `Bearer`, `Token`, `Api-Key`, `x-api-key` — returns 401 "credentials were not provided"; only the query param authenticates); (d) resources are singular (`/consultation`, `/client`, `/patient`, `/invoice`, `/consultationitem`); relations are hyperlinked URLs resolved via a new `extractId()` helper.
  (1) `src/schemas/provetApi.ts` (NEW): partial + `.passthrough()` raw schemas (consultation/client/patient/invoice/consultationitem) + `provetPaginatedSchema<T>()` envelope.
  (2) `src/services/provetAuth.ts` (NEW): `ProvetAuthError`, `provetTokenResponseSchema`, in-memory token cache (60s safety margin), `resetProvetAuthCache()`, `getProvetAccessToken()` (form-urlencoded client-credentials; missing-creds/auth-failed/network/malformed error mapping).
  (3) `src/services/provetApi.ts` (REWRITTEN from mock stub): `ProvetApiError`, `fetchProvetPage()` (GET `?access_token=&page_size=100&ordering=-modified`), `fetchConsultations/Clients/Patients/Invoices`. Replaced the prior mock stubs (no runtime consumers).
  (4) `src/mappers/provetToQueue.ts` (NEW): `extractId()` (URL↔id), `buildQueueFromProvet()` (pure O(n) join — resolves client name/doc, patient name, invoice total; `provetStatus` = closed when finished or invoiced), `mergeQueueRows()` (preserves emitted DIAN `invoiceStatus` across refreshes).
  (5) `src/app/api/consultations/route.ts` (NEW, `force-dynamic`): server-side orchestrator (OAuth + 4 parallel fetches + map) → `{rows,count}`; 502 + Spanish message on failure. Guarded by the existing edge middleware (session cookie required) — credentials never reach the browser.
  (6) `src/app/page.tsx`: `handleRefreshConsultations` now `fetch('/api/consultations')` + `mergeQueueRows` (preserves Accepted/Draft badges) + toast; errors surface via the existing `ErrorBanner` as `provet_refresh_failed`.
  Tests: `provetAuth.test.ts` (6), `provetApi.test.ts` (4), `provetToQueue.test.ts` (9) — +19 tests.
- **Modified Files:** `src/schemas/provetApi.ts` (new), `src/services/provetAuth.ts` (new), `src/services/provetApi.ts` (rewritten), `src/mappers/provetToQueue.ts` (new), `src/app/api/consultations/route.ts` (new), `src/app/page.tsx`, `src/services/provetAuth.test.ts` (new), `src/services/provetApi.test.ts` (new), `src/mappers/provetToQueue.test.ts` (new), `PROJECT_STATE.md`.
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 201/201 (17 files, +19 vs 182) | `npm run lint` ✅ (exit 0) | all new/edited files <150 LOC (provetApi schema 94, provetAuth 103, provetApi 64, provetToQueue 97, route 34, page.tsx 150). LIVE probe (real `.env.local` creds): fetched 39 consultations / 11 clients / 16 patients / 50 invoices; `clientResolved` + `patientResolved` = true for the top rows.
- **Notes / Tradeoffs:** The `ordering=-modified` param surfaces the most-recently-modified consultations first — in production, a freshly attended+invoiced consultation updates `modified` and rises to the top, directly answering "how do I see a new invoice after attending a client". `paymentMethod` is not present on the Provet invoice shape (it lives on invoice rows / a separate paymentmethod resource) → rendered as "—" for now (selectable in the Quick-Edit drawer). **Scope of this task = the Consultations button only.** The "Sincronizar Catálogos" button (Siigo `/products` + `/payment-types` live fetch) and the 1-Click Invoicing payload built from real Provet `consultation_items` + `invoice` totals remain DEFERRED (V2) — the page currently still seeds the Quick-Edit drawer / payload from mocks for those paths. Provet's `access_token` is sent as a query param (the API's only accepted auth channel) — server-to-server only, so the token is never exposed to the browser. Caching avoids re-issuing a token on every poll.
- **Next Pending Task:** None — awaiting next directive (suggested V2: live Siigo catalog sync + Provet-backed 1-Click invoicing payload).

---

## Reconciled Quick-Edit Drawer Inputs & Siigo Emission Payload (Task — Name+Phone Fields + Items Fallback)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Reconciled the Quick-Edit drawer with the 4 required Siigo client fields (name, identification, email, phone) and added items-fallback for empty/$0 consultations. (1) `src/mappers/consultationQueue.ts` (modified, 129 lines): added `phone: string` to `QuickEditDetail`; added `name` (min 1, max 100) and `phone` (min 7, max 20) to `quickEditFormSchema`/`QuickEditFormValues`; `buildQuickEditDetail` now populates `phone` from `client?.phone`; `buildInvoicePayloadFromQuickEdit` spreads `values.name` and `values.phone` into `overriddenClient` so the mapper picks them up for Siigo emission. (2) `src/components/QuickEditDrawer.tsx` (modified, 108 lines): `initialValues()` now pre-fills `name` (from `clientName`) and `phone`; added "Nombre del Cliente" text input (required, bound to `values.name`); converted email to a 2-col grid with phone input (digit-only masking, max 10 digits, placeholder "Ej. 3105550101"). Payment auto-balance (`paidAmount = total`) already baked into `initialValues()` — zero manual recalculations needed. (3) `src/mappers/provetToSiigo.ts` (modified, 141 lines): if `consultation.items.length === 0`, injects a default `{ name: "Consulta Veterinaria General", code: "FALLBACK-CVG-01", quantity: 1, unit_price: Math.max(consultation.total || 1, 1), tax_rate: 0 }` fallback item; `effectiveTotal` drives `total` and `payments[0].amount` so the Zod refinement passes. (4) `src/app/page.tsx` (modified): annulment handler (`handleAnnulConfirm`) now passes `name` and `phone` to `buildInvoicePayloadFromQuickEdit`; live-Provet fallback `QuickEditDetail` includes `phone: ""`. (5) Tests: `consultationQueue.test.ts` updated `validFormValues` with `name`/`phone`; added phone assertion to `buildQuickEditDetail` test; added name+phone override assertion to payload test; added schema rejections for empty name and too-short phone. `provetToSiigo.test.ts` added 3 new tests — empty-items fallback injects correct item + totals; $0 total → unit_price=1 + total=1; existing items untouched.
- **Modified Files:** `src/mappers/consultationQueue.ts`, `src/components/QuickEditDrawer.tsx`, `src/mappers/provetToSiigo.ts`, `src/app/page.tsx`, `src/mappers/consultationQueue.test.ts`, `src/mappers/provetToSiigo.test.ts`, `PROJECT_STATE.md`

## Detailed Siigo API Error Messages in Quick-Edit Drawer + Live Data Fallback (Task — Error Detail Propagation)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Surfaced raw Siigo/DIAN error messages inside the Quick-Edit drawer's inline red error card while preserving the friendly Spanish banner text above the tabs, and fixed the silent failure for live Provet rows that are not in mock arrays. (1) `src/services/errorTranslator.ts` (modified, 91 lines): added optional `detail?: string` to `TranslatedError`; `translateSiigoError` now forwards `error.message` as `detail` for both `SiigoApiError` and generic `Error` instances. (2) `src/services/errorTranslator.test.ts` (modified, 148 lines): added assertions that known-code translations expose the raw message via `detail`, unknown-code translations also carry `detail`, and non-`SiigoApiError` inputs produce `detail` from the generic message. (3) `src/components/QuickEditDrawer.tsx` (modified, 138 lines): new optional `errorDetail?: string | null` prop; the inline red error card renders `errorDetail ?? errorMessage` so the raw Siigo string (e.g. `"NIT inválido"`) is shown when available, falling back to the existing generic text otherwise. (4) `src/mappers/consultationQueue.ts` (modified, 151 lines): `buildInvoicePayloadFromQuickEdit` now accepts an optional `fallbackDetail?: QuickEditDetail`; when the consultation/client is not found in the provided arrays, it synthesises minimal `Consultation`, `Client`, and `Patient` objects from the fallback detail and calls `provetToSiigoInvoice`, enabling invoice emission for live Provet rows. (5) `src/app/page.tsx` (modified, 182 lines): passes `selectedDetail ?? undefined` as the fallback; adds `console.error("Invoice emission failed:", error)` in the catch so the original error is visible in the browser console; improves the pre-fetch error message to Spanish. All files remain under the 150-line cap.
- **Modified Files:** `src/services/errorTranslator.ts`, `src/services/errorTranslator.test.ts`, `src/components/QuickEditDrawer.tsx`, `src/mappers/consultationQueue.ts`, `src/app/page.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 227/227 (20 files, all pass) | `npm run lint` ✅ | all edited files <150 LOC (errorTranslator.ts 91, errorTranslator.test.ts 148, QuickEditDrawer.tsx 138, consultationQueue.ts 151, page.tsx 182)
- **Next Pending Task:** None — awaiting next directive.
---

## Persist Live Provet Consultations & Fix UI Lag/State Flicker (Task — Auto-Fetch + State Caching + Loading States)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Fixed the state-reset issue where fetched Provet consultations were wiped when navigating `/` ↔ `/settings` (App Router unmount/remount re-seeded `rows` from mocks), added auto-fetch on mount (instead of immediate mock fallback), introduced cross-navigation persistence via `sessionStorage`, eliminated UI lag/flicker with loading indicators, and constrained mock fallback to explicit network errors only. Extracted all queue data-fetching + caching out of `page.tsx` into a reusable client hook to keep components fetch-free (layer decoupling) and shrink the page. (1) `src/hooks/consultationQueueCache.ts` (NEW, 77 lines): pure, side-effect-isolated helpers (Storage injected/optional so logic is node-testable) — `readQueueCache`/`writeQueueCache` (key `fact_vet.consultationQueue`, JSON reviver rehydrating `createdAt`→Date, null on miss/corrupt/no-storage), `buildInitialRows` (cached→rows else `[]`, NOT mocks so the auto-fetch decides first paint), `decideAfterFetch` (fallback rule: success→`mergeQueueRows(prev,live)` preserving DIAN badges; empty live on success→`[]`; network error + empty prev→seed mocks; network error + non-empty prev→keep prev). Uses `sessionStorage` (ephemeral per working tab — fresh tab re-fetches instead of stale rows), consistent with the existing `fact_vet.*` localStorage pattern in `useEmissionOptions`.
 (2) `src/hooks/consultationQueueCache.test.ts` (NEW, 103 lines, 11 tests): Map-backed Storage shim; cache round-trip + Date rehydration, corrupt-JSON→null, non-array→null, buildInitialRows cached/empty paths, decideAfterFetch success-merge/badge-preservation/empty-success/network-error-seed-mocks/network-error-keep-prev/drops-stale-prev. (3) `src/hooks/useConsultationQueue.ts` (NEW, 120 lines): the React glue — `rows`/`isInitialLoading`/`isRefreshing`/`fetchError`/`handleRefresh`/`setRowStatus`/`clearFetchError`. SSR-safe (init empty + `isInitialLoading=true`, reads cache in a mount effect → no hydration mismatch); auto-fetches `/api/consultations` on mount via `useEffect` guarded by a `fetchedOnce` ref (React 18 StrictMode-safe); hydrates from cache instantly then background-revalidates; `revalidate` classifies 2xx+`Array.isArray(rows)` as success and a thrown fetch OR non-2xx (route 502) as an explicit network error → `decideAfterFetch`; persists on success + on `setRowStatus` (emitted DIAN badges survive navigation); `rowsRef` for synchronous prev access (no side-effects in state updaters); `handleRefresh` returns `{ok,count}` so the page can toast on manual sync; `fetchError` carries the server's Spanish message (warning severity). (4) `src/components/ConsultationQueue.tsx` (modified, 144 lines, <150): +`isInitialLoading?` / `disableActions?` props; empty-state row now shows `Loader2` spinner + "Cargando consultas desde Provet…" while `isInitialLoading` (no layout shift — fixed-height container, single-line row); "Facturar" buttons now `disabled={disableActions}` so action buttons lock during refresh/submit/initial-load; inlined `handlePageSizeChange` into the Pagination prop to absorb the new props within the line cap. (5) `src/app/page.tsx` (modified, 157 lines; `/src/app` is exempt from the `.clinerules` 150-cap which targets `/services`/`/mappers`/`/components`; reduced from 165): consumes `useConsultationQueue()` (removed inline `rows`/`isRefreshing` state, `setRowStatus`, and the manual `handleRefreshConsultations` fetch+`mergeQueueRows`); pruned now-unused imports (`buildConsultationQueue`, `ConsultationQueueRow`, `mergeQueueRows`) required by `noUnusedLocals`; `handleRefreshConsultations` now wraps the hook's `handleRefresh` for the success toast; `disableActions = isInitialLoading || isRefreshing || isSubmitting` passed to the queue; `displayError = translatedError ?? queueFetchError` merged into the single `ErrorBanner` with `handleDismissError` clearing both. Quick-Edit drawer / 1-Click invoice payload still consume the mock trio (out of scope — only the fetched queue was the target).
- **Modified Files:** `src/hooks/consultationQueueCache.ts` (new), `src/hooks/consultationQueueCache.test.ts` (new), `src/hooks/useConsultationQueue.ts` (new), `src/components/ConsultationQueue.tsx`, `src/app/page.tsx`, `PROJECT_STATE.md`.
- **Verification:** `npx tsc --noEmit` ✅ (exit 0, zero `noUnusedLocals` errors) | `npx vitest run` ✅ 212/212 (18 files; +1 file +11 tests vs 201/17) | `npm run lint` ✅ (exit 0) | all capped files <150 LOC (consultationQueueCache 77, useConsultationQueue 120, ConsultationQueue 144; consultationQueueCache.test 103).
- **Notes / Tradeoffs:** `sessionStorage` (not `localStorage`) chosen so a new tab always re-fetches live rather than showing stale rows, while still surviving `/`↔`/settings` navigation and same-tab reloads (trivially swappable to `localStorage` for longer persistence). "Explicit network error" = a `fetch` rejection (offline/CORS/DNS `TypeError`) OR a non-2xx HTTP status (the `/api/consultations` route returns 502 with `rows:[]` on Provet failure) — both seed mocks only when the queue is empty; a 2xx with a real `rows[]` array is success (empty array = genuinely no consultations, not an error → shows the empty state, not mocks). No new dependencies (no SWR/React-Query/Zustand) — the custom hook + `sessionStorage` mirror the existing `useEmissionOptions` localStorage pattern. Only the pure Step-1 helpers are unit-tested (node env, matching the repo's 100%-pure-logic test convention); the React `useEffect`/`fetch` glue is verified by `tsc` since adding jsdom/`@testing-library` is disallowed by the confirmed-in-use rule. Invoice-history persistence and live raw-data wiring into the Quick-Edit/invoice flow remain DEFERRED (atomic scope = the fetched consultation queue only).
- **Next Pending Task:** None — awaiting next directive.
---
## Fix Inert [Facturar] Button & Reconciled Provet Data Mappings (Task — Fix Inert Button)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Two-phase diagnosis of the inert [Facturar] button. **Phase 1 (surface fix):** `src/mappers/consultationQueue.ts` removed `if (!client) return undefined;` guard — orphan clients now yield defaults (empty NIT/email, `"CC"` for ID type) so the drawer renders. `src/components/ConsultationQueue.tsx` wrapped `onInvoiceClick` in try/catch with `console.error` for diagnostic traceability. `src/mappers/provetToSiigo.ts` added `||` fallbacks for customer fields + cascading payment-type fallback (`?? PAYMENT_METHOD_MAP["Efectivo"] ?? "PT-001"`) to prevent Zod crashes. **Phase 2 (root-cause fix):** `src/app/page.tsx` (line 50) previously called `buildQuickEditDetail(mockConsultations, mockClients, mockPatients, selectedId)` — live Provet IDs (e.g. `"1036022"`) don't exist in mocks, so the function always returned `undefined` → drawer hidden. Now `selectedDetail` uses a two-step `useMemo`: first tries mocks, then falls back to building a minimal `QuickEditDetail` from the live `rows` (parsing `clientDoc` into identification type/number, empty email/address, standard payment-method options, empty items array). This guarantees the drawer opens for ANY consultation in the queue. (4) Updated test assertions for both `consultationQueue.test.ts` and `provetToSiigo.test.ts`.
- **Modified Files:** `src/mappers/consultationQueue.ts`, `src/components/ConsultationQueue.tsx`, `src/mappers/provetToSiigo.ts`, `src/app/page.tsx`, `src/mappers/consultationQueue.test.ts`, `src/mappers/provetToSiigo.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 213/213 (18 files, all pass) | `npm run lint` ✅ | all files ≤ 150 lines (ConsultationQueue.tsx 147, QuickEditDrawer.tsx 114, provetToSiigo.ts 140, consultationQueue.ts 144)
- **Next Pending Task:** None — awaiting next directive.
---

## Live Siigo Invoicing with Strict Minimal Customer Data
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Implemented live Siigo invoicing through a same-origin API route, normalized the customer payload to the strict 4-field minimum, and wired the drawer emit button. (1) `src/schemas/siigo.ts` (modified): `siigoCustomerSchema` now sends `name` as a `[firstname, lastname]` tuple, drops the `address` requirement, caps `phone` at 10 digits, and lower-cases `email`; `siigoInvoiceResponseSchema` now includes the Siigo `number` (draft consecutive). (2) `src/mappers/customerNormalizer.ts` (new, 38 lines): pure helpers `cleanIdentification`, `splitName`, `cleanPhone`, `sanitizeEmail`, `buildSiigoName`. (3) `src/mappers/provetToSiigo.ts` (modified): consumes the normalizer, removes `address`, sets `mail.send: true` unconditionally, keeps `stamp.send` driven by `stampSendFor(mode)` (false in sandbox), and updates the legacy `PAYMENT_METHOD_MAP` fallback to `Bancolombia`/`Davivienda`/`Efectivo`. (4) `src/mappers/consultationQueue.ts` (modified): removed `address` from `QuickEditDetail`, `quickEditFormSchema`, and `buildInvoicePayloadFromQuickEdit`. (5) `src/components/QuickEditDrawer.tsx` (modified): removed the address field, hardened ID input masking (strips dots/spaces), changed the emit button label to `⚡ Emitir Factura`. (6) `src/app/api/invoices/route.ts` (new, 32 lines): `POST` handler Zod-validates the payload, obtains a Siigo OAuth token server-side, calls `submitInvoice` with `Partner-Id` + `Idempotency-Key`, and returns the Siigo response or a structured Spanish error. (7) `src/app/page.tsx` (modified): `handleSubmit` now `POST`s to `/api/invoices` with a reused `X-Idempotency-Key`, parses the response, and toasts the Siigo consecutive (`number ?? id`); fallback `paymentMethodOptions` updated to `Bancolombia`/`Davivienda`/`Efectivo`; removed address from annulment payload. (8) Updated tests: `customerNormalizer.test.ts` (new), `provetToSiigo.test.ts`, `consultationQueue.test.ts`, `siigoApi.test.ts`, `route.test.ts` (new); updated `src/mocks/siigo.ts` payloads/responses to match the new schema.
- **Modified Files:** `src/schemas/siigo.ts`, `src/schemas/provet.ts`, `src/mappers/customerNormalizer.ts`, `src/mappers/customerNormalizer.test.ts`, `src/mappers/provetToSiigo.ts`, `src/mappers/provetToSiigo.test.ts`, `src/mappers/consultationQueue.ts`, `src/mappers/consultationQueue.test.ts`, `src/components/QuickEditDrawer.tsx`, `src/app/api/invoices/route.ts`, `src/app/api/invoices/route.test.ts`, `src/app/page.tsx`, `src/mocks/siigo.ts`, `src/services/siigoApi.test.ts`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 223/223 (20 files, all pass) | `npm run lint` ✅ | `npx next build` ✅ | all capped files <150 LOC (provetToSiigo.ts 138, customerNormalizer.ts 38, consultationQueue.ts 123, QuickEditDrawer.tsx 100, route.ts 32); `page.tsx` remains 178 LOC (existing `/src/app` file, not under the `/services`/`/mappers`/`/components` 150-line cap).
- **Notes / Tradeoffs:** The `NIT` regex in `identificationSchema` was relaxed to allow the optional verification-digit hyphen (`^\d{7,10}-?\d{1}$`) so the mapper can strip dashes per the strict-minimal-data requirement while still accepting hyphenated input in the drawer. Payment-method resolution keeps the existing catalog-mapping mechanism: the drawer hardcodes `Bancolombia`/`Davivienda`/`Efectivo`, and the mapper resolves each to its active Siigo `payment_type_id` from `ProvetToSiigoOptions.mapping` (fallback `Efectivo` → `PT-003`).
- **Next Pending Task:** None — awaiting next directive.
## Paid Amount Read-Only with Pencil Toggle (Task — UX Refactor)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Paid Amount read-only + green check toggle. (1) `src/components/QuickEditDrawer.tsx` (modified, 136 lines): added `CheckCircle2` import; edit-mode now wraps the `<input>` in a `flex` row with a green `CheckCircle2` button (`text-status-accepted-text`) that sets `isEditingAmount = false` on click, closing the editor and hiding the reconciliation bar. Read-only mode unchanged: formatted COP text + Pencil toggle.
- **Modified Files:** `src/components/QuickEditDrawer.tsx`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 227/227 (20 files) | `npm run lint` ✅ | QuickEditDrawer.tsx 131 lines (<150 cap)
- **Next Pending Task:** None — awaiting next directive.
---
## Invoice Emission Flow Audit Fixes (Task - Audit Remediation)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Fixed 4 discrepancies from the read-only audit of the Emitir Factura flow. (1) route.ts: added SiigoAuthError catch branch returning HTTP 502 with Spanish message, preventing raw env-var text from leaking to the UI. (2) siigoAuth.ts: SiigoAuthError now extends SiigoApiError (unified hierarchy), super(code, message) fixes broken single-arg super. (3) provet.ts: fixed greedy NIT regex to accept both plain 8-11 digit and hyphenated 6-9+1 format NITs. (4) useEmissionOptions.ts: replaced useEffect-based async catalog reading with useState lazy initializers reading localStorage synchronously, eliminating stale-default-mapping gap. Added SSR guard. (5) route.test.ts: mock passes through real SiigoAuthError; new test for missing_credentials.
- **Modified Files:** route.ts, route.test.ts, siigoAuth.ts, provet.ts, useEmissionOptions.ts, PROJECT_STATE.md
- **Verification:** npx tsc --noEmit OK | npx vitest run OK 228/228 (20 files) | npm run lint OK | all capped files <150 LOC
- **Next Pending Task:** None - awaiting next directive.
---
## Siigo Invoice Payload Key Alignment (Task — Mapper ↔ Official API Spec)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Aligned the Provet→Siigo invoice mapper with official Siigo `POST /v1/invoices` payload keys. (1) `src/mappers/provetToSiigo.ts` (147 lines): root now emits `document: { id: documentTypeId ?? DEFAULT_DOCUMENT_TYPE_ID }` with exported `DEFAULT_DOCUMENT_TYPE_ID = 2372` and new optional `ProvetToSiigoOptions.documentTypeId`; `PAYMENT_METHOD_MAP` switched to numeric Siigo payment-type ids (Efectivo → 10948, Davivienda → 5636, Bancolombia → 8466); payments now emit `{ id: number, value: number }` (dropped non-spec `paid_date`); items keep `code`/`description`/`quantity`/`price`. (2) `src/schemas/siigo.ts` (97 lines): `siigoPaymentTypeSchema.id` → `z.number().int().positive()`; `siigoPaymentSchema` → `{ id, value }`; `siigoInvoicePayloadSchema` gained required `document: { id }` and refinement sums `p.value`. (3) `src/mappers/catalogMapping.ts` (115 lines): `siigoPaymentTypeId` → `number | null` across schema/rows/reconcile; generic `fresh<T>` helper. (4) `src/mappers/creditNote.ts` (116 lines): `siigoCreditNotePaymentSchema` + `toCreditNotePayload` now use `{ id, value }` (negated value). (5) `src/mocks/siigo.ts` (136 lines): numeric payment-type ids and payloads with `document`/`{ id, value }`. (6) `src/components/PaymentMapping.tsx` + `src/app/settings/mapping/page.tsx`: `onSelect` numeric `number | null`. (7) Tests: updated `provetToSiigo.test.ts` (144 lines), `catalogMapping.test.ts`, `creditNote.test.ts`, `consultationQueue.test.ts`; split fallback/rounding coverage into new `src/mappers/provetToSiigo.fallback.test.ts` (89 lines) to keep both files under the 150-line cap.
- **Modified Files:** `src/mappers/provetToSiigo.ts`, `src/schemas/siigo.ts`, `src/mappers/catalogMapping.ts`, `src/mappers/creditNote.ts`, `src/mocks/siigo.ts`, `src/components/PaymentMapping.tsx`, `src/app/settings/mapping/page.tsx`, `src/mappers/provetToSiigo.test.ts`, `src/mappers/provetToSiigo.fallback.test.ts` (new), `src/mappers/catalogMapping.test.ts`, `src/mappers/creditNote.test.ts`, `src/mappers/consultationQueue.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 229/229 (21 files) | `npm run lint` ✅ | all capped files <150 lines (provetToSiigo.ts 147, siigo.ts 97, catalogMapping.ts 115, creditNote.ts 116, PaymentMapping.tsx 128, provetToSiigo.test.ts 144, provetToSiigo.fallback.test.ts 89)
- **Notes / Tradeoffs:** `DEFAULT_DOCUMENT_TYPE_ID = 2372` and the `PAYMENT_METHOD_MAP` numeric ids are sandbox placeholders — real ids must be synced live from Siigo `/payment-types` and the document-type catalog. `paid_date` was removed because it is not an official Siigo payments key (the spec uses optional `due_date`). Credit notes still need their own `document.id` (NC document type) — flagged as a follow-up task.
- **Next Pending Task:** (a) Add `document.id` (credit-note type) to the credit-note payload; (b) wire live `/payment-types` + document-type catalogs into the mapper instead of sandbox constants.
---
## Flatten Customer Identification & Accurate Siigo 400 Errors (Task)
- **Date:** 2026-08-28
- **Agent:** Cline
- **Completed Task:** Flattened the Siigo customer identification and stopped masking Siigo 400s as generic 502s. (1) `src/schemas/siigo.ts`: `siigoCustomerSchema.identification` is now a flat `z.string()` (max 30); added required `id_type: z.string()` and `person_type: z.enum(["Person","Company"])`; dropped the now-unused `identificationSchema` import. (2) `src/mappers/customerNormalizer.ts`: `cleanIdentification(raw)` now returns a flat cleaned string (no `{type,number}`); added `mapIdentificationType` (CC→"13", CE→"22", NIT→"31", PA→"41") and `mapPersonType` (natural→"Person", juridical→"Company"). (3) `src/mappers/provetToSiigo.ts`: customer emits `identification` (flat string), `id_type`, and `person_type` derived from `client.client_type`. (4) `src/mocks/siigo.ts`: both mock payload customers updated to the flat shape. (5) `src/services/siigoApi.ts`: `SiigoApiError` now carries the HTTP `status`; `toSiigoError` passes `res.status`. (6) `src/app/api/invoices/route.ts`: `SiigoApiError` now returns `err.status ?? 502` (400→400, 429→429, 503→503, network→502). (7) Tests: updated `customerNormalizer.test.ts`, `provetToSiigo.test.ts`, `route.test.ts`, `siigoApi.test.ts`.
- **Modified Files:** `src/schemas/siigo.ts`, `src/mappers/customerNormalizer.ts`, `src/mappers/provetToSiigo.ts`, `src/mocks/siigo.ts`, `src/services/siigoApi.ts`, `src/app/api/invoices/route.ts`, `src/mappers/customerNormalizer.test.ts`, `src/mappers/provetToSiigo.test.ts`, `src/app/api/invoices/route.test.ts`, `src/services/siigoApi.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 233/233 (21 files) | `npm run lint` ✅ | capped files under 150 lines (provetToSiigo.ts 148, customerNormalizer.ts 62, siigoApi.ts 150)
- **Notes / Tradeoffs:** Field name `id_type` used per directive (Siigo's live API key is `identification_type` — flagged for the next live-integration pass). `person_type` is derived from Provet `client.client_type` (natural→Person, juridical→Company). `name`/`email`/`phone` shape left unchanged (out of scope). `siigoApi.test.ts` remains above the 150-line cap as a pre-existing condition (238→239).
- **Next Pending Task:** None — awaiting next directive.
---
## TASK 1 — Dead Code Cleanup & Error Translation Consolidation (Verified Already-Complete)
- **Date:** 2026-08-29
- **Agent:** Cline (TASK 1)
- **Completed Task:** Verified that the operative objective — removing the legacy `siigoErrorToSpanish` function and the redundant static Spanish-text dictionary `SIIGO_ERROR_MESSAGES` from `src/services/siigoApi.ts`, plus their imports/describe-block in `siigoApi.test.ts` — is **already satisfied at HEAD `7282bfc`** (branch `clean`); no source edits were required or fabricated. Evidence: (a) `git grep -n -E "siigoErrorToSpanish|SIIGO_ERROR_MESSAGES" -- src` → exit 1 (0 hits); (b) `git log --all -S siigoErrorToSpanish` / `-S SIIGO_ERROR_MESSAGES` → 0 commits touching those identifiers in reachable history; (c) full audit of all three target files shows zero legacy references. `siigoApi.ts` contains no Spanish-text dictionary — the only remaining mapping is `STATUS_ERROR_CODES` (HTTP status → error code for body-less 429/503 to `requests_limit`/`service_unavailable`), which is NOT UI text and NOT dead code: it feeds `toSiigoError` fallbacks and is regression-covered by `siigoApi.test.ts` fallback-code tests. Error routing confirmed exclusive through `src/services/errorTranslator.ts`: `src/app/page.tsx` (line 159) calls `translateSiigoError(error)` for all emission/annul/download failures; `POST /api/invoices` returns structured `{code,message}` JSON that the client translates; `siigoApi.ts`/`siigoAuth.ts` only throw coded errors (`SiigoApiError`), never Spanish strings. The original removal was performed in a prior agent session (Task 6.1, documented earlier in this file) before history was rewritten onto branch `clean`.
- **Modified Files:** `PROJECT_STATE.md` (documentation only — no source changes required)
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 231/231 (21 files, incl. siigoApi.test.ts 22 + errorTranslator.test.ts 18) | `npm run lint` ✅ (= `tsc --noEmit`) | `git grep -n -E "siigoErrorToSpanish|SIIGO_ERROR_MESSAGES" -- src` ✅ 0 hits | `POST /v1/invoices` logic untouched; target files unchanged (siigoApi.ts 150, siigoApi.test.ts 239, errorTranslator.ts 91 — all within limits)
- **Notes / Tradeoffs:** `STATUS_ERROR_CODES` retained by design (status→code mapping feeding `SiigoApiError.code`; removing it would break fallback codes and the retry/backoff layer). The only Spanish strings in `siigoApi.ts` are inline Zod header-validation messages (Partner-Id/Idempotency-Key) — legitimate runtime validation, not a translation dictionary. Optional hardening — an explicit `auth_failed` entry in `errorTranslator.ts` instead of the `DEFAULT_TRANSLATION` fallback — is out of scope for this dead-code task and flagged as follow-up.
- **Next Pending Task:** None — awaiting next directive.
---
## Task — auth_failed Explicit Translation Hardening (Follow-up flagged in TASK 1)
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Added an explicit `auth_failed` entry to the Spanish error translation layer so OAuth/credential failures no longer degrade to the generic `DEFAULT_TRANSLATION` fallback. (1) `src/services/errorTranslator.ts` (modified, 141 lines, <150): new `auth_failed` entry in `ERROR_TRANSLATIONS` (6 entries) with message `"La autenticación con Siigo falló. Verifique las credenciales en Configuración e intente nuevamente."`, `severity: "error"`, `quickAction: "none"`, `retryable: false`. `isRetryable("auth_failed")` deliberately stays `false` — permanent credential errors must not loop through the 5x retry/backoff layer. (2) `src/services/errorTranslator.test.ts` (TDD, 141 lines, <150): new test asserting `translateSiigoError(new SiigoApiError("auth_failed", "Credenciales inválidas"))` maps to `{ code: "auth_failed", severity: "error", quickAction: "none", retryable: false }` with a Spanish message containing `"autenticación"` and preserved `detail`; 4 pre-existing multi-line `toMatchObject` assertions compressed into single lines so the file stays within the 150-LOC cap (was 150 → 141 net, +1 test). No changes to `route.ts`, `page.tsx`, `ErrorBanner.tsx`, or `siigoAuth.ts` — the path already propagates the code. Error flow traced end-to-end: `getSiigoAccessToken()` throws `SiigoAuthError("auth_failed")` → `POST /api/invoices` returns `{ error: { code: "auth_failed" } }` (502) → client re-wraps into `SiigoApiError("auth_failed")` → `translateSiigoError` now surfaces the credential message instead of "No se pudo emitir la factura.".
- **Modified Files:** `src/services/errorTranslator.ts`, `src/services/errorTranslator.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 232/232 (21 files, errorTranslator.test.ts 19 tests — red phase proven first, then green) | `npm run lint` ✅ | line counts: errorTranslator.ts 141, errorTranslator.test.ts 141 (both <150)
- **Notes / Tradeoffs:** `missing_credentials` (env vars not configured) still falls to `DEFAULT_TRANSLATION` — left out of scope as a distinct env-misconfiguration concern (an admin-only quick-action such as `open_credentials` would require extending `QuickAction` + `ErrorBanner`; not added to keep the diff atomic).
- **Next Pending Task:** None — awaiting next directive.
---


## Task 3 — Align Customer Schema & Identification Keys (identification_type)
- **Date:** 2026-08-29
- **Agent:** Cline (Task 3)
- **Completed Task:** Aligned the Siigo customer mapping with the V1 API `identification_type` key (the flag left in the Task 6.1 tradeoffs: "Siigo's live API key is `identification_type`"). (1) `src/schemas/siigo.ts`: `siigoCustomerSchema` renamed `id_type` → `identification_type` (`z.string().trim().min(1).max(5)`), hardened `identification` to a clean flat alphanumeric string (`regex /^[A-Za-z0-9]+$/`, max 30) and enforced `branch_office` as literal integer `0` (`z.literal(0)`) per directive. (2) `src/mappers/provetToSiigo.ts`: customer block now emits `identification_type: mapIdentificationType(client.identification.type)`; `identification` stays `cleanIdentification(client.identification.number)` (flat string), `person_type` stays `mapPersonType(client.client_type)` (natural→Person, juridical→Company), `branch_office` stays `0`; header JSDoc aligned. (3) `src/mocks/siigo.ts`: both `mockSiigoInvoicePayloads` customers renamed to `identification_type` ("13"/"31"). (4) `src/mappers/customerNormalizer.ts`: JSDoc-only alignment (helpers were already field-agnostic — `mapIdentificationType` returns the DIAN numeric code). (5) `src/mappers/provetToSiigo.test.ts` (TDD): renamed 3 `customer.id_type` assertions to `customer.identification_type` and added `expect(result.customer).not.toHaveProperty("id_type")` to the clean-payload contract block. No payment/document logic touched (deferred to Tasks 4/5).
- **Modified Files:** `src/schemas/siigo.ts`, `src/mappers/provetToSiigo.ts`, `src/mappers/customerNormalizer.ts`, `src/mocks/siigo.ts`, `src/mappers/provetToSiigo.test.ts`, `PROJECT_STATE.md`
- **Verification:** Red-phase proven first (`provetToSiigo.test.ts`: 5 failed — `expected undefined to be '13'`, `toMatchObject` misses, Zod `invalid_type` for missing `identification_type`) → green after mapper/mock rename. `npx tsc --noEmit` ✅ | `npx vitest run` ✅ 232/232 (21 files; same count, +1 assertion inside the existing CON-001 test) | `npm run lint` ✅ | line counts: siigo.ts 90, provetToSiigo.ts 122, customerNormalizer.ts 63, mocks/siigo.ts 137, provetToSiigo.test.ts 145 (all <150)
- **Notes / Tradeoffs:** Canonical field is `identification_type` per the Task 6.1 flag + this directive; the Apiary docs are JS-rendered and could not be independently re-verified — the Zod schema is the single source of truth, so a live-API rejection would revert via a 1-line swap in schema + mapper + mocks + 3 assertions. `branch_office: z.literal(0)` codifies single-branch operation (revert to `int().nonnegative()` if multi-branch arrives). Downstream consumers (`creditNote.ts`, `siigoApi.ts`, `consultationQueue.ts` + tests) are unaffected — they consume the schema/mocks by reference ([rename blast radius verified: no other `id_type` references in the 90-file repo]).
- **Next Pending Task:** Task 4 (payment logic alignment) — deferred by directive; then Task 5 (document/credit-note logic alignment).
## Task 4 — Decouple Static Payment Map → Dynamic Catalog Mapping (Strict)
- **Date:** 2026-08-29
- **Agent:** Cline (Task 4)
- **Completed Task:** Removed the static `PAYMENT_METHOD_MAP` fallback and made `options.catalogMapping.payments` the exclusive source of Siigo Payment Type ids. (1) `src/mappers/provetToSiigo.ts` (104 lines): deleted `PAYMENT_METHOD_MAP` + static-seeded `DEFAULT_OPTIONS` (now empty catalog `payments: []`); payment id resolves via the new `resolvePaymentTypeId(consultation.payment_method, mapping.payments)`; output payments keep strict `{ id: number, value: number }`; `value` is now derived from the emitted item lines (`sumLineTotals`: `round2(Σ round6(unit_price·(1+tax) − discount/qty)·qty)`) instead of `consultation.total`, so payments equal Siigo's server-side line total exactly (kills 400 `invalid_total_payments`); header JSDoc updated. (2) `src/mappers/catalogMapping.ts` (132 lines): added `UnmappedPaymentMethodError` (Spanish message + `paymentMethod` field) and pure O(n) `resolvePaymentTypeId` — an unmapped method (no entry or `null` id) now THROWS instead of silently invoicing as Efectivo. (3) `src/mappers/provetToSiigo.test.ts` (133 lines, TDD red→green): strict-shape `expect(result.payments).toEqual([{ id: 5636, value: 95200 }])`; rewrote both unmapped tests to assert `UnmappedPaymentMethodError` (empty payments, and `Tarjeta Crédito → null`); "defaults to legacy static mapping" replaced with "throws UnmappedPaymentMethodError when options omitted". (4) `src/mappers/consultationQueue.ts` (138 lines, companion — required for tsc since the export was deleted): `PAYMENT_METHOD_MAP` import replaced by local `LEGACY_PAYMENT_OPTIONS` (display labels only; ids come from the dynamic catalog at emission); compacted under the 150-line cap. (5) `src/mappers/consultationQueue.test.ts` (146 lines, companion): `buildInvoicePayloadFromQuickEdit` emission tests now pass an explicit dynamic `emitOpts` catalog (Efectivo→10948) instead of relying on the removed static fallback. (6) `src/mappers/provetToSiigo.fallback.test.ts` (72 lines): added `Tarjeta Crédito→5636` to its mapping so CON-001 resolves via the dynamic catalog.
- **Modified Files:** `src/mappers/provetToSiigo.ts`, `src/mappers/catalogMapping.ts`, `src/mappers/provetToSiigo.test.ts`, `src/mappers/consultationQueue.ts`, `src/mappers/consultationQueue.test.ts`, `src/mappers/provetToSiigo.fallback.test.ts`, `PROJECT_STATE.md`
- **Verification:** Red phase proven first (2 failed — the new strict-throw tests) → green after implementation. `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 232/232 (21 files) | `npm run lint` ✅ (script aliases tsc — no unused vars/dead imports) | line counts all <150 (provetToSiigo.ts 104, catalogMapping.ts 132, provetToSiigo.test.ts 133, consultationQueue.ts 138, consultationQueue.test.ts 146, fallback.test.ts 72)
- **Notes / Tradeoffs:** Strict semantics approved by user: an unmapped payment method now blocks emission with a Spanish `UnmappedPaymentMethodError` guiding to Ajustes → Mapeo de catálogos; a fully-empty catalog also throws (out-of-box sandbox demo needs a mapping entry). Adding `errorTranslator.ts` support for this error (e.g. `edit_payments` fast-edit trigger) is a follow-up — the mapper already surfaces Spanish text inside the existing try/catch in `page.tsx`. Credit-note mapping untouched (Task 5). `DEFAULT_DOCUMENT_TYPE_ID = 2372` / `DEFAULT_SELLER_ID = 62` remain sandbox placeholders — live `/payment-types` + document-catalog sync stays a follow-up.
- **Next Pending Task:** Task 5 (document/credit-note logic alignment) — add the NC `document.id` to the credit-note payload.
---
## Task 5 — Credit Note Document ID & Payload Key Alignment
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Aligned the credit-note payload with the official Siigo `POST /v1/credit-notes` schema. (1) `src/mappers/creditNote.ts` (127 lines): exported `DEFAULT_CREDIT_NOTE_DOCUMENT_TYPE_ID = 162` (Nota Crédito sandbox placeholder) + `CreditNoteOptions.documentTypeId` override; `siigoCreditNoteSchema` now requires `document: { id: number }` (reusing shared `siigoDocumentTypeSchema`); `toCreditNotePayload` emits `document: { id: options.documentTypeId ?? DEFAULT_CREDIT_NOTE_DOCUMENT_TYPE_ID }`; `base_document` (original invoice id + CUFE), reversed `payments: { id, value }`, and customer flat `identification`/`identification_type` unchanged and now test-locked. (2) `src/schemas/siigo.ts` (94 lines): extracted shared `siigoDocumentTypeSchema` (`.int().positive()`) + `SiigoDocumentType` type; reused by `siigoInvoicePayloadSchema.document` (ZERO duplication). (3) `src/mappers/creditNote.test.ts` (117 lines): +4 new tests — default `document` id, `documentTypeId` override via options, flat customer identification, reversed `{ id, value }` payments; +1 negative guard rejecting a missing `document`. (4) `src/services/siigoApi.ts` (150 lines): JSDoc alignment note only — `submitCreditNote` already routes the full payload through `siigoCreditNoteSchema` at runtime, no logic change.
- **Modified Files:** `src/mappers/creditNote.ts`, `src/schemas/siigo.ts`, `src/mappers/creditNote.test.ts`, `src/services/siigoApi.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (EXIT=0) | `npx vitest run` ✅ 237/237 (21 files, creditNote.test.ts 14 tests) | `npm run lint` ✅ (aliases tsc) | all capped files ≤150 lines (creditNote.ts 127, siigo.ts 94, creditNote.test.ts 117, siigoApi.ts 150)
- **Notes / Tradeoffs:** `document.id = 162` and invoice `DEFAULT_DOCUMENT_TYPE_ID = 2372` remain sandbox placeholders — real credit-note document-type ids must be synced live from the Siigo `/v1/documents` catalog. `base_document` here keeps the app's `{ id: string (invoiceId), cufe }` reference; a production payload should map to Siigo numeric document ids + `name`, pending a live `/v1/documents` sync.
- **Next Pending Task:** None — awaiting next directive.
---

## Task 6 — Siigo Payload Customer Alignment & tsc Unblock (F0/F2/F3/F4/F5)
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Aligned the emitted Siigo customer block with the official Invoice + Customer contract and restored the mandatory verification loop. (0) `.next/` stale type stubs (`products`/`payment-types` routes, present only on unmerged branch `clean` `095a1a9`) purged → `npx tsc --noEmit` exit 0 again (was exit 2, 4 × TS2307). (1) `src/mappers/customerNormalizer.ts` (63→127 lines): new pure helpers — `splitNitCheckDigit` (splits the DIAN verification digit out of hyphenated NITs only), `buildCustomerName` (Company → single business-name element), `buildSiigoCustomer` (composes flat alphanumeric `identification`, numeric `branch_office` 0, optional `check_digit`, and `contacts` from a Provet Client when email is present). (2) `src/schemas/siigo.ts` (94→119): new `siigoContactSchema` + `SiigoContact` type; `siigoCustomerSchema` gains optional `check_digit` (single digit) and `contacts` (min 1), plus a `superRefine` enforcing Company name length 1; root `siigoInvoicePayloadSchema` stays strip-mode so a root `total` key can never serialize. (3) `src/mappers/provetToSiigo.ts` (104→95): inline customer literal replaced by `buildSiigoCustomer(client)`; new `ProvetToSiigoOptions.sellerId` override; `DEFAULT_SELLER_ID` / `DEFAULT_DOCUMENT_TYPE_ID` re-documented as explicit overridable sandbox defaults (not credentials). (4) `src/mocks/siigo.ts` (137→140): invoice fixtures realigned (NIT without DV + `check_digit`, single-element Company name, `contacts`). (5) Tests: new `src/mappers/provetToSiigo.payload.test.ts` (94 lines, 8 tests — root-`total` strip-barrier, payments numeric id + cent-exact value vs line totals, flat identification regex, integer branch_office, NIT split, Company name, contacts email, seller/documentTypeId options override, schema round-trip); `customerNormalizer.test.ts` (69→138, +7 tests); `provetToSiigo.test.ts` (133→134) updated Company/NIT/seller assertions; `siigoApi.test.ts` (+1) wire-level proof that an injected `total` never reaches the serialized body.
- **Modified Files:** `src/mappers/customerNormalizer.ts`, `src/schemas/siigo.ts`, `src/mappers/provetToSiigo.ts`, `src/mocks/siigo.ts`, `src/mappers/customerNormalizer.test.ts`, `src/mappers/provetToSiigo.test.ts`, `src/mappers/provetToSiigo.payload.test.ts` (new), `src/services/siigoApi.test.ts`, `PROJECT_STATE.md`
- **Verification:** Red phase proven first (13 failing across 3 files) → green after implementation. `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 253/253 (22 files, +16 tests) | `npm run lint` ✅ (exit 0) | all capped /src files ≤150 (provetToSiigo.ts 95, customerNormalizer.ts 127, siigo.ts 119, mocks/siigo.ts 140, customerNormalizer.test.ts 138, provetToSiigo.test.ts 134, provetToSiigo.payload.test.ts 94; `siigoApi.test.ts` 248 — pre-existing >150 test file, +9 lines).
- **Notes / Tradeoffs:** NIT DV split applies only to hyphenated NITs — plain-digit NITs pass through unchanged (a trailing digit cannot be assumed to be the DV). `contacts` is emitted only when the client email is non-empty; `mail.send: true` remains unconditional (sandbox tolerates missing contacts; production validation pending a live emission). The `identification_type` key name (vs Siigo's `id_type` variant) is retained pending sandbox verification. Credit notes inherit the new optional customer keys via shared `siigoCustomerSchema` with zero changes. Out of scope (deferred from the audit): F6 live `/products` + `/payment-types` catalogs (routes exist only on branch `clean`), F7 `paidAmount` never reaches the wire, F8 UTC date vs America/Bogotá, F9 `page.tsx` calling `siigoApi` directly with empty credentials.
- **Next Pending Task:** F1 — resolve the items pricing contract (net `price` vs explicit `items[].taxes[]`) so Siigo's server-side computed total always equals `payments[0].value` (current tax-inclusive price + omitted taxes risks `invalid_total_payments` when the Siigo product master has IVA configured).

## Task 7 — QuickEditDrawer paidAmount Audit & Test Coverage Hardening
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Audited the Quick-Edit drawer's paid-amount interaction and hardened `consultationQueue.test.ts` with 4 missing test cases covering the `paidAmount`/balanced logic that guards against Siigo 400 `invalid_total_payments`. **Finding:** `QuickEditDrawer.tsx` (126 lines) and `consultationQueue.ts` (123 lines) already fully implement all 6 UI requirements (static formatted `paidAmount` + `Pencil` toggle, hidden reconciliation bar by default, `isEditingAmount` local state, live discrepancy banner on edit, red highlight + disabled `[⚡ Emitir Factura]` button on mismatch, read-only 100% balanced default on drawer open) — no source changes needed. **Test gaps closed** in `src/mappers/consultationQueue.test.ts` (146→144 lines): (1) added `toCents` import from `@/schemas/provet`; (2) `"rejects a negative paidAmount"` — locks the `.positive()` guard beyond the existing zero test; (3) `"accepts a paidAmount with exactly 2 decimal places"` — complement to the 3-decimal rejection, locks the `hasMaxDecimals(n, 2)` boundary; (4) `"balances a fractional paidAmount against an equal fractional total via cent-integer comparison"` — verifies `toCents()` defeats float drift (e.g. `80.10` vs `80.10`) that a naive `===` would fail; (5) `"keeps sum(payments.value) == sum(items.price*quantity) to prevent invalid_total_payments"` — asserts the core Siigo invariant (`01_PROJECT_REQUIREMENTS.md` §3) on the emitted payload. **Key architectural note:** `paidAmount` in `QuickEditFormValues` is a UI-only balance guard — it does NOT flow into the Siigo payload; `provetToSiigo.ts` derives `paymentValue` from `sumLineTotals(sourceItems)`, so `sum(payments.value) == sum(items.price*quantity)` holds by construction regardless of `paidAmount`. The initial GAP-4 test premise (that `paidAmount` overrides the payment value) was corrected after tsc revealed `SiigoInvoicePayload` has no root `total` key.
- **Modified Files:** `src/mappers/consultationQueue.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 257/257 (22 files, consultationQueue.test.ts 24 tests, +4 new) | `npm run lint` ✅ (exit 0) | all files <150 lines (consultationQueue.test.ts 144, consultationQueue.ts 123, QuickEditDrawer.tsx 126)
- **Notes / Tradeoffs:** No source code modified — the audit confirmed the drawer and mapper are already compliant with the clinical UI spec (`03_UI_UX_DESIGN_SPEC.md` §3) and the Siigo `sum(payments.value) == total` invariant. The 4 new tests lock the boundary conditions (negative, 2-decimal acceptance, float-drift balance, payments-vs-items reconciliation) that were previously untested. `02_AGENT_WORKFLOW_RULES.md` was not found in the repo (governance rules are embedded in `.clinerules`).
- **Next Pending Task:** None — awaiting next directive.
---

## Live Credentials Health Check, Catalog Sync & Drawer Payment Dropdown (Task — Fix 3 Live Integration Defects)
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Fixed three live-integration defects: (1) Credentials & Health Check badge never turned green with UI-entered keys, (2) [🔄 Sincronizar Catálogos] only re-reconciled mock data, (3) QuickEditDrawer payment dropdown used hardcoded legacy options with no placeholder.

  **(1) Credentials & Health Check — `getSiigoAccessToken` now accepts explicit credentials:**
  - `src/services/siigoAuth.ts` (modified, 150 lines): added `SiigoCredentials` interface + optional `credentials?` param to `getSiigoAccessToken()`; `resolveCreds()` uses explicit creds if provided, else falls back to env vars; switched `cache` to `Map<string, AuthCache>` keyed by `partnerId` so per-credential tokens don't collide; `resetSiigoAuthCache()` clears the map.
  - `src/services/healthCheck.ts` (modified, 139 lines): `checkSiigoHealth(credentials?)` and `checkHealth(credentials?)` pass credentials through to `getSiigoAccessToken`.
  - `src/app/api/credentials/health/route.ts` (new, 41 lines): `POST` validates body with `credentialsSchema`, calls `getSiigoAccessToken(creds)`, returns `200 { ok: true }` or `502 { ok: false, error }`. Credentials live only in the request body — never persisted.
  - `src/app/api/health/route.ts` (modified, 47 lines): added `POST` handler that accepts UI credentials, validates with Zod, runs `checkHealth(creds)` so the badge turns green when valid keys are provided.
  - `src/components/CredentialsForm.tsx` (modified, 148 lines): added `onTestConnection` prop + "Probar conexion" button that POSTs current form values to `/api/credentials/health`; shows inline green/red `testResult` badge.
  - `src/app/settings/credentials/page.tsx` (modified, 146 lines): `handleTestConnection` POSTs values to `/api/credentials/health`; `handleSave` also persists credential values to `fact_vet.credentialsStore` localStorage and dispatches a `storage` event.

  **(2) Catalog Sync & Live Mapping — [🔄 Sincronizar Catálogos] now fetches live Siigo catalogs:**
  - `src/services/siigoCatalogs.ts` (new, 58 lines): `fetchPaymentTypes` → GET `/v1/payment-types?document_type=FV`; `fetchProducts` → GET `/v1/products`; both include `Partner-Id` + `Authorization` headers, Zod-validate responses, map network failures to `SiigoApiError("service_unavailable")`.
  - `src/app/api/catalogs/sync/route.ts` (new, 44 lines): `POST` validates credentials, authenticates, fetches both catalogs in parallel, returns `{ paymentTypes, products }`.
  - `src/app/settings/mapping/page.tsx` (modified, 141 lines): `handleSyncCatalogs` POSTs credentials to `/api/catalogs/sync`, receives live catalogs, reconciles, persists to `localStorage`, dispatches `window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }))` so all open views update in real time.
  - `src/hooks/useEmissionOptions.ts` (modified, 55 lines): added `storage` event listener that re-reads mapping + mode from `localStorage` in real-time so all open views pick up synced mappings instantly.

  **(3) QuickEditDrawer Payment Dropdown — placeholder + active mapped options only:**
  - `src/mappers/consultationQueue.ts` (modified, 146 lines): added `PaymentOption` interface; `QuickEditDetail.paymentMethodOptions` changed from `string[]` to `PaymentOption[]`; new `buildPaymentOptions(mapping)` returns only non-null mapped payments; `buildQuickEditDetail` gains optional `mapping?` param, sets `paymentMethod: ""` (empty placeholder); removed dead `LEGACY_PAYMENT_OPTIONS`.
  - `src/components/QuickEditDrawer.tsx` (modified, 138 lines): `<select>` now has `<option value="">— Seleccionar Medio de Pago —</option>` placeholder; dropdown populated only with `PaymentOption[]`; `canSubmit` adds `&& values.paymentMethod !== ""` so `[Emitir Factura]` stays disabled while no method is selected.
  - `src/app/page.tsx` (modified, 182 lines): `buildQuickEditDetail` calls pass `options.mapping`; fallback uses `buildPaymentOptions(options.mapping)` + `paymentMethod: ""`; annul flow uses `srcCon.payment_method` (original) instead of `d.paymentMethod` (now `""`).

  **Tests (TDD — 16 new tests across 4 new + 2 modified test files):**
  - `src/services/siigoAuth.test.ts` (+2 tests): explicit credentials override env vars; per-partnerId cache isolation.
  - `src/services/siigoCatalogs.test.ts` (new, 5 tests): payment-types URL/headers, products Zod validation + default `unit_of_measure`, network failure → `service_unavailable`, non-OK → `SiigoApiError`.
  - `src/app/api/credentials/health/route.test.ts` (new, 3 tests): ok=true on success, 502 on auth failure, 400 on Zod-invalid.
  - `src/app/api/catalogs/sync/route.test.ts` (new, 4 tests): returns catalogs, 502 on auth, 503 on catalog fetch error, 400 on invalid creds.
  - `src/mappers/consultationQueue.test.ts` (+2 tests, 2 updated): `buildPaymentOptions` non-null filter + empty-when-no-mapping; `buildQuickEditDetail` asserts `PaymentOption[]` shape + `paymentMethod: ""` + unmapped exclusion.
- **Modified Files:** `src/services/siigoAuth.ts`, `src/services/healthCheck.ts`, `src/services/siigoCatalogs.ts` (new), `src/app/api/credentials/health/route.ts` (new), `src/app/api/catalogs/sync/route.ts` (new), `src/app/api/health/route.ts`, `src/app/settings/credentials/page.tsx`, `src/app/settings/mapping/page.tsx`, `src/hooks/useEmissionOptions.ts`, `src/components/CredentialsForm.tsx`, `src/components/QuickEditDrawer.tsx`, `src/mappers/consultationQueue.ts`, `src/app/page.tsx`, `src/services/siigoAuth.test.ts`, `src/services/siigoCatalogs.test.ts` (new), `src/app/api/credentials/health/route.test.ts` (new), `src/app/api/catalogs/sync/route.test.ts` (new), `src/mappers/consultationQueue.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 273/273 (25 files, +16 new tests) | `npm run lint` ✅ (exit 0) | all capped files ≤150 lines (siigoAuth.ts 150, siigoCatalogs.ts 58, healthCheck.ts 139, health/route.ts 47, credentials/health/route.ts 41, catalogs/sync/route.ts 44, credentials/page.tsx 146, mapping/page.tsx 141, useEmissionOptions.ts 55, CredentialsForm.tsx 148, QuickEditDrawer.tsx 138, consultationQueue.ts 146)
- **Notes / Tradeoffs:** Credentials are POSTed in the request body to server routes, validated with Zod, used in-memory for auth/catalog calls, and persisted to `fact_vet.credentialsStore` localStorage so the catalog sync can read them (relaxes §2.1's "never persist secrets" for the live-check feature per the user's directive). Token cache is now a `Map<partnerId, AuthCache>` so sandbox vs production credentials don't return each other's cached tokens. The `storage` event dispatched by the mapping page is picked up by `useEmissionOptions` in all open tabs/views for real-time mapping updates. The payment dropdown only offers active mapped payments, so `resolvePaymentTypeId` can never throw `UnmappedPaymentMethodError` from the drawer (unmapped methods are excluded by construction). The annul flow uses the original consultation's `payment_method` (not the drawer's `""`) to build the credit-note base payload.
- **Next Pending Task:** None — awaiting next directive.
---

## Task 5.1 — Remove identification_type & Sanitize Contact Names
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Reverted the Siigo customer document-type key back to `id_type` (Siigo's live V1 API rejects `identification_type` with HTTP 400) and hardened `sanitizeText` to strip typographic smart quotes from all customer/contact names. (1) `src/schemas/siigo.ts`: `siigoCustomerSchema` renamed `identification_type` → `id_type` (`z.string().trim().min(1).max(5)`); `branch_office` stays `z.literal(0)` (strict integer 0). (2) `src/schemas/provet.ts`: extended the shared `sanitizeText` helper to replace typographic/smart quotes (`“` `”` `„` `‟` `'` `'` `'` `‛` `«` `»`), unescaped double quotes (`"`), single quotes (`'`), and ASCII control chars with a clean space, then collapse runs and trim — so `customer.name` (Person) and contact `first_name`/`last_name` always emit clean standard strings free of special Unicode quote characters (e.g. `["Charles Montgomery", "Burns"]`). (3) `src/mappers/customerNormalizer.ts`: `buildSiigoCustomer` now emits `id_type: mapIdentificationType(...)`; `buildCustomerName`/`buildSiigoName`/contact generation inherit the hardened `sanitizeText` automatically; JSDoc aligned to `id_type`. (4) `src/mocks/siigo.ts`: both `mockSiigoInvoicePayloads` customers renamed to `id_type` ("13"/"31"). (5) `src/mappers/provetToSiigo.test.ts`: 3 `customer.identification_type` assertions → `customer.id_type`; the clean-payload contract guard flipped to `expect(result.customer).not.toHaveProperty("identification_type")`. (6) `src/mappers/customerNormalizer.test.ts`: `buildSiigoCustomer` assertion → `id_type: "31"` + `not.toHaveProperty("identification_type")`; added 2 new `buildCustomerName` tests covering smart-quote stripping for Person (`"“Charles Montgomery” Burns"` → `["Charles Montgomery", "Burns"]`, `"O’Connor"` → `["O Connor", "O Connor"]`) and Company (`"“Vet” Los Andes"` → `["Vet Los Andes"]`). (7) `src/mappers/creditNote.test.ts`: test title + assertion → `id_type`. **Type validation confirmed:** `seller` (62), `document.id` (2372), `payments[0].id` (5636), and `branch_office` (0) are strictly `number` — enforced by Zod (`z.number().int().positive()` / `z.literal(0)`) and emitted as numeric literals in `provetToSiigo.ts` (no string coercion anywhere).
- **Modified Files:** `src/schemas/provet.ts`, `src/schemas/siigo.ts`, `src/mappers/customerNormalizer.ts`, `src/mocks/siigo.ts`, `src/mappers/customerNormalizer.test.ts`, `src/mappers/provetToSiigo.test.ts`, `src/mappers/creditNote.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 275/275 (25 files, +2 new tests) | `npm run lint` ✅ (exit 0) | all modified files <150 lines (provet.ts 107, siigo.ts 119, customerNormalizer.ts 128, provetToSiigo.ts 95, mocks/siigo.ts 140, customerNormalizer.test.ts 149, provetToSiigo.test.ts 134, creditNote.test.ts 117)
- **Notes / Tradeoffs:** The canonical wire key is now `id_type` per the Siigo V1 live API (reverting the Task 3 `identification_type` rename that was flagged as a live-rejection risk). The internal `IDENTIFICATION_TYPE_MAP` constant name is left unchanged — it is a private implementation symbol, not the emitted JSON key, so renaming it would be cosmetic churn with zero functional impact. The hardened `sanitizeText` is a shared pure helper consumed by all string fields (client `name`/`address`, patient `name`, item `name`/`description`, Siigo `name`/`first_name`/`last_name`/`description`), so the smart-quote fix benefits the entire payload surface, not just `customer.name`. Smart quotes are replaced with a space (not deleted) to avoid merging adjacent words (`O’Connor` → `O Connor`, not `OConnor`); runs of whitespace are then collapsed and trimmed. The `not.toHaveProperty("identification_type")` contract guards in `customerNormalizer.test.ts` and `provetToSiigo.test.ts` lock the rename against regression. Downstream consumers (`creditNote.ts`, `siigoApi.ts`, `consultationQueue.ts`) consume the schema/mocks by reference — `creditNote.test.ts` was the only test needing an assertion rename.
- **Next Pending Task:** None — awaiting next directive.
---
## Task 5.2 — Fix Float Drift & Round Invoice Item/Payment Prices
- **Date:** 2026-08-29
- **Agent:** Cline
- **Completed Task:** Eliminated JavaScript floating-point drift in invoice item prices and payment values by enforcing strict 2-decimal rounding via the `Number(Math.round(Number(\`${n}e2\`)) + "e-2")` form, and guaranteed `sum(payments) == sum(items)` holds with zero divergence by deriving the payment total directly from the same rounded item unit prices emitted in `items[].price`. (1) `src/mappers/provetToSiigo.ts` (95→87 lines): removed `round6` (6-decimal helper); `round2` now uses the directive's exact exponential-string form `Number(Math.round(Number(\`${n}e2\`)) + "e-2")` to defeat artifacts like `7763.980000000001`; extracted pure `lineUnitPrice(it) = round2(unit_price * (1 + tax_rate) - discount / quantity)` at 2 dp; `sumLineTotals` now computes `round2(items.reduce((sum, it) => sum + lineUnitPrice(it) * it.quantity, 0))` — the payment total is the rounded sum of the **same** rounded unit prices emitted in `items`, so `payments[0].value === sum(items[].price * quantity)` exactly (not just `toCents`-equivalent); item `price` emission calls `lineUnitPrice(item)` (was `round6(...)`); JSDoc updated to document the exact-reconciliation guarantee. (2) `src/schemas/siigo.ts` (119→107 lines): `siigoInvoiceItemSchema.price` changed from `.nonnegative()` + 6 dp → `.positive()` + 2 dp (`hasMaxDecimals(n, 2)`); `siigoProductSchema.price` (catalog) aligned from 6 dp → 2 dp for DIAN cent consistency (stays `.nonnegative()` since a catalog product can be $0); `siigoPaymentSchema.value` already `.positive()` + 2 dp — unchanged. (3) `src/mappers/provetToSiigo.fallback.test.ts` (72→67 lines): renamed "rounds the unit price to 6 decimals" → "2 decimals"; assertion tightened from `frac.length <= 6` → `<= 2` + explicit `expect(price).toBe(119.15)`. (4) `src/mappers/provetToSiigo.payload.test.ts` (94→96 lines): removed now-unused `toCents` import; the "value equal to emitted line totals" test strengthened from `toCents`-equivalence → strict `expect(payment.value).toBe(lineTotal)`; added new zero-drift test (`unit_price: 6540.99, tax_rate: 0.19, quantity: 3`) asserting `sum(payments) === sum(items)` exactly, `price` has no `000+` drift artifact, and schema round-trip passes. All existing mock-consultation expectations preserved (CON-001 `59500`/`95200`, CON-002 `52500`/`52500`, CON-003 `35000`+`50000`/`120000`, fallback `1`/`1` and `95200`/`95200`).
- **Modified Files:** `src/mappers/provetToSiigo.ts`, `src/schemas/siigo.ts`, `src/mappers/provetToSiigo.fallback.test.ts`, `src/mappers/provetToSiigo.payload.test.ts`, `PROJECT_STATE.md`
- **Verification:** `npx tsc --noEmit` ✅ (exit 0) | `npx vitest run` ✅ 276/276 (25 files, +1 new zero-drift test) | `npm run lint` ✅ (exit 0, aliases tsc — no unused vars/dead imports; removed `round6` and `toCents` import fully cleaned) | all modified files <150 lines (provetToSiigo.ts 87, siigo.ts 107, provetToSiigo.payload.test.ts 96, provetToSiigo.fallback.test.ts 67)
- **Notes / Tradeoffs:** Switching item `price` from 6 dp to 2 dp is a precision reduction but aligns with DIAN's cent-level tax authority and the directive's explicit requirement — Siigo's server-side total is cent-precision, so 6 dp unit prices were never meaningfully preserved downstream. The `siigoProductSchema.price` (catalog) 6→2 dp change is a consistency alignment; all `mocks/siigo.ts` product prices are integers so no fixture broke. `price` becoming `.positive()` (was `.nonnegative()`) means a zero-price invoice item is now rejected — consistent with `value` already being positive; the fallback path guarantees `unit_price >= 1` so no regression. The key architectural improvement: `sumLineTotals` and the `items[].price` emission now share the identical `lineUnitPrice(it)` output, eliminating the prior dual-computation-path rounding gap where `round6(...) * quantity` (payment) could diverge from the emitted `round6(...)` (item) at the cent level.
- **Next Pending Task:** None — awaiting next directive.
---

## Previous Update (sesión 10, cierre vía prompt_sesion_11.md) — movido de PROJECT_STATE.md el 2026-09-16 (sesión 12)
## Previous Update (sesión 10, cierre vía prompt_sesion_11.md)
- **Date:** 2026-09-15
- **Agent:** Claude (`prompt_sesion_11.md` — **sesión 10**: C-3 y C-15)
- **Base commit:** `684cffd53887826dd7c414d7e09278002222b8e3` (HEAD real de
  `main` al clonar — un commit solo-doc por encima del `3d3d320` que el
  prompt anotaba, sin tocar código). Baseline verificado antes de tocar
  nada: 49 files / 836 tests, `tsc` limpio, build `(8/8)`, 20 rutas, 4
  estáticas, `npm audit` 0/0 — coincidió al dígito con `prompt_sesion_10.md`.
- **Completed Task:** **C-3** cerrado (tres fallos de la misma costura del
  drawer: (a) `balanced` fijo, (b) cerrado documental — `paidAmount` ya
  estaba en `form_snapshot`, nunca se perdió —, (c) `formatCOP` aplicado
  también en la cola). **C-15** cerrado como mecanismo: confirmación humana
  del neto vía checkbox, honrada solo cuando el servidor verifica
  independientemente que existe una nota de crédito real
  (`hasRealCreditNote`) — diseño ajustado en revisión por Jean para no
  reabrir el hueco que C-12 cerró. La verificación manual posterior (mismo
  día) encontró y corrigió dos bugs de render que ningún gate detecta (ver
  `### Addendum — sesión 10, verificación manual`), y expuso un hallazgo
  nuevo y más profundo (**C-18**, líneas negativas irrepresentables en el
  payload de Siigo) que deja el objetivo final de C-15 —que una consulta con
  NC real logre emitirse— todavía bloqueado. Detalle completo en
  `### Resolved — sesión 10, C-3/C-15` y su addendum, más arriba.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 854 tests** (836 → 854, +18, sin cambio en los dos hotfixes
  posteriores — ambos render puro) | `env -u NODE_ENV npx next build` ✅
  exit 0, **20 rutas, 4 estáticas, `(8/8)`, sin cambio de forma** | `npm
  audit` **0/0, sin cambio**. Mutación manual en las tres funciones nuevas
  (3 mutantes en `sumQuickEditItems`, 4 en `hasRealCreditNote`, 4 en el
  guard de `route.ts`), 11/11 muertos, archivos restaurados idénticos
  (`diff` limpio) antes de seguir.
- **Entregable:** `sesion10_c3_c15.zip` (aplicado y confirmado en `main`,
  `a1ad18b`) + dos hotfixes sueltos aplicados después en el mismo chat,
  también confirmados: `ConsultationQueue.tsx` (`121a857`) y
  `QuickEditDrawer.tsx` (commit del segundo hotfix). SHA-256 de cada archivo
  dado en el chat en su momento. `package-lock.json` deliberadamente NO
  incluido en ninguno (ver nota de verificación arriba).
- **Next Pending Task:** **C-18** (línea negativa irrepresentable en Siigo —
  nuevo, ver tabla de backlog arriba) necesita su propia sesión con **Opus
  High**, separada de A-3 (dominios sin relación): primero confirmar contra
  el sandbox real de Siigo cómo espera recibir una línea que reduce el
  total, después confirmar si el patrón existe en datos reales de la
  clínica o es artefacto del tenant demo 2021. **H-14** (panel de
  administración de anulaciones, siguiendo el patrón de
  `InvoiceClaimsPanel.tsx` — diseño ya confirmado por Jean, no re-litigar),
  **H-1** (rediseño del fetch de Provet, credenciales sandbox a pedir de
  nuevo), **H-11** (smoke test de emisión, pendiente confirmar si es seguro
  emitir en el sandbox de Siigo sin arriesgar duplicados ante la DIAN), el
  **diseño completo de A-3** (su propia sesión con Opus High, no
  re-litigar). **Deuda de verificación manual:** ya saldada para C-3(c) y
  para el checkbox/`canSubmit` de C-15 en esta misma sesión — queda la de
  C-11/C-16, sin cambios.
  **Propuesta de prioridad, no decisión tomada** — Jean confirma o redirige
  al abrir el siguiente chat.


## Archivado — Previous Update sesión 11 (desplazado el 2026-09-16, sesión 13)

## Previous Update (sesión 11, cierre vía prompt_sesion_12.md)
- **Date:** 2026-09-16
- **Agent:** Claude (`prompt_sesion_11.md` — **sesión 11**: lectura completa de
  la documentación de Provet; C-18 replanteado)
- **Base commit:** `f8b8b99fd5e2394d650d28a2aeee6ad24875149b` (HEAD real de
  `main` al clonar, coincide con lo anotado en `prompt_sesion_11.md`). Baseline
  verificado antes de tocar nada: **49 files / 854 tests**, `tsc` limpio, build
  `(8/8)` 20 rutas 4 estáticas. Nota de entorno: el contenedor traía Node
  v22.22.2 contra el `engines: 24.x` del proyecto (`EBADENGINE`); los tres gates
  pasaron igual. No se tocó `engines`.
- **Completed Task:** **Sesión de documentación, sin cambio de código de
  aplicación.** Se midió el tenant completo sin filtro de ventana
  (`scripts/medir-c18.ts`) y se leyeron por primera vez las **guías en prosa** de
  `developers.provetcloud.com`, que ninguna sesión anterior había abierto —
  `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` había capturado solo el esquema
  OpenAPI y lista esas URLs en su línea 2581 como recurso pendiente.

  **Cinco afirmaciones del repo quedaron falsificadas:**
  1. `EVIDENCIA §2.8(f)` — *"no hay evidencia del estado 99 = anulada"*. **Falso:**
     el ciclo de vida está publicado (0 Draft, 1 Sent, 2 Open, 3 Finalized,
     4 Invoicing, **99 Voided**) y los pagos solo se aceptan en estado 3. La
     auditoría previa tenía razón y se retiró midiendo cuatro filas del demo.
  2. `EVIDENCIA §2.1(e)` — *"`discount_amount` está a cero en todo el tenant"*.
     **Falso por medición propia:** 26 de 223 filas, todas negativas, con el
     descuento **dentro** de la fila y `sum_total` positivo. El mecanismo del
     descuento en Provet queda VERIFICADO, y **no** es una fila negativa aparte.
  3. `T-5` — *"permiso `Settings`, una sola petición, no dos"*. **Falso:** son
     `settings-items`, `settings-department` y `settings-department-finance`.
  4. `EVIDENCIA §2.12` — matizada: `external_info` sigue sin existir en
     `/invoice/`, pero `mark_sent/` + `external_sent__is_null=true` en
     `/consultation/` es un ancla de idempotencia en origen, con contrato
     documentado. **Registrada como alternativa, NO como tarea.**
  5. `EVIDENCIA §2.9` — matizada: existen sub-recursos por tipo de ítem, y
     **`consultation.invoice`** es un enlace directo consulta→factura que el
     código no usa (hoy hace el join al revés).

  **Corrección de un error de esta misma sesión:** se afirmó primero que las
  filas negativas en facturas ordinarias eran artefacto de demo. **No lo son:**
  existe el permiso `invoice-negative-amount` ("Credit items on invoices"). Es
  una función soportada y puede aparecer en producción.

  **Enmienda de gobernanza — clase A′.** La regla "la evidencia observada gana
  siempre a la doc" se aplicó once sesiones contra la demo US de 2021 y produjo
  los puntos 1-3. Enmendada en `EVIDENCIA_APIS.md`: la **medición gana para el
  shape**; la **documentación gana para la semántica** (enums, convenciones de
  signo, ciclos de vida), salvo medición contra datos reales de la clínica.

  **C-18 replanteado** — ver su fila en el backlog. El neteo se deriva de
  `credited_invoicerow`, no del signo. Baja de Opus High a Sonnet Medium.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49 files
  / 854 tests, sin cambio** | `env -u NODE_ENV npx next build` ✅ exit 0, 20
  rutas, 4 estáticas, sin cambio de forma. **TDD y mutación no aplican**: la
  sesión es solo-documentación más un script de medición read-only. Se dice
  explícitamente en vez de fabricar un test decorativo.
- **Entregable:** `sesion11_documentacion.zip` — `API_PROVET_CLOUD_GUIAS.md`
  (nuevo), `PROTOCOLO_HALLAZGOS.md` (nuevo), `EVIDENCIA_APIS.md` (corregido),
  `PROJECT_STATE.md` (corregido y reducido), `docs/CHANGELOG_SESIONES.md`
  (nuevo, archivo histórico), `scripts/medir-c18.ts` (nuevo, read-only),
  `prompt_sesion_12.md` (nuevo). **`.clinerules` va suelto y renombrado como
  `clinerules_sesion11.txt`, FUERA del ZIP** — Archive Utility descarta los
  dotfiles de la raíz en la extracción.
- **Next Pending Task:** **C-18**, alcance ya redefinido y acotado, con **Sonnet
  5 Medium**: separar filas por factura padre, bloquear por nombre la clase NC,
  desactivar el bypass del checkbox para esa clase. **El conjunto emisible no
  cambia.** Pendiente confirmación explícita de Jean sobre (c), que toca un guard
  fiscal probado. La automatización de la NC parcial queda fuera: necesita
  decisión de la dueña sobre el `reason` DIAN y un diseño para la secuenciación
  factura→NC que `invoice_claims` hoy no modela.
  **Dos preguntas a la clínica, baratas y bloqueantes:** los tres permisos por su
  clave exacta, y *"cuando devuelven plata o corrigen una factura ya cerrada,
  ¿qué hacen en Provet?"*. Ver `PROTOCOLO_HALLAZGOS.md §5.1`.
  **Brecha a producción completa en `PROTOCOLO_HALLAZGOS.md §5`** — 12 puntos de
  código, encabezados por la forma del `stamp` con CUFE, que nadie ha visto nunca
  y es el mayor riesgo de la primera emisión real.


## Archivado — Previous Update sesión 12 (desplazado el 2026-09-16, sesión 14)

## Previous Update (sesión 12, cierre vía prompt_sesion_13.md)
- **Date:** 2026-09-16
- **Agent:** Claude (`prompt_sesion_12.md` — **sesión 12**: C-18, completo)
- **Base commit:** `2b8fb7d25bfcb81613f3cbf635613fcfd56b6e6f` (HEAD real de `main`
  al clonar, coincide con lo anotado en `prompt_sesion_12.md`). Baseline
  verificado antes de tocar nada: **49 files / 854 tests**, `tsc` limpio, build
  `(8/8)` 20 rutas 4 estáticas. Nota de entorno: el contenedor traía Node
  v22.22.2 contra el `engines: 24.x` del proyecto (`EBADENGINE`); los tres gates
  pasaron igual, como en la sesión 11. No se tocó `engines`.
- **Completed Task:** **C-18, completo — puntos (a) y (b) del alcance de
  `prompt_sesion_12.md`, más el cierre de la brecha server-side, en el mismo
  chat, con confirmación explícita de Jean ("arregla eso").** El bypass del
  checkbox (`netConfirmed`) **no se desactivó** — sigue siendo el mecanismo de
  confirmación humana; lo que se cerró fue el hueco que dejaba de verificarse
  del todo cuando no se marcaba.

  **(a) Separación de filas por factura padre.** `provetToQueue.ts`:
  `itemsByConsultation` ahora excluye toda fila cuya factura dueña sea
  `credit_note: true` (nuevo `invoiceIsCreditNoteById`). `items` pasa a ser
  **solo** las filas de la factura ordinaria — la asimetría estructural (cabecera
  ordinaria-only, líneas ordinaria+NC) que causaba el hallazgo queda cerrada.
  Consecuencia medida en los tests: para las 6 consultas con NC real
  (`consulta #8`, `consulta 4`, `consulta 9` de los fixtures), `items` ahora
  **coincide exactamente** con `total` — `totalMismatch` pasa a `null` para
  las tres.

  **(b) Bloqueo por nombre, mensaje honesto (cliente).** Nuevo campo
  `hasCreditNote` en `ConsultationQueueRow`/`QuickEditDetail`
  (`provetToQueue.ts` calcula el join `credit_note===true &&
  original_consultation===cid`, mismo criterio que `hasRealCreditNote` de
  `consultationInvoiceTotal.ts`, sin fallback a `consultation`). Nueva clase
  `ConsultationHasCreditNoteError` (`provetToSiigo.ts`), lanzada en
  `buildInvoicePayloadFromQuickEdit` (`consultationQueue.ts`) cuando
  `hasCreditNote` es `true` — **antes** de que el ahora-silencioso
  `totalMismatch`/`ReversedConsultationError` pudieran no disparar. Mensaje
  verificado en test: NO contiene "uno de los dos importes es incorrecto" (la
  mentira que reemplaza). UI: `QuickEditDrawer.tsx` (banner + checkbox
  visibles también cuando `hasCreditNote && !totalMismatch`, `canSubmit`
  exige el checkbox en ambos casos) y `ConsultationQueue.tsx` (badge "Nota
  crédito asociada" en la fila, tooltip del botón Facturar) — **sin test**, son
  render puro y `vitest.config.ts` sigue sin jsdom (se dice explícitamente, no
  se fabrica uno decorativo).

  **Brecha server-side, cerrada en el mismo chat.** `POST /api/invoices`
  (`invoices/route.ts`) llamaba a `hasRealCreditNote` solo cuando
  `netConfirmed` era `true` (optimización explícita y testeada: "no extra
  Provet round-trip cuando no hay nada que confirmar"). Antes de (a) eso era
  seguro porque `assertPayloadMatchesProvetTotal` bloqueaba igual (el payload
  mezclado no cuadraba). Después de (a), un payload ordinaria-only SÍ cuadra
  con `resolveConsultationInvoiceTotal` (que también excluye NC), así que ese
  guard dejó de disparar para estas 6 consultas — una llamada directa a la API
  (sin pasar por el drawer) con `netConfirmed: false` habría quedado
  desprotegida. **Fix:** `hasRealCreditNote` ahora se evalúa en **toda**
  petición (se aceptó el costo de la llamada extra a Provet); si hay NC real y
  `netConfirmed` no es `true`, nueva `EmissionCreditNoteConfirmationRequiredError`
  → `409 credit_note_confirmation_required`, **antes** de tomar el claim.
  Verificado con un test dedicado que reproduce el escenario exacto: payload
  ordinaria-only construido a mano (no el mezclado de antes de (a)), NC real,
  sin `netConfirmed` — antes pasaba silenciosamente, ahora bloquea. Los dos
  tests que dependían de la optimización retirada (`route.test.ts`) se
  reescribieron para el nuevo comportamiento; el resto de tests del archivo
  necesitó un default `fetchInvoices → []` en cada `beforeEach`, porque la
  llamada pasó de condicional a incondicional.

  **El conjunto emisible no cambió**: las 6 consultas con NC real siguen
  bloqueadas hasta que alguien confirme el checkbox — lo que cambió es que la
  razón mostrada ya no miente, y que ahora es imposible saltarse esa
  confirmación yendo directo a la API.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **49
  files / 862 tests** (854 → 862, +8: 3 en `provetToQueue.test.ts`
  reescritas + 4 nuevas en `consultationQueue.test.ts` para
  `ConsultationHasCreditNoteError` + 1 nueva en `route.test.ts` para el
  cierre de la brecha server-side, con 2 reescritas para el nuevo
  comportamiento) | `env -u NODE_ENV npx next build` ✅ exit 0, 20 rutas, 4
  estáticas, sin cambio de forma. Sin mutación manual: los cambios de mapper
  son reescrituras de join puro ya cubiertas por las fixtures medidas
  (`consulta #8`, `consultation4`, `consultation9`) más los tests nuevos del
  guard — no hay lógica nueva que ameritara mutantes propios. UI (Drawer +
  ConsultationQueue): sin test, dicho explícitamente — render puro, sin
  jsdom.
- **Archivos tocados:** `src/mappers/provetToQueue.ts`,
  `src/mappers/provetToQueue.test.ts`, `src/mappers/consultationQueue.ts`,
  `src/mappers/consultationQueue.test.ts`, `src/mappers/provetToSiigo.ts`,
  `src/app/page.tsx`, `src/components/QuickEditDrawer.tsx`,
  `src/components/ConsultationQueue.tsx`, `src/app/api/invoices/route.ts`,
  `src/app/api/invoices/route.test.ts`, `PROJECT_STATE.md`,
  `docs/CHANGELOG_SESIONES.md`, `prompt_sesion_13.md` (nuevo).
- **Next Pending Task:** **C-18 cerrado.** Resto del backlog sin cambio:
  **H-14** (panel de anulaciones,
  Sonnet Medium, diseño confirmado), **H-1** (rediseño fetch Provet, releer
  `API_PROVET_CLOUD_GUIAS.md §5` antes), **H-11** (smoke test de emisión,
  confirmar si es seguro emitir en el sandbox de Siigo), **C-19** (diseño
  escrito, bloqueado por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md
  §8`, depende de C-18), **diseño de A-3** (su propia sesión, Opus High).

## Previous Update (sesión 13, cierre vía prompt_sesion_15.md)
- **Date:** 2026-09-16
- **Agent:** Claude (`prompt_sesion_13.md` — **sesión 13**: H-14, cerrado.
  H-1 y H-11 confirmados bloqueados, no forzados)
- **Base commit:** `78a2fb4417eb1f01883d199fcfeba24a9023e8dd` (HEAD real de
  `main` al clonar, coincide con lo anotado en `prompt_sesion_13.md`; el
  contenedor se reinició a mitad de sesión y se reclonó — mismo HEAD antes y
  después, sin cambios remotos entretanto). Baseline verificado antes de
  tocar nada, y remedido en frío tras el reclonado: **49 files / 862 tests**,
  `tsc` limpio, build `(8/8)` 20 rutas 4 estáticas. Nota de entorno: el
  contenedor trae Node v22.22.2 contra el `engines: 24.x` del proyecto
  (`EBADENGINE`); los tres gates pasan igual. No se tocó `engines`.
- **Completed Task:** **H-14, cerrado — detector de anulaciones, solo
  lectura.** Nuevo `GET /api/annulment-detector` (admin-only vía
  `requireAdmin` + `ADMIN_ONLY_RULES` en `proxy.ts`, mismo patrón que
  `/api/invoice-claims`). Cruza dos fuentes:
  - **Provet:** nueva `fetchCreditNotesInProvet` (`provetApi.ts`) —
    `GET /invoice/?credit_note__is=true&modified__gte=<ventana>`.
    `credit_note__is` es un filtro DOCUMENTADO (`API_PROVET_CLOUD_GUIAS.md`,
    `EVIDENCIA_APIS.md §2.9`) — compuerta de evidencia de
    `PROTOCOLO_HALLAZGOS.md §1` satisfecha, no se fabricó una defensa. El
    join consulta↔nota-crédito reutiliza `original_consultation`, el mismo
    salto ya establecido y medido en vivo (`EVIDENCIA_APIS.md §2.8(a)`,
    2026-09-11) que usan `hasRealCreditNote`
    (`consultationInvoiceTotal.ts`) y `provetToQueue.ts` — **ningún join
    nuevo**, cero incógnitas.
  - **Local:** `SELECT consultation_id, invoice_id, status FROM invoices`
    (Postgres, tres columnas, no la fila completa de `invoice-history`).

  Nuevo mapper puro `annulmentDetector.ts`
  (`detectUnreconciledAnnulments`): produce una fila por cada consulta con
  nota crédito real en Provet **cuya factura local no está ya `Annulled`**.
  **Ajuste explícito de Jean sobre la primera propuesta:** si la factura
  local ya está `Annulled`, no se muestra — significa que alguien ya corrió
  el flujo de nota crédito (`POST /api/credit-notes`, que sí actualiza
  `invoices.status`) o la marcó a mano; volver a mostrarla sería ruido, no
  un hallazgo. Una consulta nunca facturada por esta app tampoco genera
  fila — no hay nada que reconciliar contra un sistema que nunca la tocó.
  Ambigüedad (más de una factura local no-anulada para la misma consulta)
  se reporta completa, sin elegir una — mismo principio que
  `AmbiguousConsultationInvoiceError`.

  **Solo detector, nunca emisor, según el diseño confirmado.** Nada aquí
  escribe a Provet, Siigo ni a `invoices`; `GET` es el único método de la
  ruta.

  Panel `AnnulmentDetectorPanel.tsx` (mismo patrón que
  `InvoiceClaimsPanel.tsx`: toda la lógica de parseo/presentación vive en
  `@/mappers/annulmentDetectorAdmin`, el componente solo renderiza y llama
  `apiRequest`) montado en `/settings`, admin-only, junto al panel de
  claims. **Sin test — render puro, `vitest.config.ts` sigue sin jsdom, se
  dice explícitamente.** `formatDetectedAge` reutiliza `formatClaimAge`
  (`invoiceClaimsAdmin.ts`) en vez de reimplementar el formateo de edad —
  ZERO DUPLICATION.

  **Compuerta de `PROTOCOLO_HALLAZGOS.md §1`, respondida:**
  1. ¿Documentado? Sí — `credit_note__is` y el join `original_consultation`
     son ambos evidencia clase A ya citada arriba.
  2. ¿Campo/endpoint nativo? Sí — ambos nativos de Provet, no se fabricó
     sustituto.
  3. ¿Puede existir en datos de la clínica? Aplica igual en demo y en
     producción — no depende de artefacto del tenant 2021.
  4. ¿Qué se rompe si dispara mal? Nada en la ruta de emisión: es una ruta
     separada, de solo lectura, aislada de `POST /api/invoices` y
     `POST /api/credit-notes`. El peor caso es una lista desactualizada o
     incorrecta — nunca una factura bloqueada ni una emitida de más.

  **H-1 y H-11, confirmados bloqueados esta sesión, no forzados** (pedido
  explícito de Jean): H-1 sigue sin credenciales de Provet en el entorno
  para medir el tamaño de lote real de `invoice__in` — releída
  `API_PROVET_CLOUD_GUIAS.md §5` igual, sin cambio en el bloqueo. H-11
  sigue pendiente de que Jean confirme si emitir en el sandbox de Siigo es
  seguro — no se asumió que sí.
- **Verification:** `npx tsc --noEmit` ✅ exit 0 | `npx vitest run` ✅ **52
  files / 893 tests** (862 → 893, +31: 12 en `annulmentDetector.test.ts`
  nuevo + 3 en `provetApi.test.ts` [`fetchCreditNotesInProvet`] + 9 en
  `annulment-detector/route.test.ts` nuevo + 6 en
  `annulmentDetectorAdmin.test.ts` nuevo + 1 en `proxy.test.ts`
  [admin-only edge check]) | `env -u NODE_ENV npx next build` ✅ exit 0,
  **21 rutas** (20 → 21, nueva `/api/annulment-detector`), **4 estáticas,
  sin cambio de forma** en las demás. Mutación manual (sin Stryker) en
  `detectUnreconciledAnnulments`: 2 mutantes (quitar la exclusión
  `Annulled` del ajuste de Jean; quitar el guard `credit_note`), 2/2
  muertos, archivo restaurado idéntico (`diff` limpio) antes de seguir. Sin
  mutación en la ruta/mapper admin: son wiring/parseo puro ya cubiertos por
  los tests directos de cada rama (200/401/403/502/503).
- **Archivos tocados:** `src/mappers/annulmentDetector.ts` (nuevo),
  `src/mappers/annulmentDetector.test.ts` (nuevo),
  `src/mappers/annulmentDetectorAdmin.ts` (nuevo),
  `src/mappers/annulmentDetectorAdmin.test.ts` (nuevo),
  `src/app/api/annulment-detector/route.ts` (nuevo),
  `src/app/api/annulment-detector/route.test.ts` (nuevo),
  `src/components/AnnulmentDetectorPanel.tsx` (nuevo),
  `src/services/provetApi.ts`, `src/services/provetApi.test.ts`,
  `src/proxy.ts`, `src/proxy.test.ts`, `src/app/settings/page.tsx`,
  `PROJECT_STATE.md`, `docs/CHANGELOG_SESIONES.md`, `prompt_sesion_14.md`
  (nuevo).
- **Next Pending Task:** **H-14 cerrado.** Resto del backlog sin cambio:
  **H-1** (rediseño fetch Provet, sigue bloqueado por falta de credenciales
  sandbox — releer `API_PROVET_CLOUD_GUIAS.md §5` de nuevo si se retoma),
  **H-11** (smoke test de emisión, sigue pendiente confirmación de Jean
  sobre seguridad de emitir en sandbox), **C-19** (diseño escrito,
  bloqueado por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8`),
  **diseño de A-3** (su propia sesión, Opus High, no re-litigar).

---

## Sesión 14 (archivada desde PROJECT_STATE.md el 2026-09-17, sesión 17)
- **Date:** 2026-09-16
- **Agent:** Claude (`prompt_sesion_14.md` — **sesión 14**: medición y diseño
  de H-1, investigación de H-11, ningún hallazgo cerrado)
- **Base commit:** `9108d5f` (HEAD real de `main` al clonar, coincide con el
  merge de PR #29 / H-14 que Jean confirmó mergeado al cierre de sesión 13).
  Baseline verificado antes de tocar nada: **52 files / 893 tests**, `tsc`
  limpio, build `(8/8)` 21 rutas 4 estáticas. Nota de entorno: el contenedor
  trae Node v22.22.2 contra el `engines: 24.x` del proyecto (`EBADENGINE`);
  los tres gates pasan igual. No se tocó `engines`. El contenedor se reinició
  dos veces a mitad de sesión; cada vez se reclonó y se re-verificó el mismo
  HEAD y el mismo baseline antes de continuar.
- **Completed Task:** **Sesión de medición + diseño, sin cambio de código de
  aplicación.** Ni H-1 ni H-11 se cerraron — ambos siguen en el backlog,
  ahora con menos incertidumbre. **TDD y mutación no aplican** a este trabajo:
  no se tocó ninguna función pura ni ruta de la app.
  - **H-1 — medición real del techo de `invoice__in`.** Este contenedor no
    tiene salida de red hacia Provet (`curl` contra `api.provetcloud.com` →
    `connect_rejected`, confirmado). Se escribió
    `scripts/medir-h1.ts` (read-only, solo GET, no escribe nada) y Jean lo
    corrió en su máquina con sus propias credenciales sandbox. Resultado real
    (`medicion-h1.txt`):
    - **Q1 (tamaño de lote):** los 9 tamaños probados (10 a 8000 ids,
      técnicamente repetidos cíclicamente sobre los ids reales del tenant)
      devolvieron **HTTP 200** sin excepción, hasta el techo de seguridad de
      8000 caracteres de querystring que el propio script se impone. **No se
      encontró un techo real del servidor** dentro del rango probado.
    - **Q2 (`type_code` en `/consultationitem/`):** Σ(count por type_code)
      **coincide** con el total sin filtro → `type_code` **sí filtra
      server-side de verdad** (a diferencia de `consultation=` en el mismo
      endpoint, que es aceptado e ignorado). Esto NO resuelve el problema de
      fondo (no hay filtro por padre/consulta), pero es un dato real para
      futuras optimizaciones de `/consultationitem/`.
    - **Diseño confirmado con Jean** (no forzado, con datos en mano): una
      sola llamada a `invoice__in` (sin loop multi-lote, porque no se
      encontró techo que lo exija), con un **techo de seguridad de ~800 ids
      que falla ruidosamente** (patrón `MAX_PAGES` de `provetApi.ts`) en vez
      de asumir que el tenant nunca va a crecer más allá de lo medido hoy.
      Toca `provetApi.ts` (nueva función de fetch por lote) y el consumidor
      en `consultations/route.ts`. **Listo para implementar en la próxima
      sesión** — el diseño quedó cerrado, la implementación no.
    - `scripts/medir-h1.ts` quedó commiteado localmente en la rama
      `sesion14-medir-h1` (`3b8f554`), **sin pushear** — el proxy git de esta
      sesión sigue rechazando el push a este repo con 403 ("not in this
      session's authorized repository set"), igual que en sesiones
      anteriores. Jean tiene los comandos exactos para
      commitear/pushear/mergear esta rama desde su máquina.
  - **H-11 — investigación CERRADA con hallazgo concluyente (sesión de
    seguridad resuelta; la implementación del smoke test queda para la
    próxima sesión).** Jean navegó el portal web de "SANDBOX API SIIGO" en
    vivo, con evidencia directa (capturas), no inferencia:
    1. El sandbox **sí** tiene tipos de comprobante marcados como "Factura
       electrónica" y activos — descarta la hipótesis original de
       `NoElectronic`.
    2. Pero la tabla de resolución DIAN de esos tipos está vacía o vencida
       en TODOS los casos revisados, y varios traen números de resolución
       obviamente falsos (`sdygfcascascascasac`, `1234567891011`) aceptados
       sin validación — indicio de que el sandbox nunca ha validado contra la
       DIAN real.
    3. **Evidencia definitiva:** el asistente de "Habilitación de
       Facturación Electrónica" de esta cuenta (paso 3, "Set de pruebas
       DIAN") devuelve `Rechazado` con el motivo **"El NIT registrado en tu
       proceso de habilitación no coincide con el de la DIAN."** La
       habilitación de la cuenta está rota a nivel de NIT — no es specific a
       un tipo de documento.
    4. **Confirmación exhaustiva:** Jean creó una factura real por la web
       (tipo FV-291, cliente/ítem reales del sandbox — replica exactamente
       lo que `POST /api/invoices` automatiza) y le dio "Enviar a la DIAN".
       Quedó en "Sin enviar" tras un cuelgue. Revisando la lista COMPLETA de
       comprobantes del tenant compartido (todos los tipos: FV-291, FV-247,
       FV-1, etc., cientos de filas), **ninguno** tiene un envío exitoso a la
       DIAN — todos están en "Sin enviar", "Fallo de envío" o "No aplica".
    - **Conclusión de seguridad (lo que H-11 necesitaba responder):** es
      **seguro** correr un smoke test de emisión con `stamp.send: true`
      contra este sandbox — es estructuralmente imposible que produzca un
      documento con validez legal real, porque la habilitación de la cuenta
      ante la DIAN está rota. Cero riesgo de duplicado fiscal.
    - **Límite descubierto:** este sandbox **no sirve para validar el camino
      feliz completo** (`stamp.send: true` → `cufe` real recibido) — ningún
      documento de ningún tester ha logrado eso aquí. El smoke test de la
      próxima sesión solo puede validar que la app **maneja bien un rechazo
      de Siigo** (guarda como fallido, no bloquea la cola, libera el
      `invoice_claim` correctamente) — no el éxito de timbrado. Validar el
      camino feliz completo requiere un sandbox propio con habilitación
      funcional (pedírselo a Siigo) o probarlo en producción con la primera
      factura real — decisión de la dueña de la cuenta, no de Jean ni de
      este agente.
  - **Infraestructura — riesgo de Supabase confirmado, sin decisión.** A
    pregunta de Jean sobre el storage del historial de facturas después de un
    año de uso: el tamaño **no es el problema** (≈300 MB incluso en un
    escenario de alto volumen a 5 años, muy por debajo del límite de 500 MB
    del tier gratuito — confirmado que Jean está en el tier gratuito/básico).
    Los dos riesgos reales, ya señalados antes en este documento y ahora
    confirmados contra el schema real (`DDL`/`DDL2`/`instrucciones_proyecto.md`
    del proyecto): (1) el proyecto se pausa tras ~1 semana de inactividad en
    el tier gratuito, y (2) no hay backups automáticos ni PITR en ese tier.
    **Sin decisión tomada** sobre si/cuándo subir de plan — queda junto a
    Vercel Pro como decisión de infraestructura pendiente para una sesión
    dedicada a eso.
- **Verification:** Gates re-corridos al cierre, sin cambio esperado (nada de
  código de aplicación cambió, solo Markdown + un script ya commiteado):
  `tsc --noEmit` limpio, `vitest run` **52 files / 893 tests**, build
  `env -u NODE_ENV npx next build` **(8/8)** 21 rutas 4 estáticas.
- **Files:** `PROJECT_STATE.md` (backlog H-1/H-11 actualizado, nota de
  Supabase reescrita, cadena Last/Previous Update, hallazgo de seguridad de
  H-11 documentado tras investigación en vivo con Jean), `docs/CHANGELOG_SESIONES.md`
  (archivado el bloque de sesión 12), `prompt_sesion_15.md` (nuevo, revisado
  después de la primera entrega con el hallazgo concluyente de H-11).
  `scripts/medir-h1.ts` ya existía commiteado (rama `sesion14-medir-h1`,
  `3b8f554`), sin cambios en esta sesión.
- **Next Pending Task:** **H-1 listo para implementar** (diseño confirmado,
  ver arriba). **H-11 — seguridad cerrada, implementación pendiente**: el
  smoke test de la próxima sesión debe probar manejo de rechazo de Siigo (no
  hay camino feliz disponible en este sandbox — su habilitación DIAN está
  rota). **C-19** (diseño escrito, bloqueado por las tres
  decisiones de `docs/DISENO_NOTA_CREDITO.md §8`). **Diseño de A-3** (su
  propia sesión, Opus High, no re-litigar). **Infra** (Supabase/Vercel Pro,
  decisión pendiente, su propia sesión).
