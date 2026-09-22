# Sesión 19 — C-19: emisión automática de notas crédito

> Escrito el 2026-09-22 al cerrar H-16 y H-17.
> **Clonar fresco, confirmar el HEAD real y medir el baseline antes de tocar
> nada.** No asumir que este prompt describe el commit actual: verificarlo.

## Lo primero: el alcance está decidido. No lo reabras.

C-19 llevaba sesiones bloqueado por tres decisiones abiertas de
`docs/DISENO_NOTA_CREDITO.md §8`. **Las tres se cerraron el 2026-09-22.** Están
abajo con su razón. Si algo te parece discutible, dilo — pero no rediseñes por tu
cuenta ni pidas que se vuelvan a decidir.

### §8.2 — Reversión total: NO se emite nada. C-16 se queda como está.

Decidido por **Jean**, el 2026-09-22, **pendiente de confirmar con la dueña**
(la responsabilidad fiscal es de ella). Anótalo así, no como si ella lo hubiera
dicho.

Razón, y no es de conveniencia: si una consulta se revierte entera, en esta
clínica lo normal es que haya sido **un error de digitación** — se cargó algo que
nunca se prestó ni se cobró. **No hubo venta, así que no hay nada que facturar.**
Emitir factura + NC documentaría ante la DIAN una operación que no existió. Las
notas crédito corrigen operaciones **reales**.

Verificado contra fuentes DIAN el 2026-09-22: una factura electrónica validada
**no se puede borrar ni anular**; el único mecanismo es la nota crédito, que es su
propio documento con su propio CUDE y referencia el CUFE de la original. La
factura sigue vigente y la NC la ajusta. Es decir, "anular" **siempre** son dos
documentos. Eso confirma el diseño para las NC parciales, y es justo lo que hace
inaceptable fabricar una factura para reversarla cuando no hubo venta.

**Condición que reabre el caso:** que la dueña diga que sí se atiende y se
devuelve todo. Entonces sí hay venta y sí van los dos documentos.

**⚠️ Caso DISTINTO que esta decisión NO cubre, y que el §8.2 mezclaba:** una
consulta revertida entera **después** de que su factura ya se emitió. Ahí hubo
venta, la factura ya está en la DIAN, y la nota crédito **es obligatoria**. No
depende de esta decisión. Trátalo aparte y explícitamente.

### §8.3 primera — Riesgo residual: ACEPTADO, con condición.

Se acepta que la factura se emita y su NC quede pendiente y visible en la cola.

**Condición innegociable: la alerta de vencimiento entra en el alcance de esta
sesión, no se difiere.** Es lo único que convierte el riesgo en gestionable: sin
ella, "pendiente visible" degenera en sobredeclaración silenciosa. El límite real
lo impone la ventana de aceptación (`§3` del diseño).

### §8.3 segunda — `credit_note_claims` como TABLA NUEVA: ACEPTADO.

`invoice_claims` es lo que hoy impide emitir dos veces la misma factura, y
funciona. Extenderlo obligaría a revisar cada consulta que ya lo usa, tocando el
único mecanismo que evita duplicar un documento legal. La duplicación de lógica es
un coste de mantenimiento; la alternativa arriesga algo que ya funciona.
**`invoice_claims` NO se toca.**

## Alcance de esta sesión

