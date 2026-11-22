# Plan CP: pulido del cajón «Facturar factura» (casos vistos en producción el 2026-11-22)

- **Fecha:** 2026-11-22. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-22**; **mockup `34-cajon-pulido.html` aprobado por Jean el 2026-11-22** (con el ajuste de §4, P-CP5), con los defaults de §4 (P-CP1 sin respuesta: no bloquea). Sin código aún.
  Prefijo **CP**. Solo presentación: la emisión, el Zod, `src/app/api/**`, las reglas de bloqueo y el cuerpo no cambian.
- Origen: 5 capturas de Jean (cliente nuevo, dos existentes con correo distinto, factura con 20 ítems sin producto).

## 0. Hallazgos

| # | Qué se ve | Causa en el código | Consecuencia |
| :--- | :--- | :--- | :--- |
| H1 | El correo de Siigo se sale del cajón (barra de scroll horizontal) | La fila «Provet ↔ Sale en la factura» no parte ni recorta textos largos | Bug de maquetación |
| H2 | Con ítems sin producto el cajón abre solo el detalle y el aviso rojo repite cada ítem dos veces (20 ítems = pantalla llena) | `QuickEditDrawer.tsx:135`: `open = itemsOpen ?? unmappedCodeSet.size > 0`; el aviso lista todos | Jean pide: el detalle **siempre** cerrado y un aviso corto |
| H3 | El bloque «Cliente nuevo» no se puede plegar | `DrawerCustomerBlock` siempre abierto | Ocupa media pantalla aunque todo esté verde |
| H4 | La lista de ítems es una tabla de 3 columnas | `DrawerItemsFold.tsx` | Jean pide «ítem ........ precio» |
| H5 | Ancho del cajón 480 px (`md`) / 560 px (`wide`) | `ui/Drawer.tsx:7` | Sin medir si es el óptimo (facturas de 177 ítems) |
| H6 | Mayúsculas en nombres y correos | Es el dato de Provet/Siigo tal cual | Cosmético: no hay regla del proyecto que las exija ni las prohíba; **no se cambia el dato enviado** |
| H7 | En las capturas de clientes existentes sale la nota «solo con su documento» | Solo aparece con `customerIdOnly` encendida (CE5) | **La bandera parece encendida en ese entorno**; confirmar con Jean (§4, P-CP1) |

## 1. Tabla final de microtareas

| Tarea | Qué | Archivos (nuevos < 150 líneas; los que ya pasan de 150 no crecen) | Tests primero (RED) | Depende de | Modelo | Skill | `/code-review high` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| CP0 | Registrar el plan (backlog CU, `Last Update`, prefijo CP en la skill) | `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md`, este plan | — | aprobación | Haiku | hecho en el commit de aprobación | No |
| CP1 | Mockup `docs/ui/mockups/34-cajon-pulido.html`: cliente plegable (cerrado/abierto/con error), ítems con puntos guía, aviso corto de «sin producto», correo largo, ancho 480 / 560 / 640. **Hasta el «aprobado por Jean» del mockup no empiezan CP4–CP6** | `docs/ui/mockups/34-cajon-pulido.html` | — | CP0 | Sonnet | `/subtarea CP1` + `frontend-stack` | No |
| CP2 | Bug: el correo de Siigo se sale del cajón. La tabla Provet ↔ «Sale en la factura» de 3 columnas pasa a **filas apiladas** (etiqueta arriba, dato a todo el ancho, ajuste del mockup 34 por pedido de Jean), sin scroll horizontal. **Texto P-CP5:** la nota de CE5 pasa a «**La factura sale con los datos de Siigo.** Siigo ya tiene a este cliente: se envía solo su documento y Siigo usa su nombre, su correo y su dirección. Para cambiarlos, edite el cliente en Siigo Nube.»; etiqueta «Sale en la factura · dato de Siigo». Con la bandera apagada la nota no sale (como hoy); el texto nuevo entra como `porRevisar` si toca `ayuda.ts` | `DrawerCustomerBlock.tsx` (o su tabla) | `renderToStaticMarkup` con un correo de 60 caracteres: estructura apilada y clases de corte presentes | CP0 | Sonnet | `/subtarea CP2` | No |
| CP3 | Ítems sin producto: el detalle **nunca** se abre solo; aviso de una línea con la lista **agrupada** («Medicamento Recetado ×14, GASES VENOSOS…») y enlace a Ajustes → Mapeo; sin repetir el texto. El botón sigue bloqueado | `QuickEditDrawer.tsx` (Δ ≤ 0), `useQuickEditForm.ts`, `DrawerDataAlerts.tsx`, `unmappedSummary.ts` (nuevo, mapper puro) | Agrupado (20 ítems ⇒ 4 grupos); detalle cerrado con ítems sin producto; botón bloqueado y motivo «producto en Siigo de N ítems» | CP0 | Sonnet | `/subtarea CP3` + `ux-copy` | No |
| CP4 | Cliente plegable: cerrado, una línea (nombre, documento, chips ✓/✗); se abre solo si hay un error; ✎, selector y estados no cambian | `DrawerCustomerSection.tsx`, `DrawerCustomerBlock.tsx`, `useQuickEditForm.ts` | Por estado: todo en verde ⇒ cerrado; un campo en rojo ⇒ abierto; los ids `qe-*` siguen alcanzables («Corregir…» lo abre) | CP1 ✅ | Sonnet | `/subtarea CP4` + `frontend-stack` | No |
| CP5 | Ítems «nombre ........ cantidad × valor» con puntos guía; nombre largo cortado con `title` | `DrawerItemsFold.tsx` | Markup: una fila por ítem, sin `<table>`, valor con `drawerMoney`, badge «Sin producto en Siigo» | CP1 ✅ | Sonnet | `/subtarea CP5` + `frontend-stack` | No |
| CP6 | Ancho: medir 480 / 560 / 640 con Playwright en los casos reales (177 ítems, correo largo, cliente nuevo); el ganador va a `ui/Drawer.tsx` | `ui/Drawer.tsx`, `QuickEditDrawer.tsx` (Δ ≤ 0) | Test de la constante de ancho | CP3, CP4, CP5 | Sonnet | `/subtarea CP6` + `run` | No |
| CP7 | Prueba en Playwright (`/run`) de los 5 casos de las capturas: nuevo, existente con correo distinto, correo largo, sin correo en Siigo, 20 ítems sin producto; textos de ayuda como `porRevisar` si cambian | script fuera de git; `ayuda.ts` / `TEXTOS.md` solo si hace falta | Tests de `ayuda` si se toca | CP6 | Sonnet | `/subtarea CP7` + `run` | No |

