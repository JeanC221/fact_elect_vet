# Plan CF: rediseño del cajón «Facturar factura» (opción B, «Resumen y confirmar»)

- **Fecha:** 2026-11-22. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-22** (aún sin código).
  Prefijo **CF** (Cajón Facturar). Ejecución: una sesión nueva por tarea, `/clear` y `/subtarea CF<n>` con el modelo de §6.
- **Mockup aprobado en la conversación del 2026-11-22:** `docs/ui/mockups/33-cajon-facturar.html` (8 estados del cliente,
  selector crédito/contado). Copia del artifact revisado por Jean (versión 7).
- **Medición que lo respalda:** `docs/apis/EVIDENCIA_APIS.md` §1.25 (bloque `mail`, terceros sin correo: 5 de 40).

---

## 0. Hallazgos verificados en el código (2026-11-22)

| # | Hallazgo | Dónde | Consecuencia para el plan |
| :--- | :--- | :--- | :--- |
| H1 | La consulta a Siigo (`/api/siigo-customer`) solo alimenta un aviso; nunca bloquea | `useSiigoCustomer.ts`, `siigoCustomerNotice.ts`, `QuickEditIdentityAids.tsx` | Pasa a **decidir el bloque del cliente**, pero **sigue sin bloquear** |
| H2 | El cuerpo de la factura lleva **siempre** el cliente completo (dirección, ciudad, responsabilidad fiscal); el Zod del servidor lo exige (regla 9.2 «rama X») | `src/schemas/siigo.ts` `siigoCustomerSchema`, `consultationQueue.ts` `refineCustomerAddress` | **Opción A (Jean):** el cliente existente no muestra esos campos **salvo el que falte**. La regla 9.2 no cambia |
| H3 | Siigo ignora el bloque `customer` de un tercero existente | EVIDENCIA §1.14 | Para un cliente existente, el cajón muestra los datos **de Siigo**, en solo lectura |
| H4 | 2+ terceros con el mismo documento: Siigo no lo permite en la misma sucursal (`POST /v1/customers`: «solo se repite si es sucursal nueva») y la app consulta `branch_office=0` | `API_SIIGO_REFERENCIA_COMPLETA.md` §5.1 | **No se construye** el estado «duplicado» (clase A′: gana la documentación) |
| H5 | `mail.send` se decide con el contacto **del cuerpo** (`mailSendFor`); un tercero existente sin contactos en Siigo puede dar `customer_settings` (4xx, nada creado) | `src/schemas/siigo.ts:304`, EVIDENCIA §1.11, §1.25 | Aviso **«sin correo en Siigo»** (no bloquea). ≈ 1 de cada 8 facturas |
| H6 | `customer_settings` lleva a «Corregir el correo» del cajón, que Siigo ignora para un tercero existente | `errorTranslator.ts:206` (`quickAction: "edit_email"`) | Cambiar la acción: se corrige **en Siigo Nube** y se reintenta |
| H7 | Emitir exige pagado = suma de líneas (D13, `isBalanced`) | `emissionEligibility.ts` | «Pagado» repite el total: se muestra **solo cuando no cuadra** |
| H8 | En contado, el medio de pago es obligatorio (D23) | `emissionEligibility.ts` | «Forma ··· Contado»; el selector aparece **solo si falta** el medio |
| H9 | El botón «Consumidor final» solo rellena identidad (`FINAL_CONSUMER_PATCH`); D28 bloquea el «Facturar» directo | `QuickEditFinalConsumer.tsx`, `emissionEligibility.ts` | Pasa a ser la tercera opción del selector Persona / Empresa / Consumidor final; **mismo patch**; D28 no cambia |
| H10 | Errores del formulario solo tras tocar el campo (E-02), salvo `initialFocus` | `QuickEditDrawer.tsx` (`touched`, `attempted`) | Cliente **nuevo**: errores visibles al abrir |
| H11 | `initialFocus` y las razones del botón apuntan a ids `qe-<campo>` | `emissionEligibility.ts` (`fid`), `QuickEditDrawer.tsx` | Los ids se conservan. Si el campo está oculto (cliente existente), el destino abre ese campo |
| H12 | `QuickEditDrawer.tsx` tiene 590 líneas (límite 150) | `wc -l` | El rediseño lo parte; ver §5 |

## 1. Decisiones de Jean (conversación del 2026-11-22)

