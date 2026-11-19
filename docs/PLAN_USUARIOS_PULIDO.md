# Plan UP — Usuarios, segunda parte: quitar bloqueo, editar nombre, ocultar desactivadas

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19, con las decisiones de §4). Ejecución: `/subtarea UP<n>` (prefijo `UP` = *Usuarios, pulido*). Va **antes** del plan AJ (`docs/PLAN_AJUSTES_REDISENO.md`): primero se termina Usuarios, después se rediseña Ajustes.
- **Origen:** pedido de Jean (2026-11-19) tras ver `/settings/users`: (1) «si se bloquea un usuario, ¿se desbloquea?», (2) poder corregir el nombre, (3) ocultar las cuentas desactivadas, (4) **no** borrar usuarios.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | El bloqueo de login es del **freno de intentos**: 5 fallos por correo o 30 por IP en 15 min ⇒ 15 min de bloqueo. Se **vence solo**; tras vencer, la persona tiene 5 intentos nuevos (los fallos viejos salen de la ventana). Un login correcto borra el contador | [CÓDIGO] `src/mappers/loginRateLimit.ts:15-17,40-44` |
| H-2 | **Restablecer contraseña no toca `login_rate_limits`**: con la cuenta bloqueada, la persona tiene contraseña nueva y aun así espera hasta 15 min | [CÓDIGO] `staffAdmin.ts` no menciona la tabla; `loginRateLimitStore.ts` es el único que la escribe |
| H-3 | La fila del freno se identifica por un **HMAC con secreto del servidor** (`rl:email:<correo normalizado>`), no por el correo en claro. Para borrarla hay que calcular la misma clave: `rateLimitKey` (privada, `loginRateLimitStore.ts:112`) | [CÓDIGO] `loginRateLimitStore.ts:112-120` |
| H-4 | El login bloquea las filas en orden fijo **IP → correo** (§13.2-D.3). Borrar la fila de correo sin tocar la de IP no rompe ese orden; borrar la de IP afectaría a **toda la clínica** (una sola salida NAT) | [CÓDIGO] `loginRateLimitStore.ts:117-121`, `loginRateLimit.ts:9-12` |
| H-5 | `loginRateLimitStore.ts` tiene **236 líneas** (sobre el límite): no puede crecer. Exportar `rateLimitKey` es solo agregar `export` (0 líneas) | `wc -l` 2026-11-19 |
| H-6 | `staffAdmin.ts` está en **150 líneas**: toda lógica nueva va en archivos nuevos | `wc -l` 2026-11-19 |
| H-7 | Las facturas, anulaciones y auditoría apuntan a `staff_users.id`, **no al nombre**. Cambiar `display_name` no rompe nada; el historial mostrará el nombre nuevo también en lo ya emitido | [CÓDIGO] `docs/sql/SQL_T8_identidad.sql:114-129`; `.claude/CLAUDE.md` (historial muestra `display_name`, nunca correo ni id) |
| H-8 | Borrar un usuario **no se hace**: `emitted_by`, `annulled_by` y `receipt_confirmed_by` referencian `staff_users` sin `ON DELETE SET NULL`; el borrado fallaría o dejaría facturas sin responsable. Desactivar ya cumple (no entra, se cierran sus sesiones) | [CÓDIGO] `SQL_T8_identidad.sql:114-123`, `SQL_P4_recibo_abono.sql:17` |
| H-9 | La barra superior muestra `displayName` de la sesión. **No lo sé** si el PC de esa persona lo actualiza sin recargar o reentrar: UP2 lo mide y lo documenta, no lo supone | [CÓDIGO] `src/services/auth.ts:59-60` |
| H-10 | Los eventos `staff.*` hoy son 5 (`staffAdminRules.ts:22-27`). Se suman 2: `staff.lockout_cleared` y `staff.name_changed`. **No lo sé** si `sanitizeAuditEvent` acepta nombres nuevos sin tocar `auditEvent.ts`: UP1 lo resuelve antes de escribir | [CÓDIGO] `src/mappers/auditEvent.ts:88-90` |

## 1. Tareas

