# Sesión 16 — backlog vacío de hallazgos "listos"; pedir prioridad a Jean

> Escrito el 2026-09-16 al cerrar `prompt_sesion_15.md`.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.

## Lo que hizo la sesión 15 — leerlo antes que nada

**H-1 y H-11, ambos cerrados.** Detalle completo en `PROJECT_STATE.md` →
`## Last Update`.

- **H-1** — `fetchInvoiceRowsForInvoices` (`provetApi.ts`): una sola llamada
  `invoice__in`, sin loop, techo de seguridad ~800 ids fail-loud (patrón
  `MAX_PAGES`). `consultations/route.ts` la llama secuencialmente después de
  resolver `invoices` (dependencia real).
- **H-11** — `scripts/smoke-h11.ts`, nuevo: smoke test de ESCRITURA real
  contra el sandbox de Siigo (no un test de Vitest — hace un POST real con
  `stamp.send: true` y toca `invoice_claims` real, así que **Jean debe
  correrlo desde su máquina**, con `.env.local` relleno:
  ```
  npx tsx --env-file=.env.local scripts/smoke-h11.ts
  ```
  Seguro de correr (ver sesión 14: habilitación DIAN de la cuenta sandbox
  rota a nivel de NIT, cero riesgo de duplicado fiscal), pero **no se ha
  corrido todavía contra el sandbox real** — solo se verificó que compila
  (`tsc --noEmit` limpio) y que la lógica que replica
  (`provablyCreatedNothing`/claims) es la misma que usa `route.ts`. **Primera
  tarea de esta sesión: correrlo y leer su salida con Jean antes de tocar
  cualquier otra cosa** — si alguna vez marca un `stamp.cufe` real, la
  premisa de seguridad de H-11 cambió y hay que parar a revisar Siigo Nube a
  mano antes de continuar con nada.

**Hallazgo de proceso, no de código, que vale la pena tener presente:** en
sesión 15 apareció en el working tree, ya escrito, un diff completo que
coincidía con el diseño de H-1 (incluyendo tests) — sin que el agente lo
hubiera escrito esa sesión y sin ningún hook/script/mount que lo explicara.
Se verificó con ciclo rojo→verde retroactivo + 2 mutaciones manuales antes de
aceptarlo, en vez de confiar en la procedencia o descartarlo sin más. Sin
causa raíz encontrada. Si vuelve a pasar, repetir el mismo tratamiento:
evidencia antes que confianza, sea cual sea el origen aparente.

## Backlog — nada queda "listo para implementar" sin que Jean decida algo

A diferencia de las sesiones anteriores, **esta vez no hay un hallazgo con
diseño confirmado esperando implementación.** Todo lo que queda abierto
depende de una decisión de Jean, de credenciales de producción, o de su
propia sesión dedicada:

| Bloque | Estado | Qué hace falta para desbloquear |
|---|---|---|
| **C-19** | Diseño escrito (`docs/DISENO_NOTA_CREDITO.md`), implementación bloqueada | Las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8`: apagar `invoice-negative-amount` en Provet · confirmar que la plantilla habilita `partial_refund` · decisión de la dueña sobre la reversión total |
| **Diseño de A-3** | No re-litigado, su propia sesión | Agendar sesión dedicada con **Opus High** (no Sonnet Medium — ambigüedad de causa raíz real) |
| **Infra (Supabase/Vercel Pro)** | Riesgo documentado, sin decisión | Jean decide si/cuándo subir de plan; sesión propia, no se abre aquí salvo que lo pida explícitamente |
| `P-1`…`P-6` | Bloqueados por credenciales de producción | Requieren credenciales reales de Siigo/Provet en producción — Jean fue explícito: todavía no |

**Primer paso de esta sesión, antes de tocar código:** preguntarle a Jean
qué prioriza. Si no prioriza nada de la tabla de arriba, releer el backlog
completo de `PROJECT_STATE.md` (tabla consolidada, sección
`## Current State — Backlog Consolidado`) buscando algo cerrable sin
credenciales de producción y sin Opus — y proponerlo, no asumirlo.

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. Correr `scripts/smoke-h11.ts` con Jean primero (ver arriba) — es la única
   pieza de sesión 15 que quedó sin ejecutar contra el sandbox real.
3. La compuerta de evidencia de `PROTOCOLO_HALLAZGOS.md §1` sigue vigente
   antes de escribir cualquier guard nuevo.
4. TDD explícito, fase roja confirmada antes de cada fix. Mutación manual
   después (sin Stryker).
5. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`,
   `npx vitest run` completo, `env -u NODE_ENV npx next build`. **`npm run
   lint` es un alias de `tsc --noEmit`**; correrlo como tercer gate no
   comprueba nada.
6. Entregable: un solo ZIP, con rutas completas y SHA-256 de cada archivo.
   Los dotfiles y dotfolders de raíz van sueltos y renombrados, fuera del
   ZIP. `package-lock.json` no va salvo cambio real de dependencias.
7. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + `Resolved` + cadena
   `Last Update`/`Previous Update`, moviendo el contenido completo de la
   entrada anterior a su propio encabezado, y archivando la que quede
   desplazada en `docs/CHANGELOG_SESIONES.md`) y escribir
   `prompt_sesion_17.md` **antes** de dar la sesión por cerrada.

## Leyes que ya costaron caro (siguen vigentes)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
- **Un valor que Provet no trae para un negocio nunca se inventa.**
- **No asumir el shape de una API externa sin evidencia real.**
- **No asumir que algo NO está documentado sin haber leído las guías en
  prosa.**
- **Una medición contra el tenant sandbox no fija semántica.**
- **Un guard fiscal con dos capas independientes (A + D) no se cierra tocando
  solo una.**
- **Un fix que hace que un payload antes-mezclado ahora cuadre puede
  desactivar, sin querer, un guard que dependía de que NO cuadrara.**
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo se falla loud, nunca se adivina.**
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard
  fiscal probado, sin proponer el diseño primero y esperar confirmación de
  Jean.**
- **Node fijado en 24.** El contenedor de las últimas sesiones trae Node 22 y
  emite `EBADENGINE`; los tres gates pasan igual. No se toca `engines`.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable.**
- **Credenciales de producción las gestiona la dueña, no Jean.**
- **Ninguna credencial se guarda en un archivo del repo ni en una nota de
  cierre. Nunca pedir que se pegue una credencial en el chat — si hace falta
  medir o escribir algo contra una API externa, escribir un script para que
  Jean lo corra en su máquina, como `medir-h1.ts`/`smoke-h11.ts`.**
- **Un detector de solo lectura no es lo mismo que un guard fiscal — no
  bloquea nada — pero igual necesita la compuerta de evidencia de
  `PROTOCOLO_HALLAZGOS.md §1` antes de escribirse.**
- **Este entorno no tiene salida de red hacia Provet ni hacia Siigo.**
  Cualquier medición o escritura contra esas APIs se hace con un script para
  que Jean lo corra, nunca intentando `curl`/`fetch` directo desde aquí — ya
  se confirmó que el proxy de salida lo rechaza.
- **El push a este repo desde este agente está bloqueado (403, "not in this
  session's authorized repository set").** Es estructural, no transitorio —
  no reintentar de más. Entregar como ZIP + comandos exactos para que Jean
  commitee/pushee/mergee desde su máquina.
- **Código que aparece en el working tree sin que el agente lo haya escrito
  esta sesión no se acepta por confianza en la procedencia.** Se verifica con
  evidencia real (ciclo rojo→verde retroactivo, mutación manual) antes de
  usarlo, sea cual sea la explicación aparente de por qué está ahí — ver el
  hallazgo de proceso de sesión 15.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria — **revisar el nombre real de la carpeta extraída antes de
asumirlo**. Merge por PR de GitHub con "Create a merge commit".
