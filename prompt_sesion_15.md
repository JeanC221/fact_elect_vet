# Sesión 15 — implementar H-1, implementar smoke test de H-11, o lo que priorice

> Escrito el 2026-09-16 al cerrar `prompt_sesion_14.md`.
> **Confirmar el HEAD real y remedir el baseline al clonar** — no asumir que
> sigue en el commit que este prompt anote sin haberlo visto.

## Lo que hizo la sesión 14 — leerlo antes que nada

**Sesión de medición + diseño + investigación de seguridad, sin cambio de
código de aplicación.** H-1 tiene diseño confirmado listo para implementar.
H-11 tiene su pregunta de seguridad CERRADA con evidencia concluyente — solo
falta implementar el smoke test. Detalle completo en `PROJECT_STATE.md →
## Last Update`.

**H-1 — diseño confirmado, listo para implementar.** El entorno de este
agente no tiene salida de red hacia Provet (confirmado con `curl`, rechazo
`connect_rejected`). Se escribió `scripts/medir-h1.ts` (read-only, solo GET)
y Jean lo corrió en su máquina con sus propias credenciales sandbox.
Resultado real (`medicion-h1.txt`):

- **Q1 — tamaño de lote de `invoice__in`:** los 9 tamaños probados (10 a 8000
  ids) devolvieron **HTTP 200** sin excepción, hasta el techo de seguridad
  de 8000 caracteres de querystring que el propio script se impone. **No se
  encontró un techo real del servidor** dentro del rango probado.
- **Q2 — `type_code` en `/consultationitem/`:** Σ(count por type_code)
  **coincide** con el total sin filtro → **sí filtra server-side de verdad**
  (a diferencia de `consultation=`, aceptado e ignorado en el mismo
  endpoint). No resuelve el problema de fondo (sigue sin haber filtro por
  padre/consulta en ese endpoint), pero es un dato real si se optimiza
  `/consultationitem/` más adelante.

**Diseño confirmado con Jean, con datos en mano (no forzado):**
- Una **sola llamada** a `invoice__in` — **sin loop multi-lote**, porque no
  se encontró techo que lo exija.
- **Techo de seguridad de ~800 ids que falla ruidosamente** si se supera
  (mismo patrón `MAX_PAGES` de `provetApi.ts` — fail loud, nunca truncar en
  silencio).
- Toca `src/services/provetApi.ts` (nueva función de fetch por lote,
  análoga a `fetchInvoicesForConsultation`/`fetchCreditNotesInProvet`) y el
  consumidor real en `src/app/api/consultations/route.ts`.
- **Esta sesión: implementar esto.** TDD, compuerta de evidencia de
  `PROTOCOLO_HALLAZGOS.md §1` antes de escribir el guard del techo (ya
  contestada en sesión 14: sí está documentado como límite propio a definir,
  no hay endpoint nativo que lo reporte, sí puede ocurrir en datos reales de
  la clínica si crece, y si el techo se pasa en silencio se trunca una
  consulta con facturas de verdad sin que nada en pantalla lo muestre — por
  eso falla loud, no trunca).

**H-11 — seguridad CERRADA, con hallazgo concluyente (Jean navegó el sandbox
de Siigo en vivo, evidencia directa, no inferencia). Implementación del smoke
test pendiente para esta sesión.**

- El sandbox sí tiene tipos "Factura electrónica" activos (descarta
  `NoElectronic`), pero sus tablas de resolución DIAN están vacías, vencidas,
  o con números obviamente falsos (`sdygfcascascascasac`, `1234567891011`)
  aceptados sin validar.
- **Evidencia definitiva:** el asistente de "Habilitación de Facturación
  Electrónica" de esta cuenta rechaza el set de pruebas con **"El NIT
  registrado en tu proceso de habilitación no coincide con el de la DIAN."**
  — la habilitación está rota a nivel de cuenta, no por tipo de documento.