1. **Opción B** («Resumen y confirmar»): el cajón se lee como una prefactura.
2. **A Provet no se manda nada.** Los datos malos se corrigen en el cajón y solo van a Siigo.
3. Cliente nuevo: lo crea recepción en Provet; la app lee la ficha y arma el cliente de Siigo con eso.
4. **Siigo sin respuesta:** no bloquea; pide los datos como si fuera nuevo; botón «Reintentar».
5. **Solo datos obligatorios.** Teléfono fuera del cajón (si viene de Provet se sigue mandando: el payload no cambia).
6. **Correo obligatorio** (sin cambio).
7. **Ítems plegados** por defecto, sin precio. **Un solo precio** en el cajón: «Total factura». Botón sin monto.
8. Insignias: «✓ Cliente existente», «Cliente existente · nombre distinto» (o «correo distinto», «nombre y correo distintos»),
   «Cliente existente · sin correo en Siigo», «Cliente nuevo», «Sin confirmar en Siigo», «Consumidor final».
9. Sin enlaces «Abrir/Revisar en Siigo Nube», sin «Datos guardados en Siigo…», sin «Saldo · cuadra», sin «Esc cierra»
   (Esc sigue cerrando: solo se quita el texto).
10. Pago en formato libro: `Forma ······ Crédito` / `Contado`. En crédito, insignia **«Recibo pendiente»** con la nota
    «Después de emitir, registre el abono en Siigo».
11. **Lápiz ✎ junto al documento** (no «Cambiar cliente»): edita tipo y número, vuelve a consultar Siigo, insignia ámbar
    «Distinto de Provet (CC …)», enlace «Volver al de Provet». Al cambiar el documento, **nombre, correo y dirección se vacían**
    (no se mezcla el nombre de una persona con el NIT de otra).
12. **Opción A** de dirección (H2). La opción B (mandar solo el documento a un tercero existente) va al backlog, fuera de este plan.

## 2. Comportamiento por estado (lo que el código debe producir)

| Estado | Origen | Insignia | Bloque del cliente | Botón |
| :--- | :--- | :--- | :--- | :--- |
| Existente | `found`, sin diferencias, con correo | ✓ Cliente existente (verde) | Solo lectura: nombre, documento ✎, correo **de Siigo** | «Emitir factura» |
| Existente con otros datos | `found`, `customerDifferences` ≠ ∅ | Cliente existente · nombre/correo distinto (ámbar) | Tabla Provet ↔ «Sale en la factura» (solo filas distintas resaltadas) + «Para cambiarlo, corríjalo en Siigo y recargue» | «Emitir factura» |
| Existente sin correo en Siigo | `found`, `emails: []` | Cliente existente · sin correo en Siigo (ámbar) | Solo lectura + «Agréguele un contacto con correo en Siigo Nube y pulse Reintentar» + Reintentar | «Emitir factura» (no bloquea) |
| Nuevo | `not_found` | Cliente nuevo (azul) | Chips ✓/✕/! + campos editables con su origen (Provet / Ajustes); errores al abrir | «Crear cliente y emitir» |
| Sin confirmar | `unavailable` | Sin confirmar en Siigo (gris) | Campos como «nuevo» + Reintentar | «Emitir factura» |
| Consumidor final | selector | Consumidor final (gris) | Tercero y documento 222222222222 | «Emitir factura» (D28 sigue bloqueando el directo) |
| Documento cambiado | ✎ | La del nuevo resultado + «Distinto de Provet» | Igual que el estado resultante | Según estado |
| Cualquiera con un campo obligatorio inválido (opción A) | `formErrors` | — | Ese campo aparece editable aunque el cliente exista | Bloqueado con la razón de siempre |

Avisos ámbar del cliente nuevo (**no bloquean y no entran en `emissionBlockers`**): nombre completo en un solo campo; ciudad de
Provet sin coincidencia exacta, reemplazada por la de Ajustes.

## 3. Reglas que no se negocian

- **La emisión no cambia.** `src/app/api/**`, claims, `stamp.send`, `mail.send` y el Zod del cuerpo intactos. Para los mismos
  valores del formulario, el payload es **idéntico byte a byte** (`provetToSiigo.contado.golden.test.ts` no se edita).
- **Las reglas del botón no cambian.** `emissionBlockers` y `directEmissionBlockers` sin cambios de lógica;
  `emissionEligibility.test.ts` no se edita. Ninguna regla de emisión se copia fuera de `emissionEligibility.ts`.
