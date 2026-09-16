# Sesión 13 — H-14, o lo que Jean priorice

> Escrito el 2026-09-16 al cerrar `prompt_sesion_12.md`. Entregable
> `sesion12_c18.zip` **más `clinerules_sesion12.txt` suelto** si el ZIP
> incluye la raíz del repo con dotfiles.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.

## Lo que hizo la sesión 12 — leerlo antes que nada

**C-18 quedó cerrado por completo, en el mismo chat.** Detalle en
`PROJECT_STATE.md → ### Resolved — sesión 12, C-18 (completo)`.

- **(a)** `provetToQueue.ts` separa `items` por factura padre: solo las filas
  de la ordinaria entran al payload. La asimetría estructural (cabecera
  ordinaria-only, líneas ordinaria+NC) que causaba el hallazgo queda cerrada.
- **(b)** Nuevo `hasCreditNote` + `ConsultationHasCreditNoteError` (cliente)
  reemplazan el `TotalMismatchError` falso ("uno de los dos importes es
  incorrecto" — ya no es cierto tras (a), porque `items`/`total` ahora
  cuadran para esas consultas).
- **Brecha server-side, cerrada en el mismo chat, con confirmación explícita
  de Jean:** (a) hizo que un payload ordinaria-only cuadrara también del lado
  del servidor (`resolveConsultationInvoiceTotal`, que igual excluye NC), así
  que `POST /api/invoices` dejaba de bloquear una llamada directa (sin pasar
  por el drawer) con `netConfirmed: false` para las 6 consultas con NC real.
  Se cerró llamando a `hasRealCreditNote` en **toda** petición (antes solo
  corría si `netConfirmed=true`, optimización explícita y ahora retirada), con
  nueva `409 credit_note_confirmation_required`.
- **El bypass del checkbox (`netConfirmed`) NO se desactivó.** Sigue siendo el
  mecanismo de confirmación humana — lo que se cerró fue el hueco que dejaba
  de verificarse del todo cuando no se marcaba, no el mecanismo en sí.
- **El conjunto emisible no cambió**: las 6 consultas con NC real siguen
  bloqueadas hasta que alguien confirme el checkbox.

**Costo aceptado, a tener presente:** `POST /api/invoices` ahora hace una
llamada extra a Provet (`fetchInvoices`, sin filtrar, tenant completo) en
**cada** emisión, no solo cuando hay algo que confirmar. Antes de esta sesión
esa llamada era condicional a propósito. Si el volumen de emisiones lo
justifica en algún momento, cachear o acotar esa llamada es candidato a un
hallazgo de higiene (`H-*`) propio — no es urgente hoy.

## Backlog

| Bloque | Estado |
|---|---|
| **C-18** | **Cerrado.** (a), (b) y la brecha server-side, los tres en la sesión 12 |
| **C-19** | Diseño escrito, implementación bloqueada por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8`. Ya no depende de la causa raíz de C-18 (resuelta), sigue dependiendo de esas tres decisiones |
| **H-14** | Panel de anulaciones siguiendo `InvoiceClaimsPanel.tsx`. Diseño confirmado. **Sonnet 5 Medium.** Listo para arrancar |
| **H-1** | Rediseño del fetch de Provet. Releer `API_PROVET_CLOUD_GUIAS.md §5` antes: hay más de un camino y el tamaño de lote se mide, no se elige |
| **H-11** | Smoke test de emisión. Confirmar antes con Jean si emitir en el sandbox de Siigo es seguro |
| **Diseño de A-3** | Su propia sesión con **Opus High**. No re-litigar |
| `P-1`…`P-6` | Jean fue explícito: todavía no |

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. La compuerta de evidencia de `PROTOCOLO_HALLAZGOS.md §1` sigue vigente
   antes de escribir cualquier guard nuevo.
3. TDD cuando se arregla un bug. Para cambios de solo-configuración,
   solo-documentación o render puro (sin jsdom en `vitest.config.ts`), decirlo
   explícitamente en vez de fabricar un test decorativo.
4. Mutación manual después del fix (sin Stryker).
5. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`, `npx vitest run`
   completo, `env -u NODE_ENV npx next build`. **`npm run lint` es un alias de
   `tsc --noEmit`**; correrlo como tercer gate no comprueba nada.
6. Entregable: un solo ZIP, con rutas completas y SHA-256 de cada archivo. Los
   dotfiles y dotfolders de raíz van sueltos y renombrados, fuera del ZIP.
   `package-lock.json` no va salvo cambio real de dependencias.
7. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + `Resolved` + cadena
   `Last Update`/`Previous Update`, moviendo el contenido completo de la
   entrada anterior a su propio encabezado, y archivando la que quede
   desplazada en `docs/CHANGELOG_SESIONES.md`) y escribir `prompt_sesion_14.md`
   **antes** de dar la sesión por cerrada.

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
  desactivar, sin querer, un guard que dependía de que NO cuadrara.** Pasó con
  C-18(a) y `assertPayloadMatchesProvetTotal` en `invoices/route.ts` — se
  cerró en la misma sesión, pero revisar todo guard que compare `items`
  contra un total cada vez que cambie cómo se construye `items`.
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
  cierre.**

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria. Merge por PR de GitHub con "Create a merge commit".