- **Confirmación exhaustiva:** Jean creó una factura real por la web
  (replica lo que `POST /api/invoices` automatiza) y le dio "Enviar a la
  DIAN". Revisando la lista completa de comprobantes del tenant compartido
  (todos los tipos, cientos de filas), **ninguno** tiene un envío exitoso —
  todos en "Sin enviar", "Fallo de envío" o "No aplica".
- **Conclusión de seguridad:** es **seguro** usar `stamp.send: true` contra
  este sandbox — estructuralmente no puede producir un documento con validez
  legal real. Cero riesgo de duplicado fiscal.
- **Límite:** este sandbox **no sirve para el camino feliz completo**
  (`stamp.send: true` → `cufe` real). El smoke test de esta sesión solo puede
  validar que la app **maneja bien un rechazo de Siigo** — guarda el intento
  como fallido, no bloquea la cola, libera `invoice_claim` correctamente. NO
  se puede probar que la app procese un `cufe` real aquí; para eso hace
  falta un sandbox propio con habilitación funcional (pedirlo a Siigo) o
  probar en producción con la primera factura real — decisión de la dueña de
  la cuenta, no de Jean ni de este agente. No forzar esa decisión.

**Infraestructura — Supabase, sin decisión, no es parte de este backlog de
hallazgos.** El tamaño del storage NO es el problema (≈300 MB incluso a alto
volumen en 5 años). Los dos riesgos reales del tier gratuito de Jean: (1) el
proyecto se pausa tras ~1 semana de inactividad, (2) no hay backups
automáticos ni PITR. Sin decisión tomada sobre subir de plan — queda para una
sesión de infraestructura dedicada, junto con Vercel Pro. **No abrir esto
esta sesión salvo que Jean lo pida explícitamente.**

**Pendiente operativo de Jean (no mío):** commitear, pushear y mergear la
rama `sesion14-medir-h1` (`scripts/medir-h1.ts`, commit `3b8f554`) desde su
máquina — el proxy git de este agente sigue devolviendo 403 en este repo.
Comandos ya entregados a Jean en el chat de sesión 14; si no lo hizo aún,
confirmar el HEAD real al clonar dirá si ese commit ya está en `main` o si
sigue solo en la rama local de Jean.

## Backlog

| Bloque | Estado |
|---|---|
| **H-14** | Cerrado. Sesión 13 |
| **H-1** | **Diseño confirmado, listo para implementar esta sesión.** Una sola llamada `invoice__in`, sin loop, techo ~800 ids fail-loud. Toca `provetApi.ts` + `consultations/route.ts` |
| **H-11** | **Seguridad cerrada** (sandbox confirmado inofensivo — habilitación DIAN rota por NIT). **Implementar esta sesión:** smoke test que valida manejo de rechazo de Siigo, no camino feliz (ningún documento del sandbox llega a la DIAN) |
| **C-19** | Diseño escrito, implementación bloqueada por las tres decisiones de `docs/DISENO_NOTA_CREDITO.md §8` |
| **Diseño de A-3** | Su propia sesión con **Opus High**. No re-litigar |
| **Infra (Supabase/Vercel Pro)** | Riesgo documentado, sin decisión. Su propia sesión, no forzar aquí |
| `P-1`…`P-6` | Jean fue explícito: todavía no |

## Protocolo (igual que las sesiones anteriores)

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. La compuerta de evidencia de `PROTOCOLO_HALLAZGOS.md §1` sigue vigente
   antes de escribir cualquier guard nuevo (el techo de H-1 ya está
   contestado arriba, pero escribirlo en el código igual, como con
   `MAX_PAGES`).
3. TDD para H-1. Mutación manual después del fix (sin Stryker).
4. Los tres gates entre sub-paso y sub-paso: `npx tsc --noEmit`, `npx vitest run`
   completo, `env -u NODE_ENV npx next build`. **`npm run lint` es un alias de
   `tsc --noEmit`**; correrlo como tercer gate no comprueba nada.
5. Entregable: un solo ZIP, con rutas completas y SHA-256 de cada archivo. Los
   dotfiles y dotfolders de raíz van sueltos y renombrados, fuera del ZIP.
   `package-lock.json` no va salvo cambio real de dependencias.
