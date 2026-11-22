# Plan CE: cliente existente, la factura manda solo el documento (opción B de dirección del Plan CF)

- **Fecha:** 2026-11-22. **Rama:** `claude/great-ride-8ekqyr`. **Estado:** **aprobado por Jean el 2026-11-22**, con los defaults de §10 (P-CE1…P-CE4) (aún sin código).
  Prefijo **CE** (Cliente Existente). Ejecución: una sesión nueva por tarea, `/clear` y `/subtarea CE<n>` con el modelo de §6.
  Origen: decisión 12 del Plan CF («la opción B de dirección va al backlog»). Ejemplo que lo motiva: un cliente que ya existe
  en Siigo con otro nombre (`CARLOS ANDRES CONSUEGRA PRIMO`) y el cajón le pide una dirección que Siigo descarta.
- **A diferencia de CF, este plan SÍ toca la emisión** (el cuerpo de `POST /v1/invoices`, su Zod y la regla D22 del botón).
  Jean aprobó §3, §4 y §10 el 2026-11-22: eso autoriza tocar el cuerpo de la factura, su Zod y la regla D22 **solo** en lo que §6 asigna.

---

## 0. Hallazgos verificados (2026-11-22)

| # | Hallazgo | Dónde | Consecuencia |
| :--- | :--- | :--- | :--- |
| H1 | Siigo **documenta** `customer.identification` como único dato obligatorio del cliente en la factura: «Debe existir y estar activo». `branch_office` es opcional (0 por defecto). El ejemplo oficial manda solo `{ "identification": "...", "branch_office": 0 }` | `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md:366-367`, `:447` | Clase A′ (semántica): **gana la documentación** salvo medición en los datos de la clínica. El mecanismo está documentado, no se inventa |
| H2 | Siigo **ignora** el bloque `customer` del cuerpo cuando el tercero ya existe | `EVIDENCIA_APIS.md` §1.14 (clase A, medido) | Mandar menos no cambia a quién se factura: ya se factura al tercero de Siigo |
| H3 | Hoy el cuerpo **siempre** lleva el cliente completo y el Zod lo exige (`person_type`, `name` 1–2 partes, `address` con ciudad y responsabilidad fiscal; «rama X», regla 9.2) | `src/schemas/siigo.ts:127-180`, `src/mappers/customerNormalizer.ts:128` | Hay que dejar pasar una variante «solo referencia» sin aflojar la completa |
| H4 | `mail.send` se decide con los contactos **del cuerpo**: `mailSendFor(stamp, customerHasContact(customer))`; el Zod rechaza `mail.send` sin contacto (10.13) | `src/schemas/siigo.ts:304-358`, `provetToSiigo.ts:465` | Un cuerpo sin contactos obliga a `mail.send: false`: el cliente dejaría de recibir el correo de Siigo. La variante debe llevar el correo **que Siigo ya tiene** (lo lee la consulta del cajón) |
| H5 | La regla D22 («Falta dirección o ciudad del cliente») y `formErrors` exigen dirección, ciudad y responsabilidad fiscal aunque el cliente exista (opción A del CF) | `src/mappers/emissionEligibility.ts:78,106` (150 líneas: no puede crecer) | Para un existente esos campos no se envían: la regla no debe pedirlos |
| H6 | La consulta del cajón ya devuelve nombre y **correos** de Siigo (`found`, `emails`) | `useSiigoCustomer.ts`, `siigoCustomerNotice.ts` | No hace falta una lectura nueva: el cajón ya tiene lo que la variante necesita |
| H7 | La ruta lee `payload.customer.identification` e `id_type` (cruce con facturas hechas a mano) | `src/app/api/invoices/route.ts:864-865` | La variante conserva `id_type`, `identification` y `check_digit` |
| H8 | Un tercero existente **sin correo en Siigo** da `customer_settings` (4xx, nada creado) con `mail.send: true`; ≈ 9 % de los clientes existentes (38 de 423, medición 2026-11-22) | EVIDENCIA §1.11, §1.25 | Ese caso **no** usa la variante (decisión P-CE2) |
| H9 | `useDrawerCustomer.ts` ya calcula el estado del cliente (`existing`, `existing_diff`, `existing_no_email`, `new`, …) | `src/mappers/drawerCustomerView.ts` | La bandera «solo documento» sale de ahí, sin otra fuente |

