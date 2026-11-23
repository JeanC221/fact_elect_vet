# fact_elect_vet — Provet Cloud → Siigo Nube → DIAN

Facturación electrónica de una clínica veterinaria en Colombia. La app lee las consultas finalizadas en
**Provet Cloud**, emite la factura electrónica (FV) y las notas crédito (NC) en **Siigo Nube**, y Siigo las firma y las
envía a la **DIAN**.

Software privado, de uso interno. Este README va dirigido a quien mantiene el código: qué hace la app, cómo está montada,
en qué estado está y qué reglas no se pueden romper. El resto de la documentación está indexado en `docs/README.md`.

> **Foto del 2026-11-02.** El estado vivo está en `docs/PROJECT_STATE.md` (`## Current State`) y en el registro del
> corte, `docs/CORTE_PRODUCCION.md` §6. Si contradicen a este README, valen ellos.

## Contenido

1. [Qué hace](#1-qué-hace)
2. [Estado actual](#2-estado-actual)
3. [Arquitectura](#3-arquitectura)
4. [Desarrollo local](#4-desarrollo-local)
5. [Comandos y gates](#5-comandos-y-gates)
6. [Estructura del repo](#6-estructura-del-repo)
7. [Operación](#7-operación)
8. [Cómo se trabaja en este repo](#8-cómo-se-trabaja-en-este-repo)
9. [Mapa de la documentación](#9-mapa-de-la-documentación)
10. [Deuda técnica y riesgos conocidos](#10-deuda-técnica-y-riesgos-conocidos)

---

## 1. Qué hace

En la **cola**, recepción ve las consultas que tienen la factura de Provet en estado *Finalized* y que todavía no se han
facturado. Revisa los datos del cliente en el cajón **«Facturar consulta»** y emite. La app arma el JSON de Siigo, lo
valida con Zod, lo envía y registra el resultado. Después sigue el estado del documento ante la DIAN y permite descargar
el PDF y el XML.

```
 Provet Cloud (PMS)                    app Next.js (Vercel, cle1)                 Siigo Nube (ERP)        DIAN
 ─────────────────                     ──────────────────────────                 ────────────────        ────
 consultas, facturas      ── GET ──▶   cola · cajón · historial      ── POST ──▶  /v1/invoices      ──▶  CUFE
 notas crédito, clientes  (OAuth2,     validación Zod + claims       ◀── GET ───  /v1/credit-notes        aceptado /
 pacientes, ítems          solo         │                                         estado, PDF, XML        rechazado
                           lectura)     ▼
                              Postgres (Supabase): claims, historial, auditoría, cuentas, ajustes
```

**Funciones**

| Función | Dónde | Notas |
| :--- | :--- | :--- |
| Cola de consultas por facturar | `/` → «Cola de consultas» | Ventana de `PROVET_SYNC_WINDOW_DAYS` días (por defecto 5); se refresca cada 20 s y su estado cada 5–10 s |
| Emitir FV | Cajón «Facturar consulta» | Una por pestaña. El servidor revalida contra Provet y Siigo antes de enviar ([§3.3](#33-flujo-de-una-emisión-post-apiinvoices)) |
| Anular (NC total) y NC parcial | Historial | Las NC siempre se timbran (`stamp.send: true`) |
| Cola de notas crédito | `/` → «Notas crédito» | NC hechas en Provet que hay que reflejar en Siigo. Pasan a «Vencida» a los `CREDIT_NOTE_ALERT_BUSINESS_DAYS` días hábiles |
| Historial, estado DIAN, PDF/XML | `/` → «Historial de facturas» | Paginado en el servidor |
| Ajustes | `/settings` (menú lateral) | **Conexiones** y «Inicio de la app» (`/settings`); administración: Credenciales, Catálogo, Usuarios y **Herramientas** (`/settings/tools`: Estado DIAN, Emisiones bloqueadas, Reparar historial, Facturas revertidas, Pendientes antiguos, Auditoría); Mi perfil y Cambiar contraseña para todos |
| Ayuda en la app | `/ayuda` y botones «¿Cómo funciona?» | Textos en `src/content/ayuda.ts`; mantenimiento: `docs/ayuda/MANTENIMIENTO.md` |

**Roles**

| Rol | Puede |
| :--- | :--- |
| `employee` (recepción; `recepcion` es un alias) | Cola, emitir, anular y NC parcial, historial, descargas, cambiar su contraseña |
| `admin` | Todo lo anterior y además las rutas de `ADMIN_ONLY_RULES` en `src/proxy.ts`: credenciales, modo de emisión, Catálogo, sincronizar catálogos, fecha de corte, desbloquear claims, auditoría, detectores, reparación del historial y reconciliación manual |

Con un ancho menor de 640 px (celular) la app entra en **modo consulta**: deja leer y no deja emitir
(`src/hooks/useIsReadOnlyViewport.ts`).

---

## 2. Estado actual

Datos de `docs/PROJECT_STATE.md`, `docs/CORTE_PRODUCCION.md` §6 y `docs/AUDIT_REPORT.md`, a 2026-11-02.

| Área | Estado |
| :--- | :--- |
| Despliegue | En producción en Vercel. Un merge a `main` se despliega solo. Región `cle1`, la misma metro que Supabase |
| Plan de Vercel | **Hobby**. Hay que pasar a **Pro antes de la primera factura real** (C-01): Hobby prohíbe el uso comercial y pausa la app si se pasa de los límites. Fluid compute está activo (C-02) |
| Provet | Tenant de producción **5904**, solo lectura por OAuth2. Permisos verificados con GET (C-05) |
| Siigo | Las credenciales de producción ya están en Vercel (C-09). La app sigue en modo **Pruebas**: no timbra |
| Corte a producción | **En curso.** Hechos: C-02…C-09 (respaldo manual, limpieza de los datos de sandbox, variables). C-10 (mapeo del catálogo) estaba en curso en el último registro, del 2026-10-20: ~1.690 de ~2.154 ítems sugeridos y 464 sin producto. Pendientes: C-10b (fecha de corte), C-11 (pasar a Producción), C-15 (primera FV real) y siguientes. Checklist: `docs/CORTE_PRODUCCION.md` |
| Regla durante el corte | Escribir en Siigo de producción (factura, NC, correo) **solo con un «sí» explícito de Jean para cada emisión** |
| Fase E: «Facturar» directo desde la cola | Hechas E.1, E.2, E.4 y E.10. El interruptor `DIRECT_EMISSION_ENABLED` está apagado. E.3 y E.5–E.9 esperan a la fase P (`docs/AUDIT_REPORT.md` §22) |
| Fase P: pagos divididos, anticipos, crédito | Sin empezar. Espera una decisión con la contadora (`docs/DISENO_PAGOS.md`, `docs/AUDIT_REPORT.md` §17–§20). Hoy cada FV lleva una sola forma de pago |
| T7 (aviso sonoro) | Pendiente; no bloquea |
| Hallazgos abiertos | `docs/AUDIT_REPORT.md` §H. Casi todos de severidad baja |

---

## 3. Arquitectura

### 3.1 Stack

Versiones tomadas de `package.json` y `package-lock.json`.

| Pieza | Versión |
| :--- | :--- |
| Next.js (App Router) + React | 16.4.5 + 19.3.0 (16.3.4 hasta el 2026-11-04: advisories GHSA-p3m5-59mp-jv5r y GHSA-2464-fhr4-w9xw). Next 16 usa `src/proxy.ts` en lugar del antiguo *middleware*; sus docs están en `node_modules/next/dist/docs/` |
| TypeScript (strict) | 5.9 (`^5.5.4`) |
| Zod | 3.25 (`^3.23.8`) |
| Tailwind CSS | 3.4 |
| React Hook Form | 7.87 |
| Postgres (`pg` directo, sin PostgREST) | 8.23 |
| Tests | Vitest 4.1.11; `*.pg.test.ts` contra Postgres 16 real |
| Runtime | Node.js **24.x** (`engines` de `package.json`, igual que en CI) |
| Hosting | Vercel, región `cle1` (`vercel.json`) |
| Base de datos | Postgres en Supabase |
| Tareas programadas | GitHub Actions (`.github/workflows/`) |

### 3.2 Capas

| Carpeta | Qué contiene | Regla |
| :--- | :--- | :--- |
| `src/app/` | Páginas y rutas API (`src/app/api/**/route.ts`) | Orquestan: sesión, validación, llamadas a servicios. Fuera del límite de 150 líneas |
| `src/components/` | UI (cola, cajones, historial, paneles de Ajustes) | **No llaman APIs ni transforman datos crudos** |
| `src/hooks/` | Hooks de cliente: sondeo y caché de la cola, bloqueo de edición, opciones de emisión | — |
| `src/mappers/` | Reglas puras: Provet → payload de Siigo, estado de la cola, elegibilidad de emisión, autorización | Puras, O(n) como máximo, sin red |
| `src/schemas/` | Esquemas Zod compartidos entre cliente y servidor | Toleran campos de más (`.passthrough()`); la lógica nunca tolera campos que faltan |
| `src/services/` | Servidor: clientes de Provet y Siigo, stores de Postgres, auth, reconciliación, auditoría | Lo único que toca la red y la base |
| `src/content/` | Textos de la ayuda | Los tests fallan si un nombre en negrita ya no existe en el código |
| `src/mocks/` | Fixtures de test | **Prohibido** que llegue al bundle de producción (`src/test/noMocksInProduction.test.ts`) |
| `src/test/` | Tests transversales: cabeceras CSP, esquemas SQL, este README, arnés de Postgres | — |

### 3.3 Flujo de una emisión (`POST /api/invoices`)

Lo que hace `src/app/api/invoices/route.ts`, en orden:

1. **Sesión y esquema.** `requireSession` y la validación Zod del cuerpo (`src/schemas/invoiceRequest.ts`).
2. **Modo.** El `stamp.send` que pide el navegador tiene que coincidir con el modo guardado en `credentials_config`. Si
   no coincide, responde 400 `emission_mode_mismatch` y la pestaña vieja tiene que recargar.
3. **Fecha de corte** (`app_settings`). En Producción sin fecha guardada responde 409 `billing_start_missing`. Una venta
   finalizada antes del corte responde 409 `before_billing_start`.
4. **Revalidación contra Provet.** La factura tiene que estar *Finalized* y los totales tienen que cuadrar. También se
   miran sus notas crédito: si hay una reversión total, no queda nada que facturar.
5. **Ítems.** Cada ítem tiene que estar mapeado a un producto de Siigo en `catalog_mapping` (`checkPayloadItems`).
6. **Búsqueda en Siigo (F.8).** Busca FV del mismo cliente, con el mismo total y una diferencia de ±1 día. Si encuentra
   una posible factura hecha a mano, responde 409 `external_invoice_match`. Si Siigo no responde, 503: no emite.
7. **Claim.** Inserta una fila en `invoice_claims`. Hay una sola por consulta: si ya existe, responde 409.
8. **POST a Siigo** con `Partner-Id` e `Idempotency-Key`.
   - 2xx: se escribe el historial (`invoices`) y el claim pasa a `emitted`.
   - 4xx inequívoco: se libera el claim.
   - Timeout, 5xx o respuesta ambigua: se busca la marca de la emisión en Siigo. Si no se puede probar qué pasó, el claim
     queda en `unknown`, que bloquea volver a emitir hasta que lo resuelva el reconciliador o un admin.
9. **Auditoría.** `withAudit` escribe en `audit_events` con el actor y el resultado.

Las NC (`/api/credit-notes` para la anulación total, `/api/partial-credit-notes` para la parcial) siguen el mismo patrón
con `credit_note_claims` y el estado `annulling`.

### 3.4 Invariantes que no se rompen

La versión canónica está en `.claude/CLAUDE.md` §Domain laws. Resumen:

- **Una FV por consulta.** El claim es el único candado real. El aviso «abierta en otro puesto»
  (`consultation_edit_locks`) es solo eso, un aviso, y ninguna ruta fiscal lo importa.
- **Ambiguo no es fallido.** Nunca se libera un claim si no se sabe si Siigo creó el documento: liberarlo abre la puerta
  a una FV duplicada ante la DIAN.
- **`Idempotency-Key`:** máximo 30 caracteres, `/^[A-Za-z0-9]+$/` (`crypto.randomUUID()` no sirve tal cual). Un 500 de
  Siigo la consume: para reintentar hace falta una clave nueva.
- **`stamp.send`:** en las FV lo decide el modo (Pruebas = `false`, Producción = `true`). En las NC es **siempre
  `true`**, también en sandbox (DIAN, Resolución 000042).
- **Modo de emisión y cuenta de Siigo son dos interruptores distintos.** El modo de la app solo decide `stamp.send`. A
  qué cuenta de Siigo se llama lo deciden las variables `SIIGO_*` de Vercel. Con credenciales de producción y modo
  Pruebas, la FV se crea en Siigo de producción **sin timbrar** y consume consecutivo.
- **`invoicerow.sum_total` se lee tal cual**, sin recalcularlo. Las filas negativas existen y no se descartan.
- **Una NC de Provet** es una factura nueva con `credit_note: true` y `consultation: null`. La identifican
  `invoice.credit_note` y `invoicerow.credited_invoicerow`, nunca el signo de los importes.
- **Fechas** en `America/Bogota`, nunca con `new Date().toISOString()` (de noche, UTC ya va en el día siguiente).
- **Nada de ids de Siigo en el código** (comprobantes, vendedor). Salen de `catalog_mapping`; si falta uno, se lanza un
  error.
- **Fallar ruidosamente.** Un fallback silencioso es un bug. La única excepción aceptada es el freno de login
  (`login_rate_limit`), que deja pasar si su tabla falla.
- **Errores en español** en la UI, nunca un 500/429/400 crudo (`src/services/errorTranslator.ts`).

### 3.5 Base de datos

| Tabla | Para qué | SQL |
| :--- | :--- | :--- |
| `invoices` | Historial de FV y NC emitidas, CUFE y estado DIAN | Base creada antes de `docs/sql/`; columnas DIAN en `docs/sql/SQL_T11_estado_dian.sql` |
| `invoice_claims` | Candado de emisión por consulta: `pending`, `emitted`, `unknown`, `annulling`, `annulled` | `docs/sql/SQL_T6_reconciliacion.sql` (estados y reconciliación) |
| `credit_note_claims` | Candado de las NC | `docs/sql/SQL_C19_credit_note_claims.sql` |
| `catalog_mapping` (fila `id = 1`) | Mapeo Provet → Siigo: ítems, formas de pago, comprobantes FV/NC, vendedor, ciudad y responsabilidad por defecto | `docs/sql/SQL_T9_ciudad_responsabilidad.sql` (columnas añadidas) |
| `credentials_config` (`id = 1`) | Modo de emisión (`sandbox` / `production`) | Anterior a `docs/sql/` |
| `siigo_catalog` (`id = 1`) | Último catálogo de Siigo sincronizado, compartido por todos los PCs | `docs/sql/SQL_C12_catalogo_siigo.sql` |
| `app_settings` (`id = 1`) | Fecha de corte de facturación | `docs/sql/SQL_F_fecha_corte.sql` |
| `consultation_edit_locks` | Aviso «abierta en otro puesto» | `docs/sql/SQL_T5_cola.sql` |
| `staff_users` | Cuentas por persona | `docs/sql/SQL_T8_identidad.sql` |
| `audit_events` | Auditoría de emisiones, desbloqueos y cambios de configuración | `docs/sql/SQL_T3_auditoria.sql` |
| `login_rate_limits` | Freno de intentos de login | Anterior a `docs/sql/` |

- **No existe un esquema completo para una base vacía.** `invoices`, la base de `invoice_claims`, `catalog_mapping`,
  `credentials_config` y `login_rate_limits` se crearon en Supabase antes de que existiera `docs/sql/`. Para reconstruir
  producción se restaura el respaldo (`docs/RESTAURACION_T3.md`). Para una base local:
  `createEmissionSchema` en `src/test/pgRouteHarness.ts` más `scripts/medir-memoria/schema.ts`.
- Todas las tablas de `public` tienen RLS. El respaldo nocturno falla si encuentra una sin RLS.

### 3.6 Autenticación y permisos

- **Sesión:** JWT HMAC-SHA256 (`JWT_SECRET`) en cookie, válido **8 h** (`src/services/sessionCookies.ts`).
- **`src/proxy.ts`** comprueba la cookie en toda ruta que no sea pública y aplica `ADMIN_ONLY_RULES`. Las rutas vuelven
  a comprobarlo con `requireSession` / `requireAdmin` (defensa en profundidad).
- **Contraseñas:** scrypt N=2^17 (`src/services/passwordHash.ts`). El login tiene freno por email e IP. Un reseteo, una
  baja o un cierre de sesiones rige en ≤ 60 s (caché por instancia).
- **Máquina:** `POST /api/claims/reconcile` acepta `Authorization: Bearer <CRON_SECRET>` sin cookie. Es la única
  excepción.

### 3.7 Integraciones: límites y presupuestos de tiempo

| | Provet Cloud | Siigo Nube |
| :--- | :--- | :--- |
| Autenticación | OAuth2 client credentials (`src/services/provetAuth.ts`) | `/auth` con usuario y access key; el token se guarda en memoria por instancia (`src/services/siigoAuth.ts`) |
| Uso | Solo lectura | Escritura: FV y NC. Lectura: catálogos, estado DIAN, PDF/XML, búsqueda F.8 |
| Límite | 60 peticiones/min | 100 peticiones/min en producción; **en sandbox 10/min por empresa**, compartidos por todos los PCs: tres PCs emitiendo a la vez en sandbox pueden recibir 429. Ante un 429 se espera dentro de un presupuesto acotado (`src/services/siigoRateLimit.ts`) |
| Referencia | `docs/apis/API_PROVET_CLOUD_GUIAS.md` | `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` |

- Las rutas de emisión declaran `maxDuration = 300` y trabajan con un presupuesto `REQUEST_BUDGET_MS` = 280 s
  (`src/services/httpTimeout.ts`). La cola tiene `QUEUE_BUDGET_MS` = 60 s.
- Si no queda tiempo para empezar, la ruta responde 503 **sin** tomar el claim. Si el tiempo se acaba después del POST,
  el claim queda `unknown`, nunca liberado.

---

## 4. Desarrollo local

**Requisitos:** Node 24.x, una base Postgres con el esquema ([§3.5](#35-base-de-datos)) y credenciales de **sandbox**
de Siigo y de Provet.

```bash
npm install
cp .env.example .env.local   # rellenarlo (tabla de abajo)
npm run dev                  # http://localhost:3000
```

No hay login compartido: cada persona entra con su cuenta. La primera se crea con `scripts/usuarios.ts`
([Cuentas](#cuentas)) antes de abrir la app; las demás, desde **Ajustes → Usuarios**.

> **Cuidado con `.env.local`.** Con credenciales de Siigo de producción y la base de producción, una emisión local es una
> factura real. Si se usan credenciales de producción para medir algo, se borran al terminar (C-19 del corte).

- **Tests contra Postgres real:** los `*.pg.test.ts` se saltan si `TEST_PG_URL` no está definida. Con un Postgres 16
  local: `TEST_PG_URL=postgres://… npx vitest run .pg.test.ts` (CI lo hace en un job aparte).
- **UI con datos ficticios** (Postgres local con TLS y APIs de Provet y Siigo interceptadas en el navegador):
  `docs/ui/captura/README.md`.

### Variables de entorno

`.env.example` tiene la misma lista, comentada. `src/test/readmeEnv.test.ts` falla si esta tabla y el código (`src/`,
`scripts/`) no coinciden.

| Variable | Obligatoria | La lee | Para qué |
|---|---|---|---|
| `JWT_SECRET` | sí | `src/services/jwt.ts`, `auth.ts` | Clave HMAC-SHA256 del token de sesión (≥ 16 caracteres) |
| `DATABASE_URL` | sí | `src/services/db.ts` | Cadena de conexión Postgres (Supabase), **sin** `?sslmode=`/`?ssl=`/`?host=` (el pool se niega: pg los aplicaría sobre el TLS verificado) |
| `SUPABASE_DB_CA_CERT` | sí | `src/services/db.ts`, `scripts/usuarios.ts` | Certificado CA (PEM) para TLS estricto con la base |
| `SIIGO_USERNAME` | sí | `src/services/siigoAuth.ts` | Usuario API de Siigo |
| `SIIGO_ACCESS_KEY` | sí | `src/services/siigoAuth.ts` | Access key de la API de Siigo |
| `SIIGO_PARTNER_ID` | sí | `src/services/siigoAuth.ts` | Cabecera `Partner-Id` de toda petición a Siigo (3–100 caracteres alfanuméricos; Siigo bloquea valores ficticios) |
| `SIIGO_API_BASE_URL` | no | `src/services/siigoConfig.ts` | Endpoint de Siigo. Por defecto `https://api.siigo.com` (producción); sandbox: `https://api-sandbox.siigo.com` |
| `SIIGO_BASE_URL` | no | `src/services/siigoConfig.ts` | Alias antiguo de solo lectura de la anterior. Si las dos están definidas con valores distintos, la app falla sin enviar nada (`siigo_base_url_conflict`) |
| `SIIGO_RECONCILE_DELAY_MS` | no | `src/app/api/invoices/route.ts`, `credit-notes/route.ts` | Espera antes de reconciliar con Siigo tras una emisión ambigua. Por defecto `2000` |
| `DIRECT_EMISSION_ENABLED` | no | `src/services/directEmission.ts` (`invoices/route.ts`, `consultations/route.ts`) | Fase E: emisión directa desde la cola. Solo se enciende con el texto exacto `true`. Apagada, `POST /api/invoices` con `origin: "direct"` responde 409 `direct_emission_disabled` antes de tomar el claim, y `meta.directEmission` es `false`. Primero en Pruebas (`docs/AUDIT_REPORT.md` §22.9) |
| `CUSTOMER_ID_ONLY_ENABLED` | no | `src/services/idOnlyFlag.ts` (`invoices/route.ts`, `emission-mode/route.ts`) | Plan CE: factura a un cliente que ya existe en Siigo con correo, enviando solo su documento. Solo se enciende con el texto exacto `true`. Apagada, `POST /api/invoices` con un cliente «solo referencia» responde 400 `customer_id_only_disabled` antes de leer nada, y `GET /api/emission-mode` devuelve `customerIdOnly: false`. Se enciende en Vercel solo para la primera factura supervisada (`docs/PLAN_CLIENTE_EXISTENTE_SOLO_DOCUMENTO.md` §7) |
| `PROVET_BASE_URL` | sí | `src/services/provetApi.ts`, `healthCheck.ts` | URL del tenant con el `provet_id`, p. ej. `https://provetcloud.com/12345/api/0.1`. No tiene un valor por defecto seguro |
| `PROVET_TOKEN_URL` | sí | `src/services/provetAuth.ts` | Endpoint OAuth2 de token de Provet |
| `PROVET_CLIENT_ID` | sí | `src/services/provetAuth.ts` | Client id OAuth2 |
| `PROVET_CLIENT_SECRET` | sí | `src/services/provetAuth.ts` | Client secret OAuth2 |
| `PROVET_SYNC_WINDOW_DAYS` | no | `src/services/provetApi.ts` | Días hacia atrás (`modified__gte`) que sincroniza la cola. Por defecto `5`. Una consulta sin facturar más vieja que la ventana sale de la cola (Ajustes la lista aparte) |
| `NEXT_PUBLIC_QUEUE_POLL_MS` | no | `src/hooks/useConsultationQueue.ts` | Intervalo de refresco de la cola en ms. Llega al navegador: nada sensible. Por defecto `20000` |
| `CRON_SECRET` | prod | `src/services/cronAuth.ts`, `src/proxy.ts` | Secreto Bearer de `POST /api/claims/reconcile` (≥ 32 caracteres; el mismo valor que el secreto de GitHub). Sin él, el endpoint responde 503 |
| `RECONCILE_AUTO_RELEASE` | no | `src/services/claimReconciler.ts` | `on` activa la liberación automática de claims con ausencia probada. Cualquier otro valor = apagado |
| `RECONCILE_MIN_AGE_MINUTES` | no | `src/mappers/claimReconciliation.ts` | Edad mínima de un claim `pending` para ser candidato a reconciliación. Por defecto 15, mínimo 10 |
| `CREDIT_NOTE_ALERT_BUSINESS_DAYS` | no | `src/mappers/creditNoteQueue.ts` | Días hábiles tras los cuales un ítem de la cola de NC pasa a vencido. Entero positivo, por defecto `3` |
| `VAT_CHECK_VIEWER_ID` | no | `src/services/vatCheckViewer.ts` | Id (uuid de `staff_users`) de la única cuenta que ve en Ajustes → Auditoría el evento `invoice.vat_check` (IVA de Siigo contra Provet). Vacía o inválida: nadie lo ve |
| `BLOB_READ_WRITE_TOKEN` | no | `scripts/migrate-blob-to-postgres.ts` | Heredada: solo para `npm run migrate:blob-to-postgres` |

`NODE_ENV` lo fija Next.js; no se declara (declararlo rompe `next build`).

### Cuentas

Las cuentas viven en `staff_users` (`docs/sql/SQL_T8_identidad.sql`). Un admin las gestiona desde la app, en
**Ajustes → Usuarios** (`/settings/users`): crear (con la contraseña que escribe la administración), **Escribir contraseña…**, desactivar, reactivar, cerrar sesiones,
**Quitar bloqueo** (libera el freno de login de **ese correo**, nunca el de la IP de la clínica; auditado) y **Editar
nombre** (solo el nombre de pantalla; el correo no se cambia). «Ocultar desactivadas» viene marcada. **No se borran
usuarios**: sus facturas y la auditoría apuntan a la cuenta, así que desactivar es el único «eliminar». La contraseña
que escribe la administración (al crear o con **Escribir contraseña…**) es la definitiva: no hay clave temporal ni cambio forzado en la web, y **Escribir contraseña…** también limpia el bloqueo de ese correo. Roles: `admin` (Administración), `employee` (Recepción; `recepcion` es un
alias).

**`scripts/usuarios.ts` es el respaldo de emergencia**: úselo solo si ningún admin puede entrar a la app (la primera
cuenta, o todas bloqueadas). Comparte el servicio `src/services/staffAdmin.ts` con el panel, así que aplica las mismas
guardas. Necesita `DATABASE_URL` y `SUPABASE_DB_CA_CERT`, y la salida tiene que ser una terminal.

```bash
npx tsx scripts/usuarios.ts crear --email ana@clinica.co --nombre "Ana Pérez" --rol recepcion
npx tsx scripts/usuarios.ts resetear --email ana@clinica.co
npx tsx scripts/usuarios.ts desactivar --email ana@clinica.co
npx tsx scripts/usuarios.ts reactivar --email ana@clinica.co
npx tsx scripts/usuarios.ts cerrar-sesiones --email ana@clinica.co
npx tsx scripts/usuarios.ts listar
```

- `crear` y `resetear` piden la contraseña por teclado (dos veces, sin mostrarla; 10–128 caracteres) y es la definitiva: no hay clave
  temporal ni cambio forzado. No se acepta por argumento ni por tubería: sin una terminal con teclado, el comando se niega.
- Al cerrar T8 (2026-10-13) había **un solo `admin`**. Conviene un segundo para no depender de una persona
  (**Ajustes → Usuarios** lo muestra).

---

## 5. Comandos y gates

| Comando | Qué hace |
| :--- | :--- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Build de producción |
| `npm start` | Sirve el build de producción |
| `npm test` | `vitest run` |
| `npm run lint` | `tsc --noEmit` (no hay ESLint) |
| `npm run typecheck` | Igual que `lint` |
| `npm run migrate:blob-to-postgres` | Migración única desde el antiguo Vercel Blob (necesita `BLOB_READ_WRITE_TOKEN`) |

**Gates.** Los tres en verde antes de cada commit, igual que en CI (`.github/workflows/ci.yml`, en cada push y PR a
`main`):

```bash
npx tsc --noEmit
npx vitest run
env -u NODE_ENV npx next build
```

CI corre además los `*.pg.test.ts` contra un Postgres 16 de servicio. `vercel.json` no lo ve ningún gate: lo cubre
`src/test/vercelSecurityHeaders.test.ts`.

**Scripts de medición** (`scripts/medir-*.ts`, `probar-*.ts`, `verificar-*.ts`, `smoke-h11.ts`,
`buscar-cedula-provet.ts`). Son herramientas manuales que van contra APIs reales o de sandbox. Hay que leer la cabecera
de cada uno antes de correrlo. Los `probar-*` se niegan a correr sin `SIIGO_SANDBOX_MODE=true` y un usuario de sandbox.
Lo que miden contra producción puede traer datos reales de la clínica: queda fuera de git (`/medicion-*.txt` está en
`.gitignore`).

---

## 6. Estructura del repo

```
src/
├── app/                    # páginas y rutas API (App Router)
│   ├── page.tsx            # dashboard: Cola | Historial | Notas crédito
│   ├── api/                # invoices, credit-notes, partial-credit-notes, consultations, queue-state,
│   │                       # invoice-history, catalogs, catalog-mapping, emission-mode, claims/reconcile, health, …
│   ├── settings/           # Ajustes (layout con menú): credentials, mapping (Catálogo), users, tools, password, profile
│   ├── ayuda/              # página de ayuda
│   └── login/
├── components/             # UI; ui/ = primitivas (Drawer, diálogos)
├── hooks/                  # sondeo y caché de la cola, bloqueo de edición, opciones de emisión
├── mappers/                # reglas puras (payload Siigo, estado de cola, elegibilidad, authz)
├── schemas/                # Zod (Provet, Siigo, peticiones)
├── services/               # clientes Provet/Siigo, stores Postgres, auth, reconciliación, auditoría
├── content/ayuda.ts        # textos de la ayuda
├── mocks/                  # fixtures de test (nunca en producción)
├── test/                   # tests transversales y arnés de Postgres
└── proxy.ts                # guardia de rutas (Next 16, runtime Node.js)
scripts/                    # herramientas de operador y de medición (`npx tsx`)
docs/                       # índice en docs/README.md
├── PROJECT_STATE.md        # estado y backlog (fuente de verdad)
├── AUDIT_REPORT.md         # roadmap pre-producción, desglose por fase, registro de ejecución, hallazgos
├── CORTE_PRODUCCION.md     # checklist y registro del corte a producción
├── DISENO_*.md             # diseños (NC, pagos, catálogo, revocación)
├── RESTAURACION_T3.md      # restaurar el respaldo
├── proyecto/               # requisitos, spec de UI, protocolo de hallazgos, matriz de modelos
├── apis/                   # documentación de Provet y Siigo + evidencia medida
├── sql/                    # SQL_*.sql (se aplican a mano en Supabase)
├── ayuda/                  # fuente de los textos de ayuda y su mantenimiento
├── ui/                     # mockups, marca, capturas
├── evidencia/              # mediciones fechadas
└── audits/, CHANGELOG_SESIONES.md   # histórico: no es fuente de verdad
.claude/CLAUDE.md           # reglas del repo para agentes de IA (Claude Code lo carga solo)
.github/workflows/          # ci.yml, backup.yml, reconcile-claims.yml
vercel.json                 # región y cabeceras de seguridad
```

---

## 7. Operación

### 7.1 Tareas programadas (GitHub Actions)

| Workflow | Cuándo | Qué hace | Necesita |
| :--- | :--- | :--- | :--- |
| `reconcile-claims.yml` | cada hora a las :23 (+ *Run workflow*) | `POST /api/claims/reconcile` en producción: resuelve claims `pending`/`unknown` huérfanos | secreto `CRON_SECRET`, variable `APP_BASE_URL` |
| `backup.yml` | 02:17 hora de Bogotá (+ lectura keep-alive a las 14:43) | `pg_dump` de `public` con el rol de solo lectura `backup_reader`; restauración de prueba en un Postgres 17 desechable (compara conteos y RLS); cifrado con `age`; artefacto de 35 días (400 el día 1 de cada mes) | secretos `BACKUP_DATABASE_URL`, `SUPABASE_DB_CA_CERT`; variable `BACKUP_AGE_RECIPIENT` |
| `ci.yml` | push / PR a `main` | gates y suites `.pg` | — |

Un claim atascado tarda **≥ 1 h** en poder liberarse solo. Antes de eso: Ajustes → **Emisiones bloqueadas**. Para
desbloquear sin motivo hace falta `absentProven`: dos búsquedas en Siigo con al menos 10 min entre ellas.

### 7.2 Despliegue

- Vercel con integración de Git: **merge a `main` = despliegue a producción**.
- **Preview comparte `DATABASE_URL` con Production.** Un preview con credenciales de Siigo escribiría en la base real.
  Mientras sea así, Preview no lleva `SIIGO_USERNAME` ni `SIIGO_ACCESS_KEY` (C-07).
- Las cabeceras de seguridad (HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` y una
  `Content-Security-Policy` en enforce) salen de `vercel.json`. Una CSP mal puesta deja las páginas en blanco: tras
  cambiarla, abrir la app con DevTools y emitir/consultar normalmente. Se revierte con un revert del commit.

### 7.3 Cambios de esquema

- Sin migrador: cada `docs/sql/SQL_*.sql` se corre **a mano** en el SQL Editor de Supabase, **antes** de desplegar el
  código que lo necesita. Cada archivo trae consultas de verificación (V1…Vn) para comprobar que se aplicó.
- Si falta la tabla, la ruta responde 503 en lugar de seguir sin ella (p. ej. sin `app_settings` **toda** emisión
  responde 503).
- Los tests (`src/test/*Schema.test.ts`, `src/test/pgRouteHarness.ts`) y `scripts/medir-memoria/schema.ts` leen los SQL
  por ruta: si se mueven, hay que actualizarlos.

### 7.4 Respaldos

- Restauración: `docs/RESTAURACION_T3.md`. Necesita la clave privada `age`, que **no** está en GitHub, ni en Vercel, ni
  en el repo.
- Rol de respaldo: `docs/sql/SQL_T3_rol_respaldo.sql`.

### 7.5 Rotación de credenciales

- `JWT_SECRET`: se cambia en Vercel y se redespliega. Se invalidan todas las sesiones.
- Contraseña de una persona o dispositivo perdido: la persona la cambia en `/settings/password`, o un admin usa
  **Ajustes → Usuarios** (**Restablecer contraseña** / **Cerrar sesiones**). Sin admin que pueda entrar: `usuarios.ts
  resetear` / `cerrar-sesiones` (respaldo de emergencia).
- Llaves de Siigo y Provet: se regeneran en el proveedor, se actualizan las variables en Vercel y se redespliega. El
  token de Siigo vive en memoria y su clave incluye el hash de usuario:llave, así que no hay caché que limpiar.

### 7.6 Problemas frecuentes

| Síntoma | Causa / arreglo |
| :--- | :--- |
| Login bloqueado («demasiados intentos») | Se vence solo a los 15 min. Con urgencia: **Ajustes → Usuarios → Quitar bloqueo** (o **Restablecer contraseña**). Si nadie entra desde ese PC, el bloqueo es de la IP compartida: esperar los 15 min |
| Login: «credenciales inválidas» | Contraseña mal, email desconocido o cuenta desactivada: se responde igual a propósito. Revisar en **Ajustes → Usuarios** (respaldo: `usuarios.ts listar`) |
| «Recargue la página» al emitir (`emission_mode_mismatch`) | La pestaña tiene el modo viejo; recargar |
| Toda emisión responde 503 | Falta una tabla o fila de `docs/sql/` (típicamente `app_settings`), o no hay tiempo de presupuesto |
| 409 `billing_start_missing` | Producción sin fecha de corte: Ajustes → «Inicio de la app» |
| «Puede que ya esté facturada en Siigo Nube» | F.8 encontró una FV parecida hecha fuera de la app. Revisar en Siigo antes de emitir |
| Consulta «bloqueada» / claim `unknown` | Resultado ambiguo con Siigo. Esperar al reconciliador o Ajustes → Emisiones bloqueadas. **No** emitir en Siigo a mano sin revisar |
| La cola no carga o dice «La API de Provet no respondió» | Presupuesto de 60 s agotado o 429 de Provet. Ver la línea JSON del sondeo en los logs de Vercel (llamadas y ms por endpoint) |
| `/api/claims/reconcile` responde 503 | `CRON_SECRET` sin definir o con menos de 32 caracteres |
| Siigo responde 429 | Límite de peticiones; el cliente espera y reintenta dentro de un presupuesto (`src/services/siigoApi.ts`) |
| Falla la descarga de PDF/XML | La DIAN todavía no aceptó el documento; reintentar cuando cambie el estado |
| La app falla antes de enviar a Siigo | `SIIGO_API_BASE_URL` y `SIIGO_BASE_URL` definidas con valores distintos |

Logs: panel de Vercel (funciones) y DevTools del navegador (cliente).

---

## 8. Cómo se trabaja en este repo

- **Ramas y merge.** El trabajo va en una rama y entra por PR. CI tiene que estar en verde. Se mergea a `main` **solo con
  el «mergea» explícito de Jean**, porque es producción.
- **Antes de tocar código:** `docs/PROJECT_STATE.md` → `## Current State` y la fila del backlog que corresponde. Las líneas
  `Next Pending Task` más abajo son un changelog, no instrucciones.
- **Tests primero.** Primero el esquema Zod y el test de Vitest, y se confirma que fallan (RED). Después la lógica.
- **Guards en la ruta de emisión.** Antes de escribir una validación defensiva hay que pasar el gate de evidencia de
  `.claude/CLAUDE.md` (documentado por el proveedor, posible en los datos de la clínica, radio de impacto) y leer
  `docs/proyecto/PROTOCOLO_HALLAZGOS.md`. Un guard equivocado bloquea facturas legítimas en producción.
- **Reutilizar** antes de escribir un helper: buscar en `src/services`, `src/mappers` y `src/schemas`.
- **Límite de tamaño:** 150 líneas por archivo en `src/services`, `src/mappers` y `src/components`. Hoy no se cumple
  ([§10](#10-deuda-técnica-y-riesgos-conocidos)).
- **UI:** `docs/proyecto/UI_UX_DESIGN_SPEC.md`. Paleta `#F4F6F8` / `#FFFFFF` / `#0052CC` / `#1A202C`, tablas densas,
  radio ≤ `rounded-md`, sin sombras grandes ni colores neón.
- **Estado:** cada cambio actualiza `docs/PROJECT_STATE.md` (bloque `### Resolved` del ítem y `## Last Update`) en el
  mismo commit, después de los gates.
- **Commits** semánticos y en español (`feat(E.2): …`, `fix(health): …`, `docs: …`). Sin atribución a herramientas de
  IA.
- **Secretos:** nunca en el chat ni en git; los `.env*` no se suben.
- **Agentes de IA:** `.claude/CLAUDE.md` manda en proceso. `docs/proyecto/AGENT_WORKFLOW_RULES.md` §4 dice qué modelo
  usar para cada tarea.

---

## 9. Mapa de la documentación

| Pregunta | Archivo |
| :--- | :--- |
| ¿En qué estado está y qué sigue? | `docs/PROJECT_STATE.md` (`## Current State`) |
| ¿Cómo se planificó y ejecutó cada fase? | `docs/AUDIT_REPORT.md` (§2 roadmap, §R registro, §H hallazgos) |
| ¿Qué falta para facturar en producción? | `docs/CORTE_PRODUCCION.md` |
| Reglas de negocio, DIAN, contrato de API | `docs/proyecto/PROJECT_REQUIREMENTS.md` |
| ¿Puedo escribir este guard? | `docs/proyecto/PROTOCOLO_HALLAZGOS.md` + gate de evidencia en `.claude/CLAUDE.md` |
| Semántica de Provet (enums, signos, ciclos de vida) | `docs/apis/API_PROVET_CLOUD_GUIAS.md` |
| Endpoints y tipos de Provet | `docs/apis/API_PROVET_CLOUD_REFERENCIA_COMPLETA.md`. Manda el OpenAPI vivo: `developers.provetcloud.com/restapi/0.1/openapi-schema-01.json` |
| API de Siigo | `docs/apis/API_SIIGO_REFERENCIA_COMPLETA.md` y `developers.siigo.com/docs/siigoapi/` |
| ¿Qué se midió de verdad contra las APIs? | `docs/apis/EVIDENCIA_APIS.md` (con su regla de clases A / A′ / B) |
| Diseño de la UI | `docs/proyecto/UI_UX_DESIGN_SPEC.md`, `docs/ui/mockups/` |
| Diseños de NC, pagos, catálogo, revocación | `docs/DISENO_NOTA_CREDITO.md`, `docs/DISENO_PAGOS.md`, `docs/DISENO_H16_CATALOGO.md`, `docs/DISENO_A3_REVOCACION.md` |
| Prompts para las próximas sesiones | `docs/PROMPTS_SIGUIENTES.md` |

`docs/audits/` y `docs/CHANGELOG_SESIONES.md` son **histórico**: algunas de sus afirmaciones se desmintieron después
midiendo. Sirven para rastrear el origen de algo, no para actuar.

---

## 10. Deuda técnica y riesgos conocidos

| Tema | Detalle |
| :--- | :--- |
| Límite de 150 líneas | **66** archivos no-test de `src/services`, `src/mappers` y `src/components` lo superan (medido el 2026-11-02). Los mayores: `src/mappers/auditEvent.ts` (803), `src/services/provetApi.ts` (760), `src/services/claimReconciler.ts` (731), `src/services/invoiceClaims.ts` (693). Hay que decidir si se hace cumplir con un test, se cambia o se retira |
| Rutas grandes | `src/app/api/invoices/route.ts` (1.022 líneas) y `src/app/page.tsx` (617) concentran la emisión. Quedan fuera del límite, pero son las piezas más delicadas |
| Esquema incompleto | No hay DDL de las tablas base ([§3.5](#35-base-de-datos)) |
| Preview = base de producción | [§7.2](#72-despliegue) |
| Vercel Hobby | Bloquea la primera factura real hasta pasar a Pro |
| Un solo admin (a 2026-10-13) | Sin un segundo, nadie puede desbloquear emisiones ni cambiar el Catálogo si esa persona falta |
| Una forma de pago por FV | Pago dividido, anticipos y crédito dependen de la fase P |
| `@vercel/blob` y `BLOB_READ_WRITE_TOKEN` | Heredados; solo los usa la migración única. Se pueden retirar |
| Hallazgos abiertos | `docs/AUDIT_REPORT.md` §H |

---

## Licencia

Uso interno. Software propietario.
