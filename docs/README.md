# Documentación — índice

Todas las rutas son relativas a la raíz del repo. El README de la raíz cubre cómo
correr, configurar y desplegar la app; aquí vive todo lo demás.

## Estado vivo

| Archivo | Para qué |
| :--- | :--- |
| `docs/PROJECT_STATE.md` | Estado verificado y backlog (`## Current State` es la fuente de verdad) |
| `docs/AUDIT_REPORT.md` | Roadmap pre-producción y microtareas |
| `docs/PROMPTS_SIGUIENTES.md` | Prompts vigentes para las próximas sesiones |

## Gobernanza del proyecto — `docs/proyecto/`

Orden de lectura obligatorio para agentes: el definido en `docs/proyecto/AGENT_DIRECTIVES.md` §1.

| Archivo | Antes (raíz) | Para qué |
| :--- | :--- | :--- |
| `AGENT_DIRECTIVES.md` | `.clinerules` | Directivas de agente: lectura obligatoria, gate de evidencia, gates de verificación |
| `PROJECT_REQUIREMENTS.md` | `01_PROJECT_REQUIREMENTS.md` | Lógica de negocio, reglas DIAN, contrato de API |
| `AGENT_WORKFLOW_RULES.md` | `2_AGENT_WORKFLOW_RULES.md` | Protocolo atómico y matriz de modelos |
| `UI_UX_DESIGN_SPEC.md` | `03_UI_UX_DESIGN_SPEC.md` | Especificación de UI clínica |
| `PROTOCOLO_HALLAZGOS.md` | `PROTOCOLO_HALLAZGOS.md` | Triage antes de escribir cualquier guard |

`AGENTS.md`, citado en varios prompts de `docs/PROMPTS_SIGUIENTES.md`, **nunca existió** en el repo:
sus reglas son las de `AGENT_DIRECTIVES.md`; las de Next 16 están en `node_modules/next/dist/docs/`.

## APIs de terceros — `docs/apis/`

| Archivo | Para qué |
| :--- | :--- |
| `API_PROVET_CLOUD_GUIAS.md` | Guías en prosa de Provet: enums, signos, ciclos de vida |
| `API_PROVET_CLOUD_REFERENCIA_COMPLETA.md` | Esquema de Provet: endpoints, tipos, filtros |
| `API_SIIGO_REFERENCIA_COMPLETA.md` | Referencia de Siigo Nube, endpoint por endpoint |
| `EVIDENCIA_APIS.md` | Evidencia medida contra Siigo y Provet, con su regla de clases |

## Diseño, operación y esquema

- **Diseños:** `docs/DISENO_*.md`.
- **Operación:** `docs/CORTE_PRODUCCION.md` (checklist de corte), `docs/RESTAURACION_T3.md` (restaurar el respaldo).
- **Esquema SQL:** `docs/SQL_*.sql`. Se aplican a mano en Supabase. Los tests y
  `scripts/medir-memoria/` los leen por ruta: no moverlos sin actualizar ambos.
- **Ayuda en la app:** `docs/ayuda/`.
- **UI:** `docs/ui/` (mockups, marca, capturas «después»).
- **Evidencia:** `docs/evidencia/` (mediciones y capturas de UX).

## Archivo histórico (no es fuente de verdad)

- `docs/CHANGELOG_SESIONES.md` y `docs/audits/`.
- `docs/evidencia/` registra mediciones fechadas.

Estos archivos **conservan las rutas antiguas en la raíz** (`.clinerules`,
`01_PROJECT_REQUIREMENTS.md`, `PROJECT_STATE.md`, …) porque describen el repo en
la fecha de cada entrada. Para encontrar el archivo actual, usa la tabla de
`docs/proyecto/` de arriba; los demás conservan el nombre y viven en `docs/` o en `docs/apis/`.
