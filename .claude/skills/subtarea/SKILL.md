---
name: subtarea
description: Ejecuta una microtarea del plan A2 (factura a crédito con abono posterior). Uso — /subtarea T4. Lee el plan, comprueba dependencias y modelo, hace tests primero, corre los gates, actualiza el estado y hace commit y push.
argument-hint: T0…T11
---

# /subtarea $ARGUMENTS

Ejecuta **solo** la microtarea `$ARGUMENTS` de `docs/PLAN_A2_FACTURA_CREDITO.md`. La sesión empieza sin contexto
(viene de `/clear`): todo lo que necesitas está en el repo. El plan está **aprobado por Jean (2026-11-12)**, con los
defaults de su sección «Preguntas abiertas».

Si `$ARGUMENTS` está vacío o no es `T0`…`T11`: muestra la tabla de estado del plan (§«Estado de ejecución»), di cuál
es la siguiente tarea pendiente y detente.

## 1. Leer (solo lo que aplica)

1. `docs/PLAN_A2_FACTURA_CREDITO.md`: §0.2, la fila de `$ARGUMENTS` en la «Tabla final de microtareas», su fila en §7
   (tests) y las secciones que esa fila cita (§2 config, §3 emisión, §4 persistencia, §5 bloqueo, §6 UI, §9 sondas).
2. `docs/PROJECT_STATE.md` → `## Last Update` y el bloque `### Resolved — P4/A2` si existe.
3. Lo que `.claude/CLAUDE.md` §Sources pida para esta tarea. Guard nuevo ⇒ `docs/proyecto/PROTOCOLO_HALLAZGOS.md`.
   UI ⇒ `docs/proyecto/UI_UX_DESIGN_SPEC.md`. Código Next.js ⇒ `node_modules/next/dist/docs/`.
4. `git show c78c9d4` solo como referencia en T2 y T5. No se restaura ese commit.

## 2. Comprobar antes de tocar nada

Detente y dilo en una línea si alguna falla:

| Comprobación | Cómo |
| :--- | :--- |
| Rama | `git branch --show-current` = `claude/great-ride-8ekqyr`, árbol limpio, al día con `origin` |
| Dependencias | En «Estado de ejecución» del plan, todas las tareas anteriores del orden de §12 están ✅ (T10 solo necesita T1) |
| Modelo | El de la sesión coincide con la columna «Modelo» de la tarea. Si es **inferior** al declarado, detente. Si es superior, sigue y dilo |
| SQL a mano | T2 y T3: pregunta a Jean si ya corrió `docs/sql/SQL_P4_modo_pago.sql` en Supabase. T4: además el segundo relleno y `count(*)` de `payment_mode IS NULL` = 0. Sin su «sí», se programa y se prueba, pero **no se declara lista para merge** |
| Sonda | T10: escribir el script y sus guardas no requiere permiso. **Cada corrida contra Siigo requiere el «sí» explícito de Jean en esta sesión** |
| Mockup | T9: mockup aprobado por Jean antes de tocar `QuickEditDrawer.tsx` |

Identidad de git, antes del primer commit:

```
git config user.name "Jean Carlo Herran Rodriguez"
git config user.email "75239077+JeanC221@users.noreply.github.com"
```

## 3. Ejecutar

1. Escribe en el chat el plan de la tarea en ≤ 10 líneas: archivos, esquemas, tests. No esperes aprobación salvo que
   el alcance sea ambiguo.
2. Anota `wc -l` de cada archivo de §1.3 del plan que vayas a tocar.
3. **Tests primero.** Escribe los de la fila de §7 y confirma el RED corriéndolos. T1 no tiene RED: valida la prueba
   mutando el mapper a mano, mírala fallar y revierte la mutación.
4. Implementa lo mínimo para el GREEN. Toca solo los archivos de la fila. Lógica nueva en los archivos nuevos del
   plan (< 150 líneas); los archivos sobre el límite no crecen más de lo que §1.3 permite.
5. Guard nuevo (T4, T5, T6): copia en el informe las 4 respuestas del evidence gate de §3.4 del plan.
6. Reglas que no se negocian: el payload de **contado no cambia byte a byte** (los literales de T1 y T6 no se
   editan para pasar); ningún ID de Siigo en código; fallar en voz alta; `credito` no se puede guardar antes de T7.

## 4. Verificar

Los tres en verde, o la tarea no está hecha:

1. `npx tsc --noEmit`
2. `npx vitest run`
3. `env -u NODE_ENV npx next build`

- T3, T4, T6: los `.pg` necesitan Postgres real. Si la sesión no lo tiene, dilo y deja la tarea como «código listo,
  `.pg` sin correr», no como ✅.
- Si la columna «`/code-review high`» dice **Sí**: corre `/code-review high` sobre el diff y corrige lo que encuentre
  antes del push.
- Repite `wc -l` de los archivos de §1.3.

## 5. Cerrar

Solo con los gates en verde, en el mismo cambio:

1. `docs/PLAN_A2_FACTURA_CREDITO.md` → «Estado de ejecución»: fila de la tarea con ✅, fecha y commit.
2. `docs/PROJECT_STATE.md` → `### Resolved — P4/A2` (qué, tests, gates con sus cifras, `wc -l` antes/después) y
   `## Last Update`.
3. Lo que §11 del plan asigne a esta tarea.
4. Commit semántico en español, sin `Co-Authored-By` ni trailers. `git push -u origin claude/great-ride-8ekqyr`.
5. **No** abras PR ni mergees: un merge a `main` despliega a producción y solo ocurre con «mergea» de Jean.

## 6. Informe final (corto)

- Qué quedó hecho y qué no, con las cifras de los gates.
- `wc -l` antes/después de los archivos de §1.3.
- Lo que Jean debe hacer a mano (SQL, «sí» de sonda, mockup).
- Siguiente tarea: `/clear` y `/subtarea T<n+1>`, con el modelo que le toca.
