# Plan EM — Indicativo visual de quién emitió (chapa de iniciales)

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19, con los defaults de §3; el diseño lo delegó él en el chat: «como tú veas mejor, sin caer en lo genérico, profesional»). Va **antes** del plan AJ. Prefijo `EM`.
- **Origen:** pedido de Jean (2026-11-19): un indicativo —nombre, logo o color— de quién hizo la factura.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | El nombre ya existe: `emittedByName` (`display_name`). Historial: columna «Emitida por» solo ≥ 1280 px, nota «Emitió: …» debajo; cajón: «… por {nombre}». La cola no muestra emisor | [CÓDIGO] `InvoiceHistory.tsx:410,443,461`, `InvoiceSnapshotDrawer.tsx:42` |
| H-2 | La respuesta del Historial trae `emittedByName` y `annulledByName`, **no el id** de la persona | [CÓDIGO] `src/mappers/invoiceHistory.ts:84,111,148` |
| H-3 | `UI_UX_DESIGN_SPEC.md`: radio ≤ `rounded-md`, nada de ilustraciones genéricas ⇒ **sin círculos, sin muñecos, sin logo** (el logo es de la clínica, no distingue personas) | [CÓDIGO] `UI_UX_DESIGN_SPEC.md:62` |
| H-4 | Los colores de estado (verde = aceptada, ámbar = pendiente, rojo = rechazada) **no pueden** usarse para personas: confundirían el estado fiscal con la persona | mockup 20, `.x-badge` |
| H-5 | `InvoiceHistory.tsx` supera 150 líneas: no crece; lo nuevo va en archivos nuevos | `wc -l` |

## 1. Diseño (propuesta, ver mockup `docs/ui/mockups/22-emisor.html`)

- **Chapa** cuadrada de 24 px con `rounded-md`, 2 iniciales en negrita, fondo tinte suave + texto oscuro (≥ 4,5:1) + borde de 1 px. Siempre **junto al nombre** (el color nunca es el único dato: accesible y imprimible en gris).
- **Paleta de 6 tonos fríos y apagados** (índigo, verde azulado, violeta, cielo, pizarra, malva) que **no** repiten verde/ámbar/rojo de estado ni el azul de acción.
- **Color por nombre** (hash estable del nombre normalizado ⇒ mismo nombre, mismo color, sin tocar el servidor). Al renombrar a alguien el color cambia; se acepta (P-EM1).
- Sin nombre ⇒ «—» como hoy (nunca una chapa vacía ni inventada). Un nombre de una palabra ⇒ 1 inicial.
- Dónde: Historial («Emitida por» y «Anulada por», y la nota «Emitió:» en pantallas chicas) y cajón de detalle. **Cola: no** (P-EM2).

## 2. Tareas

Sin DDL. Gates de `.claude/CLAUDE.md`. Archivos nuevos < 150 líneas; `InvoiceHistory.tsx` y `InvoiceSnapshotDrawer.tsx` no crecen (delta ≤ 0).

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **EM0** | Registrar el plan y el prefijo `EM` | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | Solo documentación |
| **EM1** | **Mockup** `22-emisor.html` (chapa, 6 tonos, Historial, cajón, pantalla chica, sin nombre) | `docs/ui/mockups/22-emisor.html` | Sonnet | No | 👤 **Jean aprueba** antes de EM2 |
| **EM2** | `staffBadge.ts` (mapper puro: iniciales, índice de tono por hash, nombre vacío ⇒ `null`) y `StaffBadge.tsx` (componente), usados en Historial y cajón | `src/mappers/staffBadge.ts`, `src/components/StaffBadge.tsx` (nuevos), `InvoiceHistory.tsx`, `InvoiceSnapshotDrawer.tsx` | Sonnet | No | Tests primero: iniciales con tildes, espacios, una palabra, emoji, vacío; mismo nombre ⇒ mismo tono; los 6 tonos con contraste ≥ 4,5:1 (test numérico); componente siempre pinta el nombre al lado |
| **EM3** | Cierre: README si cita la columna, estado, ayuda no cambia | `docs/PROJECT_STATE.md` | Haiku | No | — |

**Orden:** `EM0 → EM1 → EM2 → EM3`.

## 3. Preguntas con default

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-EM1 | ¿Color por nombre (cambia al renombrar) o por id (estable, exige leer el id en `src/app/api`, solo lectura)? | **Por nombre** |
| P-EM2 | ¿También en la cola? | **No** (la cola no muestra emisor hoy) |
| P-EM3 | ¿«Anulada por» también lleva chapa? | **Sí**, mismo componente |

## Estado de ejecución

| # | Modelo | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- |
| EM0 | Haiku | ✅ | 2026-11-19 | este commit |
| EM1 | Sonnet | ✅ mockup aprobado por Jean («aprobado todo») | 2026-11-19 | este commit |
| EM2 | Sonnet | ✅ | 2026-11-19 | este commit |
| EM3 | Haiku | ✅ | 2026-11-19 | este commit |