### 0.1 Auditoría CE1 (2026-11-22, sin código): lectores de `payload.customer.*` y del `formSnapshot`

Búsqueda en `src/` (sin tests ni `src/mocks`) de `payload.customer`, `.customer.<campo>` y `formSnapshot`.

**A. Lectores del `payload.customer` (el cuerpo que viaja a Siigo)**

| Lector | Qué lee | Qué pasa con la variante (§1) |
| :--- | :--- | :--- |
| `src/app/api/invoices/route.ts:864-865` (cruce en vivo con facturas hechas a mano) | `identification`, `id_type` (⇒ `isNit`) | Intacto: la variante conserva ambos (H7) |
| `src/mappers/invoiceHistory.ts:256` (`buildEmissionEntry`) | `identification` (sobrescribe `formSnapshot.identificationNumber`) | Intacto |
| `provetToSiigo.ts:410-465` (`buildSiigoCustomer`, `customerHasContact`, `mailSendFor`) | Arma el cliente y decide `mail.send` por los contactos | Es el lado que **escribe**: la variante la arma CE3 sin crecer este archivo; `contacts` conserva `mail.send: true` (H4) |
| `src/schemas/siigo.ts` (`SiigoInvoicePayload`, Zod 10.13) | Toda la forma del cliente; `mail.send` exige contacto | CE2 añade la variante en archivo nuevo; la rama completa no se relaja |
| `invoiceHistoryStore.ts:196` | Solo el **tipo** `Pick<SiigoInvoicePayload, "payments" \| "customer">` | Sin lectura de campos; CE2 debe mantener `customer` en el tipo (unión) |
| `siigoLiveMatch.ts:94-133`, `siigoExternalMatch.ts:24-150` | `customerIdentification` que reciben de la ruta; el `customer.identification` de `:213-228` es de la **respuesta** de Siigo, no del cuerpo | Intactos |
| `emissionEligibility.ts:38,47` y `consultationQueue.ts` | `detail.customer` = cliente **de Provet** (`QueueCustomer`), no el cuerpo | No leen `payload.customer` (lo cubre CE4/CE5) |
| `invoiceClaims.ts`, `claimReconciler.ts` | **Ninguna** lectura de `customer` (ni del cuerpo ni del claim) | Sin impacto: los claims no cambian |
| `creditNote.ts`, `src/app/api/credit-notes/**` | **Ninguna** lectura de `payload.customer` ni de `formSnapshot` | Sin impacto |

Conclusión A: **no hay lector que necesite `name`, `address`, ciudad ni responsabilidad fiscal del cuerpo** de una factura ya enviada. Solo `identification` e `id_type` (conservados).

**B. `formSnapshot` del historial (`history.formSnapshot`)**

- Es el **formulario del cajón** (`QuickEditFormValues`, enviado por `emissionBody` en `history`, `invoiceEmissionClient.ts:72`), **no** se deriva del cuerpo. Se guarda tal cual en `invoice_history.form_snapshot` (`invoiceHistoryStore.ts:115`); la ruta solo le pisa `netConfirmed` (`route.ts:824`) y `buildEmissionEntry` pisa `paidAmount` e `identificationNumber`.
- Lo valida `quickEditFormStoredSchema` (`consultationQueue.ts:379`): **requiere** `name` (≥1), `email` válido, `paymentMethod`, `paidAmount`; `address`, `cityKey`, `fiscalResponsibility`, `personType`, `firstName`, `lastName` y `phone` son **opcionales** (`:315-336`). Un snapshot sin dirección **ya parsea** (los guardados antes de 9.10 y el consumidor final).
- Lo muestran: la fila del historial (`invoiceHistory.ts:471-476`: nombre, documento, total) y `InvoiceSnapshotDrawer.tsx:38-60` (Nombre, Documento, Correo, Teléfono, Forma de pago, Valor pagado). **Ningún lector usa dirección, ciudad ni responsabilidad fiscal.**
- Las notas crédito copian `original?.formSnapshot` (`invoiceHistory.ts:301,350`) sin leer su dirección.

