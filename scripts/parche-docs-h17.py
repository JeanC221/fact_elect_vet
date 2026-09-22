#!/usr/bin/env python3
"""
Parche de documentación — H-17 cerrado (2026-09-22).

Reemplazos ANCLADOS. Si alguno no aparece exactamente una vez, aborta SIN
escribir nada. Idempotente. Correr desde la raíz del repo, DESPUÉS de mergear
H-16 (uno de los anclajes vive en texto que introdujo aquel parche):

    python3 scripts/parche-docs-h17.py
    git diff -- '*.md'
"""

import pathlib
import sys

CENTINELA = ("PROJECT_STATE.md", "| **H-17** | ✅ **CERRADO 2026-09-22")

H17_VIEJO = "| **H-17** | **`FIXED_PROVET_PAYMENT_METHODS` está hardcodeado**"
H17_NUEVO = (
    "| **H-17** | ✅ **CERRADO 2026-09-22 — no era un resto de maqueta.** La lista "
    "es el vocabulario propio de la app para un dato que la recepcionista ELIGE en "
    "el drawer; nada se lee de Provet, así que el 403 de `GET /paymentmethod/` "
    "(permiso `Settings: Settings page`, otra clave más) **no bloquea nada y no hay "
    "que pedirlo**. Lo que sí faltaba: nadie había contrastado la lista con lo que "
    "la clínica cobra. La dueña confirmó el 2026-09-22 **cuatro** formas — Efectivo, "
    "Transferencia (cubre Nequi y Bancolombia: \"es lo mismo\"), Tarjeta Crédito y "
    "Tarjeta Débito — y se retiró `Nequi/Daviplata`, que se ofrecía sin que la "
    "clínica lo acepte con ese nombre. La lista sale de `page.tsx` a "
    "`src/mappers/paymentMethods.ts`, con test y procedencia, y queda documentada en "
    "`01_PROJECT_REQUIREMENTS.md §1.2.1`. **Abierto, sin decidir:** Provet registra "
    "su propio `payment_type` y la app lo ignora para preguntarle a la "
    "recepcionista; si eligen distinto, el documento DIAN y el registro clínico "
    "divergen en silencio. Historia previa: "
    "**`FIXED_PROVET_PAYMENT_METHODS` está hardcodeado**"
)

EV_ANCLA = "### 2.12 DESCARTADO (clase A) — `external_info` no existe en `/invoice/`"
EV_NUEVO = """### 2.11-quinquies OBSERVADO (clase A′) — El enum de `payment_type` publicado está INCOMPLETO

**Medido el 2026-09-22** con `scripts/medir-paymentmethod.ts` sobre los 33 pagos
del sandbox (`GET /invoicepayment/`, 200):

| `payment_type` | Enum publicado (`API_PROVET_CLOUD_GUIAS.md §1.6`) | Pagos |
|---|---|---|
| 0 | tarjeta | 8 |
| 1 | efectivo | 16 |
| 12 | factura de crédito | 5 |
| **16** | **no está en el enum** | 2 |
| **8** | **la guía dice que NO se acepta en ese endpoint** | 2 |

Dos contradicciones con la documentación capturada, no una: el `16` no aparece en
la lista publicada, y el `8` (prepago) figura como rechazado por
`POST /invoicepayment/` — pero existen dos pagos con ese valor. Leerlo y
escribirlo no son la misma operación, así que no es imposible; lo que sí es
seguro es que **el enum publicado no basta para interpretar datos existentes**.

**Consecuencia hoy: ninguna.** La app no lee `payment_type` (ver
`01_PROJECT_REQUIREMENTS.md §1.2.1`). Queda anotado para quien alguna vez quiera
derivar de Provet la forma de pago: **no tratar el enum como cerrado, y no
descartar un valor desconocido en silencio.**

**`GET /paymentmethod/` responde 403** en esta cuenta: pide `Settings: Settings
page`, una clave distinta de las tres concedidas el 2026-09-18. No se pide, no
hace falta. `invoicepayment` expone además un campo `payment_method` que apunta a
ese catálogo ilegible; sin el permiso, solo se puede ver su id.

""" + EV_ANCLA

PR_VIEJO = "| **H-17 — métodos de pago hardcodeados** | Hallazgo abierto, sin decidir |"
PR_NUEVO = "| **H-17 — métodos de pago hardcodeados** | ✅ **CERRADO el 2026-09-22** — ver `PROJECT_STATE.md` y `01_PROJECT_REQUIREMENTS.md §1.2.1` |"

CAMBIOS = [
    ("PROJECT_STATE.md", "fila H-17", H17_VIEJO, H17_NUEVO),
    ("EVIDENCIA_APIS.md", "§2.11-quinquies antes de §2.12", EV_ANCLA, EV_NUEVO),
    ("prompt_sesion_18.md", "fila H-17 del backlog", PR_VIEJO, PR_NUEVO),
]


def main() -> int:
    ruta_c, texto_c = CENTINELA
    if not pathlib.Path(ruta_c).exists():
        print(f"ERROR: no encuentro {ruta_c}. Corre esto desde la raíz del repo.")
        return 1
    if texto_c in pathlib.Path(ruta_c).read_text(encoding="utf-8"):
        print("Ya está aplicado (centinela H-17 presente). No se escribió nada.")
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
        print("\n¿Mergeaste H-16 primero? Si sí, pega las líneas reales y se reajusta el ancla.")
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