**Dentro:**
- NC **parciales** — el caso canónico: se devuelve parte de una consulta.
- La NC entra en la cola como **ítem propio**, con la precondición de `§3`: si no
  existe la factura de esa consulta en Siigo, **bloquear fail-loud** ("emitá
  primero la factura"). Es precondición, no fallo.
- Tabla `credit_note_claims` con su propia idempotencia.
- **Alerta visible de vencimiento.**
- El caso de reversión total **posterior a la factura** (ver arriba).

**Fuera:**
- Reversión total previa a la factura: se queda como está (`ReversedConsultationError`).
- Tocar `invoice_claims`.
- Que la app escriba en Provet. **Sigue siendo read-only** — es la opción A del
  diseño `§2`, elegida porque el registro clínico debe ser correcto con
  independencia de la DIAN. El staff crea la NC con el botón nativo de Provet.
- H-15 (rate limiting) y H-17 (formas de pago): cerrado el segundo, el primero es
  otra sesión.

## Estado al empezar

- **H-16 cerrado (2026-09-21):** la pantalla de mapeo usa el catálogo maestro
  `GET /item/`. Ver `docs/DISENO_H16_CATALOGO.md`.
- **H-17 cerrado (2026-09-22):** cuatro formas de pago en
  `src/mappers/paymentMethods.ts`, documentadas en
  `01_PROJECT_REQUIREMENTS.md §1.2.1`.
- Baseline esperado tras mergear ambos: `tsc --noEmit` exit 0 ·
  **59 archivos / 984 tests** · `next build` exit 0.
  **Remídelo, no lo des por bueno.**

## Lo que NO se puede probar, y no es un fallo tuyo

**La validación DIAN no se puede ejercer.** Todos los tipos de documento del
sandbox de Siigo son `electronic_type: "NoElectronic"`, así que `stamp.send: true`
nunca dispara timbrado y **la forma real del `stamp` con CUFE no la ha visto nadie
en este proyecto**. Necesita la cuenta Siigo real de la clínica con resolución
DIAN activa.

Todo lo demás sí: detección de la NC en datos de Provet, cola, totales, payload
hacia Siigo, claims, idempotencia y la precondición. Constrúyelo y pruébalo contra
el sandbox; lo que queda para el final es una corrida, no una reescritura.

**Regla de clase A′ (`PROTOCOLO_HALLAZGOS.md`):** una medición contra el tenant
sandbox NO fija la semántica del de la clínica. No escribas "verificado" sobre algo
medido solo ahí.

## Protocolo — igual que siempre

1. Clonar fresco. Confirmar HEAD y medir el baseline **antes de tocar nada**.
2. Compuerta de evidencia de `PROTOCOLO_HALLAZGOS.md §1` antes de escribir
   cualquier guard nuevo.
3. TDD estricto: **fase roja confirmada** antes de cada fix, y mutación manual
   para probar que el test no es decorativo. Si escribes el código antes que el
   test, dilo y compénsalo con mutaciones.
4. Tras cada cambio, `tsc --noEmit` + `vitest run` **completo**, no solo el
   archivo tocado.
5. Gate final: `env -u NODE_ENV npx next build`.
   `npm run lint` es un alias de `tsc --noEmit`: correrlo no comprueba nada nuevo.
6. Entregar **ZIP + comandos exactos**. El push desde el agente está bloqueado
   (403, estructural). Jean mergea por PR de GitHub.

**Entrega en el Mac de Jean:** los ZIP se descargan a `~/Downloads` y **macOS los
extrae solo** — un paso de `unzip` falla porque el `.zip` ya no está. Se aplican
con `rsync -av --exclude '__MACOSX' ~/Downloads/<carpeta>/ .` desde la raíz del
repo, con la barra final obligatoria. El repo está en
`~/Proyects/Programing/fact_vet/fact_elect_vet`, **no** en `~/fact_elect_vet`.

**Documentación:** `PROJECT_STATE.md` y demás `.md` se entregan como **guión de
reemplazos anclados** que aborta sin escribir si un ancla no coincide, no como
archivo completo. La copia del agente se desfasa del `main` real, y sobrescribir
desde una base vieja ya costó una hora el 2026-09-17. Ver
`scripts/parche-docs-h16.py` como modelo.

## Cuatro leyes que costaron tiempo real

1. **Separador de secretos: `.`, nunca `$`.** `dotenv-expand` destruye cualquier
   valor con `$` al leer `.env.local`. Medido.
2. **Tras un `git checkout -b`, confirmar la rama** (`git rev-parse
   --abbrev-ref HEAD`) antes de comitear. Un `checkout -b` que falla no detiene el
   `commit` siguiente, y un `push` que dice *"Everything up-to-date"* justo
   después de comitear es una contradicción. Así se perdió una sesión entera.
3. **`rm -f tsconfig.tsbuildinfo`** antes de confiar en un `tsc --noEmit` que
   contradiga lo que se ve en el archivo.
4. **Verificar `tr -d '\000' < f | cmp -s - f`** tras escribir cualquier archivo.
   Un byte NUL literal vuelve el fuente binario para `grep`. Pasó tres veces el
   mismo día.

## Dos cosas sin verificar que encontré de paso — NO las des por ciertas

- **`01_PROJECT_REQUIREMENTS.md` cita `Resolución 000042 de 2020` y
  `Resolución 948`**, pero las fuentes consultadas el 2026-09-22 apuntan a la
  **Resolución 000165 de 2023** como la vigente. **No está confirmado.** Si C-19
  toca reglas DIAN, verifícalo antes de apoyarte en la cita vieja.
- **Si una factura se registra en RADIAN como título valor y se acepta (expresa o
  tácitamente), ya no se le pueden emitir notas crédito.** Improbable en una
  veterinaria, pero es un caso donde la NC deja de ser posible y el diseño no lo
  contempla.

## Pendientes externos — no bloquean esta sesión

- **Peter (Provet):** confirmar `partial_refund` · aplicar la plantilla de
  permisos a producción (ID 5904) y enviar credenciales.
  **Ojo:** el diseño eligió la opción A, donde la app **nunca llama** a
  `partial_refund`. Que ese permiso siga en la lista parece un resto de la opción
  B, descartada. Revísalo antes de tratarlo como bloqueante.
- **La dueña:** apagar `invoice-negative-amount` en su panel de Provet (§8.1) ·
  confirmar la decisión de §8.2 · credenciales de producción de Siigo/Provet.
- **`GET /paymentmethod/` da 403 y NO hace falta.** No lo pidas: la app no lee
  formas de pago de Provet (`01_PROJECT_REQUIREMENTS.md §1.2.1`).

## Modelo

**Opus 5 High.** No por el tamaño, sino por dónde está el riesgo: atomicidad de
`credit_note_claims`, idempotencia de una segunda emisión y documentos legales
ante la DIAN. Es exactamente la clase de error que compila, pasa los tests y es
falso — los tres gates no lo cazan.

El diseño ya está escrito y las decisiones cerradas, así que la ambigüedad es
baja; si durante la sesión resulta que el trabajo es mecánico, bajar a Sonnet 5
Medium es razonable. **La parte de claims y la alerta de vencimiento, no.**
