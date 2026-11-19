# Plan MD — Modos Pruebas y Producción: jerarquía visual

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19: «sí» a la dirección del mockup `docs/ui/mockups/23-modos.html`; nombre del chip de Pruebas: **«Pruebas · sin DIAN»**). Prefijo `MD` = *Modos*. Ejecución: `/subtarea MD<n>`.
- **Origen:** Jean (2026-11-19): mejorar visualmente cómo se ven los modos Pruebas y Producción.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.
- **Solo UI.** La emisión, los claims, `src/app/api/**`, la lógica de `emissionModeTag()` (qué modo es cada cosa) y los textos de bloqueo **no cambian**. Sin DDL.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | El énfasis está invertido: Producción (lo normal) y Pruebas (lo riesgoso) son chips del mismo tamaño; Producción siempre en verde. En Pruebas solo hay un chip ámbar y una franja fina | [CÓDIGO] `EmissionModeTag.tsx:11-14,46-72` |
| H-2 | El nombre del chip de Pruebas («Pruebas · no van a la DIAN») sale de **un solo lugar** (`emissionModeTag().label`) y se **repite a mano** en el cajón (`QuickEditDrawer.tsx:246`) y en `CredentialsForm.tsx:31,216` | [CÓDIGO] `emissionModeState.ts:201` |
| H-3 | `data-mode` y `data-mode-strip` los usan pruebas y capturas: se conservan | [CÓDIGO] `EmissionModeTag.tsx:47,66` |
| H-4 | Tres superficies muestran el modo: la **barra** (`NavBar`), el **pie del cajón** de emitir y **Ajustes → Credenciales** (tarjetas + diálogo de cambio); Catálogo reusa el chip | [CÓDIGO] `NavBar.tsx:60,164`, `QuickEditDrawer.tsx:246`, `CredentialsForm.tsx`, `settings/mapping/page.tsx:38` |
| H-5 | La ayuda **no** cita el chip literal: el glosario «Pruebas / Producción» y sus globos quedan igual. `INVENTARIO.md:66` sí cita «Pruebas · no van a la DIAN» y se actualiza | [CÓDIGO] `ayuda.ts:374`; `docs/ayuda/INVENTARIO.md:66` |
| H-6 | Pruebas que fijan hoy el nombre largo: `emissionModeState.test.ts:151`, `CredentialsForm.test.ts:35` | [CÓDIGO] |
| H-7 | Archivos sobre 150 líneas que **no crecen**: `CredentialsForm.tsx` (240), `NavBar.tsx` (167), `QuickEditDrawer.tsx` (595), `emissionModeState.ts` (203). Lo nuevo va en archivos nuevos | `wc -l` |
| H-8 | Contraste: blanco sobre `#B45309` = 5,0:1 (≥ 4,5) para el chip sólido de Pruebas; `#4A3200` sobre `#FDE9A6` para la franja. **No lo sé** si el ámbar oscuro se confunde con el «rechazada» rojo en impresión en gris: por eso Pruebas lleva siempre ícono (frasco) y la palabra, nunca solo color | mockup 23 |
| H-9 | La franja «sin confirmar» hoy no ofrece acción; el mockup añade **Recargar** (`window.location.reload()`), que es lo que el texto ya pide | [CÓDIGO] `EmissionModeTag.tsx:74-90` |

## 1. Diseño (lo fija el mockup `23-modos.html`, aprobado)

- **Tres estados** — Producción: chip blanco, punto verde, sin ruido. Pruebas: chip sólido `#B45309`, mayúsculas, ícono de frasco, «· sin DIAN»; la barra lleva un borde superior de 3 px y la franja una etiqueta «PRUEBAS». Sin confirmar: chip rojo sólido, borde rojo, etiqueta «EMISIÓN BLOQUEADA» y botón **Recargar**.
- **Credenciales:** cada modo es una tarjeta con encabezado de color + ícono, «¿Llega a la DIAN?» / «¿Tiene validez legal?» (Sí/No), pie corto y el radio real («Usar Pruebas» / «Usar Producción»). Marca **«Modo actual»** en el guardado (`initialMode`).
- **Diálogo de cambio:** dos casillas origen (tenue, borde punteado) → destino; el peligro («no tendrán validez legal») en bloque de borde rojo. **Textos iguales.**
- **Teléfono (< 640 px):** chip corto («Pruebas», «Producción») y franja de una línea; el texto largo queda en `title`/`sr-only` como hoy.
- **Tokens nuevos** (en `globals.css`, junto a los de estado; no hay valores sueltos en componentes): `mode-test` `#B45309`, `mode-test-soft` `#FDE9A6`, `mode-test-ink` `#4A3200`.

## 2. Tareas

