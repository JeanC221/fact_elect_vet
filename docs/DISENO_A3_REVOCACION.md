# Diseño — A-3, revocación de sesión y de credenciales

> **Estado: PROPUESTA DE DISEÑO. No implementado. No es fuente de verdad de
> estado.** Escrito el 2026-09-16 (sesión 17, Opus 5 High) en la sesión
> dedicada que Jean reservó para A-3 desde la sesión 4.
>
> **No re-litiga la mitigación de sesión 4** (TTL 24h → 8h). Esa quedó cerrada
> y sigue vigente: este diseño la complementa, no la sustituye.
>
> Requiere confirmación de Jean en las decisiones abiertas de §8 antes de
> escribir código.

---

## 1. La premisa del framing viejo no se sostiene

Desde la sesión 4, A-3 se viene describiendo en el backlog como *"epoch de
sesión en `credentials_config`, `ALTER TABLE`, UI de cerrar todas las
sesiones"*, con la pregunta abierta de si la frontera de autorización puede
pagar una lectura a Postgres por request.

Esa formulación asume que el estado de revocación **hay que guardarlo**. En
este sistema, para el caso que A-3 nombra, no hace falta. Tres hechos
verificados en el código de este HEAD, no inferidos:

| # | Hecho | Dónde se verifica |
|---|---|---|
| 1 | `credentials_config` **no tiene nada que ver con las credenciales del personal**. Sus columnas son `id, mode, configured, updated_at`; `credentialsConfigSchema` es `{mode, configured: Record<string,boolean>, updatedAt}`. Es la configuración de **Siigo/Provet**. | `src/mappers/credentials.ts`, DDL del proyecto, `src/app/api/emission-mode/route.ts` |
| 2 | Las credenciales del personal son **env vars de Vercel**: `ADMIN_EMAIL`/`ADMIN_PASSWORD_HASH`/`EMPLOYEE_EMAIL`/`EMPLOYEE_PASSWORD_HASH`, leídas desde `process.env` en cada autenticación. **No existe flujo de cambio de contraseña dentro de la app** — `CredentialsForm` es exclusivamente Siigo/Provet. | `src/services/auth.ts:71-92`, `src/components/CredentialsForm.tsx`, `.env.example` |
| 3 | Un cambio de env var en Vercel **no afecta a los despliegues ya existentes**: *"Changes to environment variables are not applied to previous deployments, they only apply to new deployments. You must redeploy your project to update the value of any variables you change in the deployment."* | Documentación de Vercel, *Managing environment variables* |

**Consecuencia:** desde A-4, `verifySessionToken` corre en Node y ve el **mismo
`process.env`** que `authenticate`. El estado de revocación para "el password
fue rotado" ya está presente en la frontera, gratis. Cerrar A-3 tal como está
escrito en el backlog **no requiere Postgres, ni `ALTER TABLE`, ni SQL que Jean
corra a mano en Supabase**.

Y hay un matiz que la nota de sesión 4 subestima. Hoy, después de que la dueña
rota el password **y redespliega**, los JWT firmados bajo el password viejo
siguen verificando: `verifySessionToken` solo comprueba la firma HMAC
(`JWT_SECRET`) y `exp`. La ventana no es "hasta 8h desde la rotación": es
**hasta 8h desde el redespliegue**, con el password nuevo ya activo.

### Por qué meter el epoch en `credentials_config` habría sido un error aparte

Esa tabla la lee `GET /api/emission-mode`, que es **session-only, no
admin-only** (excepción por método en `ADMIN_ONLY_RULES`), en cada carga del
dashboard. Guardar ahí el estado de sesión del personal acopla la revocación de
credenciales con la configuración del modo de emisión DIAN — dos cosas con
dueños, ciclos de vida y niveles de autorización distintos. Si en algún momento
se persiste un epoch (§6), no va en esa tabla.

---

## 2. Compuerta de evidencia — `docs/proyecto/PROTOCOLO_HALLAZGOS.md §1`

Las cuatro preguntas, respondidas por escrito como exige el protocolo. El
protocolo está redactado para guards contra datos de Provet/Siigo; este no lo
es, así que se responden adaptadas y se dice en qué se adaptan.

