# Sesión 18 — A-3 y D1 cerrados; C-19 desbloqueado

> Escrito el 2026-09-17 al cerrar la sesión 17.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.
>
> **Por qué no existe `prompt_sesion_17.md`:** la sesión 16 (Sonnet) no tocó
> código ni escribió prompt de cierre — solo sirvió para que Jean confirmara
> prioridades. La sesión 17 corrió sobre `prompt_sesion_16.md`. El hueco en la
> numeración es real y está explicado, no es un archivo perdido.

## ✅ El despliegue de la sesión 17 YA SE HIZO — esta sección estaba mal

> **Corregido el 2026-09-18.** Este prompt se escribió diciendo que el
> despliegue estaba **BLOQUEADO** hasta que la dueña regenerara las
> credenciales. **Eso ya no es cierto y no hay que preguntarlo:** se desplegó el
> 2026-09-17. Se regeneraron los dos hashes, se rotó `JWT_SECRET`, se cambiaron
> las contraseñas y el login está verificado en local y en producción.

El camino hasta ahí dejó cuatro reglas que **aplican a esta sesión**. Están
narradas en `PROJECT_STATE.md → ## Last Update → "Incidente de despliegue"`.
Resumen operativo:

1. **El separador del hash es `.`, no `$`.** `dotenv-expand` destruye cualquier
   valor con `$` al leer `.env.local` — medido. Si algún documento sigue
   diciendo `scrypt$N$r$p$...`, está caducado; corrígelo.
2. **Tras un `git checkout -b`, confirmar la rama antes de comitear**
   (`git rev-parse --abbrev-ref HEAD`). Un `checkout -b` que falla no detiene el
   `commit` siguiente, y un `push` que dice *"Everything up-to-date"* justo
   después de comitear es una contradicción, no una confirmación. Así se perdió
   una sesión entera.
3. **`rm -f tsconfig.tsbuildinfo` antes de confiar en un `tsc --noEmit`** que
   contradiga lo que se ve en el archivo. `"incremental": true` sirve errores
   cacheados.
4. **Verificar `tr -d '\000' < f | cmp -s - f` tras escribir cualquier
   archivo.** Un byte NUL literal vuelve el fuente binario para `grep`. Pasó
   tres veces el mismo día.

## Lo que hizo la sesión 17 — leerlo antes que nada

Detalle completo en `PROJECT_STATE.md` → `## Last Update`. Diseño completo en
`docs/DISENO_A3_REVOCACION.md`.

- **A-3 cerrado, y NO por donde el backlog decía.** El framing de "epoch de
  sesión en `credentials_config` + `ALTER TABLE` + lectura a Postgres en la
  frontera" partía de una premisa falsa: `credentials_config` es la config de
  Siigo/Provet y no tiene nada del personal, cuyas credenciales son env vars de
  Vercel que `verifySessionToken` ya ve gratis desde que A-4 puso la frontera en
  Node. Se cerró con un claim `cv` en el JWT —huella
  `HMAC-SHA256(JWT_SECRET, "<rol>:" + <PASSWORD_HASH>)`— recomputada al
  verificar. Cero round-trips, cero SQL a mano, granularidad por rol.
- **D1 cerrado** en la misma entrega: `scrypt` con sal, formato autodescriptivo.
  **A-2 queda cerrado de hecho.**
- **Decidido NO construir** el botón de "cerrar todas las sesiones". La razón no
  es el coste, es que no resuelve el incidente que dice resolver: el personal
  comparte credencial por rol, así que si se pierde un equipo lo comprometido es
  la contraseña, no la sesión. **La condición que lo reabriría está escrita en
  `docs/DISENO_A3_REVOCACION.md §6`**: que la dueña no sea capaz o no esté
  dispuesta a operar la rotación en Vercel. Si esa condición se confirma, la
  variante correcta es epoch cacheado por lambda con TTL ~60s, **nunca** lectura
  por request, y **no** en `credentials_config`.

### Hallazgo nuevo que NO se abrió: cero atribución por persona