Sin DDL. Gates de `.claude/CLAUDE.md` en todas. Archivos nuevos < 150 líneas; los archivos sobre 150 no crecen (delta ≤ 0).

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **UP0** | Registrar el plan y el prefijo `UP` en la skill, el índice y el estado | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | Solo documentación |
| **UP1** | **Servicio.** (a) `clearEmailLockout(db, email)`: borra **solo la fila de correo** del freno (nunca la de IP). (b) `unlockStaffLogin(db, actor, target)`: busca el correo por id, borra la fila y escribe `staff.lockout_cleared` con el actor de la sesión, en una transacción. (c) `readEmailLockouts(db, emails)`: `lockedUntil` de cada correo (para que el listado diga «Bloqueada»). (d) `renameStaffUser(db, actor, target, displayName)`: valida con `parseDisplayName`, solo `display_name`, evento `staff.name_changed` **sin el nombre** en la auditoría. Resolver H-10 antes de escribir | `src/services/loginRateLimitClear.ts` (nuevo), `src/services/staffAdminProfile.ts` (nuevo), `src/services/staffAdminProfileSql.ts` (nuevo), `src/services/loginRateLimitStore.ts` (**solo** `export` de `rateLimitKey`, 0 líneas), `src/mappers/staffAdminRules.ts` (2 eventos), `src/mappers/auditEvent.ts` solo si H-10 lo exige | **Opus** | Sí | Tests primero. Unit: borra la fila de correo y **deja la de IP**; id inexistente ⇒ `not_found`; sin fila ⇒ éxito idempotente (no hay nada que quitar, igual se audita); nombre inválido ⇒ rechazo; la auditoría no lleva el nombre ni el correo. `.pg` con Postgres real: un login concurrente que tiene la fila bloqueada no deja el borrado colgado (`lock_timeout` de `TX_SETUP_SQL`) ni rompe el orden IP→correo; dos «quitar bloqueo» seguidos no fallan |
| **UP2** | **API.** `PATCH /api/settings/users/[id]` suma las acciones `unlock` y `rename` (con `displayName`); `reset` además limpia el bloqueo del correo (**best-effort**: la contraseña nueva ya existe y se muestra una vez, un fallo al limpiar no la pierde; se registra el código y la respuesta lleva `lockoutCleared: false`). `GET` suma `lockedUntil` a cada fila. Esquema Zod estricto (unión por `action`; `rename` sin `displayName` ⇒ 400). Medir H-9 y anotarlo | `src/app/api/settings/users/[id]/route.ts` (+ tests), `src/app/api/settings/users/route.ts` (+ tests), `src/schemas/staffUserAdmin.ts` | Sonnet | Sí | Empleado 403 en `unlock` y `rename`; sin sesión 401; `rename` con nombre vacío/largo/con caracteres invisibles ⇒ 400 en español; `unlock` y `rename` sobre id inexistente ⇒ 404; el listado jamás lleva hash; `reset` de una cuenta bloqueada la deja entrar de inmediato |
| **UP3** | **Mockup** (adenda a `20-usuarios.html`): U-06 fila «Bloqueada hasta 14:32» con botón **Quitar bloqueo**; U-07 diálogo **Editar nombre**; U-08 filtro **Ocultar desactivadas** (activo por defecto) con su contador «3 ocultas». Mismo formato y paleta que U-01…U-05 | `docs/ui/mockups/20-usuarios.html` | Sonnet | No | 👤 **Jean aprueba** antes de UP4. Puede hacerse en cualquier momento antes de UP4 |
| **UP4** | **Pantalla.** Botón **Quitar bloqueo** (solo en filas bloqueadas) y **Editar nombre** (diálogo con el nombre actual) en la tabla; filtro **Ocultar desactivadas** (activo por defecto, estado local; el contador dice cuántas oculta); mensajes de error en español. Todo por `staffAdminClient`. Una cuenta desactivada no ofrece Editar nombre | `src/components/UsersTable.tsx`, `UsersPanel.tsx`, `UserRenameDialog.tsx` (nuevo), `src/mappers/staffUsersView.ts`, `src/services/staffAdminClient.ts`, `src/hooks/useStaffUsers.ts` | Sonnet | No | **Mockup UP3 aprobado.** Ningún componente llama a la API directo; paleta y radios de `UI_UX_DESIGN_SPEC.md`; con el filtro activo y 0 desactivadas no se muestra ruido |
| **UP5** | **Cierre.** Ayuda: pantalla `usuarios` suma pasos/fallas (bloqueo, editar nombre, filtro) como `porRevisar` hasta el «sí» de Jean. README §«Cuentas» y §7.6 («no puedo entrar»: esperar 15 min o **Quitar bloqueo**). Anotar P-U4 como **revisada** y H-8 como decisión | `README.md`, `src/content/ayuda.ts`, `docs/proyecto/PROJECT_REQUIREMENTS.md` si cita el rename, `docs/PROJECT_STATE.md` | Haiku | No | Textos de ayuda nuevos como `porRevisar` |

