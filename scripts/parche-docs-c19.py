#!/usr/bin/env python3
"""
Parche de documentación — C-19 (notas crédito parciales), sesión 19, 2026-09-22.

Reemplazos ANCLADOS. Si alguno no aparece exactamente una vez, aborta SIN
escribir nada. Idempotente (centinela). Correr desde la raíz del repo:

    python3 scripts/parche-docs-c19.py
    git diff -- '*.md'
"""

import pathlib
import sys

CENTINELA = ("PROJECT_STATE.md", "### Resolved — sesión 19, C-19")

# --- PROJECT_STATE.md: fila C-19 ------------------------------------------------
C19_VIEJO = "| **C-19** | **NUEVO 2026-09-16 (sesión 11) — emisión automática de notas crédito. DISEÑO ESCRITO, NO IMPLEMENTADO: `docs/DISENO_NOTA_CREDITO.md`.**"
C19_NUEVO = (
    "| **C-19** | ✅ **IMPLEMENTADO 2026-09-22 (sesión 19) — ver `### Resolved — sesión 19, C-19`. "
    "Pendiente: la corrida real contra la cuenta Siigo de la clínica (la validación DIAN no se "
    "puede ejercer en el sandbox) y la confirmación de la dueña sobre §8.2.** Historia previa: "
    "**NUEVO 2026-09-16 (sesión 11) — emisión automática de notas crédito. DISEÑO ESCRITO, NO IMPLEMENTADO: `docs/DISENO_NOTA_CREDITO.md`.**"
)

