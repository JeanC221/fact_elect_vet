# 16.3 — Base responsive (después), 2026-10-20

Mismo script que 16.1 (`docs/ui/captura/capture.cjs`, `VIEW_W`/`VIEW_H`), build de `src/` en el commit de 16.3, datos ficticios.
`<grupo>-<estado>-<ancho>.png` (`1024` = 1024×768, `768` = 768×1024, `390` = 390×844).

- **1024 y 768: 168 capturas cada uno, 0 fallos.**
- **390: 119 + 4 nuevas.** Las 49 capturas de 16.1 que no se repiten son estados de los paneles de administración de Ajustes (`06-ajustes-panel-*`), del formulario de Credenciales (`07-*`) y del Catálogo (`08-*`), que **bajo 640 px ya no se muestran** (aviso «Use un computador», R-08/R-08b). El script espera su texto y no puede capturarlos. En su lugar: `07-credenciales-aviso-computador-390`, `08-mapeo-aviso-computador-390`, `00-menu-abierto-admin-390` y `00-menu-abierto-admin-768`.
- Medición del DOM (`scrollWidth` = ancho de ventana) en `/`, `/settings`, `/settings/profile`, `/settings/credentials`, `/settings/mapping` a 1024/768/390: sin desborde de página; la barra no se parte en 2 líneas.

**No cubierto (es 16.4):** cola y historial en tablet/móvil (tablas de 1010/1203/941 px), `SegmentedControl`, tarjetas, pantalla completa de estado. A 1024 el Historial sigue perdiendo «Acciones»; a 768/390 la cola sigue recortada. Solo Chromium (Playwright); no se probó en dispositivos reales.
