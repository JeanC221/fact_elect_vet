# Plan UX: correcciones de la auditoría de UX del 2026-11-23

- **Fecha:** 2026-11-23. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-23, con los defaults de §3**. Sin código aún.
  Prefijo **UX**. 
- **Origen:** `docs/audits/AUDITORIA_UX_2026-11-23.md` (79 hallazgos: 1 bloqueante, 3 altos, 28 medios, 47 bajos). Ese informe no es fuente de
  verdad: cada tarea **vuelve a leer el código** y confirma el hallazgo antes de cambiarlo. Si ya no se reproduce, se anota y se pasa a la siguiente.
- **Alcance:** solo UX (textos, ortografía, duplicados, entradas, estados, flujo, accesibilidad). **La UI visual no se toca** (paleta, radios, sombras).
  La emisión, el Zod, `src/app/api/**` (salvo textos que llegan a la pantalla), las reglas de bloqueo y el cuerpo de Siigo no cambian.

## 0. Reglas del plan

- **Tests primero.** Cada cambio de texto lleva un test de render o de mapper que falla antes y pasa después. Los tres gates en verde, o no hay progreso.
- **Tamaño.** Los archivos de `src/services`, `src/mappers` y `src/components` no pasan de 150 líneas. En los que ya pasan (`InvoiceHistory.tsx`,
  `InvoiceClaimsPanel.tsx`, `CatalogMapping.tsx`, `ConsultationQueue.tsx`, `BillingStartCard.tsx`) el delta es **≤ 0**: las cadenas nuevas van a un mapper.