**Orden:** `UP0 → UP1 → UP2 → UP4 → UP5`; **UP3 (mockup)** en cualquier momento antes de UP4. Hasta que UP1–UP4 estén desplegadas, el script `scripts/usuarios.ts` sigue siendo el respaldo.

## 2. Evidence gate (UP1, UP2: quitar el bloqueo debilita un freno)

| Pregunta | Respuesta |
| :--- | :--- |
| 1. ¿Documentado? | Sí, en el propio repo: §13.2-D.6 de `docs/AUDIT_REPORT.md` fija los valores del freno («design values, not measured»). No es dato de Provet ni de Siigo. No documenta una vía de desbloqueo manual: es una función nueva, acotada |
| 2. ¿Endpoint o campo nativo? | No aplica a vendors. Se reutiliza la tabla `login_rate_limits` y su clave HMAC (`rateLimitKey`); no se copia el formato `rl:email:` a mano |
| 3. ¿Posible en los datos de la clínica? | Sí: 5 personas que escriben mal la clave en horas pico, con una sola IP compartida. El caso que motiva el plan (H-2) ocurre sin atacante |
| 4. Radio de daño | Quitar el bloqueo de **un correo** permite 5 intentos más sobre esa cuenta; solo administración, con auditoría (`staff.lockout_cleared`, actor de la sesión) y **sin tocar la fila de IP**, que protege a toda la clínica. Si el botón fallara en silencio, la persona espera 15 min como hoy (se vence solo). Ninguna ruta de emisión ni documento fiscal se toca |

## 3. Pendientes manuales

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| Antes de UP4 | 👤 Jean | Aprobar el mockup de UP3 |
| Tras UP4 desplegado | 👤 Jean | Con una cuenta de prueba: fallar la clave 5 veces, ver «Bloqueada», **Quitar bloqueo**, entrar; **Editar nombre** y ver el cambio en el Historial |
| Tras UP5 | 👤 Jean | Dar el «sí» a los textos de ayuda nuevos |

## 4. Decisiones de Jean (2026-11-19, en el chat) y preguntas con default

| # | Decisión / pregunta | Respuesta |
| :--- | :--- | :--- |
| D-UP1 | ¿Quitar bloqueo? | **Sí**, para usar la cuenta de inmediato si es urgente |
| D-UP2 | ¿Editar nombre o correo? | **Solo el nombre de pantalla** (`display_name`). El correo no se cambia (revisa P-U4) |
| D-UP3 | ¿Ocultar desactivadas? | **Sí**, filtro activo por defecto |
| D-UP4 | ¿Eliminar usuarios? | **No.** Desactivar es el único «eliminar» (H-8) |
| P-UP1 | ¿Restablecer contraseña también quita el bloqueo? | **Sí** (H-2), best-effort |
| P-UP2 | ¿Se avisa «Bloqueada» en el listado o el botón se ve siempre? | **Solo en filas bloqueadas** (UP1 `readEmailLockouts`). Si leerlo complicara el listado, se cae a «botón siempre visible» y se anota |
| P-UP3 | ¿Quitar bloqueo toca también la IP? | **No.** Es de toda la clínica |
| P-UP4 | ¿Cambiar el rol de una cuenta? | **No en este plan** (P-U3 sigue igual) |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| UP0 | Haiku | No | ✅ | 2026-11-19 | este commit |
| UP1 | Opus | Sí | ✅ | 2026-11-19 | este commit |
| UP2 | Sonnet | Sí | ✅ | 2026-11-19 | este commit |
| UP3 | Sonnet | No | ✅ mockup aprobado por Jean (U-06, U-07, U-08: «sí a todos») | 2026-11-19 | daf59a4 + este |
| UP4 | Sonnet | No | ✅ | 2026-11-19 | este commit |
| UP5 | Haiku | No | ✅ | 2026-11-19 | este commit |
