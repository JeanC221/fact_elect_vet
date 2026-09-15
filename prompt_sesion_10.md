# Sesión 10 — C-3+C-15 con preview real, o lo que Jean priorice

> Escrito el 2026-09-15 al cerrar `prompt_sesion_9.md`. Base: entregable
> `sesion9_c17_h18.zip` (C-17, H-18) **todavía no aplicado ni mergeado** —
> Jean lo aplica con `rsync`, corre los tres gates de su lado, y abre PR.
> **`main` sigue en `454dc8bc25c6fa710c906eac3b9739da929e0ded`** hasta que ese
> PR se mergee. Gates verificados en ese HEAD antes de tocar nada: `tsc` exit
> 0 · 49 files / 817 tests · `next build` exit 0 `(8/8)`, 20 rutas, 4
> estáticas · `npm audit` 0/0. **Confirmar el HEAD real al clonar** — si el
> PR de C-17/H-18 ya está mergeado, el HEAD será otro y el baseline de tests
> debe leer 836, no 817; no asumir cuál de los dos sin mirar `git log`.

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

**Credenciales sandbox usadas en la sesión 9 — puede que sigan disponibles:**
Provet (confirmadas, lectura funcionando) y Siigo (confirmadas tras rotar el
`access_key` que traía el correo original de onboarding — el que estaba en
`PROJECT_STATE.md`/notas previas ya no sirve, quedó reemplazado). **No se
investigó** si esto alcanza para desbloquear H-1 (solo necesita lectura) o
H-11 (necesita además poder emitir, no solo leer) — preguntarle a Jean al
abrir el chat si esas credenciales siguen puestas para esta sesión antes de
asumir que el bloqueo sigue en pie tal cual estaba.

## Por qué esta sesión y no otra — sigue siendo una elección real

Con C-17/H-18 cerrados, el backlog **sin bloqueo externo** vuelve a quedar
corto:

| Bloque | Contenido | Por qué podría ir primero |
|---|---|---|
| **C-3 + C-15** | `### Abiertos por la sesión 2` — tres fallos de UI en la costura del drawer (`balanced` compara contra el campo equivocado, `paidAmount` no llega al payload, `formatCOP` redondea al mostrar) + confirmación humana del neto cuando hay nota de crédito | Es lo único que queda abierto de los ocho hallazgos originales de la sesión 2. **Jean confirmó en la sesión 9 que ya hay preview real disponible** — el motivo por el que este bloque venía diferido (falta de preview + guion de verificación manual) puede estar resuelto. Confirmar de nuevo al abrir, no asumir que sigue vigente sin preguntar |
| **H-1** | Rediseño del fetch de Provet (`invoice__in`, medir tamaño de lote) | Bloqueado en sesión 7 por falta de credenciales Provet. La sesión 9 sí tuvo credenciales sandbox de Provet funcionando (solo para lectura, que es todo lo que H-1 necesita) — confirmar si siguen disponibles antes de descartar este bloque |
| **H-11** | Smoke test de emisión autenticado | Bloqueado en sesión 7 por falta de credenciales sandbox. La sesión 9 tuvo credenciales Siigo sandbox funcionando, pero solo se usaron para `GET` — H-11 necesita emitir de verdad. Confirmar con Jean si eso es viable antes de asumir que se puede |
| **H-14** | Detector de anulaciones en Provet — especificado, sin incógnitas técnicas | Sigue bloqueado por una decisión de diseño que Jean no ha tomado: ¿panel admin o solo log? No tomar sin esa decisión primero |
| **Diseño completo de A-3** | Epoch de sesión en `credentials_config`, `ALTER TABLE`, revocación real | Reservado para su propia sesión con **Opus High** (confirmado tres veces — sesiones 4, 7 y 8 — no re-litigar) |
| `P-1`…`P-6` (`### Con credenciales de producción — sesión 6`) | Primera emisión real, captura de nota crédito, CSP fase 2, etc. | Solo viable si para este chat ya hay credenciales de producción de Siigo/Provet — **ojo:** en la sesión 9 Jean usó credenciales de producción reales de la veterinaria para un `GET` puntual de verificación (no para emitir); no asumir que eso significa que están disponibles para este chat sin preguntar de nuevo |

**Este prompt no elige por Jean.** Decilo al empezar el chat — el protocolo
de abajo aplica igual sea cual sea el bloque.

**Nota de modelo:** el diseño completo de A-3 usa **Opus 5 High** desde el
arranque, según `Model_Usage` — decisión ya confirmada, no volver a
preguntar. C-3+C-15 y H-1 son candidatos claros para **Sonnet 5 Medium**:
alcance acotado, sin ambigüedad de causa raíz una vez confirmado el preview
o las credenciales. H-14 no se toma sin que Jean confirme primero el diseño.

## Releer antes de tocar código

- `.clinerules`, `01_PROJECT_REQUIREMENTS.md`, `2_AGENT_WORKFLOW_RULES.md`,
  `03_UI_UX_DESIGN_SPEC.md` — gobernanza, viven en el repo, no se duplican en
  el Project.
- Si el bloque elegido es **C-3 + C-15**: `QuickEditDrawer.tsx`,
  `consultationQueue.ts` (línea ~38, `formatCOP`), y el guion de verificación
  manual pendiente desde C-16/C-11/C-2 (mismo guion, ver `PROJECT_STATE.md`).
  Confirmar con Jean el detalle del preview (URL, cómo llegar al drawer)
  antes de proponer el fix — "hay preview" no dice todavía cómo se usa.
- Si el bloque elegido es **H-1**: confirmar que las credenciales Provet
  sandbox de la sesión 9 siguen disponibles, y medir `invoice__in` con lotes
  reales antes de rediseñar nada — no asumir un tamaño de lote sin medirlo.
- Si el bloque elegido es **H-11**: confirmar con Jean si hay forma segura de
  probar una emisión real en sandbox sin arriesgar duplicados ante la DIAN
  (aunque sea sandbox, revisar si ese ambiente timbra de verdad).
- Si el bloque elegido es **H-14**: confirmar la decisión de diseño con Jean
  (panel admin vs. solo log) antes de escribir una sola línea.
- Si el bloque elegido es **diseño de A-3**: releer la nota de A-3 en
  `PROJECT_STATE.md` (sesiones 4 y 8) y `sessionCookies.ts`/`jwt.ts`
  completos antes de proponer el esquema. No implementar el `ALTER TABLE`
  sin dárselo a Jean como SQL exacto para correr a mano en Supabase.

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**
   — ver la nota de la cabecera sobre 817 vs. 836 tests según si el PR de
   C-17/H-18 ya se mergeó.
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

## Backlog abierto que NO se toca en cualquiera de estos bloques

El bloque completo de `### Con credenciales de producción — sesión 6` si no
hay credenciales de producción disponibles para este chat. `H-14` sin
decisión de diseño de Jean. El diseño de A-3 fuera de su propia sesión
dedicada con Opus High.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `package.json` → `engines`. Los ZIP se
extraen solos en `~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz,
barra final obligatoria. Merge por PR de GitHub con "Create a merge commit".

**Los dotfiles y dotfolders de raíz no van dentro del ZIP** — Archive Utility
los descarta en la extracción. Se entregan sueltos y renombrados, con
instrucción explícita de `cp`/`mkdir -p` al nombre y ruta reales.
