# Documentación — índice

Todas las rutas son relativas a la raíz del repo. El README de la raíz cubre cómo
correr, configurar y desplegar la app; aquí vive todo lo demás.

## Estado vivo

| Archivo | Para qué |
| :--- | :--- |
| `docs/PROJECT_STATE.md` | Estado verificado y backlog (`## Current State` es la fuente de verdad) |
| `docs/AUDIT_REPORT.md` | Roadmap pre-producción y microtareas |
| `docs/PROMPTS_SIGUIENTES.md` | Prompts vigentes para las próximas sesiones |
| `docs/OPCIONES_HOSTING.md` | Datos de hosting (precios, límites, términos) de ~15 opciones, recogidos el 2026-11-20; clase B, vigencia hasta 2026-12-20. No cambia decisiones |

## Gobernanza del proyecto — `docs/proyecto/`

Las reglas de agente viven en `.claude/CLAUDE.md`: Claude Code lo carga solo en cada sesión, y su tabla
§Sources dice qué leer según la tarea.

| Archivo | Antes (raíz) | Para qué |
| :--- | :--- | :--- |
| `PROJECT_REQUIREMENTS.md` | `01_PROJECT_REQUIREMENTS.md` | Lógica de negocio, reglas DIAN, contrato de API |
| `AGENT_WORKFLOW_RULES.md` | `2_AGENT_WORKFLOW_RULES.md` | Matriz de modelos (§4); en proceso manda `.claude/CLAUDE.md` |
| `UI_UX_DESIGN_SPEC.md` | `03_UI_UX_DESIGN_SPEC.md` | Especificación de UI clínica |
| `PROTOCOLO_HALLAZGOS.md` | `PROTOCOLO_HALLAZGOS.md` | Triage antes de escribir cualquier guard |

`AGENTS.md`, citado en varios prompts de `docs/PROMPTS_SIGUIENTES.md`, **nunca existió** en el repo:
sus reglas son las de `.claude/CLAUDE.md`; las de Next 16 están en `node_modules/next/dist/docs/`.

## APIs de terceros — `docs/apis/`

| Archivo | Para qué |
| :--- | :--- |
| `API_PROVET_CLOUD_GUIAS.md` | Guías en prosa de Provet: enums, signos, ciclos de vida |
| `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` | Esquema de Provet: endpoints, tipos, filtros |
| `API_SIIGO_REFERENCIA_COMPLETA.md` | Referencia de Siigo Nube, endpoint por endpoint |
| `EVIDENCIA_APIS.md` | Evidencia medida contra Siigo y Provet, con su regla de clases |

## Diseño, operación y esquema

- **Diseños:** `docs/DISENO_*.md`.
- **Planes:** `docs/PLAN_MODOS_VISUAL.md` (jerarquía visual de Pruebas/Producción; aprobado por Jean 2026-11-19; prefijo `MD`), `docs/PLAN_EMISOR_AVATAR.md` (chapa de iniciales de quién emitió en Historial y cajón; borrador 2026-11-19, pendiente de Jean; prefijo `EM`), `docs/PLAN_A2_FACTURA_CREDITO.md` (factura a crédito con abono posterior; aprobado 2026-11-12; se ejecuta con `/subtarea T<n>`).
- **Planes:** `docs/PLAN_FACTURAR_DIRECTO.md` (emitir desde la fila «Por facturar» sin abrir el cajón; aprobado 2026-11-16; se ejecuta con `/subtarea D<n>`).
- **Planes:** `docs/PLAN_OPERACION_PRODUCCION.md` (ajustes del primer uso en producción: filas sin finalizar, total $ 0, credenciales; aprobado 2026-11-16; se ejecuta con `/subtarea O<n>`). `docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md` (hallazgos de la revisión de notas crédito, anulación y descargas, 2026-11-18; **pendiente de aprobación de Jean**; se ejecuta con `/subtarea NC<n>`). `docs/PLAN_PUESTOS_CONCURRENTES.md` (auditoría del 2026-11-19 de varios PCs emitiendo y una cuenta en varios PCs: comprobante/vendedor sin validar en servidor, modo de emisión sin control de concurrencia, avisos y auditoría por puesto; **aprobado por Jean el 2026-11-19**; se ejecuta con `/subtarea PC<n>`) `docs/PLAN_USUARIOS_PANEL.md` (gestión de usuarios y contraseñas desde la app, sin terminal; mockup `docs/ui/mockups/20-usuarios.html`; **aprobado por Jean el 2026-11-19**; se ejecuta con `/subtarea U<n>`; ✅ U0…U4 2026-11-19). `docs/PLAN_USUARIOS_PULIDO.md` (quitar bloqueo de login, editar nombre y ocultar desactivadas en `/settings/users`; **aprobado por Jean el 2026-11-19**; se ejecuta con `/subtarea UP<n>`). `docs/PLAN_AJUSTES_REDISENO.md` (menú lateral en Ajustes en vez de una columna larga; mockup `21-ajustes.html` primero; **aprobado por Jean el 2026-11-19**; se ejecuta con `/subtarea AJ<n>` después del plan UP).
- **Operación:** `docs/CORTE_PRODUCCION.md` (checklist de corte), `docs/RESTAURACION_T3.md` (restaurar el respaldo).
- **Esquema SQL:** `docs/sql/SQL_*.sql`. Se aplican a mano en Supabase. Los tests
  (`src/test/*Schema.test.ts`, `src/test/pgRouteHarness.ts`) y `scripts/medir-memoria/schema.ts`
  los leen por ruta: si se mueven, hay que actualizarlos. `SQL_P4_modo_pago.sql` (A2) corrido
- `docs/sql/SQL_P4_recibo_abono.sql`: «Recibo hecho» de facturas a crédito (A2). A mano en Supabase antes del merge.
  el 2026-11-12; su bloque 3 se corre otra vez tras desplegar T3.
- **Ayuda en la app:** `docs/ayuda/`. Factura a crédito (A2), guía por persona: `docs/ayuda/GUIA_CREDITO.md` (aprobada por Jean 2026-11-16). Notas crédito (pestaña), guía visual para el personal con una tabla por caso: `docs/ayuda/GUIA_NOTAS_CREDITO.html` (2026-11-21; sin aprobar: los pasos salen del código y de `docs/ayuda/TEXTOS.md`).
- **UI:** `docs/ui/` (mockups, marca, capturas «después»).
- **Evidencia:** `docs/evidencia/` (mediciones y capturas de UX).

## Archivo histórico (no es fuente de verdad)

- `docs/CHANGELOG_SESIONES.md` y `docs/audits/`.
- `docs/evidencia/` registra mediciones fechadas.

Estos archivos **conservan las rutas antiguas en la raíz** (`.clinerules`,
`01_PROJECT_REQUIREMENTS.md`, `PROJECT_STATE.md`, …) porque describen el repo en
la fecha de cada entrada. `.clinerules` es hoy `.claude/CLAUDE.md` (recortado; texto completo:
`git show 882c811:docs/proyecto/AGENT_DIRECTIVES.md`). Los `docs/SQL_*.sql` están en
`docs/sql/` con el mismo nombre. Para el resto, usa la tabla de `docs/proyecto/` de arriba; los demás
conservan el nombre y viven en `docs/` o en `docs/apis/`.