**Decisión CE1 (P-CE3, default «sí»):** para la variante, el cajón rellena `name` y `email` del formulario con **lo que Siigo ya tiene** (la consulta `useSiigoCustomer`, H6), de modo que el `formSnapshot` guardado sea válido sin cambiar su esquema y el historial muestre el nombre y el correo de Siigo. `address`, `cityKey` y `fiscalResponsibility` quedan **ausentes** (opcionales, ya soportado). **Sin cambio de esquema ni DDL en el historial.**

**Consecuencias para las tareas siguientes**

- CE2: la unión de `invoiceRequestSchema` solo toca `payload.customer`; `history.formSnapshot` sigue con `quickEditFormStoredSchema` (no cambia). `invoiceHistoryStore.ts` no cambia (tipo derivado de `SiigoInvoicePayload`).
- CE3: `phone` puede ir vacío (opcional); `name` del formulario debe venir de Siigo, **nunca** inventarse: si Siigo no devolvió nombre, no hay variante (cae al cuerpo completo).
- CE4: `formErrors` debe seguir exigiendo `name`, `email` y `paymentMethod` del formulario (el esquema guardado los requiere), pero no `address`/ciudad/responsabilidad en la variante.
- Sin lector adicional que auditar: ningún otro `src/` lee `payload.customer.*`.

## 1. Qué cambia (propuesta)

Cuando Siigo confirma que el documento existe **y tiene correo** (`existing`, `existing_diff`), el cuerpo de la factura lleva:

```json
"customer": { "id_type": "<código del catálogo de la app>", "identification": "72197276", "check_digit": "…solo NIT", "branch_office": 0,
              "contacts": [ { "email": "<el correo que Siigo ya tiene>" } ] }
```

- Sin `person_type`, `name`, `address`, ciudad ni responsabilidad fiscal. `contacts` solo existe para que `mail.send` siga siendo
  verdad (H4); Siigo no lo usa.
- El cajón **deja de pedir** nombre, dirección, ciudad y responsabilidad fiscal en esos estados, también tras el lápiz ✎ si el
  nuevo documento existe.
- En **todos los demás estados** (nuevo, sin confirmar, sin correo en Siigo, consumidor final) el cuerpo es **el de hoy, byte a byte**.

## 2. Comportamiento por estado

| Estado | Cuerpo | Campos que pide el cajón | Botón |
| :--- | :--- | :--- | :--- |
| Existente / otros datos (con correo en Siigo) | **Solo referencia** (§1) | Ninguno | Emitir factura |
| Existente sin correo en Siigo | Completo, como hoy | Los de hoy | Emitir factura (puede dar `customer_settings`, aviso actual) |
| Nuevo | Completo, como hoy | Los de hoy | Crear cliente y emitir |
| Sin confirmar | Completo, como hoy | Los de hoy | Emitir factura |
| Consumidor final | Completo, como hoy | Ninguno | Emitir factura |

## 3. Reglas que no se negocian

- **El cuerpo completo no cambia.** Para los mismos valores del formulario en los estados que no son §1, el payload es idéntico byte a byte
  (`provetToSiigo.contado.golden.test.ts` no se edita).