# --- PROJECT_STATE.md: sección Resolved ------------------------------------------
LAST_ANCLA = "\n## Last Update\n"
RESOLVED = """
### Resolved — sesión 19, C-19 (notas crédito parciales, 2026-09-22)

**Baseline medido al empezar** (clon fresco, HEAD `c08ef69`): `tsc` 0 · 59 archivos /
984 tests · `next build` 0 — coincidía con el prompt. **Al cerrar:** `tsc` 0 · 66 archivos /
1139 tests · `next build` 0.

**Decisiones de §8 aplicadas tal como se cerraron** (§8.2 decidido por Jean, **pendiente de
confirmar con la dueña**; §8.3 aceptado con la alerta dentro del alcance; tabla nueva,
`invoice_claims` sin tocar). Dos decisiones nuevas de Jean en la sesión, abajo.

**Qué se construyó**
- `credited_invoicerow` leído en `provetInvoiceRowRawSchema` (clave ausente → `null`).
- `src/mappers/partialCreditNote.ts`: `analyzeProvetCreditNote` (parcial / total / inválida,
  con los guards de diseño §6) y `toPartialCreditNotePayload` (signo cambiado solo en la
  frontera: `|sum_total / quantity|`, nunca recalculado). `toCreditNotePayload` (C-10) no
  se tocó.
- `credit_note_claims` (tabla nueva; SQL en `docs/SQL_C19_credit_note_claims.sql`, **añade
  `amount_cents`** respecto del diseño) y `src/services/creditNoteClaims.ts`.
- Cola de NC como ítem propio: `GET /api/credit-note-queue` + `buildCreditNoteQueue`
  (precondición "emita primero la factura", fail-loud), panel "Notas crédito pendientes"
  y drawer con los seis motivos DIAN (2 deshabilitado en parcial). Emisión:
  `POST /api/partial-credit-notes`, que **re-deriva la NC desde Provet** y exige que el
  payload coincida al centavo (mismo criterio que C-12).
- **Alerta de vencimiento:** visible desde el día 0; `VENCIDA` a los **3 días hábiles**
  (lun–vie, calendario de Bogotá, festivos contados como hábiles → solo puede adelantarse),
  configurable con `CREDIT_NOTE_ALERT_BUSINESS_DAYS`. Fecha desconocida → vencida.
  La cola se lee **sin ventana**: una NC cuya factura emitió la app no desaparece nunca por
  antigüedad.
- Panel admin: `/api/credit-note-claims` (admin-only en `proxy.ts`), `resolved` no liberable.

**Decisión nueva 1 (Jean, 2026-09-22) — guards cruzados con C-10.** La reversión total
posterior a la factura **ya tenía camino**: detector H-14 + botón Anular (C-10) vía
`invoice_claims`. Con dos rutas y dos tablas sin verse, una NC parcial más un Anular
acreditaban más de lo facturado. Resolución: la total posterior va **solo** por C-10 (la cola
la muestra como "Reversión total → Anular"); la cola nueva emite **solo parciales**. Ambas
adquisiciones toman `SELECT … FROM invoice_claims … FOR UPDATE` como mutex compartido
(lectura con lock, **la tabla y su `ON CONFLICT` no cambian**); `acquireAnnulmentClaim` pasa a
transacción y rechaza (`AnnulmentBlockedByCreditNoteError`, 409
`annulment_blocked_by_credit_note`) si hay una NC parcial `pending/resolved/unknown` sobre la
factura. Tope acumulado por factura en `credit_note_claims`. H-14 deja de listar NC que ya
tienen claim.

**Medido contra Postgres 16 real** (`scripts/verificar-lock-nc.ts`, código de producción,
latencia aleatoria inyectada, 60 y 100 iteraciones): con el lock, 0 carreras perdidas en
(A) dos NC que exceden la factura, (B) NC parcial vs Anular, (C) misma NC dos veces. **Sin el
`FOR UPDATE`: A 51/60 y B 60/60 dejan pasar a los dos.** Un fake no podía probar esto.

**Decisión nueva 2 (Jean, 2026-09-22) — §8.2 no estaba cubierto.** Tras C-18(a) las filas de
una NC nativa no entran en `items`, así que C-16 (`Σ items == 0`) ya no veía la reversión
total. Medido: consulta #10 (24.11 + NC −24.11) daba `fullyReversed: false,
hasCreditNote: true`, y con el checkbox se emitía la bruta de 24.11 — justo lo que §8.2
decidió no hacer. Cerrado con `findFullReversal` (una NC total, o parciales que suman la
factura) en la cola (`fullyReversed`) y server-side en `POST /api/invoices` (409
`consultation_fully_reversed`, también con `netConfirmed`). Cuesta una llamada filtrada a
`/invoicerow/` por emisión **solo** cuando hay NC.

**Compuerta de evidencia (PROTOCOLO_HALLAZGOS §1)**
1. Documentado: sí — `partial_refund/` y `credited_invoicerow` (`API_PROVET_CLOUD_GUIAS.md §1.4`),
   signo negativo (§1.5).
2. Nativo: se usa `credited_invoicerow`; nada se infiere del signo.
3. ¿Forma de la clínica?: NC parcial nativa, sí. Signos mezclados, NC positiva y abono que
   excede su línea son artefactos del §3 → **se bloquean, no se modelan**.
4. Radio: los guards nuevos bloquean **solo la NC** (visible en la cola), nunca la factura. El
   único guard nuevo en la ruta de la factura es el de §8.2, y bloquea exactamente lo decidido.

**TDD y mutación.** Fase roja confirmada antes de cada implementación, salvo
`creditNoteClaims.ts` (código antes que test — declarado y compensado con mutación). **70
mutantes manuales** en total; 6 sobrevivieron la primera pasada (uno era una sustitución mal
aplicada al comentario) y forzaron tests más fuertes: carrera en el `ON CONFLICT`, filtro por
factura en el tope, día de Bogotá vs UTC, línea extra en el payload. Todos muertos al cierre. La fase roja del schema cazó un defecto real: `rel`
(`z.coerce.string()`) convierte una clave **ausente** en el string `"undefined"`.

**No verificado — no escribir "verificado" sobre esto (clase A′)**
- Timbrado DIAN real: el sandbox es `NoElectronic`. La forma del `stamp`/CUDE de una NC sigue
  sin verse.
- Forma real de `credited_invoicerow` en una NC creada con el botón nativo en la cuenta de la
  clínica: documentada y observada como URI, nunca medida en una NC nativa real.
- Si Siigo acepta motivo 1/3/4/5/6 con NC referenciada parcial sin reparos: no ejercido.
- `invoice_date`/`created` en `/invoice/`: no declarados en el schema; se leen defensivamente.
- Reconciliación automática de una NC parcial ambigua: **no se intenta** (Siigo lista NC por
  factura y una factura puede tener varias); queda `unknown`, visible en el panel admin.

**Hallazgos registrados, no resueltos**
- `rel` en `provetApi.ts`: toda relación ausente se lee como `"undefined"`. Solo se corrigió
  para `credited_invoicerow`.
- La ventana de aceptación del Decreto 1074 **no aplica a ventas de contado** (la aceptación
  tácita exige venta a crédito + eventos del comprador + registro del emisor; Siigo). La
  clínica cobra de contado (H-17), así que el umbral de la alerta es decisión de negocio, no
  plazo legal. Mismo motivo para no escribir un guard contra el rechazo por aceptación: no se
  conoce el código de error.

**Orden de despliegue — obligatorio:** correr `docs/SQL_C19_credit_note_claims.sql` en
Supabase **antes** de desplegar. Desde este código, Anular (C-10) consulta la tabla nueva.
"""

