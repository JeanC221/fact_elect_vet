# Sesión 11 — H-14, H-1, H-11, o lo que Jean priorice

> Escrito el 2026-09-15 al cerrar `prompt_sesion_10.md`. Entregable
> `sesion10_c3_c15.zip` (C-3, C-15) **aplicado y confirmado en `main`**
> (`a1ad18b`), más dos hotfixes sueltos aplicados el mismo día tras la
> verificación manual (`121a857` y el commit del segundo). La verificación
> manual expuso un hallazgo nuevo y más profundo, **C-18**, que queda
> abierto — ver más abajo. **Confirmar el HEAD real y remedir el baseline al
> clonar** — no asumir que sigue en el commit que este prompt anota sin
> haberlo visto.

## Sobre el nombre de este archivo

Igual que los anteriores: `prompt_sesion_11.md` es el undécimo prompt de
chat generado, no una etiqueta de fase del proyecto. La referencia válida de
alcance es la columna `#` del backlog consolidado de `PROJECT_STATE.md` —
ver `### Nombres de sesión vs. alcance — leer antes de renumerar nada`.

**La sesión anterior (`prompt_sesion_10.md`) cerró C-3 y C-15, ambos con
Sonnet 5 Medium:**

- **C-3** cerrado en tres partes. (a) `balanced` en `QuickEditDrawer.tsx`
  ahora compara contra `sumQuickEditItems(detail.items)` (réplica exacta del
  redondeo por línea de `sumLineTotals` en `provetToSiigo.ts`), nunca contra
  `detail.total` crudo. (b) **cerrado documental, sin cambio de código:**
  medido que `paidAmount` ya viajaba completo en `formSnapshot` →
  `form_snapshot` jsonb desde antes de esta sesión — nunca se perdió, y
  correctamente no llega a `payments[]` de Siigo, que se recalcula siempre
  de `items` porque Siigo exige que cuadren centavo a centavo. (c) la
  columna Total de la cola (`ConsultationQueue.tsx`) ahora pasa por
  `formatCOP`, igual que el drawer — dejó de verse el mismo importe distinto
  en las dos pantallas.
- **C-15** cerrado con dos capas. El diseño inicial (checkbox + cliente
  únicamente) no alcanzaba: el guard de C-11 tiene una segunda capa server-
  side (D, `assertPayloadMatchesProvetTotal` en `/api/invoices/route.ts`,
  de C-12) sin ningún mecanismo de bypass. Un primer diseño de esa capa
  (`netConfirmed: true` salta el chequeo sin más) fue **rechazado por Jean
  en revisión** — reabría exactamente el hueco que C-12 cerró. Diseño
  ajustado y confirmado: el servidor verifica **independientemente**, con un
  fetch fresco de Provet, que existe una nota de crédito real
  (`hasRealCreditNote` en `consultationInvoiceTotal.ts`, mismo join que ya
  estableció C-1) antes de honrar la confirmación humana. El checkbox del
  drawer ("Confirmo que el neto mostrado es correcto") es visible para
  **cualquier** `totalMismatch`, nunca restringido a "cuando parece nota de
  crédito" — restringirlo reintroduciría la inferencia de convención de
  signo que el propio hallazgo prohíbe.

Detalle completo de ambos en `### Resolved — sesión 10, C-3/C-15` de
`PROJECT_STATE.md`.

## C-18 — hallazgo nuevo, expuesto por la verificación manual de C-15

La verificación manual (consulta real #20, con NC no real detrás — a
propósito, para probar que el servidor rechaza correctamente) encontró y
corrigió dos bugs de render que ningún gate detecta (el botón "Facturar" de
la fila bloqueaba por `totalMismatch` y dejaba el checkbox inalcanzable;
"Monto pagado" no se autocompletaba al confirmar, así que `balanced` seguía
en rojo sin explicación). Corregidos ambos, apareció algo más profundo:
**ninguna línea con monto negativo es representable en un payload de Siigo
válido** — `taxed_price`/`quantity` exigen positivo, y una línea negativa
real de Provet (una devolución/ajuste, `Cerenia 16mg box x-4.9, $-831`)
rompe ambos caminos de `buildInvoicePayloadFromQuickEdit`. Nunca se había
visto porque el guard de C-11 siempre bloqueó la emisión de estas consultas
antes de este punto — C-15 es la primera vez que algo logra pasarlo.

**Esto bloquea el objetivo final de C-15**: toda consulta con nota de
crédito real tiene líneas negativas por definición, así que ninguna puede
terminar de emitirse hasta resolver C-18. El mecanismo de C-15 (checkbox +
verificación server-side) queda correcto y probado — el camino feliz
completo, no.

Ya estaba registrado como pregunta abierta, nunca como hallazgo, en
`EVIDENCIA_APIS.md §2.1(e)`: el mecanismo real de un descuento/ajuste en
Provet (¿fila negativa? ¿aplicado dentro de la fila?) sigue sin verificar.
Detalle completo, con la fila del backlog, en la entrada `C-18` de
`PROJECT_STATE.md` y en `### Addendum — sesión 10, verificación manual`.