Salió al evaluar la idea de Jean de migrar a usuarios reales. `invoices` no
tiene columna de operador, `invoice_claims` tampoco, y `payload.email` del JWT
se usa en un solo sitio: pintar el nombre en `/settings/profile`. Nunca se
persiste. Con 3-4 personas compartiendo el login de `recepción`, la respuesta a
*"¿quién emitió la factura #N ante la DIAN?"* es **"alguien con el password de
recepción"**.

Es un argumento para usuarios reales más fuerte que A-3, y no estaba en el
backlog. Se evaluó Supabase Auth: cerraría A-2/D1 y la atribución, pero **no
cierra A-3** —su propia doc dice que el access token sigue válido hasta expirar
(default 1h) tras cerrar sesión, y que revocar de verdad exige comprobar
`session_id` contra `auth.sessions`, la misma lectura en la frontera con 1h de
staleness en vez de 60s— y trae sus propios filos: el rol tiene que ir en
`app_metadata` y **nunca** en `user_metadata` (*"editable by the user without
any checks"*), RLS sigue sin proteger nada, y entra una dependencia de SMTP.
**Es un proyecto propio, no un hallazgo. No abrirlo dentro de otra cosa.**

## Backlog

| Bloque | Estado | Qué hace falta para desbloquear |
|---|---|---|
| **C-19** | Diseño escrito (`docs/DISENO_NOTA_CREDITO.md`), **ya no bloqueado por A-3** | Jean lo puso en pausa hasta que A-3 estuviera al 100%. Ya lo está. Siguen pendientes las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8`: apagar `invoice-negative-amount` en Provet · confirmar que la plantilla habilita `partial_refund` · decisión de la dueña sobre la reversión total |
| **H-16 — consumidor del catálogo maestro** | ✅ **CERRADO el 2026-09-21** — ver `PROJECT_STATE.md` y `docs/DISENO_H16_CATALOGO.md` | T-5 cerró: los 7 catálogos responden 200. Falta el código. Hoy la pantalla de mapeo deriva los ítems de `data.rows[].items` de `/api/consultations`, o sea solo lo facturado dentro de `PROVET_SYNC_WINDOW_DAYS` — 176 ítems en `/item/` frente a los pocos de la ventana. **Es mecánico y los tres gates lo validan: buen candidato a delegar** |
| **H-15 — rate limiting de la cola** | Hallazgo abierto, causa NO confirmada | Latencia medida (3,8 s → 44 s); los 429 **no** se capturaron. **Medir el `default_page_size` real por endpoint antes de tocar `page_size`** — el 50 es documentado, no medido |
| **H-17 — métodos de pago hardcodeados** | ✅ **CERRADO el 2026-09-22** — ver `PROJECT_STATE.md` y `01_PROJECT_REQUIREMENTS.md §1.2.1` | `FIXED_PROVET_PAYMENT_METHODS` es un array literal en `settings/mapping/page.tsx`. Decidir si es deliberado o resto de maqueta, contra el enum real de 14 valores de `invoicepayment.payment_type` |
| **Usuarios reales / atribución fiscal** | Hallazgo nuevo, sin diseño | Decisión de Jean sobre alcance. Su propia sesión. No mezclar con C-19 |
| **Infra (Supabase/Vercel Pro)** | Riesgo documentado, sin decisión | Jean decide si/cuándo subir de plan; sesión propia |
| `P-1`…`P-6` | Bloqueados por credenciales de producción | Jean fue explícito: todavía no |

**Pendiente con Provet, no con Jean:** `partial_refund` sin verificar (no se
probó a propósito: es un `POST` que crearía una reversión real) y la plantilla
de **producción** (Provet Cloud ID 5904) sin medir — es otra plantilla distinta
de la del sandbox, y no hay credenciales de producción todavía.

**Nota de modelo:** C-19 tiene el diseño escrito y las decisiones son de Jean,
no de arquitectura — **Sonnet 5 Medium basta**. H-16 es mecánico con gates que
lo validan: candidato a delegar fuera de Claude. La migración a usuarios reales
sí es arquitectónica y tiene causa raíz abierta: esa pediría Opus High.

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. La compuerta de evidencia de `PROTOCOLO_HALLAZGOS.md §1` sigue vigente antes
   de escribir cualquier guard nuevo.
3. TDD explícito, fase roja confirmada antes de cada fix. Mutación manual
   después (sin Stryker).
4. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`,
   `npx vitest run` completo, `env -u NODE_ENV npx next build`. **`npm run lint`
   es un alias de `tsc --noEmit`**; correrlo como tercer gate no comprueba nada.
5. Entregable: un solo ZIP, con rutas completas y SHA-256 de cada archivo. Los
   dotfiles y dotfolders de raíz van sueltos y renombrados, fuera del ZIP.
   `package-lock.json` no va salvo cambio real de dependencias.
6. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + `Resolved` + cadena
   `Last Update`/`Previous Update`, archivando la desplazada en
   `docs/CHANGELOG_SESIONES.md`) y escribir `prompt_sesion_19.md` **antes** de
   dar la sesión por cerrada.