**1. ¿Está documentado el comportamiento?**
Sí, y es la pieza que decide el diseño. La semántica de rotación de env vars en
Vercel está documentada literalmente (§1, hecho 3) y se leyó antes de diseñar,
no después. No se está infiriendo el comportamiento de la plataforma a partir
de una medición.

**2. ¿Hay un mecanismo nativo para esto?**
Sí, y es el que se usa. La revocación por credencial se implementa comparando
contra la credencial real que el runtime ya tiene, no fabricando un registro
paralelo de sesiones. El mecanismo que **no** se usa —un store de sesiones—
sería precisamente el sustituto fabricado a mano que §1.2 del protocolo
prohíbe cuando existe uno nativo.

**3. ¿Esta forma puede existir en los datos de la clínica?**
No aplica en su forma original (no hay datos de Provet involucrados). Lo
equivalente sí se responde: los valores contra los que se compara son
`ADMIN_PASSWORD_HASH` y `EMPLOYEE_PASSWORD_HASH`, generados por la dueña con el
comando de `.env.example`. No son datos del tenant demo ni de ninguna API
externa.

**4. Si dispara mal en producción, ¿qué se rompe?**
**Radio de impacto declarado: el personal queda deslogueado y debe volver a
entrar. La facturación NO se bloquea.** Este chequeo vive en la frontera de
autenticación, no en la ruta de emisión: no puede rechazar una factura
legítima, no toca `sum_total`, no toca el payload de Siigo, no toca
`invoice_claims`. El peor caso es un relogin del turno — molesto, no fiscal. Es
una clase de riesgo distinta a la de un guard de emisión, y esa asimetría es
deliberada.

---

## 3. El diseño — claim `cv` ligado a la credencial

Un claim nuevo en el JWT, `cv` (*credential version*), que es una huella de la
credencial bajo la que se firmó el token. Se recomputa al verificar y se
compara. Si la contraseña de ese rol cambió, la huella no coincide y el token
muere.

### 3.1 Cómo se computa

```
cv = base64url( HMAC-SHA256( JWT_SECRET, "<rol>:" + <PASSWORD_HASH del rol> ) )
```

donde `<rol>` es `admin` o `employee`, y `<PASSWORD_HASH del rol>` es el valor
crudo de la env var correspondiente.

**Por qué HMAC con `JWT_SECRET` y no un `sha256` pelado.** El payload de un JWT
es base64url, no cifrado: cualquiera que tenga la cookie puede leerlo. Un
`sha256(PASSWORD_HASH)` publicado ahí sería un artefacto crackeable offline
contra diccionario —exactamente la debilidad que A-2 documentó para el hash de
env— y además **sobreviviría a la expiración de la sesión**. Con HMAC bajo
`JWT_SECRET`, el valor no sirve de nada sin el secreto; y quien tenga el
secreto puede forjar tokens directamente, así que no se le regala nada nuevo.
El coste es el mismo: la maquinaria de `hmacKey()` ya existe en `jwt.ts`.

**Por qué el prefijo de rol.** En una clínica pequeña es plausible que la dueña
ponga el mismo password a las dos cuentas. Sin el prefijo, las dos huellas
serían idénticas; con él, cada rol tiene su propio espacio. Es gratis y elimina
la pregunta.

**Memoización.** La huella se cachea en un `Map` a nivel de módulo **con el
valor crudo del hash como clave**, no con el rol. Dentro de la vida de un
lambda la env var no cambia (§1, hecho 3), así que el cache siempre acierta;
pero al cachear por valor, un test que reasigna `process.env` no obtiene una
respuesta rancia. **Coste en estado estable: un lookup en un `Map`. Cero
round-trips, cero red, cero I/O.**

### 3.2 Dónde vive cada capa

`jwt.ts` declara en su cabecera que es una capa sin credenciales. Ese contrato
se respeta:

- **`jwt.ts`** — `signSessionToken` acepta `cv` en el payload;
  `verifySessionToken` acepta un parámetro `expectedCv` opcional y lo compara
  **después** de validar la firma. Sigue sin leer ninguna env var de
  credenciales.