- **Fail loudly.** Si el cliente existe según Siigo pero falta su correo, **no** se usa la variante (cae al cuerpo completo). Nunca se
  inventa un correo ni un valor por defecto.
- **Zod primero.** La variante tiene su propio esquema estricto; la unión no relaja la rama completa. Un cuerpo con campos a medias
  (p. ej. `name` sin `address`) sigue siendo 400.
- **La variante exige la bandera de §10 (P-CE1).** Con la bandera apagada, el servidor responde 400 a un cuerpo «solo referencia».
- **Ningún ID de Siigo en código.** `id_type` sale del catálogo de tipos de documento de la app.
- **Claims, `stamp.send`, `mail.send`, idempotencia, marcador de `observations` y conciliación no cambian.**
- **Contrato de refresco:** la bandera sale de `GET /api/emission-mode` (proveedor compartido `emissionModeSync.ts`, se refresca con su
  intervalo y al enfocar). Si falla, conserva el último valor confirmado; sin valor previo, **apagada**. El estado del cliente sigue
  en `useSiigoCustomer.ts` (al abrir, al cambiar documento, «Reintentar»).
- Archivos nuevos < 150 líneas. Los que ya pasan de 150 (`provetToSiigo.ts`, `consultationQueue.ts`, `errorTranslator.ts`,
  `emissionEligibility.ts`) **no crecen**.
- UI según `UI_UX_DESIGN_SPEC.md`. `noCtrlEnter.test.ts` verde. `src/mocks/` fuera de producción.

## 4. Evidence gate (la variante relaja una exigencia del cuerpo: se registra completo)

1. **¿Documentado?** Sí: Siigo documenta `customer.identification` como único dato obligatorio y su ejemplo no lleva más (H1). Se implementa
   el mecanismo documentado; no se inventa una defensa.
2. **¿Campo o endpoint nativo?** Sí: el propio `POST /v1/invoices` con la referencia; el correo sale del `GET /v1/customers` que el cajón ya hace.
3. **¿Posible en los datos de la clínica?** Sí: 423 de 435 clientes de la ventana ya existen en Siigo (97 %), medición 2026-11-22. Sin medir: que
   esta cuenta acepte el cuerpo reducido (el sandbox dio 401 el 2026-11-16). **La primera factura real supervisada (CE8) es la medición.**
4. **Radio de impacto si se equivoca:** (a) Siigo rechaza el cuerpo reducido ⇒ 4xx, nada creado, mensaje claro y la bandera se apaga en Vercel
   (no hace falta redeploy). (b) El documento ya no existe o está inactivo ⇒ Siigo lo rechaza («debe existir y estar activo»), nada creado.
   (c) Se factura al tercero equivocado: **no empeora** (H2: hoy ya se factura al tercero de Siigo). Ninguna rama emite un documento distinto del de hoy.

## 5. Tamaños (`wc -l` el 2026-11-22)

| Archivo | Líneas | Regla |
| :--- | ---: | :--- |
| `src/schemas/siigo.ts` | 458 | Δ ≤ 0 (la variante vive en un archivo nuevo) |
| `src/mappers/provetToSiigo.ts` | 466 | No crece |
| `src/mappers/emissionEligibility.ts` | 150 | No crece |
| `src/mappers/consultationQueue.ts` | 599 | No crece |
| `src/services/errorTranslator.ts` | 654 | No crece (Δ ≤ 0) |
| `src/app/api/invoices/route.ts` | 1139 | Solo lo que §6 asigna a CE2 |
| `src/mappers/drawerCustomerView.ts` / `useDrawerCustomer.ts` | 96 / 40 | ≤ 150 |
| Nuevos: `customerRef.ts` (esquema + mapper), `idOnlyEligibility.ts`, `idOnlyFlag.ts` | — | < 150 c/u |

## 6. Tabla final de microtareas