## Leyes que ya costaron caro (siguen vigentes)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
- **Un valor que Provet no trae para un negocio nunca se inventa.**
- **No asumir el shape de una API externa sin evidencia real.**
- **No asumir que algo NO está documentado sin haber leído las guías en prosa.**
- **Una medición contra el tenant sandbox no fija semántica.**
- **Un guard fiscal con dos capas independientes (A + D) no se cierra tocando
  solo una.**
- **Un fix que hace que un payload antes-mezclado ahora cuadre puede desactivar,
  sin querer, un guard que dependía de que NO cuadrara.**
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo se falla loud, nunca se adivina.**
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard fiscal
  probado, sin proponer el diseño primero y esperar confirmación de Jean.**
- **Node fijado en 24.** El contenedor de las últimas sesiones trae Node 22 y
  emite `EBADENGINE`; los tres gates pasan igual. No se toca `engines`.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable.**
- **Credenciales de producción las gestiona la dueña, no Jean.**
- **Ninguna credencial se guarda en un archivo del repo ni en una nota de
  cierre. Nunca pedir que se pegue una credencial en el chat — si hace falta
  medir o escribir algo contra una API externa, escribir un script para que Jean
  lo corra en su máquina.**
- **Una contraseña nunca se pasa como argumento de un script** — queda en
  `~/.zsh_history` y es visible en `ps`. Por stdin, con el eco apagado por el
  shell (`read -rs`). Ver `scripts/gen-password-hash.ts`.
- **Un detector de solo lectura no es lo mismo que un guard fiscal — no bloquea
  nada — pero igual necesita la compuerta de evidencia.**
- **Este entorno no tiene salida de red hacia Provet ni hacia Siigo.**
- **El push a este repo desde el agente está bloqueado (403, "not in this
  session's authorized repository set").** Estructural, no transitorio — no
  reintentar de más. Entregar como ZIP + comandos exactos.
- **Código que aparece en el working tree sin que el agente lo haya escrito esta
  sesión no se acepta por confianza en la procedencia.** Ver el hallazgo de
  proceso de la sesión 15.
- **Un `\u0000` escrito en el contenido de un archivo puede aterrizar como byte
  NUL real**, y entonces `grep` trata el fuente como binario. Pasó dos veces en
  la sesión 17: una en `auth.ts` y otra en `PROJECT_STATE.md` **al documentar la
  primera**. Si `grep` dice "binary file matches" sobre un `.ts` o un `.md`,
  es esto. Comprobar con `tr -d '\000' < f | cmp -s - f`.
- **Un test que afirma probar una propiedad y no la prueba es peor que no
  tenerlo**, porque cierra la pregunta en falso. En la sesión 17 aparecieron
  dos: uno que decía probar el orden firma→`cv` (ambos órdenes rechazan ese
  token, ninguna mutación del orden lo mata) y un "vector fijado" que solo
  comprobaba `typeof === "string"`. Si una mutación dirigida a la propiedad no
  mata el test, el test no prueba la propiedad — renombrarlo o arreglarlo, no
  dejarlo.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria — **revisar el nombre real de la carpeta extraída antes de
asumirlo**. Merge por PR de GitHub con "Create a merge commit".
