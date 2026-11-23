---
name: subtarea
description: Ejecuta una microtarea de un plan aprobado — T0…T11 = plan A2 (factura a crédito), D0…D8 (+ D3b, D5b) = plan D («Facturar directo» desde la cola), O0…O9 = plan O (ajustes del primer uso en producción), NC0…NC10 = plan NC (notas crédito, anulación y descargas: hallazgos de la revisión del 2026-11-18), PC0…PC11 = plan PC (puestos concurrentes: varios PCs emitiendo y una cuenta en varios PCs, auditoría del 2026-11-19), U0…U4 = plan U (usuarios y contraseñas desde la app, sin terminal), V0…V8 y VZ = plan V (ventas de mostrador, número de factura de Provet como ID, descartes, notas crédito de cualquier factura; tareas V0.1 … V8.8, VZ.1), NP0…NP7 = plan NP (pestaña «Notas crédito» según la forma de pago contado/crédito), CF0…CF8 = plan CF (rediseño del cajón «Facturar factura», opción B), CE0…CE8 = plan CE (cliente existente: la factura manda solo el documento; opción B de dirección), CP0…CP7 = plan CP (pulido del cajón: correo que se sale, ítems sin producto, cliente plegable, lista de ítems y ancho), UX0, UX1a, UX1b, UX2…UX11 = plan UX (correcciones de la auditoría de UX del 2026-11-23). Uso — /subtarea D1. Lee el plan, comprueba dependencias y modelo, hace tests primero, corre los gates, actualiza el estado y hace commit y push.
argument-hint: UX0, UX1a, UX1b, UX2…UX11 | T0…T11 | D0…D8, D3b, D5b | O0…O9 | NC0…NC10 | PC0…PC11 | U0…U4 | V0.1…V8.8, V5.2b, VZ.1…VZ.3 | NP0…NP7 | CF0…CF8 | CE0…CE8 | CP0…CP7
---

# /subtarea $ARGUMENTS

Ejecuta **solo** la microtarea `$ARGUMENTS`. La sesión empieza sin contexto (viene de `/clear`): todo lo que necesitas
está en el repo.

## 0. Elegir el plan por el prefijo