| Tarea | Qué | Archivos | Tests primero (RED) | Depende de | Modelo | Skill | `/code-review high` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| CE0 | Registrar el plan (backlog, `Last Update`, prefijo CE en la skill) | `docs/PROJECT_STATE.md`, `.claude/skills/subtarea/SKILL.md`, este plan | — | aprobación | Haiku | `/subtarea CE0` | No |
| CE1 | Auditoría **sin código** de todo lector de `payload.customer.*` y del `formSnapshot` del historial: tabla en §0 con «qué lee / qué pasa con la variante». Decide qué guarda el historial (propuesta: lo que Siigo usa, nombre y correo de Siigo) | este plan | — | CE0 | Sonnet | `/subtarea CE1` | No |
| CE2 | Esquema estricto `siigoCustomerRefSchema` y unión en `invoiceRequestSchema`; la ruta rechaza la variante con la bandera apagada; bandera `CUSTOMER_ID_ONLY_ENABLED` (apagada por defecto) en `emission-mode` | `src/schemas/customerRef.ts` (nuevo), `src/schemas/invoiceRequest.ts`, `src/app/api/invoices/route.ts` (solo la comprobación), `src/app/api/emission-mode/route.ts`, `idOnlyFlag.ts` | Variante válida con y sin bandera; `name` sin `address` ⇒ 400; sin correo ⇒ no hay variante; cuerpo completo idéntico (golden); `mail.send` con el contacto de la variante | CE1 | **Opus** | `/subtarea CE2` | **Sí** |
| CE3 | Mapper puro `buildCustomerRef` y su uso en el armado del cuerpo desde el cajón (sin crecer `provetToSiigo.ts`) | `src/mappers/customerRef.ts` (nuevo), `src/services/invoiceEmissionClient.ts` | Existente con correo ⇒ variante exacta; todos los demás estados ⇒ cuerpo de hoy (snapshots del CF7 `QuickEditDrawer.payload.test.ts.snap` **sin cambios**); `check_digit` solo NIT | CE2 | **Opus** | `/subtarea CE3` | **Sí** |
| CE4 | `formErrors`/D22 no piden nombre, dirección, ciudad ni responsabilidad fiscal cuando la bandera «solo documento» está activa para ese cliente | `src/mappers/idOnlyEligibility.ts` (nuevo), `emissionEligibility.ts` (Δ ≤ 0) | Existente + dirección vacía ⇒ sin D22; nuevo + dirección vacía ⇒ D22 (como hoy); `emissionEligibility.test.ts` **no se edita** | CE3 | **Opus** | `/subtarea CE4` | **Sí** |
| CE5 | El cajón: oculta los campos en esos estados, también tras ✎; texto de la nota; lee la bandera de `emission-mode` | `useDrawerCustomer.ts`, `drawerCustomerView.ts`, `DrawerCustomerSection.tsx`, tests del cajón | `renderToStaticMarkup` por estado; con bandera apagada el cajón es **idéntico al de hoy** (opción A) | CE4 | Sonnet | `/subtarea CE5` + `frontend-stack` | No |
| CE6 | Mensaje humano si Siigo rechaza la variante (cliente inexistente/inactivo, cuerpo no aceptado) y acción «recargar» | `errorTranslator.ts` (Δ ≤ 0) | Traductor: el 4xx de cliente ⇒ texto nombra Siigo Nube y acción `reload` | CE2 | Sonnet | `/subtarea CE6` + `ux-copy` | No |
| CE7 | Prueba en navegador (Playwright, `/run`) de los 5 estados de §2 con la bandera encendida y apagada; textos de ayuda como `porRevisar` | `src/content/ayuda.ts`, `docs/ayuda/TEXTOS.md` | Tests de `ayuda` | CE5, CE6 | Sonnet | `/subtarea CE7` + `run` | No |
| CE8 | **Puesta en marcha (Jean):** encender la bandera en Vercel, primera factura real supervisada con el contador a un cliente que ya existe (§7) | — | — | CE7 | Jean | — | — |

