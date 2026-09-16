# Sesión 14 — H-1, H-11, o lo que Jean priorice

> Escrito el 2026-09-16 al cerrar `prompt_sesion_13.md`. Entregable
> `sesion13_h14.zip` **más `clinerules_sesion13.txt` suelto** si el ZIP
> incluye la raíz del repo con dotfiles.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.

## Lo que hizo la sesión 13 — leerlo antes que nada

**H-14 quedó cerrado por completo, en el mismo chat.** Detalle en
`PROJECT_STATE.md → ### Resolved — sesión 13, H-14`.

- Nuevo `GET /api/annulment-detector` (admin-only): cruza créditos recientes
  de Provet (`fetchCreditNotesInProvet`, filtro nativo `credit_note__is=true`,
  ventana `PROVET_SYNC_WINDOW_DAYS`) contra la tabla local `invoices`, por el
  join de un salto ya establecido (`original_consultation` — **no**
  `credit_note_original_invoice`, que resultó innecesario: Provet ya expone
  el id de la consulta directamente en la nota crédito, medido en vivo desde
  sesión 4).
- **Ajuste explícito de Jean sobre la primera propuesta:** una fila se omite
  si la factura local de esa consulta ya está `Annulled` — evita ruido
  cuando la NC ya se reconcilió (a mano o vía `POST /api/credit-notes`).
- **Solo detector, nunca emisor**, confirmado en el diseño: la ruta es
  `GET`-only, no escribe a Provet, Siigo ni a `invoices`.
- Panel `AnnulmentDetectorPanel.tsx` montado en `/settings`, admin-only,
  mismo patrón que `InvoiceClaimsPanel.tsx`. Sin test — render puro.

**H-1 y H-11 NO se tocaron, confirmados bloqueados por Jean mismo, no
forzados:**
- **H-1** sigue sin credenciales de Provet en el entorno de este agente para
  medir el tamaño de lote real de `invoice__in`. `API_PROVET_CLOUD_GUIAS.md
  §5` releída igual esta sesión — sin incógnitas de diseño, solo falta la
  medición.
- **H-11** sigue pendiente de que Jean confirme si emitir en el sandbox de
  Siigo es seguro (riesgo de duplicados ante la DIAN si el sandbox no es
  aislado del histórico real).

## Backlog

| Bloque | Estado |
|---|---|
| **H-14** | **Cerrado.** Sesión 13, completo |
| **H-1** | Rediseño del fetch de Provet. **Bloqueado — requiere credenciales sandbox de Provet.** Si Jean las provee esta sesión, releer `API_PROVET_CLOUD_GUIAS.md §5` (ya releída en sesión 13, sin cambios) y medir `invoice__in` antes de tocar código |
| **H-11** | Smoke test de emisión. **Bloqueado — requiere que Jean confirme si emitir en el sandbox de Siigo es seguro** (no asumir que sí) |
| **C-19** | Diseño escrito, implementación bloqueada por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8` |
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
   desplazada en `docs/CHANGELOG_SESIONES.md`) y escribir `prompt_sesion_15.md`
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
- **Un detector de solo lectura no es lo mismo que un guard fiscal — no
  bloquea nada — pero igual necesita la compuerta de evidencia de
  `PROTOCOLO_HALLAZGOS.md §1` antes de escribirse.** Confirmado en H-14.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria. Merge por PR de GitHub con "Create a merge commit".
