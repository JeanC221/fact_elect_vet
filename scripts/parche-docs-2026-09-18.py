#!/usr/bin/env python3
"""
Parche de documentación — 2026-09-18.

Aplica a `PROJECT_STATE.md` los cambios derivados de lo medido el 17 y el 18 de
septiembre. Se entrega como guión de reemplazos ANCLADOS en vez de como archivo
completo por una razón concreta: la copia del repo desde la que se redactó está
en `1593031` (sesión 15) y el `main` real está en `e46a6e1`. Sobrescribir el
archivo entero desde una base desfasada es exactamente el incidente que costó
una hora el 2026-09-17.

Cada reemplazo lleva `assert`. Si un ancla no aparece — porque tu `main` dice
otra cosa — el guión **aborta sin escribir nada** y te dice cuál falló. No hay
escritura parcial: se construye el texto completo en memoria y se vuelca al
final. Fail-loud, igual que el resto del sistema.

Correr desde la raíz del repo:

    python3 scripts/parche-docs-2026-09-18.py

Y después, obligatorio:

    git diff PROJECT_STATE.md
"""

import pathlib
import sys

RUTA = pathlib.Path("PROJECT_STATE.md")

# (descripción, texto viejo, texto nuevo)
REEMPLAZOS: list[tuple[str, str, str]] = []


def rep(desc: str, viejo: str, nuevo: str) -> None:
    REEMPLAZOS.append((desc, viejo, nuevo))


# ---------------------------------------------------------------------------
# 1. Separador del hash: `$` -> `.`  (tres apariciones, idénticas)
# ---------------------------------------------------------------------------
# Las tres describen el formato almacenado con el separador viejo. dotenv-expand
# lo destruye al leer `.env.local`; se cambió a `.` el 2026-09-17.
rep(
    "formato de hash, mención 1 (resumen de A-3/D1)",
    "autodescriptivo `scrypt$N$r$p$sal$derivada`. Las dos van juntas a propósito —",
    "autodescriptivo `scrypt.N.r.p.sal.derivada` (separador PUNTO, ver abajo).\n"
    "Las dos van juntas a propósito —",
)

rep(
    "formato de hash, mención 2 (Completed Task D1)",
    "    `scrypt$N$r$p$sal$derivada`: los parámetros viajan con cada hash, así que",
    "    `scrypt.N.r.p.sal.derivada`: los parámetros viajan con cada hash, así que",
)

rep(
    "formato de hash, mención 3 (backlog D1)",
    "  `scrypt$N$r$p$sal$derivada`, así que subir el factor de trabajo más adelante",
    "  `scrypt.N.r.p.sal.derivada`, así que subir el factor de trabajo más adelante",
)

# ---------------------------------------------------------------------------
# 2. Conteo de tests — medido, no recordado
# ---------------------------------------------------------------------------
# 946 era el conteo antes del arreglo del separador, que añadió los tests de
# `describeStoredHash`. Medido con `npx vitest run` el 2026-09-18: 55/952.
rep(
    "conteo de tests en Verification",
    "  `npx vitest run` ✅ **55 files / 946 tests** (903 → 946, +43) |",
    "  `npx vitest run` ✅ **55 files / 952 tests** (903 → 952, +49) |",
)

# ---------------------------------------------------------------------------
# 3. D1 ya no bloquea el despliegue — se desplegó
# ---------------------------------------------------------------------------
rep(
    "pendiente operativo de D1 (ya no bloquea)",
    """  **⚠️ Pendiente operativo que BLOQUEA el despliegue:** hay que regenerar
  `ADMIN_PASSWORD_HASH` y `EMPLOYEE_PASSWORD_HASH` con
  `scripts/gen-password-hash.ts` **antes** de desplegar, o nadie puede entrar.
  Ver `## Last Update` para el procedimiento exacto.""",
    """  **✅ Desplegado el 2026-09-17.** Los dos hashes se regeneraron con
  `scripts/gen-password-hash.ts`, se rotó `JWT_SECRET` y se cambiaron las
  contraseñas subyacentes. Login verificado en local y en producción. El camino
  hasta ahí no fue limpio: ver **"Incidente de despliegue"** en
  `## Last Update`, que es de donde salen las tres leyes nuevas del
  proyecto.""",
)

# ---------------------------------------------------------------------------
# 4. T-5 cerrado — Provet concedió los tres permisos
# ---------------------------------------------------------------------------
T5_VIEJO = (
    "| **T-5** | **CORREGIDO 2026-09-16 — son TRES permisos con clave exacta, "
    "no uno.**"
)
T5_NUEVO = (
    "| **T-5** | ✅ **CERRADO 2026-09-18 — Provet concedió los tres permisos.** "
    "Medido contra el sandbox (Provet Cloud ID 9174) con "
    "`scripts/verificar-permisos-provet.ts` y `scripts/verificar-lock-date.ts`: "
    "los 7 catálogos responden **200** (`/item/` con 176 registros), "
    "`GET /settings/department/` responde **200** (ids 1 y 3) y "
    "`financial_period_lock_date` es legible en lista y detalle. Evidencia en "
    "`EVIDENCIA_APIS.md §2.11-bis`. **Dos cosas siguen abiertas y NO son este "
    "ítem:** producción (ID 5904) no está medida — es otra plantilla, no hay "
    "credenciales — y `partial_refund` no se verificó a propósito, porque "
    "llamarlo crearía una reversión real; esa confirmación se pide por escrito. "
    "**Y el permiso no es el consumidor:** ningún archivo de `src/` llama a esos "
    "7 endpoints, ver H-16. Historia previa, que se conserva porque nombra las "
    "claves exactas: **CORREGIDO 2026-09-16 — son TRES permisos con clave "
    "exacta, no uno.**"
)
rep("fila T-5 (cerrada)", T5_VIEJO, T5_NUEVO)

