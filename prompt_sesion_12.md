# Sesión 12 — C-18 acotado, o lo que Jean priorice

> Escrito el 2026-09-16 al cerrar `prompt_sesion_11.md`. Entregable
> `sesion11_documentacion.zip` **más `clinerules_sesion11.txt` suelto**.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.

## Lo que hizo la sesión 11 — leerlo antes que nada

**No tocó una sola línea de código de aplicación.** Midió el tenant completo de
Provet sin filtro de ventana y leyó, por primera vez en el proyecto, las
**guías en prosa** de `developers.provetcloud.com`. Ninguna sesión anterior las
había abierto: `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` capturó el esquema
OpenAPI y **lista las URLs de esas guías en su propia línea 2581**, como recurso
pendiente.

Resultado: **cinco afirmaciones del repo falsificadas**, la regla de gobernanza
enmendada, y C-18 replanteado sobre la pregunta correcta. Detalle completo en
`PROJECT_STATE.md → ## Last Update`.

**Archivos nuevos que hay que leer antes de tocar código:**

- **`PROTOCOLO_HALLAZGOS.md`** — la compuerta de cuatro preguntas antes de
  escribir cualquier guard, el registro de artefactos del tenant demo (**no
  endurecer contra esto**), el registro de comportamientos reales documentados
  (**sí implementar esto**) y la brecha a producción en §5.
- **`API_PROVET_CLOUD_GUIAS.md`** — enums, convenciones, ciclos de vida y flujos.
  La mitad de la verdad que faltaba.
- **`EVIDENCIA_APIS.md`** — con la **clase A′** nueva: la medición gana para el
  *shape*, la documentación gana para la *semántica*. **No restaurar** la regla
  anterior ("observado gana siempre"): es la que causó el problema.

## C-18 — alcance ya acotado, ya no necesita Opus

**El hallazgo era correcto; la pregunta estaba mal.** Se planteó como *"¿cómo se
representa una línea negativa en Siigo?"*. No se representa: Siigo no admite
importes negativos. La pregunta correcta es **de qué documento es cada fila**.

**Medido el 2026-09-16** (`scripts/medir-c18.ts`, salida en `c18.md`):

- De las 10 filas con `sum_total < 0`, **las 6 que alcanzan una consulta vienen
  todas de una factura con `credit_note: true`.** Cero excepciones.
- Las otras 4 cuelgan de facturas sin `consultation` ni `original_consultation`
  (`#10`, `#32`) y **la integración no las ve**.
- **Σ(filas de cada factura) == su propio `total_with_vat` en 52 de 52**, Δ=0 al
  centavo.
- **Cero consultas con más de una NC.**

**Causa raíz estructural:** `provetToQueue.ts` descarta la procedencia de la fila
al construir `itemsByConsultation`. La cabecera sale solo de la ordinaria
(`invoiceByConsultation` excluye las NC a propósito, líneas 119-121) mientras las
líneas mezclan ordinaria + NC. **La asimetría es el bug.**

**Alcance, pendiente de confirmación explícita de Jean en el punto (c):**