Orden: `CP0 → CP2` y `CP0 → CP3` (sin mockup) · `CP0 → CP1 → (CP4, CP5)` · `(CP3, CP4, CP5) → CP6 → CP7`.
Todas son **Sonnet** (solo presentación; la emisión no cambia). Ninguna lleva `/code-review high`; corra `/code-review medium` en CP3 y CP4 si el diff pasa de 150 líneas.

## 2. Reglas

- La emisión no cambia: `QuickEditDrawer.payload.test.ts.snap`, el golden de contado y `emissionEligibility.test.ts` no se editan.
- Un ítem sin producto sigue **bloqueando** el botón; solo cambia cómo se avisa.
- Plegar el cliente no oculta errores: con un campo en rojo el bloque se abre solo.
- Refresco: sin dato de servidor nuevo.
- Tamaños: `QuickEditDrawer.tsx` 143 y `DrawerCustomerBlock.tsx` 102 no pasan de 150 tras CP2–CP5; archivos nuevos < 150.
- Gates: `tsc`, `vitest`, `next build` en verde; `noCtrlEnter.test.ts` verde; UI según `UI_UX_DESIGN_SPEC.md` (radio ≤ `rounded-md`).

## 3. Respuestas a las dudas de Jean (verificadas en el código)

- **Correo distinto: ¿cuál vale?** El de **Siigo**. Siigo ignora el bloque `customer` cuando el tercero ya existe (EVIDENCIA_APIS §1.14), por eso la columna dice «Sale en la factura». Para cambiarlo se edita el tercero en Siigo Nube. A qué correo llega el PDF aún no está medido: lo mide CE8.
- **¿«Cliente nuevo» es nuevo de verdad?** Sí: la consulta a Siigo respondió «no existe» para ese documento. Emitir lo crea en Siigo Nube con esos datos (el botón dice «Crear cliente y emitir»). Si Siigo estaba caído, el estado es «Sin confirmar», no «nuevo».

## 4. Decisiones para Jean (defaults en negrita)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-CP1 | ¿Encendió `CUSTOMER_ID_ONLY_ENABLED` en Vercel? Las capturas muestran la nota que solo sale con ella encendida | Confirmar; si no la encendió, avisarme |
| P-CP2 | ¿Plegar el cliente: cerrado por defecto si todo está en verde, abierto si hay error? | **Sí** |
| P-CP3 | Ancho: elegir tras medir en CP6 con el mockup | **Mockup con 480 / 560 / 640** |
| P-CP4 | Mayúsculas: ¿se deja el dato como viene? | **Sí** |
| P-CP5 | En un cliente existente, ¿el cajón dice con claridad que la factura sale con los datos de Siigo? | **Sí** (pedido de Jean al aprobar el mockup): línea en negrita «La factura sale con los datos de Siigo» en el bloque del existente, columna «Sale en la factura · dato de Siigo», y «para cambiarlos, edite el cliente en Siigo Nube». Es el texto de la nota actual de CE5 (`DrawerCustomerBlock.tsx`, `ID_ONLY_NOTE`) reescrito; entra en CP2 |

## 5. Estado de ejecución

| Tarea | Estado |
| :--- | :--- |
| CP0 | ✅ 2026-11-22 (este commit) |
| CP1 | ✅ 2026-11-22 (mockup **aprobado por Jean** el 2026-11-22 con el ajuste P-CP5) |
| CP2 | ✅ 2026-11-22 |
| CP3 | ✅ 2026-11-22 |
| CP4 | ✅ 2026-11-22 |
| CP5 | ✅ 2026-11-22 |
| CP6 | ✅ 2026-11-22 (ancho 640 px, medido; Playwright sobre el cajón aislado) |
| CP7 | ✅ 2026-11-22 (Playwright sobre la app real arrancada, 5 casos × 1366/1920; 0 errores de página) |