# --- docs/DISENO_NOTA_CREDITO.md ----------------------------------------------------
DIS_ESTADO_VIEJO = "> **Estado: PROPUESTA DE DISEÑO. No implementado. No es fuente de verdad de\n> estado.**"
DIS_ESTADO_NUEVO = (
    "> **Estado: IMPLEMENTADO 2026-09-22 (sesión 19) — ver `PROJECT_STATE.md` →\n"
    "> `### Resolved — sesión 19, C-19` para lo que cambió respecto de este diseño\n"
    "> (guards cruzados con C-10, `amount_cents`, cierre de §8.2).** Texto original:\n"
    "> **Estado: PROPUESTA DE DISEÑO. No implementado. No es fuente de verdad de\n> estado.**"
)
DIS_SQL_VIEJO = "  dian_reason             smallint NOT NULL,\n  idempotency_key         text NOT NULL,\n"
DIS_SQL_NUEVO = (
    "  dian_reason             smallint NOT NULL,\n  idempotency_key         text NOT NULL,\n"
    "  -- sesión 19: añadido amount_cents (tope acumulado). SQL vigente:\n"
    "  -- docs/SQL_C19_credit_note_claims.sql\n"
)
DIS_8_VIEJO = "## 8. Decisiones abiertas — bloquean la implementación"
DIS_8_NUEVO = (
    "## 8. Decisiones — CERRADAS el 2026-09-22 (ver `prompt_sesion_19.md` y `PROJECT_STATE.md`)\n\n"
    "> §8.2 lo decidió Jean, **pendiente de confirmar con la dueña**. La reversión total\n"
    "> **posterior** a la factura va por Anular (C-10); la previa no emite nada, y desde la\n"
    "> sesión 19 eso se hace cumplir también para NC nativas (`findFullReversal`).\n\n"
    "Texto original de la sección:"
)

# --- PROTOCOLO_HALLAZGOS.md §5.2 ----------------------------------------------------
PH8_VIEJO = "| 8 | **NC parcial** |"
PH8_NUEVO = "| 8 | ✅ **NC parcial** — implementada 2026-09-22 (C-19) |"
PH2_VIEJO = "| 2 | **`credited_invoicerow`** |"
PH2_NUEVO = "| 2 | ✅ **`credited_invoicerow`** — leído desde 2026-09-22 (C-19) |"

CAMBIOS = [
    ("PROJECT_STATE.md", "fila C-19", C19_VIEJO, C19_NUEVO),
    ("PROJECT_STATE.md", "Resolved sesión 19 antes de ## Last Update", LAST_ANCLA, RESOLVED + LAST_ANCLA),
    ("docs/DISENO_NOTA_CREDITO.md", "estado", DIS_ESTADO_VIEJO, DIS_ESTADO_NUEVO),
    ("docs/DISENO_NOTA_CREDITO.md", "SQL §4", DIS_SQL_VIEJO, DIS_SQL_NUEVO),
    ("docs/DISENO_NOTA_CREDITO.md", "§8", DIS_8_VIEJO, DIS_8_NUEVO),
    ("PROTOCOLO_HALLAZGOS.md", "§5.2 fila 8", PH8_VIEJO, PH8_NUEVO),
    ("PROTOCOLO_HALLAZGOS.md", "§5.2 fila 2", PH2_VIEJO, PH2_NUEVO),
]


def main() -> int:
    ruta_c, texto_c = CENTINELA
    if not pathlib.Path(ruta_c).exists():
        print(f"ERROR: no encuentro {ruta_c}. Corre esto desde la raíz del repo.")
        return 1
    if texto_c in pathlib.Path(ruta_c).read_text(encoding="utf-8"):
        print("Ya está aplicado (centinela C-19 presente). No se escribió nada.")
        return 0

    textos: dict[str, str] = {}
    fallos: list[str] = []
    for ruta, desc, viejo, nuevo in CAMBIOS:
        p = pathlib.Path(ruta)
        if not p.exists():
            fallos.append(f"  [{ruta}] no existe")
            continue
        t = textos.get(ruta) or p.read_text(encoding="utf-8")
        n = t.count(viejo)
        if n != 1:
            fallos.append(f"  [{ruta} · {desc}] el ancla aparece {n} veces, se esperaba 1")
            continue
        textos[ruta] = t.replace(viejo, nuevo, 1)

    if fallos:
        print("ABORTADO — no se escribió ningún archivo.\n")
        print("\n".join(fallos))
        print("\nPega las líneas reales y se reajusta el ancla.")
        return 1

    for ruta, t in textos.items():
        if "\0" in t:
            print(f"ABORTADO — {ruta} contendría un byte NUL. No se escribió nada.")
            return 1
    for ruta, t in textos.items():
        pathlib.Path(ruta).write_text(t, encoding="utf-8")
    print(f"OK — {len(CAMBIOS)} reemplazos en {len(textos)} archivos.")
    print("\nAhora:  git diff -- '*.md'")
    return 0


if __name__ == "__main__":
    sys.exit(main())