| Prefijo | Plan | Bloque en `PROJECT_STATE.md` | Secciones del plan |
| :--- | :--- | :--- | :--- |
| `T0`…`T11` | `docs/PLAN_A2_FACTURA_CREDITO.md` (aprobado 2026-11-12) | `### Resolved — P4/A2` | hallazgos §0.2 · tamaños §1.3 · tests §7 · evidence gate §3.4 · orden §12 · docs §11 |
| `D0`…`D8`, `D3b`, `D5b` | `docs/PLAN_FACTURAR_DIRECTO.md` | `### Resolved — Plan D` | hallazgos §0.1 · tamaños §1.3 · no tocar §1.4 · tests §8 · evidence gate §10 · orden §12 · gates §13 |
| `O0`…`O9` | `docs/PLAN_OPERACION_PRODUCCION.md` | `### Resolved — Plan O` | hallazgos §0 · tareas y tamaños §1 (delta ≤ 0 en archivos sobre 150) · evidence gate §2 (O1, O6) · pendientes manuales §3 · preguntas §4 |
| `NC0`…`NC10` | `docs/PLAN_NOTAS_CREDITO_PRIMER_USO.md` | `### Resolved — Plan NC` | hallazgos §0 · tareas y tamaños §1 (delta ≤ 0 en archivos sobre 150) · evidence gate §2 (NC1, NC6) · pendientes manuales §3 · preguntas §4 |
| `PC0`…`PC11` | `docs/PLAN_PUESTOS_CONCURRENTES.md` | `### Resolved — Plan PC` | hallazgos §0 · tareas y tamaños §1 (delta ≤ 0 en archivos sobre 150) · evidence gate §2 (PC1, PC2, PC4) · pendientes manuales §3 · preguntas §4 (PC9 solo con P-PC1 «sí») |
| `U0`…`U4` | `docs/PLAN_USUARIOS_PANEL.md` | `### Resolved — Plan U` | hallazgos §0 · tareas §1 (archivos nuevos < 150 líneas) · evidence gate §2 (U1, U2) · pendientes manuales §3 · preguntas §4 |
| `UP0`…`UP5` | `docs/PLAN_USUARIOS_PULIDO.md` | `### Resolved — Plan UP` | hallazgos §0 · tareas §1 (archivos nuevos < 150 líneas; `staffAdmin.ts` y `loginRateLimitStore.ts` no crecen) · evidence gate §2 (UP1, UP2) · pendientes manuales §3 · decisiones y preguntas §4 |
| `EM0`…`EM3` | `docs/PLAN_EMISOR_AVATAR.md` | `### Resolved — Plan EM` | hallazgos §0 · diseño §1 · tareas §2 (archivos nuevos < 150 líneas; `InvoiceHistory.tsx` y `InvoiceSnapshotDrawer.tsx` no crecen) · preguntas §3. EM2 solo con el mockup `22-emisor.html` aprobado por Jean; el plan debe decir «aprobado por Jean». Sin DDL; la emisión no cambia |
| `MD0`…`MD4` | `docs/PLAN_MODOS_VISUAL.md` | `### Resolved — Plan MD` | hallazgos §0 · diseño §1 · tareas §2 (archivos nuevos < 150 líneas; `CredentialsForm.tsx`, `NavBar.tsx`, `QuickEditDrawer.tsx` y `emissionModeState.ts` no crecen) · evidence gate §3 (MD3) · pendientes manuales §4 · decisiones §5. Mockup `23-modos.html` ya aprobado. Solo UI: la emisión, `src/app/api/**` y la lógica de `emissionModeTag()` no cambian; sin DDL; `data-mode`/`data-mode-strip` intactos; el flujo de confirmación de Credenciales no cambia |
| `V0.1`…`V8.8`, `V5.2b`, `VZ.1`…`VZ.3` | `docs/PLAN_VENTAS_MOSTRADOR.md` (aprobado 2026-11-20) | `### Resolved — Plan V` | hallazgos §1 · decisiones y evidence gate §2 · tareas §3 (archivos nuevos < 150 líneas; delta ≤ 0 en archivos sobre 150) · puesta en marcha §4 · decisiones de Jean §6 · estado §7 · tabla final con modelo, `CR`, dependencias y tests §8 |
| `NP0`…`NP7` | `docs/PLAN_NC_SEGUN_MODO_PAGO.md` (aprobado 2026-11-21) | `### Resolved — Plan NP` | regla por fila §2.2 · hallazgos §9 · decisiones de Jean §10 · evidence gate §11 (NP1, NP2) · tamaños §12 (archivos nuevos < 150 líneas; `creditNoteQueue.ts` y `CreditNoteQueuePanel.tsx` no crecen) · tabla final con modelo, skill y `/code-review` §13 · estado §14 |
| `CF0`…`CF8` | `docs/PLAN_CAJON_FACTURAR.md` | `### Resolved — Plan CF` | hallazgos §0 · decisiones de Jean §1 · comportamiento por estado §2 · reglas §3 · evidence gate §4 · tamaños §5 (archivos nuevos < 150 líneas; `consultationQueue.ts`, `errorTranslator.ts` y `emissionEligibility.ts` no crecen) · tabla final con modelo, skill y `/code-review` §6 · estado §8. Mockup `docs/ui/mockups/33-cajon-facturar.html` |
| `CE0`…`CE8` | `docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` (aprobado 2026-11-22) | `### Resolved — Plan CE` | hallazgos §0 · qué cambia §1 · comportamiento por estado §2 · reglas §3 · evidence gate §4 · tamaños §5 (archivos nuevos < 150 líneas; `provetToSiigo.ts`, `emissionEligibility.ts`, `consultationQueue.ts` y `errorTranslator.ts` no crecen) · tabla final con modelo, skill y `/code-review` §6 · puesta en marcha §7 · decisiones §10 · estado §11 |
| `CP0`…`CP7` | `docs/PLAN_CAJON_PULIDO.md` (aprobado 2026-11-22) | `### Resolved — Plan CP` | hallazgos §0 · tabla final con modelo, skill y dependencias §1 · reglas y tamaños §2 · respuestas §3 · decisiones §4 · estado §5. Mockup `docs/ui/mockups/34-cajon-pulido.html` (CP1) |
| `UX0`…`UX11` | `docs/PLAN_UX_AUDITORIA.md` (aprobado por Jean el 2026-11-23) | `### Resolved — Plan UX` | hallazgos y tareas §1 · reglas y tamaños §0 (delta ≤ 0 en archivos sobre 150) · preguntas §3 · estado §4. Origen `docs/audits/AUDITORIA_UX_2026-11-23.md`: se reconfirma cada hallazgo en el código. UX1a, UX7 y UX8 solo con el texto aprobado por Jean. Sin cambios de UI visual ni de emisión |
| `AJ0`…`AJ5` | `docs/PLAN_AJUSTES_REDISENO.md` | `### Resolved — Plan AJ` | hallazgos §0 · estructura §1 · tareas §2 (archivos nuevos < 150 líneas) · evidence gate §3 · pendientes manuales §4 · preguntas §5 |