Orden: `CE0 → CE1 → CE2 → (CE3, CE6) → CE4 → CE5 → CE7 → CE8`.

Por qué cada modelo (`AGENT_WORKFLOW_RULES.md` §4): CE2–CE4 cambian el cuerpo de un documento ante la DIAN, su Zod y la regla del botón:
**Opus** con `/code-review high`. CE1 es lectura y documentación, CE5–CE7 son presentación y textos: **Sonnet**. CE0: **Haiku**.

## 7. Puesta en marcha (CE8, a mano)

1. Merge con la bandera **apagada**: producción se comporta igual que hoy (cajón con opción A).
2. Con el contador presente, encender `CUSTOMER_ID_ONLY_ENABLED` en Vercel y emitir **una** factura a un cliente que ya existe en Siigo y tiene correo.
3. Revisar en Siigo Nube: factura al tercero correcto, nombre de Siigo, **a qué correo se envió**, aceptada por la DIAN.
4. Si algo no cuadra: apagar la bandera (sin redeploy). Si cuadra: dejarla encendida y anotar la evidencia en `EVIDENCIA_APIS.md`.

## 8. Fuera de alcance

- Cualquier cambio al cuerpo de los clientes **nuevos**, de consumidor final o sin correo en Siigo.
- Escribir en Provet. Crear o editar terceros en Siigo desde la app.
- Emitir sin correo cuando Siigo no tiene ninguno (decisión del contador; ver P-CE2).
- `src/app/api/**` salvo lo que CE2 asigna.

## 9. Riesgos conocidos

- Si la cuenta de Siigo no acepta el cuerpo reducido, la bandera se apaga y no se pierde nada, pero CE2–CE5 quedan sin uso hasta resolverlo.
- Un cliente existente cuyo correo en Siigo cambió entre abrir el cajón y emitir: el `contacts` de la variante puede ir desactualizado; Siigo usa el suyo
  (H2). Solo afecta a la verdad de `mail.send`, no a la factura.
- El historial de «Datos enviados» deja de mostrar dirección y ciudad en esas facturas (CE1 decide qué muestra).

## 10. Decisiones para Jean (defaults en negrita; sin respuesta se ejecuta con ellos)

| # | Pregunta | Default |
| :--- | :--- | :--- |
| P-CE1 | ¿Variante detrás de una bandera apagada por defecto, que se enciende en Vercel solo para la primera factura supervisada? | **Sí** (sin bandera no hay forma de probar en producción sin que afecte a todas las facturas) |
| P-CE2 | Existente **sin correo en Siigo** (≈ 9 %): ¿sigue con el cuerpo completo y el aviso de hoy? (Emitir con `mail.send: false` es una decisión del contador) | **Sí, sin cambio** |
| P-CE3 | El historial «Datos enviados» de esas facturas: ¿muestra el nombre y el correo de Siigo? | **Sí** (lo que Siigo usa de verdad) |
| P-CE4 | ¿La documentación de Siigo (H1) basta para programar, y la primera factura real es la medición? | **Sí** (clase A′; el sandbox dio 401) |

## 11. Estado de ejecución

| Tarea | Estado | Fecha | Commit |
| :--- | :--- | :--- | :--- |
| CE0 | ✅ | 2026-11-22 | este commit |
| CE1 | ✅ | 2026-11-22 | este commit |
| CE2 | ✅ | 2026-11-22 | este commit |
| CE3 | ✅ | 2026-11-22 | este commit |
| CE4 | ✅ | 2026-11-22 | este commit |
| CE5 | ✅ | 2026-11-22 | este commit |
| CE6 | ✅ | 2026-11-22 | este commit |
| CE7 | ✅ | 2026-11-22 | este commit |
| CE8 | ⏳ (Jean: espera la prueba en vivo; variable aún sin crear en Vercel) | — | — |