6. Al cerrar: actualizar `PROJECT_STATE.md` (backlog + `Resolved` + cadena
   `Last Update`/`Previous Update`, moviendo el contenido completo de la
   entrada anterior a su propio encabezado, y archivando la que quede
   desplazada en `docs/CHANGELOG_SESIONES.md`) y escribir `prompt_sesion_16.md`
   **antes** de dar la sesión por cerrada.

## Leyes que ya costaron caro (siguen vigentes)

- **`sum_total` se lee literal, NUNCA se recalcula.**
- **Un campo ausente nunca se enmascara con `.default()` — se falla loud.**
- **Un valor que Provet no trae para un negocio nunca se inventa.**
- **No asumir el shape de una API externa sin evidencia real.**
- **No asumir que algo NO está documentado sin haber leído las guías en
  prosa.**
- **Una medición contra el tenant sandbox no fija semántica.** El techo de
  H-1 se midió hasta 8000 ids sin fallar — eso no prueba que no exista un
  techo real más allá; el techo de ~800 ids es una decisión de diseño
  conservadora, no una medición del límite real del servidor.
- **Un guard fiscal con dos capas independientes (A + D) no se cierra tocando
  solo una.**
- **Un fix que hace que un payload antes-mezclado ahora cuadre puede
  desactivar, sin querer, un guard que dependía de que NO cuadrara.**
- **Prefijo siempre en los identificadores:** `consulta #N`, `factura #N`,
  `NC #N`, `row #N`.
- **RLS no protege nada.** Las conexiones `pg` directas la saltan.
- **`stamp.send` siempre `true` en notas crédito** (Resolución DIAN 000042).
- **Más de un resultado ambiguo se falla loud, nunca se adivina.**
- **Ningún cambio de modelo de datos grande, ni de aritmética en un guard
  fiscal probado, sin proponer el diseño primero y esperar confirmación de
  Jean.**
- **Node fijado en 24.** El contenedor de las últimas sesiones trae Node 22 y
  emite `EBADENGINE`; los tres gates pasan igual. No se toca `engines`.
- **`proxy.ts` corre SIEMPRE en Node y su runtime no es configurable.**
- **Credenciales de producción las gestiona la dueña, no Jean.**
- **Ninguna credencial se guarda en un archivo del repo ni en una nota de
  cierre. Nunca pedir que se pegue una credencial en el chat — si hace falta
  medir algo contra una API externa, escribir un script read-only para que
  Jean lo corra en su máquina, como `medir-h1.ts`.**
- **Un detector de solo lectura no es lo mismo que un guard fiscal — no
  bloquea nada — pero igual necesita la compuerta de evidencia de
  `PROTOCOLO_HALLAZGOS.md §1` antes de escribirse.**
- **Este entorno no tiene salida de red hacia Provet ni hacia Siigo.**
  Cualquier medición contra esas APIs se hace con un script para que Jean lo
  corra, nunca intentando `curl`/`fetch` directo desde aquí — ya se confirmó
  que el proxy de salida lo rechaza.
- **El push a este repo desde este agente está bloqueado (403, "not in this
  session's authorized repository set").** Es estructural, no transitorio —
  no reintentar de más. Entregar como ZIP + comandos exactos para que Jean
  commitee/pushee/mergee desde su máquina.

## Entorno

macOS, zsh. Repo en `~/Proyects/Programing/fact_vet/fact_elect_vet`. Node
**24.15.0** local, fijado en CI y en `engines`. Los ZIP se extraen solos en
`~/Downloads`; se aplican con
`rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz, barra
final obligatoria — **revisar el nombre real de la carpeta extraída antes de
asumirlo** (pasó en sesión 14 que un ZIP de un solo archivo extrajo
`~/Downloads/scripts/` en vez de `~/Downloads/<nombre-del-zip>/`). Merge por
PR de GitHub con "Create a merge commit".