- **Textos aprobados.** Lo que toca `src/content/ayuda.ts` y los glosarios (UX7, UX8) **no se mezcla sin el «sí» de Jean** sobre el texto exacto.
- **Evidence gate.** Ninguna tarea añade guards. Si una corrección parece pedir uno, se detiene y se consulta (`PROTOCOLO_HALLAZGOS.md`).
- **Modelos.** Matriz de `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4. Si la sesión corre en un modelo inferior, se detiene.
- **Refresh contract.** Ninguna tarea cambia cómo se refresca un dato; si el texto de un estado cambia, no cambia su disparador.

## 1. Tabla de microtareas

| Tarea | Qué | Hallazgos | Archivos principales | Depende de | Modelo | Skill / revisión | Merge |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| UX0 | (El registro del plan en `PROJECT_STATE.md` y en la skill ya está hecho.) Actualizar el arnés de capturas (`docs/ui/captura/lib.cjs`: `chromium-1243`, `playwright-core`; fixtures de historial y cola de notas crédito al formato actual) para poder ver en pantalla H-03, A-01, N-02 y la emisión | — | `docs/ui/captura/*` | — | Sonnet | gates | No |
| UX1a | **Legal.** «En Pruebas nada llega a la DIAN» es falso para notas crédito (siempre `stamp.send: true`): franja, glosario, tarjeta Pruebas, ayuda; aviso explícito en anulación y NC parcial cuando el modo es Pruebas. **Texto exacto lo aprueba Jean** | G-06 | `EmissionModeTag.tsx`, `EmissionModeCards.tsx`, `CredentialsForm.tsx`, `CreditNoteModal.tsx`, `PartialCreditNoteDrawer.tsx`, `src/content/ayuda.ts:380` | UX0 | Sonnet | `/code-review high` por tocar la regla de `stamp.send` en texto | **Sí, primero** |
| UX1b | «Laconsulta» y su gemelo: `La{" "}` y test de render | A-01, CA-01 | `CreditNoteModal.tsx:108` y el de CA-01 | UX0 | Haiku | gates | No |
| UX2 | Confirmación antes de «Restablecer contraseña» y «Cerrar sesiones» (también sobre la propia cuenta); cerrar el cajón con cambios sin guardar pide confirmar (F-05, **P-UX2**) | U-01, U-02, F-05 | `UsersTable.tsx`, `UsersPanel.tsx`, `UserPasswordDialog.tsx`, `ui/Drawer.tsx`, `useQuickEditForm.ts` | UX1a | **Opus** (U-01/U-02) + Sonnet (F-05) | `/code-review high` | No |
| UX3 | «Facturar» con un solo significado: el botón, el texto del ajuste de Catálogo, la ayuda y el glosario coinciden con lo que hace según la emisión directa (**P-UX1**); `Y-03` (:390, :391) | C-01, Y-03 | `QueueRowActions.tsx`, `DirectEmissionSetting.tsx`, `src/content/ayuda.ts` | UX2 | **Opus** | `/code-review high` | No |
| UX4 | Estados que mienten: «Todo funciona» con la DIAN sin responder; «0 por facturar» y «0 documentos» con la carga fallida; diagnóstico falso de conexión; título fijo de NC; texto de Conexiones | C-02, H-01, H-02, N-01, AJ-01 | `ConsultationQueue.tsx` (Δ ≤ 0), `InvoiceHistory.tsx` (Δ ≤ 0), `Pagination.tsx`, `useInvoiceHistoryPage.ts`, `CreditNoteQueuePanel.tsx`, `HealthCheckStatus.tsx` | UX3 | Sonnet | gates | No |
| UX5 | GUID de Siigo fuera de la vista y rutas con el nombre real de la sección («Ajustes → Catálogo», no «Mapeo de Catálogo»; «Emisiones bloqueadas» donde exista) | G-05, G-04, G-03, N-03, T-02, CR-05 | `page.tsx`, `InvoiceHistory.tsx` (Δ ≤ 0), `dianStatusPanel.ts`, `creditNoteQueue.ts`, `errorTranslator.ts`, `provetToSiigo.ts`, `catalogMapping.ts` | UX4 | Sonnet | un test por mapper | No |
| UX6 | Cajón: foco inicial en el primer campo (no en «¿Cómo funciona?»), «Valor pagado» con etiqueta, mensaje de correo según el error real, `inputMode`/`autocomplete` de teléfono y documento, origen «Ajustes» entendible, motivos de botones deshabilitados visibles sin `title` | F-01, F-02, F-04, F-09, F-12, C-14 | `QuickEditDrawer.tsx` (Δ ≤ 0), `DrawerPaymentLedger.tsx`, `DrawerCustomerFields.tsx`, `consultationQueue.ts:310`, `QueueRowActions.tsx` | UX3 | Sonnet | gates | No |
| UX7 | **Glosario único** («Siigo Nube», ítem/ítems, consulta/venta, «Resultado sin confirmar», «Administración», «llaves» o «claves», «Pagado» frente a «Valor pagado», FV → «factura de Siigo», «nota crédito» frente a «NC»). Se acuerda primero la **lista de términos** con Jean (**P-UX3**) | G-01, G-02, F-03, F-07, G-07…G-10, C-04, C-10, C-11, CA-06 | `src/content/glosario.ts` (nuevo, < 150 líneas) y los archivos de cada hallazgo | UX4 | Sonnet | **requiere «sí» de Jean sobre la lista** | No |
| UX8 | Ayuda: pasos que no coinciden con la pantalla (ojo sin texto, «Anular» en la fila, rutina diaria), globos y `/ayuda` | Y-01, Y-02, Y-03 (resto), H-03, AJ-01 (ayuda) | `src/content/ayuda.ts` | UX3, UX7 | Haiku | **requiere «sí» de Jean sobre el texto** | No |
| UX9 | Ortografía y concordancia | G-13, C-06, C-07, C-08, AJ-03, CR-02, CA-05 | los citados en el informe | UX0 | Haiku | un test por texto | No |
| UX10 | Duplicados y pulido: menú doble en `/settings/*`, vistas y facetas repetidas, panel del ojo, «Historial de facturas» frente a «Historial», formato de moneda, `maxLength` y contador en observaciones, foco de diálogos, motivos visibles en tableta | G-11, C-03, C-12, C-13, C-15, AJ-02, AJ-04, CA-03, CA-04, U-03, L-01, F-06, F-08, F-10, H-04…H-07, N-05, N-07, CR-03, CR-04, G-12 | los citados en el informe | UX5, UX7 | Sonnet | gates; el menú doble (G-11) se decide con **P-UX4** | No |
| UX11 | Móvil y navegación: cola a 375 px, atajo Ctrl/Cmd+Enter (**P-UX5**: implementar o quitar de `UI_UX_DESIGN_SPEC.md`), buscador, Usuarios, Perfil, Herramientas, Login | C-05, C-09, U-04, P-01, T-03, L-02, CA-02, F-11 | los citados en el informe | UX10 | Sonnet | gates + capturas del arnés (UX0) | No |

## 2. Orden y paralelismo

- Camino crítico: **UX0 → UX1a → UX2 → UX3 → UX4 → UX5**.
- UX1b y UX9 solo dependen de UX0 y pueden ir en cualquier momento.
- UX6 puede ir en paralelo con UX4 y UX5 (archivos distintos salvo `QueueRowActions.tsx`, que toca UX3 primero).
- UX7 y UX8 esperan la aprobación de Jean sobre los textos; UX10 y UX11 cierran.

## 3. Preguntas abiertas (defaults si Jean no responde)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-UX1 | Con la emisión directa apagada, «Facturar» abre el panel. ¿Se renombra el botón a «Revisar y facturar», o se deja y se corrige la ayuda? | Corregir la ayuda y el texto del ajuste; el botón no cambia |
| P-UX2 | Cerrar el cajón con cambios sin guardar: ¿pedir confirmación? | Sí, solo si el formulario difiere del de Provet |
| P-UX3 | Términos del glosario único (ver UX7) | Los del informe, §3.1 |
| P-UX4 | G-11: la barra superior y el menú lateral repiten secciones en `/settings/*` | No tocar hasta que Jean decida; se anota |
| P-UX5 | F-11: ¿implementar Ctrl/Cmd+Enter para emitir? | Quitarlo de `UI_UX_DESIGN_SPEC.md` (emitir por teclado sin confirmar es riesgoso) |

**2026-11-23, Jean:** «sí» para las tareas que quedan (UX7, UX8, UX10, UX11): rigen los defaults de esta tabla (P-UX3: lista del informe §3.1; P-UX4: no tocar el menú doble; P-UX5: quitar Ctrl/Cmd+Enter de `UI_UX_DESIGN_SPEC.md`). Los textos de `ayuda.ts` y del glosario siguen entrando como `porRevisar` y se muestran en el informe; el texto exacto de UX8 se confirma con Jean al llegar.

## 4. Estado de ejecución

| Tarea | Estado |
| :--- | :--- |
| UX0 | ✅ 2026-11-23 (31 capturas, 0 fallos; gates en verde) |
| UX1a | ✅ 2026-11-23 (puntos abiertos cerrados con el «sí» de Jean) |
| UX1b | ✅ 2026-11-23 |
| UX9 | ✅ 2026-11-23 (solo concordancia; el vocabulario queda para UX7) |
| UX2 | ✅ 2026-11-23 (`/code-review high` hecho; «Restablecer contraseña» sin renombrar, queda para UX7/UX8) |
| UX3 | ✅ 2026-11-23, `90fb4ec` (`/code-review high` hecho; textos aprobados por Jean el 2026-11-23) |
| UX4 | ✅ 2026-11-23 (ver commit en `git log`) |
| UX5 | ✅ 2026-11-23 (ver commit en `git log`) |
| UX6 | ✅ 2026-11-23 (ver commit en `git log`) |
| UX7 | ✅ 2026-11-23 (parcial: ver `PROJECT_STATE.md`; `ayuda.ts` y los restos de G-01/G-02/G-09 quedan para UX8/UX10) |
| UX8 | ✅ 2026-11-23 (ver commit en `git log`) |
| UX10 | ✅ 2026-11-23 (sin G-11, por P-UX4; ver `PROJECT_STATE.md`) |
| UX11 | ✅ 2026-11-23 (ver commit en `git log`; capturas vistas, F-11 retirado de la especificación) |
