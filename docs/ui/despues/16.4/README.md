# 16.4 — Cola, Historial y Notas crédito (después), 2026-10-20

Mismo script que 16.1 (`docs/ui/captura/capture.cjs`, `VIEW_W`/`VIEW_H`), build de `src/` en el commit de 16.4, datos ficticios.
`<grupo>-<estado>-<ancho>.png` (`1024` = 1024×768, `768` = 768×1024, `390` = 390×844).

- **1024 y 768:** grupos `cola`, `drawer`, `historial` y `notas`, 0 fallos en la última corrida (cola/historial/notas: 50 capturas por tamaño; `drawer` de la primera pasada, sin cambios de código posteriores en él).
- **390 (`12-movil-*`, 5 capturas):** cola en tarjetas, filtro «Todas», estado de una consulta en solo lectura, historial en tarjetas y «Rechazados» con motivo. Los grupos `drawer` y `notas` **no se capturan a 390 a propósito**: no hay «Facturar», «Anular» ni pestaña Notas crédito (Q2/Q3). Las capturas `02-cola-*-390` y `04-historial-*-390` que quedan en esta carpeta salen de una corrida previa a los últimos ajustes y solo documentan estados vacíos/errores.
- **Medición del DOM** (`scrollWidth` de la tabla vs. su contenedor, `/` cola, Historial, Notas crédito) a 1366, 1280, 1024, 768, 390 y 844×390: sin desborde de página en ningún tamaño; Historial y Notas crédito sin scroll lateral en 1024 y 768 («Ver», «PDF» y «Anular»/«⋯» dentro de la pantalla; «Emitir nota crédito» visible). La cola a 1024 mide 1010 en 1006 (4 px, igual que en 16.1; «Facturar» visible). A 390 y 844×390: 15 tarjetas, 0 botones «Facturar», 0 «Anular», sin pestaña Notas crédito.
- **Bugs hallados al capturar y corregidos:** el menú «⋯» se cerraba con cualquier scroll y las celdas fijas de las filas de abajo lo tapaban (ahora sale en un portal en `<body>`).
- **No cubierto:** solo Chromium (Playwright); sin dispositivos reales ni Safari.