- **`auth.ts`** — es quien conoce las credenciales. Calcula la huella, la pasa
  al firmar, y **exporta su propia `verifySessionToken`** que suministra el
  `expectedCv` correcto. Deja de re-exportar la de `jwt.ts` tal cual.

**Orden de operaciones al verificar, no negociable:** firma primero, `exp`
después, `cv` al final. El `admin` del payload decide de qué rol es la huella
esperada, y ese campo solo es confiable una vez verificada la firma. Invertir
el orden dejaría que un atacante eligiera contra qué credencial se compara.

### 3.3 Por qué no cambia ni un call-site

Los cuatro consumidores de `verifySessionToken` importan desde
`@/services/auth`, no desde `@/services/jwt`:

| Archivo | Import |
|---|---|
| `src/proxy.ts` | `from "@/services/auth"` |
| `src/services/routeGuard.ts` | `from "@/services/auth"` |
| `src/app/login/page.tsx` | `from "@/services/auth"` |
| `src/app/settings/profile/page.tsx` | `from "@/services/auth"` |

Como `auth.ts` ya es el punto único de reexportación, sustituir la reexportación
por una implementación propia deja **cero cambios en los cuatro llamadores**.
Ambas capas de defensa (`proxy.ts` y los guards por handler) heredan el chequeo
a la vez, sin que ninguna de las dos re-derive la política — el mismo principio
que D0.1 aplicó a los cuerpos de rechazo.

---

## 4. Qué pasa exactamente en cada escenario

| Escenario | Hoy | Con `cv` |
|---|---|---|
| Dueña rota `EMPLOYEE_PASSWORD_HASH` y redespliega | Sesiones de recepción **siguen vivas hasta 8h** | **Mueren en el redespliegue.** Ventana: cero |
| Dueña rota `ADMIN_PASSWORD_HASH` y redespliega | Su sesión sigue viva hasta 8h | Su sesión muere; las de recepción **no se tocan** |
| Se rota `JWT_SECRET` | Muere todo el mundo | Igual (sin cambio) |
| Token expira por `exp` | Muere a las 8h | Igual (sin cambio) |
| Logout manual | Cookie borrada | Igual (sin cambio) |
| Deploy normal sin tocar credenciales | Sesiones sobreviven | **Sesiones sobreviven** — la huella no cambió |
| Primer deploy con este cambio | — | **Un relogin forzado, una sola vez**: los tokens vivos no llevan `cv` |

Ese relogin único es deliberado y no se mitiga. La alternativa —tratar el `cv`
ausente como válido durante un periodo de gracia— sería un bypass con fecha de
caducidad, y el proyecto ya tiene registrado lo que cuesta un camino por el que
un control no controla en silencio.

### Granularidad por rol, gratis

Un epoch único en una fila `id=1` sería **global**: la dueña pulsa "cerrar
todas las sesiones" y se desloguea a sí misma junto con las recepcionistas.
`cv` da granularidad por rol sin columnas extra, porque la credencial ya está
partida por rol. Es una propiedad del diseño, no un extra.

---

## 5. La rama abierta — fail-closed vs. fail-open (decisión de Jean)

Si en tiempo de verificación falta `ADMIN_PASSWORD_HASH` o
`EMPLOYEE_PASSWORD_HASH` (deploy mal configurado, variable borrada, scope
equivocado en Vercel), la huella esperada no se puede calcular. Dos salidas:

### 5.1 Fail-closed — recomendada

No se puede calcular → la verificación falla → redirect a `/login`.

- **Coherente con "fail loudly, never silently"**, que es principio
  arquitectónico declarado del proyecto.
- **El fallo ya es total de todos modos**: sin `PASSWORD_HASH`, `authenticate`
  lanza `missing_credentials` y **nadie puede entrar**. Fail-closed no crea una
  caída nueva; hace que las sesiones vivas dejen de enmascarar una que ya
  existe. Hoy, un deploy que pierda la variable se ve perfectamente sano para
  quien ya estaba dentro, y solo revienta cuando alguien intenta entrar —
  posiblemente horas después, posiblemente en el peor momento.
- **Coste:** el personal con sesión viva queda fuera ante un error de
  configuración que hay que arreglar igual.

### 5.2 Fail-open