1. Separar las filas por factura padre. El payload lleva solo las de la ordinaria.
2. Bloquear por nombre la consulta con NC real (`hasRealCreditNote`, ya existe),
   reemplazando el mensaje **falso** de `TotalMismatchError` (*"uno de los dos
   importes es incorrecto"* — los dos son correctos).
3. **Desactivar el bypass del checkbox de C-15 para esa clase.** Toca un guard
   fiscal probado: **proponer y esperar confirmación antes de tocarlo.**

**El conjunto emisible no cambia.** Las 6 consultas con NC siguen bloqueadas; las
otras 33 ya emitían. Lo que cambia es que el modelo deja de ser incoherente y el
mensaje deja de mentir.

**Modelo: Sonnet 5 Medium.** La ambigüedad de causa raíz está resuelta; son
mappers puros y TDD-ables.

## Lo que NO entra en C-18

**La automatización de la nota crédito.** `toCreditNotePayload` está cableado a
anulación total (`reason: 2` siempre, `items` espejo de **toda** la factura) y no
puede expresar una devolución parcial. Además:

- El `reason` DIAN (1 devolución parcial / 3 rebaja / 4 ajuste) **no tiene fuente
  en Provet**. Cae bajo "un valor que Provet no trae nunca se inventa".
- La NC electrónica de Siigo exige el **GUID de la factura ya emitida**, así que
  es una secuencia de dos documentos con una ventana de fallo que `invoice_claims`
  no modela (no hay estado "factura emitida, NC pendiente").
- Interactúa con C-16: bajo el modelo de dos documentos, una consulta revertida
  por completo emitiría factura **y** NC. Eso es **decisión de la dueña**, no del
  código.

## Dos preguntas a la clínica — baratas, bloqueantes, no requieren credenciales

1. **Los tres permisos, por su clave exacta:** `settings-items`,
   `settings-department`, `settings-department-finance`. Se gestionan por
   plantilla; hay que pedírsela a soporte de Provet. **No pedir "Settings" a
   secas** — así se pidió y por eso probablemente sigue sin resolverse.
2. *"Cuando le devuelven plata a un cliente o hay que corregir una factura ya
   cerrada, ¿qué hacen en Provet? ¿Usan la función de nota crédito, editan la
   factura, o lo anotan de otra forma?"* Una respuesta colapsa casi toda la
   ambigüedad restante. Aprovechar para preguntar si tienen activo el permiso
   `invoice-negative-amount`.

## C-19 — notas crédito automáticas (diseño escrito, no implementado)

`docs/DISENO_NOTA_CREDITO.md`, escrito en la sesión 11 a petición de Jean.
**Leerlo antes de tocar cualquier cosa de notas crédito.** Resumen:

- **Provet sigue siendo el origen; la app NO escribe en Provet.** El staff usa el
  botón nativo de NC de Provet, que produce `credit_note: true` y
  `credited_invoicerow`.
- **No hay ventana de fallo:** la NC es un ítem propio de la cola con la
  precondición de que la factura ya exista en `invoices`. **`invoice_claims` no
  se toca.**
- **Tabla nueva `credit_note_claims`**, PK = id de la factura-NC de Provet. SQL
  en el diseño §4, a correr a mano en Supabase.
- **Seis motivos DIAN, no cinco** — el Anexo 1.9 eliminó "Otros". Concepto 2
  exige NC referenciada (regla CBF03a). Decreto 1074: no se puede aplicar NC a
  una factura con evento de aceptación.
- **Depende de C-18.** Bloqueado además por tres decisiones abiertas (§8).

## Backlog

| Bloque | Estado |
|---|---|
| **C-18** | Acotado. **Sonnet 5 Medium.** Pendiente el OK de Jean en el punto (c) |
| **C-19** | **Diseño escrito, implementación bloqueada** por las decisiones de `docs/DISENO_NOTA_CREDITO.md §8`. Depende de C-18. Ninguna de sus 7 tareas requiere Opus |
| **H-14** | Panel de anulaciones siguiendo `InvoiceClaimsPanel.tsx`. Diseño confirmado en la sesión 9. **Sonnet 5 Medium.** Listo para arrancar |
| **H-1** | Rediseño del fetch de Provet. **Releer `API_PROVET_CLOUD_GUIAS.md §5` antes:** hay más de un camino (`invoice__in`, sub-recursos, `consultation.invoice`, `id__gt`, webhooks) y el tamaño de lote **se mide, no se elige** |
| **H-11** | Smoke test de emisión. Confirmar antes con Jean si emitir en el sandbox de Siigo es seguro |
| **Diseño de A-3** | Su propia sesión con **Opus High**. No re-litigar |
| `P-1`…`P-6` | Jean fue explícito: todavía no |

## Protocolo (igual que las sesiones anteriores, con una adición)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. **NUEVO — la compuerta de evidencia.** Antes de escribir cualquier guard,
   validación o rama defensiva, responder por escrito las cuatro preguntas de
   `PROTOCOLO_HALLAZGOS.md §1`. Si el comportamiento está documentado,
   **implementar el mecanismo documentado en vez de inventar una defensa**. Si la
   forma está en el registro de artefactos (§3), **registrar, no endurecer**.
3. TDD cuando se arregla un bug. Para cambios de solo-configuración,
   solo-documentación o render puro (sin jsdom en `vitest.config.ts`), decirlo
   explícitamente en vez de fabricar un test decorativo.
4. Mutación manual después del fix (sin Stryker).
5. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`, `npx vitest run`
   completo, `env -u NODE_ENV npx next build`. **`npm run lint` es un alias de
   `tsc --noEmit`**; correrlo como tercer gate no comprueba nada.
6. Entregable: un solo ZIP, con rutas completas y SHA-256 de cada archivo. **Los
   dotfiles y dotfolders de raíz van sueltos y renombrados, fuera del ZIP.**
   `package-lock.json` no va salvo cambio real de dependencias.
7. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + `Resolved` + cadena
   `Last Update`/`Previous Update`, moviendo el contenido completo de la entrada
   anterior a su propio encabezado) y escribir `prompt_sesion_13.md` **antes** de
   dar la sesión por cerrada.

## Leyes que ya costaron caro (siguen vigentes, más dos nuevas)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
- **Un valor que Provet no trae para un negocio nunca se inventa.**
- **No asumir el shape de una API externa sin evidencia real.**
- **NUEVO — no asumir que algo NO está documentado sin haber leído las guías en
  prosa.** El esquema OpenAPI da tipos y endpoints; los enums de negocio, las
  convenciones de signo y los ciclos de vida viven en las guías. Costó once
  sesiones aprenderlo.
- **NUEVO — una medición contra el tenant sandbox no fija semántica.** Es la
  demo US de 2021, IVA 12.4%. Sirve para el shape, no para el significado.
- **Un guard fiscal con dos capas independientes (A + D) no se cierra tocando
  solo una.**
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo se falla loud, nunca se adivina.**
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard fiscal
  probado, sin proponer el diseño primero y esperar confirmación de Jean.**
- **Node fijado en 24.** Nota: el contenedor de la sesión 11 traía Node 22 y
  emitió `EBADENGINE`; los tres gates pasaron igual. No se tocó `engines`.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable.**
- **Credenciales de producción las gestiona la dueña, no Jean.**
- **Ninguna credencial se guarda en un archivo del repo ni en una nota de
  cierre.** Se piden en el momento y se usan en el chat.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria. Merge por PR de GitHub con "Create a merge commit".
