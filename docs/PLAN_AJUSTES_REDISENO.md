# Plan AJ — Rediseño de Ajustes (navegación lateral en vez de una columna larga)

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19). Ejecución: `/subtarea AJ<n>` (prefijo `AJ` = *Ajustes*). **Se ejecuta después del plan UP** (`docs/PLAN_USUARIOS_PULIDO.md`): primero se termina Usuarios.
- **Origen:** Jean (2026-11-19): «ese Ajustes en una sola columna larga lo veo raro». Hoy `/settings` apila 9 bloques y, aparte, 5 pantallas con su propio marco.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | `/settings` apila, en una columna de 760 px: conexiones, «Inicio de la app», seis paneles de administración (Estado DIAN, Emisiones bloqueadas, Reparar historial, Facturas revertidas, Pendientes antiguos, Auditoría) y, al final, cinco enlaces (Mi perfil, Cambiar contraseña, Credenciales, Catálogo, Usuarios) | [CÓDIGO] `src/app/settings/page.tsx:51-129` |
| H-2 | Cada subpantalla (`credentials`, `mapping`, `users`, `profile`, `password`) dibuja su **propio marco** (`<main>`, `NavBar`, botón «Ajustes»/«Inicio», ancho propio: 640, 1040…). No hay `layout.tsx` de `/settings`; los de `credentials` y `mapping` solo ponen el título | [CÓDIGO] `src/app/settings/*/page.tsx`, `credentials/layout.tsx` |
| H-3 | La política de acceso **no se mueve**: `ADMIN_ONLY_RULES` en `proxy.ts` (prefijos `/settings/credentials`, `/mapping`, `/users`) + `requireAdmin` en las APIs. Un `layout` de navegación **no es una frontera de seguridad**; solo oculta enlaces | [CÓDIGO] `src/proxy.ts:76-90` |
| H-4 | `/settings/password` **no lleva `NavBar`** a propósito: con sesión `mcp` (contraseña temporal) sus enlaces llevarían de vuelta a ella. El menú lateral **no debe aparecer ahí** | [CÓDIGO] `src/app/settings/password/page.tsx:31`; `settings/page.tsx:43` |
| H-5 | Los paneles de administración se ocultan bajo 640 px (`DesktopOnlyNotice`, T16 R-08b: los desbloqueos tienen costo fiscal) | [CÓDIGO] `settings/page.tsx:83-91` |
| H-6 | La ayuda cita nombres **literales** de pantalla («Ajustes → Conexiones», **Catálogo**, **Usuarios**, **Auditoría**…) y `ayuda.test.ts` exige que cada negrita exista en el código y cada `AyudaBoton pantalla="…"` esté montado (`conexiones`, `paneles`, `inicio`, `credenciales`, `catalogo`, `entrar`). Renombrar una sección rompe la ayuda | [CÓDIGO] `src/content/ayuda.ts`, `ayuda.test.ts:45-60,109-130` |
| H-7 | Ancho útil: el equipo usa PC de escritorio; el diseño ya prevé tablet (T16). **No lo sé** si usan Ajustes en teléfono: el plan lo cubre con un menú superior compacto, sin invertir en más | `docs/proyecto/UI_UX_DESIGN_SPEC.md` |

## 1. Propuesta de estructura (la fija el mockup de AJ1)

Menú lateral izquierdo (≈ 200 px) y contenido a la derecha, una sola sección por vez. **Las URL actuales no cambian** (los enlaces, la ayuda y `proxy.ts` siguen valiendo); se añade solo `/settings/tools`.

| Grupo | Sección | Ruta | Quién | Contenido |
| :--- | :--- | :--- | :--- | :--- |
| General | **Conexiones** | `/settings` | todos | Conexiones con Provet y Siigo + «Inicio de la app» |
| Administración | **Credenciales** | `/settings/credentials` | admin | igual que hoy |
| Administración | **Catálogo** | `/settings/mapping` | admin | igual que hoy (incluye formas de pago) |
| Administración | **Usuarios** | `/settings/users` | admin | igual que hoy |
| Administración | **Herramientas** | `/settings/tools` (nueva) | admin | Los 6 paneles de hoy (Estado DIAN … Auditoría) |
| Mi cuenta | **Mi perfil** · **Cambiar contraseña** | `/settings/profile` · `/settings/password` | todos | igual que hoy; la contraseña con sesión `mcp` **sin menú** (H-4) |

Recepción ve «General» y «Mi cuenta» y la línea «Credenciales, catálogo y usuarios: solo el administrador». Bajo 768 px el menú pasa a una barra horizontal compacta arriba.

## 2. Tareas

