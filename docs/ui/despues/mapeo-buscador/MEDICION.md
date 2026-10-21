# Catálogo: buscador y combobox — medición (2026-10-21)

`docs/ui/captura/bench-mapeo.cjs`: Ajustes → Catálogo en Chromium headless, `next start`, 1.950 productos de Siigo
ficticios, 120 ítems de Provet, **50 filas por página**, mediana de 5 cargas. «Antes» = `HEAD` de la rama antes del cambio
(`<select>` con todos los productos por fila).

| Métrica | Antes (`<select>`) | Después (combobox) |
|---|---|---|
| Nodos del DOM con la tabla de 50 filas | 98.550 | 1.219 |
| `<option>` en el DOM | 97.593 | 30 |
| Repintar la tabla (página siguiente, 50 filas) | 3.650 ms | 29 ms |
| Elegir un producto en una fila | 85 ms | 25 ms (escribir y ver opciones: 30 ms) |

El ranking de `rankSiigoProductsFor` solo se calcula al abrir la lista de una fila y se guarda por nombre de Provet.

Capturas (`OUT_DIR=../despues/mapeo-buscador node capture.cjs mapeo`): las «antes» son las de `docs/ui/antes/08-mapeo-*`.