Falta la variable → se omite el chequeo de `cv` → el token vale hasta su `exp`.

- Evita el deslogueo ante un deploy mal configurado.
- **Precio:** existe un camino por el que la revocación no revoca, sin avisar.
  Borrar la env var pasa a ser una forma de desactivar el control. Es
  exactamente el patrón que este proyecto trata como bug, no como default
  seguro.

**Recomendación: 5.1.** Es la decisión que Jean pidió tomar con este texto
delante.

---

## 6. El epoch persistido — por qué NO, y qué lo reabre

La otra mitad del framing original era una UI de *"cerrar todas las sesiones"*
que funcione **sin redespliegue**. Eso sí obliga a estado mutable persistido y
a una lectura en la frontera. Se propone **no construirlo**, por estas razones
en orden de peso:

1. **No resuelve el incidente que dice resolver.** El personal comparte
   credenciales por rol entre dispositivos. Si se pierde un equipo con sesión
   viva, lo comprometido no es la sesión: es el password, que vive en el gestor
   de contraseñas de ese equipo. Matar la sesión sin rotar deja al atacante con
   un password que funciona, y da sensación de haber cerrado algo que sigue
   abierto. La respuesta correcta a ese incidente es rotar — y con `cv`, rotar
   **ya es** "cerrar todas las sesiones", inmediato y por rol.
2. **Lo único que compra de verdad son ~90 segundos**, la diferencia entre
   pulsar un botón y completar un redespliegue de este proyecto en Vercel.
3. **El coste no es solo latencia, es un modo de fallo nuevo en la frontera.**
   El matcher cubre todo salvo `login` y estáticos; la cola poletea cada 20s
   por dispositivo (`NEXT_PUBLIC_QUEUE_POLL_MS`, ~4 dispositivos) y el semáforo
   de salud cada 60s → del orden de **7.000–12.000 requests/día** en un turno
   de 8h. Cada uno pagaría un round-trip **cross-region** (función en `iad1`
   por `vercel.json` al escribir este diseño —desde la Tarea 1.8 es `cle1`, mismo
   metro que Supabase en `us-east-2`; latencia sin medir—) en el único camino del código
   que hoy tiene **cero I/O**. Y Postgres caído no tiene salida limpia: fallar
   cerrado desloguea a la clínica entera facturando; fallar abierto es
   revocación que no revoca en silencio.
4. **Este sistema tiene dos identidades, no N usuarios.** "Cerrar todas las
   sesiones" y "rotar la credencial" son, para dos identidades, la misma
   acción. El botón añade una segunda manera, más débil, de hacer lo que la
   rotación ya hace bien.
5. **Gobernanza:** las credenciales de producción las gestiona la dueña, no
   Jean. Un botón dentro de la app que revoca sin que ella toque Vercel crea
   una segunda superficie de control sobre algo que es suyo.

### La condición que lo reabre

**Que la dueña no sea capaz o no esté dispuesta a operar la rotación en
Vercel.** Si nunca va a entrar al panel, el botón deja de ser redundante y pasa
a ser la única revocación que existe de verdad. En ese caso la variante
correcta es **epoch cacheado por lambda con TTL ~60s** (staleness acotada,
coste amortizado casi nulo), **nunca** la lectura por request — y **no** en
`credentials_config`, por §1. Se documenta aquí para no rediseñarlo desde cero
si esa condición se confirma.

### Adenda (T8, 2026-10-13) — la condición se cumple

T8 introduce cuentas por persona (`staff_users`): ya no hay «dos identidades» (razón 4) y la revocación por
persona sin redespliegue es un requisito real (despedir/desactivar a alguien no puede esperar a rotar un hash
compartido). La condición de arriba queda satisfecha para el modo por persona y se implementó **la variante
que este diseño dejó escrita**: `staffUserStore.findById` con **caché por instancia de 60 s**
(`STAFF_USER_CACHE_TTL_MS`), nunca lectura por request, y **fuera de `credentials_config`** (el epoch vive en
`staff_users.session_epoch`). Toda escritura propia invalida la caché local; las demás instancias ven el
cambio en ≤ 60 s. `scripts/usuarios.ts` (`cerrar-sesiones`, `desactivar`, `resetear`) es el «botón»: sin panel web.
Para el login compartido heredado (`LEGACY_SHARED_LOGIN` no `off`) sigue valiendo el `cv` de §3: rotar el
`PASSWORD_HASH` del rol y redesplegar.