Si `$ARGUMENTS` está vacío o no encaja en ninguno: muestra la tabla «Estado de ejecución» de **todos** los planes, di
cuál es la siguiente tarea pendiente de cada uno y detente.

**Aprobación.** La línea `Estado:` de la cabecera del plan debe decir «aprobado por Jean». Si dice «pendiente»,
detente y lista las «Preguntas abiertas» sin respuesta. Las tareas se ejecutan con los defaults de esa sección,
salvo las respuestas que Jean haya escrito allí.

## 1. Leer (solo lo que aplica)

1. El plan: los hallazgos, la fila de `$ARGUMENTS` en la «Tabla final de microtareas», su fila en la tabla de tests y
   las secciones que esa fila cita.
2. `docs/PROJECT_STATE.md` → `## Last Update` y el bloque `### Resolved` del plan, si existe.
3. Lo que `.claude/CLAUDE.md` §Sources pida para esta tarea. Guard nuevo ⇒ `docs/proyecto/PROTOCOLO_HALLAZGOS.md`.
   UI ⇒ `docs/proyecto/UI_UX_DESIGN_SPEC.md`. Código Next.js ⇒ `node_modules/next/dist/docs/`.
4. Solo A2: `git show c78c9d4` como referencia en T2 y T5. No se restaura ese commit.

## 2. Comprobar antes de tocar nada

Detente y dilo en una línea si alguna falla:

