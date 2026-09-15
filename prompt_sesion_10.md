# Sesión 10 — C-3+C-15, H-14, o lo que Jean priorice (ya no hay decisiones pendientes)

> Escrito el 2026-09-15 al cerrar `prompt_sesion_9.md`, y actualizado el mismo
> día con las confirmaciones que Jean dio después de aplicar el entregable.
> Entregable `sesion9_c17_h18.zip` (C-17, H-18) aplicado con **push directo a
> `main`** (sin PR esta vez — distinto del flujo habitual de PR + "Create a
> merge commit" de las sesiones anteriores; confirmar con Jean al abrir el
> chat si eso fue una excepción puntual o si el flujo cambió). **`main` tiene
> el HEAD `3d3d320ee24c2e4972448d9bea4e0306b8067f66`.** Gates verificados en
> ese HEAD, del lado de Jean: `tsc` exit 0 · **49 files / 836 tests** ·
> `next build` exit 0 `(8/8)`, 20 rutas, 4 estáticas, sin el aviso de
> deprecación de `middleware` · `npm audit` sin cambio. **Confirmar el HEAD
> real y remedir el baseline al clonar** — no asumir que sigue en ese commit
> sin haberlo visto.

## Sobre el nombre de este archivo

Igual que los anteriores: `prompt_sesion_10.md` es el décimo prompt de chat
generado, no una etiqueta de fase del proyecto. La referencia válida de
alcance es la columna `#` del backlog consolidado de `PROJECT_STATE.md` — ver
`### Nombres de sesión vs. alcance — leer antes de renumerar nada`.

**La sesión anterior (`prompt_sesion_9.md`) cerró los dos únicos hallazgos
sin bloqueo externo, ambos con Sonnet 5 Medium:**

- **C-17** — cerrado con fix: quitado `.default(0)` de `sum_total` en
  `provetInvoiceRowRawSchema`. Medido en vivo contra el sandbox real de
  Provet (223 invoicerows del mismo tenant citado en `provetApi.ts`): **0
  filas vienen sin la clave** — el cambio no afecta ningún dato existente.
- **H-18** — cerrado con fix: las líneas de obsequio (`sum_total: 0`, siempre
  el mismo ítem — PureVax DH2PP Vaccine) ahora se representan en Siigo como
  `price: 0` + `tax_base` + `taxpayer: "Company"` en vez de descartarse.
  **`tax_base` sale del precio de lista del producto Siigo mapeado** —
  diseño confirmado explícitamente por Jean, no inferido, porque Provet no
  trae ningún valor de referencia para lo regalado (medido: `price`,
  `price_with_vat` y `sum_total` están los tres en 0 en las 10 filas reales).
  Si el producto mapeado no tiene un único precio configurado,
  `MissingGiftTaxBaseError` bloquea la emisión de esa línea en vez de
  adivinar un número.

Detalle completo de ambos en `### Resolved — sesión 9, C-17/H-18` de
`PROJECT_STATE.md`.

## Decisiones que Jean ya tomó al cerrar la sesión 9 — no volver a preguntar

- **H-14 → panel de administración, no solo log.** Confirmado. Debe seguir
  el mismo lenguaje visual y los mismos patrones de componente que
  `InvoiceClaimsPanel.tsx` — mismo `03_UI_UX_DESIGN_SPEC.md`, no un estilo
  nuevo. Razón registrada: un log que nadie consulta es silencioso en la
  práctica aunque técnicamente no lo sea, y el proyecto ya tiene resuelta la
  arquitectura de "tabla + panel de admin" para este mismo tipo de problema
  (`invoice_claims`) — reusar el patrón, no inventar uno.
- **Preview real disponible, con URL confirmada:**
  `https://fact-elect-3ahdsjdq3-dev-12b1.vercel.app/login`. Rol `admin`
  disponible (`ADMIN_EMAIL=admin@vetclinic.com`; la contraseña la tiene
  Jean, pedírsela de nuevo al abrir el chat — **no quedó guardada en ningún
  archivo del repo ni de memoria, y así debe seguir**). Con esto, C-3+C-15 ya
  no está bloqueado por falta de preview.
- **Vercel sigue en plan Hobby.** T-3 (upgrade a Pro) **no se resolvió** —
  Jean lo va a conversar con la dueña de la clínica al entregar el proyecto.
  No tratar esto como resuelto ni como bloqueante nuevo; sigue exactamente
  como estaba.
- **Credenciales sandbox de Provet y Siigo:** Jean confirmó que las tiene a
  mano. **No se volvieron a pegar en el chat** deliberadamente — pedírselas
  de nuevo si se elige H-1 o H-11, en el momento en que efectivamente hagan
  falta, no antes.
