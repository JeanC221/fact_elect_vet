# Plan U — Usuarios y contraseñas desde la app (sin terminal)

- **Fecha:** 2026-11-19. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean** (2026-11-19: mockup U-01…U-05 aprobado y defaults de §4). Mockup: `docs/ui/mockups/20-usuarios.html`. Ejecución: `/subtarea U<n>` (prefijo `U` = *Usuarios*, registrado en la skill).
- **Origen:** pedido de Jean (2026-11-19). Hoy crear, restablecer, desactivar o reactivar una cuenta exige correr `scripts/usuarios.ts` en la máquina de Jean (`DATABASE_URL` + certificado), y «no es profesional». Equipo: **2 administración y 3 recepción**.
- Etiquetas: **[CÓDIGO]** leído en el repo · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | Las contraseñas **no están en el repo**: son hashes scrypt en `staff_users`. Lo que falta es la **gestión**: solo existe el script (539 líneas), sin panel web | [CÓDIGO] `scripts/usuarios.ts`; README §3.6 |
| H-2 | El script ya resuelve lo difícil: contraseña temporal de ~116 bits, hash, `must_change_password`, `session_epoch + 1` al desactivar, negativa a dejar la tabla sin admin activo, una transacción por acción con su evento `staff.*`. **Se extrae a un servicio; no se reescribe** | [CÓDIGO] `scripts/usuarios.ts:165-300` |
| H-3 | La política de rutas de administración es `ADMIN_ONLY_RULES` (`proxy.ts`) + `requireAdmin` en cada ruta (defensa en profundidad). La ruta nueva se declara en ambos | [CÓDIGO] `src/proxy.ts:75-82`; `routeGuard.ts` |
| H-4 | Los eventos `staff.*` hoy se escriben con `actor_role = 'system'` y `actor_user_id` NULL (los escribe el script). Desde la web el actor es la persona de la sesión: hay que decidir cómo se escribe sin romper el esquema estricto de `auditEvent.ts` | [CÓDIGO] `scripts/usuarios.ts:268`; `src/mappers/auditEvent.ts:88-90`. **No lo sé:** si `withAudit` sirve tal cual para estas rutas; U2 lo resuelve antes de escribir |
| H-5 | Cambiar el hash o `session_epoch` invalida las sesiones de esa persona en ≤ 60 s (caché por instancia): ya es el comportamiento del script | [CÓDIGO] README §3.6 |
| H-6 | `scripts/**` está fuera del límite de 150 líneas; `src/services`, `src/mappers` y `src/components` no | `.claude/CLAUDE.md` §Code |

## 1. Tareas

Sin DDL: `staff_users` y `audit_events` ya tienen todo. Gates de `.claude/CLAUDE.md` en todas. Archivos nuevos < 150 líneas.

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **U0** | Registrar el plan y el prefijo `U` en la skill, el índice y el estado | este archivo, `docs/README.md`, `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md` | Haiku | No | Solo documentación |
| **U1** | **Servicio compartido.** Extraer del script a `src/services/staffAdmin.ts` (y `src/mappers/staffAdminRules.ts` para las reglas puras): `createStaffUser`, `resetStaffPassword`, `setStaffActive`, `revokeStaffSessions`, `listStaffUsers`, y las guardas «no desactivar al último admin activo» y «no desactivarse a sí mismo». El script pasa a llamar al servicio y **conserva sus textos y su negativa a imprimir sin terminal** | `src/services/staffAdmin.ts` (nuevo), `src/mappers/staffAdminRules.ts` (nuevo), `scripts/usuarios.ts` | **Opus** | Sí | Tests primero. `usuariosScript.test.ts` verde **sin editar**; `.pg` de las guardas (último admin, concurrente: dos desactivaciones simultáneas no dejan 0 admins) con Postgres real |
| **U2** | **API.** `GET/POST /api/settings/users` y `PATCH /api/settings/users/[id]` (acciones `reset`, `deactivate`, `reactivate`, `revoke`). Prefijo `/api/settings/users` en `ADMIN_ONLY_RULES` **y** `requireAdmin` en cada handler. Esquema Zod estricto de entrada. La contraseña temporal sale **una vez** en la respuesta, con `Cache-Control: no-store`, y nunca en logs ni en la auditoría. Auditoría `staff.*` con el **actor de la sesión** (decisión de H-4) | `src/app/api/settings/users/route.ts`, `[id]/route.ts` (+ tests), `src/proxy.ts`, `src/schemas/staffUserAdmin.ts` (nuevo), `src/mappers/auditEvent.ts` si el actor lo exige | **Opus** | Sí | Un empleado recibe 403 en cada verbo; sin sesión 401; desactivarse a sí mismo y dejar 0 admins ⇒ 409 con mensaje en español; la respuesta de `crear`/`reset` trae la clave y la de `listar` jamás un hash; evento de auditoría con `actor_user_id` |
| **U3** | **Pantalla** `/settings/users` según el mockup aprobado: tabla, cajón «Crear usuario», diálogo de contraseña temporal («Copiar», una sola vez), confirmación de desactivar, mensajes de las guardas. Enlace «Usuarios» en Ajustes (solo administración). Roles con nombres de la clínica: Recepción / Administración | `src/app/settings/users/page.tsx`, `src/components/UsersPanel.tsx`, `UserCreateDrawer.tsx`, `TemporaryPasswordDialog.tsx` (nuevos, cada uno < 150), `src/services/staffAdminClient.ts` (nuevo), `src/app/settings/page.tsx` | Sonnet | No | **Mockup aprobado (2026-11-19).** Ningún componente llama a la API directo (van por el cliente); errores en español; paleta y radios de `UI_UX_DESIGN_SPEC.md` |
| **U4** | **Cierre.** El script queda como **respaldo de emergencia** (si no hay ningún admin que pueda entrar). README §3.6 y §7.5, `PROJECT_REQUIREMENTS.md` si cita el script, texto de ayuda | `README.md`, `docs/proyecto/PROJECT_REQUIREMENTS.md`, `src/content/ayuda.ts`, `docs/PROJECT_STATE.md` | Haiku | No | Textos de ayuda nuevos como `porRevisar` hasta el «sí» de Jean |