| Comprobación | Plan | Cómo |
| :--- | :--- | :--- |
| Rama | todos | `git branch --show-current` = `claude/great-ride-8ekqyr`, árbol limpio, al día con `origin` |
| Dependencias | todos | En «Estado de ejecución», todas las tareas anteriores del orden de §12 están ✅. A2: T10 solo necesita T1. D: D4 solo necesita D0 |
| Modelo | todos | El de la sesión coincide con la columna «Modelo». Si es **inferior**, detente. Si es superior, sigue y dilo |
| SQL a mano | A2 | T2 y T3: pregunta a Jean si ya corrió `docs/sql/SQL_P4_modo_pago.sql`. T4: además el segundo relleno y `count(*)` de `payment_mode IS NULL` = 0. Sin su «sí», se programa y prueba, pero **no se declara lista para merge** |
| Sonda | A2 | T10: cada corrida contra Siigo requiere el «sí» explícito de Jean en esta sesión |
| Mockup | todos | A2 T9, D5 y O3/O8/O9: mockup aprobado por Jean (D5: el de D4) antes de tocar la UI |
| SQL a mano | D | D3b: pregunta a Jean si ya corrió `docs/sql/SQL_D_emision_directa.sql` en Supabase. Sin su «sí», se programa y prueba, pero **no se declara lista para merge** |
| Textos | D | D7: los textos pasan a `estado: "aprobado"` solo con el «sí» de Jean en esta sesión |
| Navegador | D | D6: la prueba en Playwright de §8 es parte del criterio. Si la app no arranca en la sesión (`/run`), dilo y deja D6 como «código listo, Playwright sin correr», no como ✅ |
| Postgres real | PC | PC2, PC4 y PC6: los `.pg` son parte del criterio. Sin Postgres en la sesión, dilo y deja la tarea como «código listo, `.pg` sin correr», no como ✅ |
| Orden entre cadenas | PC | Las cadenas `PC1→PC2→PC3`, `PC4→PC5`, `PC6→PC7` son independientes. PC9 solo con P-PC1 «sí» de Jean; si no, detente y dilo. PC11 va al final |
| Orden y mockup | U | Cadena lineal `U0→U1→U2→U3→U4`. U3 solo con el mockup aprobado (`docs/ui/mockups/20-usuarios.html`, ✅ 2026-11-19). U1 y U2 son Opus; sin el modelo, detente |
| Postgres real | U | U1 y U2: los `.pg` de las guardas (último admin, concurrencia) son parte del criterio. Sin Postgres, «código listo, `.pg` sin correr», no ✅ |
| Textos | U | U4: los textos de ayuda entran como `porRevisar` hasta el «sí» de Jean |
| Orden y mockup | UP | Cadena `UP0→UP1→UP2→UP4→UP5`; UP3 (mockup, adenda de `20-usuarios.html`) en cualquier momento antes de UP4. UP4 solo con UP3 aprobado por Jean. UP1 es Opus; sin el modelo, detente. El plan debe decir «aprobado por Jean» |
| Postgres real | UP | UP1: el `.pg` (borrado con un login concurrente, orden IP→correo, doble «quitar bloqueo») es parte del criterio. Sin Postgres, «código listo, `.pg` sin correr», no ✅ |
| Textos | UP | UP5: los textos de ayuda entran como `porRevisar` hasta el «sí» de Jean |
| Orden y mockup | AJ | Cadena `AJ0→AJ1→AJ2→AJ3→AJ4→AJ5`. **AJ1 es el mockup `21-ajustes.html`: sin el «sí» de Jean, AJ2…AJ5 no empiezan.** Además, el plan AJ se ejecuta **después** de UP (UP5 ✅) |
| Orden | UX | Camino crítico `UX0→UX1a→UX2→UX3→UX4→UX5`; UX1b y UX9 solo necesitan UX0; UX6 va con UX4/UX5 tras UX3; UX7 tras UX4; UX8 tras UX3 y UX7; UX10 tras UX5 y UX7; UX11 al final. Una tarea solo empieza si las de su columna «Depende de» (§1 del plan) están ✅ |
| Modelo | UX | **Opus** (declarado en §1): UX2 (U-01, U-02) y UX3. Haiku: UX1b, UX8, UX9. El resto Sonnet. Sin el modelo declarado, detente y dilo. UX1a, UX2 y UX3 piden `/code-review high` antes de empujar |
| Confirmar el hallazgo | UX | El informe `docs/audits/AUDITORIA_UX_2026-11-23.md` no es fuente de verdad: antes de cambiar, relee el código del hallazgo. Si ya no se reproduce, anótalo y no lo toques |
| Textos | UX | UX1a, UX7 y UX8 solo con el texto exacto aprobado por Jean en esta sesión; mientras tanto entran como `porRevisar`. Preguntas P-UX1…P-UX5 del plan: sin respuesta, rige el default de §3 |
| Alcance | UX | Solo UX: sin UI visual (paleta, radios, sombras), sin guards nuevos, sin cambios en emisión, Zod ni `src/app/api/**` salvo textos que llegan a la pantalla. Archivos sobre 150 líneas: delta ≤ 0 |
| Capturas | UX | Para verificar en pantalla: `docs/ui/captura/README.md` (arnés actualizado en UX0). Las capturas van fuera del repo salvo que la tarea diga lo contrario |
| Orden | V | Una tarea solo empieza si todas las de su columna «Depende de» (§8) están ✅. Orden global: `V0 → V2 → V1 (V1.1–V1.4) → V8.1–V8.5 → V1.5 → V3 → V5 → V4 → V6 → V8.6–V8.8 → VZ`. **V1.5 (emisión de ventas de mostrador) no empieza sin V8.5**: una venta con NC en Provet no debe poder emitirse. V4.4 está **bloqueada** (sin sandbox): no se ejecuta. V0.2 ya está ✅ |
| Modelo | V | **Opus** (declarado en §8): V0.1, V1.3, V1.5, V2.2, V2.3, V2.4, V3.1, V3.2, V3.3, V6.2, V8.3, V8.4, V8.5, V8.7. Sin Opus, detente y dilo |
| Mockup | V | V1.6, V2.5, V3.4, V4.2, V5.2, V5.2b, V6.3 y V8.6 solo con el mockup `docs/ui/mockups/24-cola-ventas.html` (V0.3) aprobado por Jean en esta sesión |
| SQL a mano | V | V3.1 escribe `docs/sql/SQL_V_descartes.sql`; V3.2 y V3.3: pregunta a Jean si ya lo corrió en Supabase. Sin su «sí», se programa y prueba, pero **no se declara lista para merge** |
| Postgres real | V | V2.3, V3.1, V3.2, V3.3 y V8.4: los `.pg` son parte del criterio. Sin Postgres, «código listo, `.pg` sin correr», no ✅ |
| Medición | V | V2.1, V8.1 y VZ.1 los corre Jean contra producción (solo lectura; la salida queda fuera de git). Tú solo preparas el script y lees lo que él pegue |
| Textos | V | V3.5 y V5.3: los textos entran como `porRevisar` hasta el «sí» de Jean en esta sesión |
| Puesta en marcha | V | VZ.3 y V4.5 son de Jean: dos primeras emisiones supervisadas (cliente que ya existe en Siigo; luego uno nuevo de monto bajo, con el contador). **V0 y V2 deben estar desplegados antes de la primera factura real** (hoy `invoice_claims` e `invoices` tienen 0 filas) |
| Orden | NP | `NP0→NP1→NP2`; luego `NP3→NP5`, `NP4` y `NP6` tras NP2; `NP7` al final (tras NP3–NP6). Una tarea solo empieza si todas las de su «Depende de» (§13) están ✅ |
| Modelo | NP | **Opus**: NP1 y NP2 (con `/code-review high`). Sin Opus, detente y dilo |
| SQL a mano | NP | Ninguna tarea NP tiene SQL (§13). Si una tarea necesita DDL, detente: está fuera del plan |
| Textos | NP | NP5 y NP7: los dos textos nuevos (§10, decisión 7) entran como `porRevisar` hasta el «sí» de Jean en esta sesión |
| Orden y modelo | CF | `CF0 → (CF1, CF2, CF3, CF4, CF6) → CF5 → CF7 → CF8`. **CF7 es Opus** con `/code-review high`; sin Opus, detente |
| Orden y modelo | CE | `CE0 → CE1 → CE2 → (CE3, CE6) → CE4 → CE5 → CE7 → CE8`. **CE2, CE3 y CE4 son Opus** con `/code-review high`; sin Opus, detente. **CE8 es de Jean** (primera factura real supervisada con la bandera encendida): tú no lo ejecutas |
| Reglas | CE | El cuerpo **completo** no cambia byte a byte (`provetToSiigo.contado.golden.test.ts` y `QuickEditDrawer.payload.test.ts.snap` no se editan); la variante «solo referencia» solo con Siigo `found` **con correo** (nunca se inventa un correo ni un valor); con la bandera `CUSTOMER_ID_ONLY_ENABLED` apagada o ausente, el cajón y el servidor se comportan **como hoy** (opción A); `emissionEligibility.test.ts` no se edita; claims, `stamp.send`, `mail.send`, idempotencia y conciliación intactos; `src/app/api/**` solo en lo que CE2 asigna; `provetToSiigo.ts`, `emissionEligibility.ts`, `consultationQueue.ts` y `errorTranslator.ts` no crecen |
| Guard | CE | CE2, CE3 y CE4 relajan una exigencia del cuerpo: copia en el informe las 4 respuestas del evidence gate (plan §4). Sin Postgres/Siigo no se mide nada: la medición es CE8 |
| Orden y mockup | CP | `CP0 → CP2`, `CP0 → CP3` (sin mockup) · `CP0 → CP1 → (CP4, CP5)` · `(CP3, CP4, CP5) → CP6 → CP7`. **CP4, CP5 y CP6 solo con el mockup `34-cajon-pulido.html` aprobado por Jean en esta sesión** (el plan o Jean lo dicen). Todas son Sonnet |
| Reglas | CP | **La emisión no cambia**: `src/app/api/**`, el Zod del cuerpo, `emissionEligibility.ts` y sus tests, `provetToSiigo.contado.golden.test.ts` y `QuickEditDrawer.payload.test.ts.snap` no se editan. Un ítem sin producto **sigue bloqueando** el botón; plegar el cliente **nunca** oculta un error (con un campo en rojo se abre solo); ids `qe-*` conservados; el dato enviado no cambia (mayúsculas incluidas); archivos sobre 150 líneas no crecen; `noCtrlEnter.test.ts` verde |
| Navegador | CP | CP6 y CP7: la prueba en Playwright es parte del criterio. Si la app no arranca en la sesión (`/run`), «código listo, Playwright sin correr», no ✅ |
| Reglas | CF | **La emisión no cambia**: `src/app/api/**`, el Zod del cuerpo, `mail.send`/`stamp.send` y `emissionBlockers`/`directEmissionBlockers` intactos; `emissionEligibility.test.ts` y `provetToSiigo.contado.golden.test.ts` no se editan; CF6 no edita `QuickEditDrawer.test.ts`; ningún estado del cliente bloquea; ids `qe-*` conservados |
| Navegador | CF | CF8: la prueba en Playwright es parte del criterio. Si la app no arranca en la sesión (`/run`), «código listo, Playwright sin correr», no ✅. Textos de ayuda como `porRevisar` hasta el «sí» de Jean |
| Navegador | MD | MD4: la prueba en Playwright es parte del criterio. Si la app no arranca en la sesión (`/run`), «código listo, Playwright sin correr», no ✅ |
| Navegador | AJ | AJ5: la prueba en Playwright es parte del criterio. Si la app no arranca en la sesión (`/run`), «código listo, Playwright sin correr», no ✅ |
| Textos | PC | PC3 y PC7: los textos de ayuda entran como `porRevisar` y pasan a `aprobado` solo con el «sí» de Jean en esta sesión |
| Medición | PC | PC10 solo agrega el id de instancia al log. Leer el log de Vercel lo hace Jean (§3 del plan); no declares cerrada la medición de `AUDIT_REPORT.md:1424` |