# ---------------------------------------------------------------------------
# 5. Dos hallazgos nuevos — se insertan justo después de la tabla T-1..T-6
# ---------------------------------------------------------------------------
ANCLA_TRAS_TABLA = (
    "| **T-6** | ¿Se anula alguna vez desde Provet? P-6 puede responderlo sin "
    "preguntar | Dueña |\n"
)

HALLAZGOS_NUEVOS = ANCLA_TRAS_TABLA + """
### Hallazgos abiertos el 2026-09-18

| # | Qué | Evidencia |
|---|---|---|
| **H-15** | **La cola degrada la latencia de forma monótona: 3,8 s → 44 s.** Observado en `npm run dev` con la cola abierta, sin cambiar consulta ni volumen. Cada refresco (20 s, `NEXT_PUBLIC_QUEUE_POLL_MS`) dispara 7 endpoints con `page_size=1000`, y el peso documentado es `ceil(page_size / default_page_size)` = **20 peticiones por llamada** contra un límite de 60/min por endpoint. **La latencia está medida; la causa es hipótesis** — no se capturaron los 429 ni las cabeceras de rate limit. **Antes de tocar `page_size` hay que medir el `default_page_size` real por endpoint**; el 50 es documentado, no medido. Cambiarlo sin eso es adivinar | `EVIDENCIA_APIS.md §2.4` |
| **H-16** | **El permiso de catálogo está concedido y el consumidor no existe.** Ningún archivo de `src/` llama a `/item/`, `/medicine/`, `/procedure/`, `/supply/`, `/food/`, `/laboratoryanalysis/` ni `/laboratoryanalysispanel/` (verificado por `grep` el 2026-09-17). La pantalla de mapeo deriva los ítems de `data.rows[].items` de `/api/consultations`, o sea **solo lo facturado dentro de `PROVET_SYNC_WINDOW_DAYS`** — 176 ítems en el catálogo del sandbox frente a los pocos que caen en la ventana. T-5 se pidió para arreglar esto y se pidió **antes** de que existiera el código que lo usa; el ítem faltaba en el backlog. **Candidato a delegar**: es mecánico y los tres gates lo validan | `EVIDENCIA_APIS.md §2.3`, §2.11-bis |
| **H-17** | **`FIXED_PROVET_PAYMENT_METHODS` está hardcodeado** en `src/app/settings/mapping/page.tsx` como array literal de cinco cadenas (`Efectivo`, `Tarjeta Crédito`, `Tarjeta Débito`, `Transferencia`, `Nequi/Daviplata`). No viene de ninguna API. **Sin decidir**: si es una lista deliberada del lado Provet (el enum real de `invoicepayment.payment_type` tiene 14 valores documentados) o un resto de maqueta que sobrevivió. Contrastar contra la regla del proyecto sobre valores inventados antes de tocarlo | `API_PROVET_CLOUD_GUIAS.md §1.6` |
"""

rep("hallazgos H-15/H-16/H-17 tras la tabla de bloqueantes", ANCLA_TRAS_TABLA, HALLAZGOS_NUEVOS)

# ---------------------------------------------------------------------------
# 6. Incidente de despliegue + las tres leyes — se insertan al abrir Last Update
# ---------------------------------------------------------------------------
ANCLA_LAST_UPDATE = "## Last Update\n"