Sin DDL, **sin tocar emisión ni APIs** (`src/app/api/**` intacto). Gates de `.claude/CLAUDE.md` en todas. Archivos nuevos < 150 líneas; los de `src/components`, `src/mappers` y `src/services` sobre 150 no crecen. `src/app` está fuera del límite pero no se infla sin motivo.

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **AJ0** | Registrar el plan y el prefijo `AJ` en la skill, el índice y el estado | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | Solo documentación |
| **AJ1** | **Mockup** `docs/ui/mockups/21-ajustes.html`: A-01 admin escritorio (menú + Conexiones), A-02 admin en Herramientas, A-03 recepción, A-04 tablet/teléfono (barra superior), A-05 contraseña temporal sin menú. Misma paleta, radios y densidad que `20-usuarios.html` (`UI_UX_DESIGN_SPEC.md`: sin sombras grandes ni `rounded-2xl`) | `docs/ui/mockups/21-ajustes.html` | Sonnet | No | 👤 **Jean aprueba** el mockup antes de AJ2. Es la compuerta del plan: sin «sí», no se toca la UI |
| **AJ2** | **Navegación pura.** `settingsNav.ts`: lista de secciones por rol, sección activa por ruta, y el texto de recepción. Tests primero: recepción **nunca** recibe una sección de administración; toda ruta del menú existe como página; los nombres de sección contienen los literales que la ayuda cita (H-6); `/settings/password` con `mcp` no recibe menú | `src/mappers/settingsNav.ts` (nuevo), `src/mappers/settingsNav.test.ts` (nuevo) | Sonnet | No | Tests verdes; el mapper no decide acceso (H-3), solo qué enlaces mostrar |
| **AJ3** | **Marco compartido.** `SettingsShell` (menú lateral / barra superior) y `src/app/settings/layout.tsx`, que lo aplica **salvo** a `/settings/password` (H-4). Un solo `NavBar`, un solo ancho de contenido y un solo «Inicio»; el botón «Ajustes» de cada subpantalla desaparece | `src/components/SettingsShell.tsx` (nuevo), `src/components/SettingsMenu.tsx` (nuevo), `src/app/settings/layout.tsx` (nuevo), las 5 `page.tsx` de `settings/*` (solo quitar su marco) | Sonnet | Sí | Ninguna pantalla duplica `NavBar`; la contraseña temporal no muestra menú; cada `AyudaBoton` de H-6 sigue montado; `proxy.ts` y las APIs sin diff |
| **AJ4** | **Contenido de `/settings` y `/settings/tools`.** `/settings` queda en Conexiones + «Inicio de la app»; los seis paneles pasan a `/settings/tools` con el mismo aviso bajo 640 px (H-5) y `AyudaBoton pantalla="paneles"`. Prefijo `/settings/tools` en `ADMIN_ONLY_RULES` **y** comprobación de admin en la página. Se retiran los enlaces apilados de `settings/page.tsx` (los reemplaza el menú) | `src/app/settings/page.tsx`, `src/app/settings/tools/page.tsx` (nuevo), `src/proxy.ts` | Sonnet | Sí | Un empleado que abre `/settings/tools` es redirigido igual que en `/settings/users`; `routeAuthz`/tests de `proxy` cubren el prefijo nuevo; ningún panel cambia de comportamiento |
| **AJ5** | **Cierre.** Playwright (`/run`): admin y recepción, escritorio/tablet/teléfono, navegación por teclado (Tab recorre el menú y el foco se ve), contraseña temporal sin menú. Ayuda: «Ajustes → Herramientas» donde hoy dice «Ajustes → Estado DIAN…», y `docs/ayuda/MANTENIMIENTO.md`. README §3.6 | `src/content/ayuda.ts`, `docs/ayuda/MANTENIMIENTO.md`, `README.md`, `docs/PROJECT_STATE.md` | Sonnet | No | Sin Playwright en la sesión: «código listo, Playwright sin correr», no ✅. Los textos de ayuda que cambien de ruta entran como `porRevisar` hasta el «sí» de Jean |

**Orden:** `AJ0 → AJ1 (👤) → AJ2 → AJ3 → AJ4 → AJ5`. Cada paso deja la app usable: hasta AJ3 el menú convive con las URL de hoy; AJ4 es el que mueve los paneles.

## 3. Evidence gate

No hay guarda de emisión ni dato de un vendor. **Una sola pregunta de seguridad (AJ4): el prefijo nuevo.** Radio de daño: si `/settings/tools` quedara sin su regla, un empleado vería paneles cuyas APIs ya responden 403 (siguen con `requireAdmin`): el costo es una pantalla vacía de errores, no un desbloqueo. Por eso el prefijo se prueba en `proxy` **y** la página redirige.

## 4. Pendientes manuales

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| Antes de AJ2 | 👤 Jean | Aprobar `21-ajustes.html` (o pedir cambios) |
| Tras AJ4 | 👤 Jean | Entrar como administración y como recepción y revisar el menú |
| Tras AJ5 | 👤 Jean | «Sí» a los textos de ayuda que cambien de ruta |

## 5. Preguntas abiertas (con default)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-AJ1 | ¿Los seis paneles de Herramientas en una página o uno por sección del menú? | **Una página** con los paneles en el orden de hoy; si el mockup se ve largo, pestañas. Lo decide el mockup |
| P-AJ2 | ¿Se cambian las URL (`/settings/catalogo` en vez de `/settings/mapping`)? | **No.** Las URL no cambian (la ayuda, los favoritos y `proxy.ts` siguen valiendo) |
| P-AJ3 | ¿Teléfono? | Barra superior compacta y nada más (H-7); los paneles de administración siguen ocultos bajo 640 px |
| P-AJ4 | ¿Se renombra alguna sección? | **No**: los nombres son los de hoy (H-6) |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| AJ0 | Haiku | No | ✅ | 2026-11-19 | este commit |
| AJ1 | Sonnet | No | ✅ mockup `21-ajustes.html` aprobado por Jean (A-01…A-05: «aprobado todo») | 2026-11-19 | 82c40b1 + este |
| AJ2 | Sonnet | No | ✅ | 2026-11-19 | este commit |
| AJ3 | Sonnet | Sí | ✅ | 2026-11-19 | este commit |
| AJ4 | Sonnet | Sí | ✅ | 2026-11-19 | este commit |
| AJ5 | Sonnet | No | ✅ Playwright corrido (33 comprobaciones, 3 explicadas); texto «paneles» en `porRevisar` hasta el «sí» de Jean | 2026-11-19 | este commit |