- **Ningún guard nuevo.** Los estados del cliente y los avisos ámbar **informan**; no bloquean (§4).
- La consulta a Siigo **nunca inventa** un estado: si falla, «sin confirmar». Ningún ID de Siigo en código.
- Ids `qe-<campo>` conservados (H11). `noCtrlEnter.test.ts` verde. `src/mocks/` fuera de producción.
- **Contrato de refresco:** la consulta del cliente se hace al abrir, al cambiar el documento (700 ms) y con «Reintentar».
  Dueño: `useSiigoCustomer.ts`.
- UI según `UI_UX_DESIGN_SPEC.md`: paleta de producción, `rounded-md` máximo, sin sombras grandes.
- Archivos nuevos < 150 líneas. Los que ya pasan de 150 (`consultationQueue.ts`, `errorTranslator.ts`) **no crecen**.

## 4. Evidence gate

No hay guard nuevo: ningún estado bloquea la emisión. Se registra igual para el aviso «sin correo en Siigo» (CF3, CF5):

1. **¿Documentado?** Sí: `customer_settings` «el tercero no tiene contactos creados» (EVIDENCIA §1.11).
2. **¿Campo o endpoint nativo?** Sí: `contacts[].email` del `GET /v1/customers` que la app ya hace.
3. **¿Posible en los datos de la clínica?** Sí, medido: 5 de 40 facturas recientes (§1.25).
4. **Radio de impacto si se equivoca:** nulo; el aviso no bloquea. Si Siigo rechaza, no se crea nada y el error se ve (H6).

Sin medir (no bloquea el plan): a qué correo envía Siigo cuando el tercero existe. Se revisa en Siigo Nube en la primera
factura real (lista de activación, CF0).

## 5. Tamaños (`wc -l` el 2026-11-22)

| Archivo | Líneas | Regla |
| :--- | ---: | :--- |
| `src/components/QuickEditDrawer.tsx` | 590 | Baja en CF6 y CF7; meta ≤ 150 |
| `src/mappers/consultationQueue.ts` | 599 | No crece |
| `src/services/errorTranslator.ts` | 654 | No crece (CF3 cambia valores en su lugar) |
| `src/mappers/emissionEligibility.ts` | 150 | No crece |
| `src/mappers/siigoCustomerNotice.ts` | 104 | ≤ 150 |
| `src/hooks/useSiigoCustomer.ts` | 66 | ≤ 150 |
| `src/components/QuickEditIdentityAids.tsx` / `QuickEditFinalConsumer.tsx` | 33 / 36 | Se reemplazan o se borran en CF7 |

## 6. Tabla final de microtareas

