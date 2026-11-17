# Plan O — Ajustes del primer uso en producción

- **Fecha:** 2026-11-16. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** plan **aprobado por Jean el 2026-11-16**, con los defaults de «Preguntas abiertas» (P-O1…P-O3 se confirman con la contadora; mientras tanto O5 y O6 **no se ejecutan**). Ejecución: `/subtarea O<n>` (prefijo `O` = *Operación*, ya registrado en la skill).
- **Origen:** lo que Jean vio el 2026-11-16 al usar la app con datos reales. Evidencia: respuestas de `/api/consultations` de dos consultas (#17162 pendiente; una finalizada con total $ 0) y capturas del catálogo y del mapeo.
- Etiquetas: **[CÓDIGO]** leído en el repo · **[MEDIDO]** visto por Jean en producción · **No lo sé**.

## 0. Hallazgos

| # | Hallazgo | Fuente |
| :--- | :--- | :--- |
| H-1 | La app **no lee las líneas** de facturas Draft/Open a propósito (42 borradores = 11.668 de 14.893 filas; 429 en `/invoicerow/`). Toda fila `pending` trae `items: []`, «Líneas: $0» y «totales no cuadran» aunque Provet sí tenga ítems. Al finalizarse, las líneas se leen. No es un fallo de datos | [CÓDIGO] `src/app/api/consultations/route.ts:227-232` · [MEDIDO] #17162 `provetStatus: "pending"`, `items: []`, `total: 214900` |
| H-2 | Esos avisos asustan sin razón: en filas `pending` el único motivo real es «Sin finalizar en Provet» | [CÓDIGO] `QueueCells.tsx:27`, `QueueRowActions.tsx:41`, `QuickEditDrawer.tsx:405,436`, `emissionEligibility.ts:99,107` |
| H-3 | Una consulta **finalizada** con total $ 0 (control de cortesía «CONTROL Y CORTE DE PUNTOS», código 504 → Siigo 28107, lista $ 15.000) queda bloqueada por D24 («Total $ 0 · nada que facturar») pero el panel dice «Cuadra» sin mensaje visible | [CÓDIGO] `emissionEligibility.ts:110` · [MEDIDO] |
| H-4 | Esas consultas **no se pueden facturar y no salen** de «Listas para facturar»: inflan el contador (38) y distraen | [MEDIDO] |
| H-5 | `/settings/credentials` **no guarda** las llaves de Siigo; solo prueba. Las llaves reales van en Vercel Producción y requieren Redeploy. La prueba verde del formulario no cambia el banner «No se pudo leer Siigo» | [CÓDIGO] `CredentialsForm.tsx:108` · [MEDIDO] |
| H-6 | `fallbackItemCode` vacío en producción. Solo aplica a facturas **finalizadas** sin líneas (una «Línea de respaldo» por el total de Provet) | [CÓDIGO] `payloadLineBinding.ts:85`, `emissionEligibility.ts:99` |
| H-7 | Si Siigo/DIAN aceptan una factura de total $ 0 | **No lo sé** (el código admite líneas de obsequio con `price: 0` + `tax_base`, no una factura entera en cero) |

## 1. Tareas

| # | Qué | Archivos | Modelo | `/code-review high` | Criterio de aceptación |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **O0** | Registrar el plan y los hallazgos | `docs/PLAN_OPERACION_PRODUCCION.md`, `docs/README.md`, `docs/PROJECT_STATE.md` | Haiku | No | ✅ (este commit) |
| **O1** | Filas `pending`: solo «Sin finalizar en Provet». Sin «Líneas: $0», sin «no cuadran», sin motivo de respaldo ni «+N» por D11/D14. En el cajón de una fila `pending`, sin las alertas de líneas | `src/mappers/emissionEligibility.ts` (≤ 150, hoy 149), `src/components/QueueCells.tsx`, `QueueRowActions.tsx`, `QuickEditDrawer.tsx` (delta ≤ 0, hoy 597) + tests | Sonnet | **Sí** (toca la regla de emisión: debe seguir bloqueando igual) | `pending` ⇒ un solo motivo; filas `closed` idénticas a hoy; `emissionEligibility.test.ts` verde sin editar; test nuevo por D4 + ausencia de D11/D13/D14 en `pending` |
| **O2** | Total $ 0 con motivo visible: junto al botón y en «Para emitir falta» dice «Total $ 0 · nada que facturar»; la fila gris lo explica; no dice «Cuadra» como si todo estuviera bien | `QuickEditDrawer.tsx` (delta ≤ 0), `QueueRowActions.tsx` + tests | Sonnet | No | Texto visible con total $ 0; sin cambio en filas con total > 0; el botón sigue apagado |
| **O3** | «Sin cobro» fuera de «Listas para facturar»: consultas `closed` con total $ 0 (sin nota crédito ni reversión) salen del contador y del filtro «Listas» y van a un filtro propio «Sin cobro (N)» | `src/mappers/queueZeroTotal.ts` (nuevo, < 150) + test; `ConsultationQueue.tsx` (delta ≤ 0, hoy 544: la lógica va en el archivo nuevo); `docs/ui/mockups/` | Sonnet | No | 👤 mockup aprobado antes de tocar la UI; tabla de verdad: total 0 ⇒ «Sin cobro»; total 0 con `fullyReversed`/`hasCreditNote` ⇒ como hoy; total > 0 ⇒ «Listas»; contadores suman igual que hoy |
| **O4** | Formulario de credenciales: tras una prueba **verde**, aviso «Funciona. Esto no las guarda: póngalas en Vercel Producción y haga Redeploy» | `src/components/CredentialsForm.tsx` + test | Sonnet | No | Texto solo tras éxito; sin cambio en el resto; no loguea llaves |
| **O5** | Medir si Siigo **sandbox** acepta una factura de total $ 0 (con línea de obsequio) | `scripts/medir-factura-cero.ts` (nuevo, solo sandbox) | Sonnet | No | 👤 «sí» de Jean y respuesta de la contadora (P-O1) antes. Resultado en `docs/apis/EVIDENCIA_APIS.md` (clase A′: solo cuenta lo medido en datos reales) |
| **O6** | **Solo si** P-O1 = «sí, se necesita documento» y O5 acepta: habilitar emisión con total $ 0 | `emissionEligibility.ts`, `provetToSiigo.ts` + tests | **Opus** | **Sí** (evidence gate §2) | Evidence gate respondido; payload de contado intacto (`provetToSiigo.contado.golden.test.ts` sin editar) |
| **O8** | Aviso de recibo de abono con datos y atajo (mejora 1, mockup `18-recibos.html` R-02): «Recibo de abono pendiente · FE-… · $ total en <forma real>», botón «Abrir en Siigo Nube ↗» y «Copiar número»; «Recibo hecho» sigue manual | `src/mappers/creditModeView.ts` (54), `src/components/CreditModeParts.tsx` (64) + tests; `src/components/InvoiceHistory.tsx` (delta ≤ 0, hoy 538: nada de lógica nueva ahí) | Sonnet | No | ✅ mockup R-02 aprobado por Jean (2026-11-17), con los dos botones («Copiar número» y «Abrir Siigo Nube ↗»). Enlace medido el 2026-11-17 (`EVIDENCIA_APIS.md` §1.21): **no existe campo para armar el enlace a la factura** ⇒ «Copiar número» + botón «Abrir Siigo Nube ↗» a `https://siigonube.siigo.com/` (sin IDs de cuenta). Sin cambios de servidor. Forma real del pago solo si `paymentMethod` de la fila ya llega al Historial (no se agrega lectura nueva) |
| **O9** | Filtro «Recibos por hacer (N)» en el Historial (mejora 2, R-03/R-04): tabla con factura, cliente, abonar, forma real, emitida; suma pendiente; botones de O8 por fila | `src/mappers/receiptsPending.ts` (nuevo, < 150) + test; `src/components/HistoryFilterBar.tsx` (revisar tamaño), `InvoiceHistory.tsx` (delta ≤ 0) | Sonnet | No | ✅ mockup R-03 y R-04 aprobados (2026-11-17). Depende de O8. Solo lee lo que la app ya guarda (`paymentMode = credito` y `receiptConfirmedAt` vacío); el filtro desaparece con 0 salvo seleccionado; la suma y la cuenta coinciden con las filas |
| **O10** | Filtros de la cola: cuatro fijos (Listas, Sin finalizar, Falta mapear, Todas) y menú «Otras (N) ▾» con Ya facturadas en Siigo, Anterior al inicio de la app y Sin cobro | `src/mappers/queueFilterGroups.ts` (nuevo, < 150) + test; `src/components/QueueFilterBar.tsx` (nuevo); `ConsultationQueue.tsx` (delta ≤ 0, hoy 507); `docs/ui/mockups/19-pestanas-cola.html` | Sonnet | No | ✅ mockup P-02/P-03 aprobados por Jean (2026-11-17). Los filtros de `queueFilters.ts` y sus contadores no cambian; «Otras» = suma de las tres; desaparece con 0 salvo seleccionada; elegida ⇒ el botón lleva su nombre |
| **O11** | Días de la ventana de la cola elegibles (5 / 15 / 30) en Ajustes, solo admin, aplicado a todos los puestos | `docs/sql/SQL_O11_ventana_cola.sql` (nuevo: `app_settings.sync_window_days int NOT NULL DEFAULT 5 CHECK (IN (5,15,30))`); `src/services/syncWindowStore.ts` (nuevo, < 150) + test; `src/app/api/settings/sync-window/route.ts` (GET/PUT admin, auditado) + test; `src/services/provetApi.ts`, `siigoInvoiceIndex.ts` y las rutas `consultations`, `credit-note-queue`, `stale-pending`, `annulment-detector` (reciben los días como parámetro, ya no los leen de `syncWindowDays()`); tarjeta en Ajustes; `docs/ui/mockups/20-ventana-cola.html` | **Opus** (ruta de lectura de Provet) | **Sí** | 👤 mockup V-01…V-03 aprobado; 👤 SQL corrido a mano; 👤 medición previa con la variable en 15 (y 30) sin 429. Solo valores 5/15/30 (lista cerrada); el valor guardado manda sobre `PROVET_SYNC_WINDOW_DAYS`; ilegible ⇒ 5 días **con aviso visible**; PUT auditado (anterior, nuevo, actor); el texto «últimos N días» sigue saliendo del valor efectivo; sin cambios en emisión |
| **O7** | Cierre documental y lista de pendientes manuales | `docs/PROJECT_STATE.md`, `docs/CORTE_PRODUCCION.md`, este plan | Haiku | No | Estado por tarea al día |

**Orden:** `O8 → O9` (viaje del recibo de abono; van después de la primera factura a crédito real o antes, según Jean; no dependen de O1–O7). `O0 → O1 → O2 → O3` (O3 espera mockup) `→ O4 → O7`. `O5 → O6` solo con P-O1 «sí». O1 y O4 no dependen de nada y pueden ir primero.

## 2. Evidence gate (solo O1 y O6: tocan la ruta de emisión)

| Pregunta | O1 | O6 |
| :--- | :--- | :--- |
| 1. ¿Documentado? | Sí: el código documenta que no se leen líneas de `pending` (`route.ts:227`). No se inventa defensa, se quitan avisos | Pendiente: Siigo (`developers.siigo.com`) sobre facturas en cero y obsequios |
| 2. ¿Endpoint nativo? | `status` de Provet ya decide `pending`/`closed` | Líneas de obsequio (`price: 0` + `tax_base`) ya existen en `provetToSiigo.ts` |
| 3. ¿Posible en los datos de la clínica? | Sí: medido en #17162 | Sí: control de cortesía medido; **No lo sé** cuántos |
| 4. Radio de daño | Si la regla fallara, una fila `pending` perdería avisos pero **sigue bloqueada** por D4. Nada nuevo se habilita | Alto: sale a la DIAN un documento en cero que no se anula desde la app |

### 1.1 Enlaces de Siigo Nube que dio Jean (2026-11-17) y qué se sabe

| Enlace | Qué parece | Problema |
| :--- | :--- | :--- |
| `https://siigonube.siigo.com/#/invoice/843/1147704` | Una factura: `843` (¿tipo de documento o empresa?) y `1147704` (¿id de la factura?) | **[CÓDIGO/EVIDENCIA]** el `id` de una factura en la API de Siigo es un **UUID** (`63f918c2-…`), no `1147704`. Con lo que la app guarda hoy no se puede armar este enlace. **No lo sé** si `1147704` aparece en algún campo de la respuesta de la API (`metadata`, `public_url`, etc.) |
| `https://siigonube.siigo.com/#/reports/3000/5394?TabID=1496&pTabID=922&rReport=1` | Un reporte, no una factura (probablemente de recibos o cartera) | Lleva números propios de la cuenta de Jean (`3000/5394`, `TabID`). Hardcodearlos rompe «ningún ID de Siigo en código» |

**§3.1 Medición previa a O8: ✅ hecha el 2026-11-17, resultado «NO aparece» (ver `EVIDENCIA_APIS.md` §1.21). Decisión: opción (b) de abajo.** Pasos que se siguieron:
1. Jean dice **qué FV** (número, p. ej. FV-1-2190) corresponde al enlace `843/1147704`.
2. Con el «sí» de Jean, una lectura de solo lectura de esa factura por la API (`GET /v1/invoices?name=FV-…`), para ver si `1147704` o `843` aparecen en algún campo. Resultado a `docs/apis/EVIDENCIA_APIS.md`.
3. Decisión de O8: (a) si aparece un campo numérico estable, se arma el enlace con él; (b) si no, «Copiar número» y un enlace fijo a Siigo Nube (**en configuración, no en código**) para que la dueña llegue a «Recibos de caja»; (c) `public_url` de la API abre la factura pública, no la pantalla del recibo: no sirve para abonar.

## 3. Pendientes manuales de Jean (sin tarea de código)

1. **Llaves de Siigo en Vercel Producción:** `SIIGO_USERNAME`, `SIIGO_ACCESS_KEY`, `SIIGO_PARTNER_ID=factElectVet`, `SIIGO_API_BASE_URL=https://api.siigo.com`; borrar `SIIGO_BASE_URL` si existe; **Redeploy**. Se comprueba en Ajustes → Conexiones (no en el formulario).
2. **Código de respaldo** en Ajustes → Mapeo: producto genérico que elija la contadora (H-6). Sin urgencia.
3. **`DIRECT_EMISSION_ENABLED=true`** y encender «Facturar directo» según la lista de activación de `docs/PLAN_FACTURAR_DIRECTO.md` §12.

### 2.1 O11 — evidence gate (ventana de lectura de Provet)

| Pregunta | Respuesta |
| :--- | :--- |
| 1. ¿Documentado? | La ventana ya existe y es configurable por variable (`provetApi.ts:36-49`); su costo está comentado ahí (≈ 6 llamadas a `/invoice/` con 5 días, ≈ 31 con 30). No se inventa un mecanismo nuevo: se mueve el valor a un ajuste |
| 2. ¿Endpoint nativo? | `modified__gte` de Provet ya filtra la ventana; no se agrega filtro |
| 3. ¿Posible en los datos de la clínica? | **Medido el 2026-11-17 [MEDIDO por Jean]: con `PROVET_SYNC_WINDOW_DAYS=15` en producción la cola respondió 429 («Provet está recibiendo demasiadas consultas») y no cargó. 30 días costaría más. O11 no se ejecuta; la ventana queda en 5.** Antes se decía: Medir antes (`scripts/medir-cola-produccion.ts` con `PROVET_SYNC_WINDOW_DAYS=15`/`30`, cierre las pestañas antes) |
| 4. Radio de daño | Valor mal leído o demasiado grande ⇒ más llamadas a Provet, lecturas lentas o 429 en la cola; **no** se emite nada distinto. Por eso lista cerrada 5/15/30, valor por defecto 5 y aviso cuando se usa el respaldo |

## 4. Preguntas abiertas para Jean (se preguntan a la contadora)

| # | Pregunta | Default propuesto |
| :--- | :--- | :--- |
| P-O1 | ¿La clínica necesita un documento fiscal por un control gratis (total $ 0), o basta con no facturarlo? | No hace falta: se ejecutan O1–O4 y O7; O5/O6 no se hacen |
| P-O2 | ¿Qué producto genérico de Siigo se usa como código de respaldo, y con qué nombre/IVA? | Lo define la contadora; sin urgencia |
| P-O4 | ✅ Resuelta 2026-11-17: la FV era FV-3-20770 (`843/1147699`); la API no devuelve ese número. El reporte `reports/3000/5394` no se usa | O8 con «Copiar número» y enlace a Siigo Nube |
| P-O3 | ¿«Sin cobro» como filtro propio (O3) o solo ocultarlas? | Filtro propio, para que recepción pueda revisarlas. **Resuelta 2026-11-17: Jean eligió A (filtro propio)** |

## 5. Modelos

| Modelo | Tareas | Por qué |
| :--- | :--- | :--- |
| **Opus** + `/code-review high` | O6 | Habilitaría un documento fiscal en cero: ruta de emisión |
| **Sonnet** (O1 con `/code-review high`) | O1, O2, O3, O4, O5, O8, O9 | UI y textos; O1 toca la regla pero solo reduce avisos |
| **Haiku** | O0, O7 | Solo documentación |

## Estado de ejecución

| # | Modelo | `/code-review high` | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- | :--- | :--- |
| O0 | Haiku | No | ✅ | 2026-11-16 | este commit |
| O1 | Sonnet | Sí | ✅ | 2026-11-17 | 9ab9468 |
| O2 | Sonnet | No | ✅ | 2026-11-17 | este commit |
| O3 | Sonnet | No | ✅ | 2026-11-17 | este commit |
| O4 | Sonnet | No | ✅ | 2026-11-17 | este commit |
| O5 | Sonnet | No | | | |
| O6 | Opus | Sí | | | |
| O7 | Haiku | No | ✅ | 2026-11-17 | este commit |
| O8 | Sonnet | No | ✅ | 2026-11-17 | este commit |
| O9 | Sonnet | No | ✅ | 2026-11-17 | este commit |
| O10 | Sonnet | No | ✅ | 2026-11-17 | 312bc4a |
| O11 | Opus | Sí | ⛔ no se ejecuta | 2026-11-17 | con 15 días Provet respondió 429 en producción (ver §2.1 pregunta 3) |