**Orden:** `U0 → U1 → U2 → U3 → U4`. U3 solo necesita U2 y el mockup. Con un solo día: U0–U2 en la mañana, U3 (con mockup ya aprobado) y U4 en la tarde. **Si no alcanza, U3 y U4 pasan al lunes sin perder nada:** hasta entonces el script sigue funcionando.

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| U0 | Haiku | No | ✅ | 2026-11-19 | este commit |
| U1 | Opus | Sí | ✅ | 2026-11-19 | este commit |
| U2 | Opus | Sí | ✅ | 2026-11-19 | este commit |
| U3 | Sonnet | No | ✅ | 2026-11-19 | este commit |
| U4 | Haiku | No | ✅ | 2026-11-19 | este commit |

## 2. Evidence gate (U1, U2: guardas nuevas)

| Pregunta | Respuesta |
| :--- | :--- |
| 1. ¿Documentado? | Sí, en el propio repo: el script ya niega dejar la tabla sin admin activo (`LOCK_ACTIVE_ADMINS_SQL`) y `docs/AUDIT_REPORT.md` §13.2. No es un dato de Provet ni de Siigo |
| 2. ¿Endpoint o campo nativo? | No aplica a vendors. Se reutilizan `staff_users.active`, `session_epoch`, `must_change_password` y las SQL del script |
| 3. ¿Posible en los datos de la clínica? | Sí: 2 administración y 3 recepción. Con 2 admins, desactivar a uno es legítimo; desactivar al segundo no |
| 4. Radio de daño si dispara mal | Bajo: ninguna ruta de emisión ni documento fiscal se toca. Un falso 409 impide desactivar a alguien hasta corregirlo; el script de respaldo sigue pudiendo hacerlo. Un fallo contrario (no disparar) puede dejar a la clínica sin admin: por eso el `.pg` concurrente de U1 |

## 3. Pendientes manuales

| Cuándo | Quién | Qué |
| :--- | :--- | :--- |
| Antes de U3 | 👤 Jean | ✅ Mockup `docs/ui/mockups/20-usuarios.html` aprobado (U-01…U-05, 2026-11-19) |
| Tras U2 desplegado | 👤 Jean | Probar con una cuenta de recepción de prueba: crear, entrar, cambiar contraseña, restablecer, desactivar y reactivar |
| Siempre | 👤 Jean | Guardar fuera del repo la ruta de emergencia: `usuarios.ts` sigue existiendo; no se borra |

## 4. Preguntas abiertas (con default)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-U1 | ¿Cómo se entrega la contraseña temporal? | **Se muestra una sola vez en pantalla** al administrador, que la entrega en persona o por un canal privado. No se envía por correo (no hay correo transaccional configurado; **No lo sé** si lo quieren) |
| P-U2 | ¿Un administrador puede restablecer la contraseña de otro administrador? | **Sí**, con las mismas guardas; así no se depende de una sola persona |
| P-U3 | ¿Se puede cambiar el rol de una cuenta existente (recepción ↔ administración)? | **No en este plan.** Hoy tampoco hay comando en el script; se crea otra cuenta o se pide después |
| P-U4 | ¿Se pueden editar nombre y correo? | **No** (igual que hoy): se desactiva y se crea otra. **Revisada 2026-11-19 (Plan UP, D-UP2):** el nombre de pantalla sí se edita; el correo no |

**Respuesta de Jean (2026-11-19): defaults de P-U1…P-U4 aprobados.**
