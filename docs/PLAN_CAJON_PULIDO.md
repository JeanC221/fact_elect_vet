# Plan CP: pulido del cajón «Facturar factura» (casos vistos en producción el 2026-11-22)

- **Fecha:** 2026-11-22. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **pendiente de aprobación de Jean** (§4). Sin código aún.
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

## 1. Tareas

| Tarea | Qué | Archivos (todos ≤ 150 líneas, los grandes no crecen) | Modelo | Skill |
| :--- | :--- | :--- | :--- | :--- |
| CP0 | Registrar el plan (backlog, `Last Update`, prefijo en la skill) | docs, `.claude/skills/subtarea/SKILL.md` | Haiku | — |
| CP1 | Mockup `docs/ui/mockups/34-cajon-pulido.html`: cliente plegable, ítems con puntos guía, aviso corto de «sin producto», ancho 480 / 560 / 640, correo largo. **Sin su «sí» no empieza CP3–CP6** | mockup | Sonnet | `frontend-stack` |
| CP2 | Arreglar el desborde del correo (parte la línea, sin scroll horizontal) y su test | `DrawerCustomerBlock.tsx` o la tabla Provet ↔ Siigo | Sonnet | — |
| CP3 | Ítems sin producto: el detalle **nunca** se abre solo; aviso de una línea («20 ítems sin producto en Siigo») con la lista **agrupada** («Medicamento Recetado ×14, GASES VENOSOS…») y enlace a Ajustes → Mapeo; sin duplicar el texto | `QuickEditDrawer.tsx` (Δ ≤ 0), `useQuickEditForm.ts`, `DrawerDataAlerts.tsx`, mapper nuevo del agrupado | Sonnet | `ux-copy` |
| CP4 | Cliente plegable: cerrado muestra una línea (nombre, documento, chips ✓/✗); se abre solo si hay un error; ✎ y estados existentes no cambian | `DrawerCustomerSection.tsx`, `DrawerCustomerBlock.tsx` | Sonnet | `frontend-stack` |
| CP5 | Lista de ítems «nombre ........ cantidad × valor» (puntos guía, corta el nombre largo con tooltip) | `DrawerItemsFold.tsx` | Sonnet | — |
| CP6 | Ancho: medir 480 / 560 / 640 con Playwright en los casos reales (177 ítems, correo largo, cliente nuevo); el ganador va a `ui/Drawer.tsx` | `ui/Drawer.tsx`, `QuickEditDrawer.tsx` | Sonnet | `run` |
| CP7 | Prueba en Playwright de los 5 casos de las capturas | script fuera de git | Sonnet | `run` |

Orden: `CP0 → CP1 (mockup, «sí» de Jean) → CP2 → (CP3, CP4, CP5) → CP6 → CP7`. CP2 puede ir antes del mockup (es un bug).

## 2. Reglas

- La emisión no cambia: `QuickEditDrawer.payload.test.ts.snap`, el golden de contado y `emissionEligibility.test.ts` no se editan.
- Un ítem sin producto sigue **bloqueando** el botón; solo cambia cómo se avisa.
- Plegar el cliente no oculta errores: con un campo en rojo el bloque se abre solo.
- Refresco: sin dato de servidor nuevo.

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

## 5. Estado de ejecución

| Tarea | Estado |
| :--- | :--- |
| CP0–CP7 | ⏳ (plan pendiente de aprobación) |