Sin DDL, **sin tocar `src/app/api/**`, emisión ni claims**. Gates de `.claude/CLAUDE.md` en todas. Archivos nuevos < 150 líneas; los de H-7 no crecen (delta ≤ 0).

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **MD0** | Registrar el plan y el prefijo `MD` | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | Solo documentación |
| **MD1** | **Mockup** `23-modos.html` (A-01 chip y franja · A-02 sin confirmar · A-03 tarjetas · A-04 diálogos · A-05 teléfono) | `docs/ui/mockups/23-modos.html`, `.png` | Sonnet | No | ✅ aprobado por Jean (2026-11-19): dirección sí, nombre «Pruebas · sin DIAN» |
| **MD2** | **Chip, franja, barra y pie del cajón.** Nombre nuevo en `emissionModeTag().label` y en el cajón; chip por estado, franja con etiqueta, borde superior de la barra por modo (clase calculada en `EmissionModeTag.tsx`, `NavBar` solo la aplica), botón **Recargar**; tokens | `src/app/globals.css`, `src/mappers/emissionModeState.ts` (solo el texto de `label`, delta 0) + test, `src/components/EmissionModeTag.tsx` + test, `src/components/NavBar.tsx` (delta ≤ 0), `src/components/QuickEditDrawer.tsx:246` (solo el texto, delta 0) | Sonnet | No | Tests primero (RED): `label` = «Pruebas · sin DIAN»; Producción sin franja y chip con `data-mode="production"`; Pruebas con ícono + texto + clase de borde de barra; sin confirmar con «Emisión bloqueada» y botón **Recargar**; `data-mode`/`data-mode-strip` intactos; el título/`sr-only` sigue diciendo que no llega a la DIAN. Ningún color como único dato |
| **MD3** | **Credenciales: tarjetas y diálogo.** Extrae a archivos nuevos las tarjetas y el resumen de cambio; `CredentialsForm.tsx` los usa y **baja** de tamaño. Radios reales, `onSave`/confirmación y mensajes **sin cambios** | `src/components/EmissionModeCards.tsx` (nuevo), `src/components/ModeChangeSummary.tsx` (nuevo), `src/components/CredentialsForm.tsx` (delta < 0), `CredentialsForm.test.ts` | Sonnet | **Sí** | Tests primero: dos radios con nombre accesible «Usar Pruebas» / «Usar Producción»; «Modo actual» solo en `initialMode`; con cambio de modo se pide confirmación igual que hoy (sin guardar antes); el texto de consecuencia de «Volver a Pruebas» literal; `CredentialsForm.test.ts` deja de fijar «no van a la DIAN» y fija «sin DIAN». Teclado: Tab y flechas entre radios, foco visible |
| **MD4** | **Cierre.** Playwright (`/run`, procedimiento de `docs/ui/captura/README.md`, interceptando `GET /api/emission-mode`): los 3 estados en escritorio, tablet y 390 px; cambiar de modo en Credenciales con el diálogo; teclado. Docs: `INVENTARIO.md`, `UI_UX_DESIGN_SPEC.md` (tokens y jerarquía), `README.md` si cita el chip | `docs/ayuda/INVENTARIO.md`, `docs/proyecto/UI_UX_DESIGN_SPEC.md`, `README.md`, `docs/PROJECT_STATE.md` | Sonnet | No | Sin Playwright en la sesión: «código listo, Playwright sin correr», no ✅. La ayuda no cambia (H-5); si el glosario o `ayuda.test.ts` fallan, es señal de un literal roto |

**Orden:** `MD0 → MD1 ✅ → MD2 → MD3 → MD4`. MD2 y MD3 son independientes entre sí; cada paso deja la app usable.

## 3. Evidence gate

No hay guarda de emisión ni dato de un vendor: **ningún guard nuevo**. Una sola pregunta de seguridad (MD3): el diálogo de cambio de modo es la barrera antes de timbrar en la DIAN. **Radio de daño** si se rompiera: pasar a Producción sin confirmar emitiría documentos con validez legal. Por eso la confirmación, `onSave` y el `PUT` no se tocan y el test de MD3 exige «sin confirmar no hay guardado».

## 4. Pendientes manuales

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| Tras MD2 | 👤 Jean | Ver la barra en Pruebas y en Producción en el preview |
| Tras MD3 | 👤 Jean | Probar el cambio de modo en Credenciales **en un entorno de pruebas** (no en el de la clínica) |

## 5. Decisiones y preguntas (con default)

| # | Pregunta | Respuesta / default |
| :--- | :--- | :--- |
| P-MD0 | ¿Dirección visual del mockup? | **Sí** (Jean, 2026-11-19) |
| P-MD1 | ¿Nombre del chip de Pruebas? | **«Pruebas · sin DIAN»** (Jean, 2026-11-19) |
| P-MD2 | ¿El chip de Producción se muestra siempre? | **Sí**, discreto |
| P-MD3 | ¿Botón Recargar en «sin confirmar»? | **Sí** (H-9) |
| P-MD4 | ¿El glosario de ayuda cambia? | **No** (H-5) |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| MD0 | Haiku | No | ✅ | 2026-11-19 | este commit |
| MD1 | Sonnet | No | ✅ mockup `23-modos.html` aprobado por Jean | 2026-11-19 | este commit |
| MD2 | Sonnet | No | ✅ | 2026-11-19 | este commit |
| MD3 | Sonnet | Sí | ✅ | 2026-11-19 | este commit |
| MD4 | Sonnet | No | ✅ | 2026-11-19 | este commit |