- **P-1…P-6 (credenciales de producción):** todavía no. Jean fue explícito:
  "de momento no" — no ofrecer este bloque como opción hasta que él lo traiga.

## Por qué esta sesión y no otra — sigue siendo una elección real

Con C-17/H-18 cerrados y las confirmaciones de arriba, el backlog **sin
bloqueo externo** quedó así:

| Bloque | Contenido | Estado |
|---|---|---|
| **C-3 + C-15** | Tres fallos de UI en la costura del drawer (`balanced` compara contra el campo equivocado, `paidAmount` no llega al payload, `formatCOP` redondea al mostrar) + confirmación humana del neto cuando hay nota de crédito | **Listo para arrancar** — preview con URL y credenciales admin confirmadas |
| **H-14** | Detector de anulaciones en Provet, panel de administración siguiendo el diseño de `InvoiceClaimsPanel.tsx` | **Listo para arrancar** — diseño decidido (panel, no log) |
| **H-1** | Rediseño del fetch de Provet (`invoice__in`, medir tamaño de lote) | Jean confirmó que tiene las credenciales sandbox de Provet a mano — pedírselas al elegir este bloque |
| **H-11** | Smoke test de emisión autenticado | Jean confirmó que tiene las credenciales sandbox de Siigo a mano, pero H-11 necesita **emitir**, no solo leer — confirmar con Jean si hay forma segura de hacerlo en sandbox sin arriesgar duplicados ante la DIAN antes de asumir que se puede |
| **Diseño completo de A-3** | Epoch de sesión en `credentials_config`, `ALTER TABLE`, revocación real | Reservado para su propia sesión con **Opus High** (confirmado tres veces — sesiones 4, 7 y 8 — no re-litigar) |
| `P-1`…`P-6` | Primera emisión real, captura de nota crédito, CSP fase 2, etc. | Explícitamente **no** para esta sesión — Jean lo dijo directamente al cerrar la sesión 9 |

**Este prompt no elige por Jean.** Con dos bloques ya listos (C-3+C-15 y
H-14), preguntarle cuál prioriza — no asumir que es el primero de la tabla.

**Nota de modelo:** el diseño completo de A-3 usa **Opus 5 High** desde el
arranque, según `Model_Usage` — decisión ya confirmada, no volver a
preguntar. C-3+C-15, H-14 y H-1 son candidatos claros para **Sonnet 5
Medium**: alcance acotado, sin ambigüedad de causa raíz.

## Releer antes de tocar código

- `.clinerules`, `01_PROJECT_REQUIREMENTS.md`, `2_AGENT_WORKFLOW_RULES.md`,
  `03_UI_UX_DESIGN_SPEC.md` — gobernanza, viven en el repo, no se duplican en
  el Project.
- Si el bloque elegido es **C-3 + C-15**: `QuickEditDrawer.tsx`,
  `consultationQueue.ts` (línea ~38, `formatCOP`), y el guion de verificación
  manual pendiente desde C-16/C-11/C-2 (mismo guion, ver `PROJECT_STATE.md`).
  Pedirle a Jean la contraseña de `admin@vetclinic.com` para el preview
  (`https://fact-elect-3ahdsjdq3-dev-12b1.vercel.app/login`) — no quedó
  guardada de la sesión anterior a propósito.
- Si el bloque elegido es **H-14**: releer `InvoiceClaimsPanel.tsx` y la ruta
  `src/app/api/invoice-claims/route.ts` completas antes de diseñar la tabla y
  el panel nuevos — el patrón a seguir ya existe, no se inventa uno.
- Si el bloque elegido es **H-1**: pedirle a Jean las credenciales sandbox de
  Provet (confirmó que las tiene, no las volvió a pegar en el chat anterior)
  y medir `invoice__in` con lotes reales antes de rediseñar nada — no asumir
  un tamaño de lote sin medirlo.
- Si el bloque elegido es **H-11**: confirmar con Jean si hay forma segura de
  probar una emisión real en sandbox sin arriesgar duplicados ante la DIAN
  (aunque sea sandbox, revisar si ese ambiente timbra de verdad) antes de
  pedirle las credenciales.
- Si el bloque elegido es **diseño de A-3**: releer la nota de A-3 en
  `PROJECT_STATE.md` (sesiones 4 y 8) y `sessionCookies.ts`/`jwt.ts`
  completos antes de proponer el esquema. No implementar el `ALTER TABLE`
  sin dárselo a Jean como SQL exacto para correr a mano en Supabase.

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. Si el hallazgo elegido toca un contrato externo (Siigo/Provet) o de
   plataforma (Next.js/Vercel), releer la evidencia real antes de escribir una
   sola línea — no asumir que la descripción del backlog sigue vigente sin
   contrastarla contra el código y la doc actuales.