## Deuda de verificación manual acumulada — no repetir como si fuera nueva

`vitest.config.ts` sigue en `environment: "node"`, sin jsdom/testing-
library, así que ningún cambio de render tiene test automatizado.
**C-3(c) y el checkbox/`canSubmit` de C-15 ya se verificaron manualmente en
la sesión 10** (fue justo esa verificación la que encontró los dos hotfixes
y expuso C-18) — no repetirlo como si fuera pendiente. Queda sin tocar la
deuda previa de C-11/C-16.

## Por qué esta sesión y no otra — sigue siendo una elección real

Con C-3/C-15 cerrados (mecanismo) y C-18 recién descubierto, el backlog
queda así:

| Bloque | Contenido | Estado |
|---|---|---|
| **C-18** | Línea negativa irrepresentable en el payload de Siigo — bloquea el camino feliz completo de C-15 | Nuevo. Necesita **Opus High** (causa raíz incierta, contrato externo sin verificar) — primero confirmar contra sandbox real de Siigo, después contra datos reales de la clínica. Sesión propia, no mezclar con A-3 |
| **H-14** | Detector de anulaciones en Provet, panel de administración siguiendo el diseño de `InvoiceClaimsPanel.tsx` | **Listo para arrancar** — diseño decidido (panel, no log), confirmado por Jean al cerrar la sesión 9 |
| **H-1** | Rediseño del fetch de Provet (`invoice__in`, medir tamaño de lote) | Jean confirmó (sesión 9) que tiene las credenciales sandbox de Provet a mano — no se volvieron a pegar en el chat, pedírselas al elegir este bloque |
| **H-11** | Smoke test de emisión autenticado | Jean confirmó (sesión 9) que tiene las credenciales sandbox de Siigo a mano, pero H-11 necesita **emitir**, no solo leer — confirmar con Jean si hay forma segura de hacerlo en sandbox sin arriesgar duplicados ante la DIAN antes de asumir que se puede |
| **Diseño completo de A-3** | Epoch de sesión en `credentials_config`, `ALTER TABLE`, revocación real | Reservado para su propia sesión con **Opus High** (confirmado en sesiones 4, 7 y 8 — no re-litigar) |
| `P-1`…`P-6` | Primera emisión real, captura de nota crédito, CSP fase 2, etc. | Jean fue explícito en la sesión 9: todavía no |

**Este prompt no elige por Jean.** Con H-14 ya sin nada pendiente de
decisión, preguntarle si arranca ahí o prioriza H-1/H-11 — no asumir el
primero de la tabla.

**Nota de modelo:** el diseño completo de A-3 usa **Opus 5 High** desde el
arranque, según `Model_Usage` — decisión ya confirmada, no volver a
preguntar. H-14 y H-1 son candidatos claros para **Sonnet 5 Medium**:
alcance acotado, sin ambigüedad de causa raíz. **H-11 puede no serlo** si la
confirmación de seguridad de sandbox revela ambigüedad real sobre qué pasa
si se duplica una emisión — evaluar cuando Jean confirme.

## Releer antes de tocar código

- `.clinerules`, `01_PROJECT_REQUIREMENTS.md`, `2_AGENT_WORKFLOW_RULES.md`,
  `03_UI_UX_DESIGN_SPEC.md` — gobernanza, viven en el repo, no se duplican
  en el Project.
- Si el bloque elegido es **H-14**: releer `InvoiceClaimsPanel.tsx` y la
  ruta `src/app/api/invoice-claims/route.ts` completas antes de diseñar la
  tabla y el panel nuevos — el patrón a seguir ya existe, no se inventa uno.
- Si el bloque elegido es **H-1**: pedirle a Jean las credenciales sandbox
  de Provet y medir `invoice__in` con lotes reales antes de rediseñar nada
  — no asumir un tamaño de lote sin medirlo.
- Si el bloque elegido es **H-11**: confirmar con Jean si hay forma segura
  de probar una emisión real en sandbox sin arriesgar duplicados ante la
  DIAN (aunque sea sandbox, revisar si ese ambiente timbra de verdad) antes
  de pedirle las credenciales.
- Si el bloque elegido es **diseño de A-3**: releer la nota de A-3 en
  `PROJECT_STATE.md` (sesiones 4 y 8) y `sessionCookies.ts`/`jwt.ts`
  completos antes de proponer el esquema. No implementar el `ALTER TABLE`
  sin dárselo a Jean como SQL exacto para correr a mano en Supabase.

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar
   nada**.
2. Si el hallazgo elegido toca un contrato externo (Siigo/Provet) o de
   plataforma (Next.js/Vercel), releer la evidencia real antes de escribir
   una sola línea — no asumir que la descripción del backlog sigue vigente
   sin contrastarla contra el código y la doc actuales.