INCIDENTE = """## Last Update

### Incidente de despliegue del 2026-09-17 — y las tres leyes que dejó

La entrega de A-3 + D1 llegó a producción, pero no a la primera. Se documenta
porque cada tropiezo dejó una regla reutilizable, y porque el patrón — un fallo
que se presenta como otra cosa — es el que más tiempo cuesta.

**1. El separador `$` del hash lo destruye `dotenv-expand`.** Next carga
`.env.local` con dotenv + dotenv-expand, que interpreta `$loQueSea` dentro de un
valor como referencia a variable y la sustituye por vacío. Un hash
`scrypt$16384$8$1$sal$derivada` llegaba a `process.env` como un único segmento
corrupto, **con comillas dobles, con simples y sin comillas por igual**. Medido,
no supuesto. Se cambió el separador a `.`, que no está en el alfabeto base64url.
Y como el fallo se presentaba al usuario como "el correo o la contraseña son
incorrectos", se añadió `describeStoredHash()`: ahora un valor inservible se
reporta como **fallo de despliegue** con la causa nombrada en el log del
servidor, no como contraseña mal escrita. Esa hora se perdió buscando un typo en
una contraseña que era correcta.

**2. Un `git checkout -b` que falla no detiene lo que viene después.** El
`checkout -b sesion17-a3-d1` falló con *"a branch named ... already exists"* (la
rama existía, vacía, de antes). El `git add -A && git commit` siguiente se
ejecutó igual y comiteó todo en **`main` local**. El `git push -u origin
sesion17-a3-d1` posterior reportó *"Everything up-to-date"* — porque empujaba la
rama vacía preexistente, no la que tenía el commit. Resultado: la sesión entera
parecía entregada y no estaba en ninguna parte del remoto.
**Ley: después de un `checkout -b`, confirmar la rama antes de comitear.**
`git rev-parse --abbrev-ref HEAD`. Y leer la salida de `push`: "Everything
up-to-date" justo después de comitear es una contradicción, no una confirmación.

**3. `tsc --noEmit` puede servir errores caducados.** `tsconfig.json` tiene
`"incremental": true`, así que `tsconfig.tsbuildinfo` cachea. Durante el
incidente, `tsc` reportó *"Module has no exported member 'verifySignedToken'"*
sobre un árbol donde el símbolo sí existía.
**Ley: `rm -f tsconfig.tsbuildinfo` antes de confiar en un `tsc --noEmit`** que
contradiga lo que se ve en el archivo.

**4. Un byte NUL literal en un fuente lo vuelve binario para `grep`.** Escribir
`\\u0000` como separador y que aterrice como byte real pasó **tres veces** el
mismo día: en `auth.ts` y dos veces al documentar el propio incidente. `grep`
deja de encontrar el archivo y el síntoma no se parece a la causa.
**Ley: tras escribir cualquier archivo, verificar
`tr -d '\\000' < f | cmp -s - f`.** En `auth.ts` la clave de caché pasó a ser
`JSON.stringify([secret, role, hash])`, que no necesita separador de control.

**Higiene, sin eufemismo:** durante el incidente se pegaron en el chat el
`JWT_SECRET` real y las dos contraseñas en claro. Se rotó el secreto, se
regeneraron los hashes y **se cambiaron las contraseñas** — regenerar un hash de
la misma contraseña no cambia la contraseña. La regla de no pegar credenciales
en el chat sigue donde estaba; esta vez costó una rotación completa.

"""

rep("incidente de despliegue al abrir Last Update", ANCLA_LAST_UPDATE, INCIDENTE)


def main() -> int:
    if not RUTA.exists():
        print(f"ERROR: no encuentro {RUTA}. Corre esto desde la raíz del repo.")
        return 1

    texto = RUTA.read_text(encoding="utf-8")

    # Centinela de idempotencia. Dos de los reemplazos son INSERCIONES cuyo
    # ancla sigue presente después de aplicarlas (la fila T-6 y el encabezado
    # `## Last Update`), así que una segunda pasada los duplicaría. El bloque
    # `assert` de abajo ya aborta la corrida entera, pero depende de que fallen
    # los otros anclajes: eso es una salvaguarda accidental, no un diseño.
    # Este centinela lo hace explícito.
    if "T-5** | ✅ **CERRADO 2026-09-18" in texto:
        print("Ya está aplicado (centinela T-5 presente). No se escribió nada.")
        return 0

    original = texto
    fallos: list[str] = []

    for desc, viejo, nuevo in REEMPLAZOS:
        veces = texto.count(viejo)
        if veces != 1:
            fallos.append(f"  [{desc}] el ancla aparece {veces} veces, se esperaba 1")
            continue
        texto = texto.replace(viejo, nuevo, 1)

    if fallos:
        print("ABORTADO — no se escribió nada.\n")
        if len(fallos) == len(REEMPLAZOS):
            print(
                "NINGÚN ancla coincidió. Lo más probable es que el parche YA esté\n"
                "aplicado — compruébalo con:  grep -c 'T-5.*CERRADO' PROJECT_STATE.md\n"
                "Si da 1, no hay nada que hacer."
            )
            return 1
        print("Anclas que no coinciden con tu PROJECT_STATE.md:")
        print("\n".join(fallos))
        print(
            "\nEso significa que tu `main` dice algo distinto de la copia desde la\n"
            "que se redactó el parche. NO lo fuerces: pega aquí las líneas reales\n"
            "y se reajusta el ancla."
        )
        return 1

    if "\0" in texto:
        print("ABORTADO — el resultado contiene un byte NUL. No se escribió nada.")
        return 1

    if texto == original:
        print("Nada que cambiar: el archivo ya está parcheado.")
        return 0

    RUTA.write_text(texto, encoding="utf-8")
    print(f"OK — {len(REEMPLAZOS)} reemplazos aplicados a {RUTA}.")
    print("\nAhora, obligatorio:  git diff PROJECT_STATE.md")
    return 0


if __name__ == "__main__":
    sys.exit(main())