Identidad de git, antes del primer commit:

```
git config user.name "Jean Carlo Herran Rodriguez"
git config user.email "75239077+JeanC221@users.noreply.github.com"
```

## 3. Ejecutar

1. Escribe en el chat el plan de la tarea en ≤ 10 líneas: archivos, esquemas, tests. No esperes aprobación salvo que
   el alcance sea ambiguo.
2. Anota `wc -l` de cada archivo de §1.3 del plan que vayas a tocar.
3. **Tests primero.** Escribe los de la fila de la tabla de tests y confirma el RED corriéndolos. A2 T1 no tiene RED:
   valida la prueba mutando el mapper a mano, mírala fallar y revierte la mutación. Los literales «capturados antes
   del cambio» (A2 T6, D3, D5) se capturan **antes** de tocar el código.
4. Implementa lo mínimo para el GREEN. Toca solo los archivos de la fila (D: y nada de §1.4). Lógica nueva en los
   archivos nuevos del plan (< 150 líneas); los archivos sobre el límite no crecen más de lo que §1.3 permite.
5. Guard nuevo (A2: T4, T5, T6; D: D1, D2, D3b, D6; PC: PC1, PC2, PC4; U: U1, U2; V: V1.5, V2.2, V3.3, V6.2, V8.5, V8.7; NP: NP1, NP2): copia en el informe las 4 respuestas del evidence gate del plan.
6. Reglas que no se negocian:
   - Ambos: el payload de **contado no cambia byte a byte** (`provetToSiigo.contado.golden.test.ts` no se edita);
     ningún ID de Siigo en código; fallar en voz alta.
   - A2: `credito` no se puede guardar antes de T7.
   - D: **el servidor no cambia** (`src/app/api/**` intacto) salvo lo que §1.2 asigna a D3b; el cuerpo del cajón no lleva `origin`; ninguna regla de
     emisión copiada fuera de `emissionEligibility.ts`; ningún atajo de teclado (`noCtrlEnter.test.ts` verde);
     nunca una forma de pago por defecto; `emissionEligibility.test.ts` y el `.pg` de E.4 verdes sin editar.
   - PC: el **claim no cambia** (`invoiceClaims.ts`, `creditNoteClaims.ts`, `claimReconciler.ts` intactos); todo guard nuevo
     de PC1/PC2 responde **antes** del claim y de autenticar en Siigo (0 claim, 0 POST) y nunca deja una consulta retenida;
     el payload de contado no cambia byte a byte; sin DDL (ninguna tarea PC toca `docs/sql/`); PC4 nunca bloquea una
     emisión; PC8 no guarda IP ni dato personal y no cambia la respuesta de la ruta; el estado fiscal de una fila de la
     cola nunca depende de `sameUser` (PC6).
   - UP: **la emisión no cambia**; sin DDL; «Quitar bloqueo» borra **solo la fila de correo**, nunca la de IP; la auditoría no lleva nombre ni correo; `usuariosScript.test.ts` no se edita; ninguna regla de guardas copiada fuera del servicio de U1; `loginRateLimitStore.ts` solo gana un `export` (0 líneas).
   - AJ: **`src/app/api/**`, la emisión y los claims no cambian**; sin DDL; las URL de `/settings/*` no cambian; el menú **no es una frontera de seguridad** (`ADMIN_ONLY_RULES` + `requireAdmin` siguen siendo la política); `/settings/password` con sesión `mcp` no lleva menú; los nombres de sección son los que la ayuda cita.
   - V: **la app no escribe nada en Provet** (solo GET; un test lo vigila); las columnas `consultation_id` **no se renombran** (guardan la clave de documento, D-1); el estado de los claims y su máquina **no cambian** salvo la clave; el payload de **contado** no cambia byte a byte salvo V6.2 (omitir la línea $0 del ítem `504` solo si `sum_total == 0`, con aviso visible; `provetToSiigo.contado.golden.test.ts` no se edita); `sum_total` se lee verbatim y **ninguna fila de $0 se descarta en silencio**; ningún ID de Siigo en código; la regla D28 (`222222222222`) no cambia; los archivos sobre 150 líneas no crecen (`provetToQueue.ts`, `consultationQueue.ts`, `ConsultationQueue.tsx`, `invoices/route.ts`, `provetToSiigo.ts`, `provetApi.ts`, `invoiceClaims.ts`, `queueStateStore.ts`); todo dato nuevo en pantalla nombra su refresco (cola: poller de 20 s y `queue-state`, descartes: evento tras guardar); V8.7: una NC cuya original es otra NC no se muestra ni se emite
   - NP: **la emisión no cambia** (`creditModeBlock.ts`, `invoiceClaims.ts`, `creditNoteClaims.ts`, `src/app/api/credit-notes/**` y `stamp.send` intactos); sin DDL; la regla por fila vive **solo** en `creditNoteRowPolicy.ts` (pantalla y servidor la importan, nadie la copia); el servidor deriva el modo de `invoices.payment_mode`, nunca del navegador; una marca sobre una fila que la app puede emitir (contado) se ignora; lectura del modo caída ⇒ 503, nunca «contado»; la marca no afirma nada del recibo (K-P4); con el selector en contado, el comportamiento de las facturas de contado no cambia; `creditNoteQueue.ts` y `CreditNoteQueuePanel.tsx` no crecen; la cola sigue sin sondeo (H-15).
   - U: **la emisión no cambia** (`src/app/api/invoices/**`, `credit-notes/**` y los claims intactos); sin DDL; el script `usuarios.ts` sigue funcionando y `usuariosScript.test.ts` no se edita; toda ruta nueva va en `ADMIN_ONLY_RULES` **y** con `requireAdmin`; la contraseña temporal y los hashes nunca entran a logs, auditoría ni respuestas de listado; ninguna regla de las guardas (último admin, no desactivarse) se copia fuera del servicio de U1.