3. TDD cuando se arregla un bug: primero un test que reproduzca el problema,
   luego el fix. Para cambios de solo-configuración o solo-documentación, TDD
   no aplica — decirlo explícitamente en vez de fabricar un test decorativo.
4. Mutación manual después del fix (sin Stryker, no está configurado) —
   tampoco aplica a cambios de solo-configuración.
5. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`,
   `npx vitest run` completo, `env -u NODE_ENV npx next build`.
6. Entregable: **un solo ZIP** al cerrar el chat, con rutas completas,
   contenido completo de cada archivo, y SHA-256 de cada uno. **Si el
   entregable incluye dotfiles o dotfolders en la raíz** (`.clinerules`,
   `.gitignore`, `.env.example`, `.github/`), van **sueltos y renombrados**,
   fuera del ZIP — Archive Utility los descarta en la extracción.
7. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + sección `Resolved` +
   cadena `Last Update`/`Previous Update`) y escribir `prompt_sesion_11.md`
   para la siguiente — **antes** de dar la sesión por cerrada, no como
   ocurrencia tardía.

**`npm run lint` es un alias de `tsc --noEmit`.** No hay ESLint en el
proyecto. Correrlo como tercer gate no comprueba nada nuevo.

## Leyes que ya costaron caro (siguen vigentes)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
  Lección de C-17: `.default(0)` en `sum_total` convertía "el dato no llegó"
  en "el dato es cero", que son cosas distintas.
- **Un valor que Provet no trae para un negocio (ej. el precio real de un
  regalo) nunca se inventa — se busca en una fuente verificable (el
  catálogo Siigo mapeado) o se bloquea por nombre.** Lección de H-18.
- **No asumir el shape de una respuesta externa (API o schema OpenAPI
  DOCUMENTADO-no-OBSERVADO) sin evidencia real.** Aplicado en H-18:
  `prices[].price_list[]` de Siigo estaba solo documentado (`[DOC]`) hasta
  que se verificó contra `GET /v1/products` real (130 productos, sandbox).
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo (facturas, reconciliaciones, precios de
  catálogo) se falla loud, nunca se adivina cuál es la correcta** —
  precedente sentado en C-12 (sesión 4), reforzado en H-18
  (`MissingGiftTaxBaseError` ante más de un precio configurado).
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard
  fiscal ya probado, sin proponer el diseño primero y esperar confirmación
  explícita de Jean.**
- **Node fijado en 24** (`.github/workflows/ci.yml` + `engines` en
  `package.json`, sesión 6/H-10). Vercel deprecó Node 20 el 2026-10-01 — no
  bajar la versión sin una razón documentada.
- **No confiar en los conteos de `docs/audits/` sin recontar contra el código
  actual** — `docs/audits/` es archivo histórico con afirmaciones
  falsificadas; no se ejecuta nada desde ahí.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable** —
  confirmado en vivo en la sesión 8, no volver a tratarlo como incierto.
- **Credenciales de producción de Siigo/Provet las gestiona la dueña de la
  clínica, no Jean.** Un `GET` de solo lectura con esas credenciales es
  técnicamente inocuo, pero sigue siendo su decisión, no una que este chat
  tome por defecto — confirmar explícitamente cada vez, no asumir que
  "ya se usaron una vez" las deja disponibles de forma permanente.
- **Ninguna credencial (sandbox o producción) se guarda en un archivo del
  repo o en una nota de cierre de sesión.** Se piden en el momento en que
  hacen falta y se usan en el chat, no se persisten. `prompt_sesion_10.md`
  registra que Jean *tiene* las credenciales de Provet/Siigo sandbox, nunca
  los valores.

## Backlog abierto que NO se toca en esta sesión

`P-1`…`P-6` — Jean fue explícito: todavía no. El diseño de A-3 fuera de su
propia sesión dedicada con Opus High. `H-11` sin confirmar primero con Jean
que emitir en el sandbox de Siigo es seguro.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `package.json` → `engines`. Los ZIP se
extraen solos en `~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz,
barra final obligatoria. **Sesión 9 se mergeó con push directo a `main`, sin
PR** — confirmar con Jean si esto es el flujo nuevo o una excepción antes de
asumir cuál usar al cerrar esta sesión.

**Los dotfiles y dotfolders de raíz no van dentro del ZIP** — Archive Utility
los descarta en la extracción. Se entregan sueltos y renombrados, con
instrucción explícita de `cp`/`mkdir -p` al nombre y ruta reales.