3. TDD cuando se arregla un bug: primero un test que reproduzca el
   problema, luego el fix. Para cambios de solo-configuración o
   solo-documentación, TDD no aplica — decirlo explícitamente en vez de
   fabricar un test decorativo. Para cambios de render puro (sin
   jsdom/testing-library en `vitest.config.ts`), decirlo también y sumarlos
   al guion de verificación manual — no simular un test que no prueba nada.
4. Mutación manual después del fix (sin Stryker, no está configurado) —
   tampoco aplica a cambios de solo-configuración ni de render puro.
5. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`, `npx
   vitest run` completo, `env -u NODE_ENV npx next build`.
6. Entregable: **un solo ZIP** al cerrar el chat, con rutas completas,
   contenido completo de cada archivo, y SHA-256 de cada uno. **Si el
   entregable incluye dotfiles o dotfolders en la raíz** (`.clinerules`,
   `.gitignore`, `.env.example`, `.github/`), van **sueltos y renombrados**,
   fuera del ZIP — Archive Utility los descarta en la extracción.
   `package-lock.json` **no va en el ZIP** salvo que haya un cambio real de
   dependencias — un entorno con npm distinto al de Jean regenera metadata
   irrelevante (`engines`, campos `libc`) que ensucia el diff sin motivo;
   ver la nota de verificación de la sesión 10 si vuelve a pasar.
7. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + sección `Resolved` +
   cadena `Last Update`/`Previous Update`) y escribir `prompt_sesion_12.md`
   para la siguiente — **antes** de dar la sesión por cerrada, no como
   ocurrencia tardía. **Al insertar una nueva entrada `Last Update`, mover
   el contenido completo de la entrada anterior a un nuevo `Previous
   Update` con su propio encabezado — no renombrar un encabezado existente
   dejando su contenido desactualizado debajo** (esto pasó en la sesión 10
   y se corrigió en el mismo chat).

**`npm run lint` es un alias de `tsc --noEmit`.** No hay ESLint en el
proyecto. Correrlo como tercer gate no comprueba nada nuevo.

## Leyes que ya costaron caro (siguen vigentes)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
- **Un valor que Provet no trae para un negocio nunca se inventa** — se
  busca en una fuente verificable o se bloquea por nombre.
- **No asumir el shape/comportamiento de una API externa (Siigo, Provet)
  sin evidencia real** — incluye asumir que un filtro de query existe solo
  porque uno parecido existe. Lección de C-15 (sesión 10): se descartó un
  filtro Provet nuevo (`original_consultation__is=`) nunca verificado, en
  favor de reusar `fetchInvoices` (ya probado) con el mismo join que C-1.
- **Un guard fiscal con dos capas independientes (A + D) no se cierra
  tocando solo una.** Lección de C-15: el checkbox del cliente
  (`enforceTotalMatch`) no alcanza mientras la capa D server-side
  (`assertPayloadMatchesProvetTotal`) no tenga su propio mecanismo, y ese
  mecanismo no puede ser un flag que el cliente autocertifique sin
  verificación independiente — eso reabre exactamente lo que C-12 cerró.
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo se falla loud, nunca se adivina cuál es la
  correcta.**
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard
  fiscal ya probado, sin proponer el diseño primero y esperar confirmación
  explícita de Jean.** Aplicado dos veces en la sesión 10: el diseño inicial
  de la capa D de C-15 fue propuesto, cuestionado por Jean, y corregido
  antes de tocar `route.ts`.
- **Node fijado en 24** (`.github/workflows/ci.yml` + `engines` en
  `package.json`, sesión 6/H-10). Vercel deprecó Node 20 el 2026-10-01 — no
  bajar la versión sin una razón documentada.
- **No confiar en los conteos de `docs/audits/` sin recontar contra el
  código actual** — archivo histórico con afirmaciones falsificadas.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable.**
- **Credenciales de producción de Siigo/Provet las gestiona la dueña de la
  clínica, no Jean.** Confirmar explícitamente cada vez.
- **Ninguna credencial (sandbox o producción) se guarda en un archivo del
  repo o en una nota de cierre de sesión.** Se piden en el momento en que
  hacen falta y se usan en el chat, no se persisten.

## Backlog abierto que NO se toca en esta sesión

`P-1`…`P-6` — Jean fue explícito: todavía no. El diseño de A-3 fuera de su
propia sesión dedicada con Opus High. `H-11` sin confirmar primero con Jean
que emitir en el sandbox de Siigo es seguro.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `package.json` → `engines`. Los ZIP se
extraen solos en `~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz,
barra final obligatoria.

**Los dotfiles y dotfolders de raíz no van dentro del ZIP** — Archive
Utility los descarta en la extracción. Se entregan sueltos y renombrados,
con instrucción explícita de `cp`/`mkdir -p` al nombre y ruta reales.