| Tarea | Qué | Archivos | Tests primero (RED) | Depende de | Modelo | Skill | `/code-review high` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| CF0 | Registrar el plan en `PROJECT_STATE.md` (backlog y `Last Update`), el mockup 33 en el índice, la opción B de dirección (H2) en el backlog y el paso de activación «ver el destinatario del correo en Siigo Nube en la primera factura real». El prefijo CF ya está en la skill | `docs/PROJECT_STATE.md`, `docs/ui/mockups/index.html`, este plan | — | — | Haiku | `/subtarea CF0` | No |
| CF1 | Mapper puro `drawerCustomerView.ts`: (estado de la consulta, valores de Provet, valores del formulario, selector, documento cambiado, `formErrors`) → estado de §2, insignia, filas de solo lectura, campos visibles y editables (opción A), diferencias (reusa `customerDifferences`) | `src/mappers/drawerCustomerView.ts` (nuevo) | `src/mappers/drawerCustomerView.test.ts`: los 8 estados de §2; opción A (existente + dirección vacía ⇒ solo `address` visible); `emails: []` ⇒ sin correo; nunca «existente» sin `found` | CF0 | Sonnet | `/subtarea CF1` | No |
| CF2 | Mapper puro `customerDataWarnings.ts` (avisos ámbar) y `documentOverride.ts` (✎: vaciar nombre, correo y dirección al cambiar el documento; «Volver al de Provet» = `initialValues`) | 2 archivos nuevos en `src/mappers/` | Avisos: nombre en un campo, ciudad reemplazada; **no aparecen en `emissionBlockers` ni en `directEmissionBlockers`**; override: no queda el nombre de Provet con otro documento | CF0 | Sonnet | `/subtarea CF2` | No |
| CF3 | `customer_settings` deja de llevar a «Corregir el correo»: texto «corríjalo en Siigo Nube» y acción `reload` | `src/services/errorTranslator.ts` (Δ ≤ 0) | Test del traductor: `customer_settings` ⇒ acción ≠ `edit_email`, texto nombra Siigo Nube | CF0 | Sonnet | `/subtarea CF3` + `ux-copy` | No |
| CF4 | `useSiigoCustomer` gana `retry()` (borra la caché de ese documento y vuelve a preguntar) | `src/hooks/useSiigoCustomer.ts` | Test del hook o de su parte pura: tras `retry`, se repite la consulta; un fallo deja «sin confirmar», nunca otro estado | CF0 | Sonnet | `/subtarea CF4` | No |
| CF5 | Componentes nuevos de presentación: `DrawerCustomerBlock` (insignia, solo lectura, tabla de diferencias, ✎, Reintentar), `DrawerCustomerFields` (campos con origen y chips), `DrawerPaymentLedger` (libro, «Recibo pendiente», selector de contado solo si falta, pagado solo si no cuadra), `DrawerItemsFold`, `DrawerTotal` | 5 archivos nuevos en `src/components/` (< 150 c/u) | `renderToStaticMarkup` por estado de §2 (patrón de `QuickEditDrawer.test.ts`); ids `qe-*` presentes cuando el campo es editable | CF1, CF2, CF4 | Sonnet | `/subtarea CF5` + `frontend-stack` | No |
| CF6 | Refactor **sin cambio de comportamiento**: sacar del cajón los avisos superiores (totales de Provet, notas crédito, ítems sin mapear, configuración, modo, bloqueo, cambio en Provet, resultado sin confirmar, rechazada) a `DrawerAlerts.tsx` | `QuickEditDrawer.tsx`, `src/components/DrawerAlerts.tsx` (nuevo) | Los 40 tests de `QuickEditDrawer.test.ts` y los de `.credito.test.ts` verdes **sin editar** | CF0 | Sonnet | `/subtarea CF6` | Sí |
| CF7 | Montar la opción B: el cajón usa CF1–CF5; selector Persona / Empresa / Consumidor final; errores al abrir en cliente nuevo; destinos `qe-*` abren el campo oculto; botón «Crear cliente y emitir» / «Emitir factura» sin monto; sin «Esc cierra»; sin teléfono; se retiran `QuickEditIdentityAids` y `QuickEditFinalConsumer` si quedan sin uso | `QuickEditDrawer.tsx` (meta ≤ 150), tests del cajón | Antes de tocar el código: capturar el payload de 3 formularios (existente, nuevo, consumidor final) y fijarlo; después, idéntico. Los textos viejos que cambian se actualizan en sus tests, uno por uno y con motivo | CF5, CF6 | **Opus** | `/subtarea CF7` | **Sí** |
| CF8 | Prueba en navegador de los 8 estados (Playwright, con la app en `/run`) y textos de ayuda del cajón como `porRevisar` | `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md` | Tests existentes de `ayuda` | CF7 | Sonnet | `/subtarea CF8` + `run` | No |

Por qué cada modelo (`AGENT_WORKFLOW_RULES.md` §4): CF1–CF6 y CF8 son mappers de presentación, componentes y textos sin tocar
el payload, los claims ni las reglas del botón: **Sonnet**. CF7 conecta todo al botón de emisión y a la validación del formulario
de un documento ante la DIAN; ante la duda, el modelo superior: **Opus** con `/code-review high`. CF0 es documentación: **Haiku**.

Orden: `CF0 → (CF1, CF2, CF3, CF4, CF6 en cualquier orden) → CF5 → CF7 → CF8`.

## 7. Fuera de alcance

- Opción B de dirección (mandar solo el documento para un tercero existente): backlog (CF0 la registra).
- Cualquier cambio en `src/app/api/**`, en el Zod del cuerpo o en las reglas `D*` del botón.
- La medición del destinatario del correo (se hace a mano en la primera factura real).
- Escribir en Provet.

## 8. Estado de ejecución

| Tarea | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- |
| CF0 | ✅ | 2026-11-22 | este commit |
| CF1 | ✅ | 2026-11-22 | este commit |
| CF2 | ✅ | 2026-11-22 | este commit |
| CF3 | ✅ | 2026-11-22 | este commit |
| CF4 | ✅ | 2026-11-22 | este commit |
| CF5 | ✅ | 2026-11-22 | este commit |
| CF6 | ✅ | 2026-11-22 | este commit |
| CF7 | ✅ | 2026-11-22 | este commit |
| CF8 | ✅ | 2026-11-22 | este commit |
