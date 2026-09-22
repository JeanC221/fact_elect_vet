#!/usr/bin/env python3
"""
Parche de documentación — H-16 cerrado (2026-09-21).

Reemplazos ANCLADOS sobre PROJECT_STATE.md, EVIDENCIA_APIS.md y
prompt_sesion_18.md tal como quedaron en `main` tras el PR de docs del
2026-09-18. Si un ancla no aparece exactamente una vez, aborta SIN escribir
ningún archivo. Idempotente: si ya está aplicado, no hace nada.

Correr desde la raíz del repo:

    python3 scripts/parche-docs-h16.py
    git diff -- '*.md'
"""

import pathlib
import sys

CENTINELA = ("PROJECT_STATE.md", "| **H-16** | ✅ **CERRADO 2026-09-21")

H16_VIEJO = "| **H-16** | **El permiso de catálogo está concedido y el consumidor no existe.**"
H16_NUEVO = (
    "| **H-16** | ✅ **CERRADO 2026-09-21.** La pantalla de mapeo usa el catálogo "
    "maestro `GET /item/` (una llamada, no siete: `/item/` es la base polimórfica "
    "de los seis tipos, medido en `EVIDENCIA_APIS.md §2.11-quater`), más los "
    "`ROW-` de la cola marcados como \"Sin ítem en Provet\"; archivados y ocultos "
    "se muestran con distintivo. **Cero migración:** la clave `provetCode` guarda "
    "el id del item, el mismo espacio que `/item/`. **Cierra un defecto que "
    "estaba ahí desde siempre:** `reconcileMapping` borraba sin aviso el mapeo de "
    "todo ítem no facturado dentro de `PROVET_SYNC_WINDOW_DAYS`. Al implementar "
    "aparecieron dos más, también cerrados: el catálogo caído reabría ese borrado "
    "por la puerta del error (`preserveSavedCodes`), y elegir producto para un "
    "ítem ausente del mapeo guardado era un no-op silencioso (`setItemMapping`). "
    "Diseño en `docs/DISENO_H16_CATALOGO.md`. Historia previa: "
    "**El permiso de catálogo está concedido y el consumidor no existe.**"
)

EV_ANCLA = "### 2.12 DESCARTADO (clase A) — `external_info` no existe en `/invoice/`"
EV_NUEVO = """### 2.11-quater OBSERVADO (clase A′) — `/item/` es la unión exacta de los seis catálogos por tipo

**Medido el 2026-09-18** con `scripts/medir-catalogo-item.ts`, sandbox 9174.

| | por `id` | por `name` normalizado |
|---|---|---|
| En `/item/` y no en los tipos | **0** | **0** |
| En los tipos y no en `/item/` | **0** | **0** |

176 registros en `/item/`; 53 + 82 + 36 + 3 + 2 + 0 = 176 entre los tipos. **No
son conjuntos equivalentes: son las mismas filas.** Los siete endpoints exponen
`polymorphic_ctype` y `type_code` — herencia polimórfica, con `/item/` como tabla
base y los tipos como subclases sobre el mismo espacio de ids. Consecuencia: **una
llamada a `/item/` cubre el catálogo** y `type_code` clasifica cada fila sin
llamar a los otros seis. Es lo que usa H-16.

**No fija:**

- **`/laboratoryanalysispanel/` tenía 0 registros.** La unión está medida para
  cinco de los seis tipos; que los paneles vivan en `/item/` es inferencia desde
  `polymorphic_ctype`. Se comprueba en producción comparando el conteo de
  `/item/` con la suma de los tipos.
- **`/item/` no trae los campos de subclase** (`active_substance`,
  `is_antibiotic`, `dispense_fee`, `unit`, `manufacturer`,
  `minimum_dosage_units`…). Para mapear a Siigo no hacen falta.
- Es sandbox: clase A′.

""" + EV_ANCLA

PR_VIEJO = "| **H-16 — consumidor del catálogo maestro** | **Desbloqueado el 2026-09-18**, sin empezar |"
PR_NUEVO = "| **H-16 — consumidor del catálogo maestro** | ✅ **CERRADO el 2026-09-21** — ver `PROJECT_STATE.md` y `docs/DISENO_H16_CATALOGO.md` |"

CAMBIOS = [
    ("PROJECT_STATE.md", "fila H-16", H16_VIEJO, H16_NUEVO),
    ("EVIDENCIA_APIS.md", "§2.11-quater antes de §2.12", EV_ANCLA, EV_NUEVO),
    ("prompt_sesion_18.md", "fila H-16 del backlog", PR_VIEJO, PR_NUEVO),
]


def main() -> int:
    ruta_c, texto_c = CENTINELA
    if not pathlib.Path(ruta_c).exists():
        print(f"ERROR: no encuentro {ruta_c}. Corre esto desde la raíz del repo.")
        return 1
    if texto_c in pathlib.Path(ruta_c).read_text(encoding="utf-8"):
        print("Ya está aplicado (centinela H-16 presente). No se escribió nada.")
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
        print("\nTu main no coincide con la base de este parche. No lo fuerces: pega las líneas reales.")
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