## 4. Verificar

Los tres en verde, o la tarea no está hecha:

1. `npx tsc --noEmit`
2. `npx vitest run`
3. `env -u NODE_ENV npx next build`

- A2 T3, T4, T6, D3b, PC2, PC4, PC6 y V2.3, V3.1–V3.3, V8.4: los `.pg` necesitan Postgres real. Si la sesión no lo tiene, dilo y deja la tarea como «código listo,
  `.pg` sin correr», no como ✅.
- Si la columna «`/code-review high`» dice **Sí**: corre `/code-review high` sobre el diff y corrige lo que encuentre
  antes del push.
- Repite `wc -l` de los archivos de §1.3.

## 5. Cerrar

Solo con los gates en verde, en el mismo cambio:

1. El plan → «Estado de ejecución»: fila de la tarea con ✅, fecha y commit.
2. `docs/PROJECT_STATE.md` → el bloque `### Resolved` del plan (qué, tests, gates con sus cifras, `wc -l`
   antes/después) y `## Last Update`.
3. Lo que el plan asigne a esta tarea en documentación (A2 §11; D: la columna «Archivos» de D0/D8).
4. Commit semántico en español, sin `Co-Authored-By` ni trailers. `git push -u origin claude/great-ride-8ekqyr`.
5. **No** abras PR ni mergees: un merge a `main` despliega a producción y solo ocurre con «mergea» de Jean.

## 6. Informe final (corto)

- Qué quedó hecho y qué no, con las cifras de los gates.
- `wc -l` antes/después de los archivos de §1.3.
- Lo que Jean debe hacer a mano (SQL, «sí» de sonda, mockup, textos, interruptor).
- Siguiente tarea: `/clear` y `/subtarea <siguiente>`, con el modelo que le toca.