### Lo que reemplaza al botón

Una nota operativa en `/settings/profile` (o donde Jean prefiera) explicando el
procedimiento real de revocación: rotar el `PASSWORD_HASH` del rol en Vercel y
redesplegar. Texto, no lógica. Sin secretos, sin credenciales en el repo.

---

## 7. Qué hay que construir, en orden

Cada paso con fase roja explícita confirmada antes del fix, mutación manual
después, y los tres gates entre paso y paso.

| # | Paso | Archivos |
|---|---|---|
| 1 | `credentialFingerprint(role)` en `auth.ts`: HMAC bajo `JWT_SECRET`, memoizado por valor de hash. Rojo: test que espera huellas distintas para hashes distintos e iguales para el mismo. | `src/services/auth.ts`, `src/services/auth.test.ts` |
| 2 | `cv` opcional en `SessionPayload`; `signSessionToken` lo emite; `verifySessionToken` acepta `expectedCv` y compara **después** de firma y `exp`. Rojo: token con `cv` ajeno debe fallar. | `src/services/jwt.ts`, `src/services/jwt.test.ts` |
| 3 | `auth.ts` deja de re-exportar la de `jwt.ts` y exporta la suya, que suministra el `expectedCv` del rol verificado. Rojo: token firmado bajo hash viejo falla tras cambiar la env var. | `src/services/auth.ts`, `src/services/auth.test.ts` |
| 4 | Rama de §5 según lo que decida Jean, con su test dedicado. | `src/services/auth.ts` + tests |
| 5 | Verificación de que las dos capas heredan el chequeo sin cambiar call-sites: tests de `proxy.test.ts` y `routeGuard.test.ts` con credencial rotada. | `src/proxy.test.ts`, `src/services/routeGuard.test.ts` |
| 6 | Nota operativa de revocación en la UI (§6) + actualización de comentarios de A-3 en `sessionCookies.ts` y `jwt.ts`, que hoy describen el diseño viejo. | `src/app/settings/profile/page.tsx`, `src/services/sessionCookies.ts`, `src/services/jwt.ts` |

**Mutaciones manuales previstas:** (a) invertir el orden y comparar `cv` antes
de la firma; (b) comparar la huella del rol equivocado; (c) quitar el prefijo
de rol del mensaje HMAC.

**No se toca** `SESSION_TTL_SECONDS` (mitigación de sesión 4, cerrada), ni
`ADMIN_ONLY_RULES`, ni ninguna ruta de emisión.

---

## 8. Decisiones abiertas — bloquean la implementación

- **8.1 — Fail-closed vs. fail-open (§5).** Recomendación: fail-closed.
  Pendiente de Jean, que pidió decidirlo sobre este texto.
- **8.2 — Confirmar que no se construye el epoch persistido (§6),** y si la
  condición que lo reabre (la dueña no opera Vercel) aplica o no. Solo Jean
  puede responderlo.
- **8.3 — Dónde va la nota operativa de revocación** (§6, último párrafo):
  `/settings/profile`, `/settings`, o solo en `docs/PROJECT_STATE.md` sin UI.

---

## 9. Lo que este diseño deliberadamente NO hace

- **No re-litiga la mitigación de sesión 4.** El TTL de 8h se queda.
- **No implementa D1** (hashing con `scrypt`). A-2 y D1 siguen abiertos y son
  independientes: `cv` funciona igual sea cual sea el formato del hash, porque
  solo lo usa como material de entrada opaco. Cuando D1 aterrice, cambiar el
  formato del hash invalidará las sesiones vivas por sí solo — efecto correcto,
  y una razón más para que `cv` y D1 no se acoplen.
- **No crea un store de sesiones** ni identidad por usuario. Este sistema tiene
  dos identidades por diseño.
- **No toca `credentials_config`** ni su schema, ni requiere `ALTER TABLE`, ni
  genera SQL para correr a mano en Supabase.
- **No añade I/O a la frontera de autorización.**
