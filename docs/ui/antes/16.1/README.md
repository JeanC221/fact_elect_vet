# 16.1 — Medición responsive (antes), 2026-10-20

**Con captura.** Postgres 16 local (TLS) + `next start` (build de `src/` sin tocar) + APIs de Provet/Siigo interceptadas, datos ficticios.
**168 capturas por tamaño × 3 = 504, 0 fallos.** Nombre: `<grupo>-<estado>-<ancho>.png` (`1024` = 1024×768, `768` = 768×1024, `390` = 390×844).
Mismo script que T14 (`docs/ui/captura/capture.cjs`); único cambio: `lib.cjs` acepta `VIEW_W`/`VIEW_H` (y entonces omite las variantes 1920).
Reproducir: `VIEW_W=768 VIEW_H=1024 OUT_DIR=…/docs/ui/antes/16.1 node capture.cjs`.
Además se midió el DOM de 14 pantallas por tamaño (`scrollWidth` vs `clientWidth`, elementos fuera del viewport, textos cortados); lo de abajo
sale de esa medición + las capturas. Cobertura: login, cola, drawer de factura, historial (+ snapshot, anular), notas crédito (+ NC parcial),
Ajustes (admin/empleado), credenciales, catálogo, perfil, contraseña. Los demás estados (errores, vacíos, etc.) están en las capturas pero no se midieron uno a uno.

## Causa raíz transversal

`src/app/layout.tsx:17` fija `h-screen w-screen overflow-hidden` en `<body>` y cada página repite `h-screen w-screen`
(`settings/page.tsx:52`, `settings/profile/page.tsx:36`, `settings/credentials/page.tsx:126`, `settings/mapping/page.tsx:389`,
`settings/password/page.tsx:88`): **lo que no cabe se recorta sin barra de desplazamiento** (no hay scroll horizontal de página).
Solo hay un breakpoint `sm:` en todo `src/` (`EmissionSettings.tsx:91`).

## 1024×768 (portátil)

| Pantalla | Problema | Dónde |
|---|---|---|
| Cola | **Cabe.** Nombre de cliente truncado a 190 px («Agropecuaria La Prueba S.A.S.» 197>190) | `ConsultationQueue.tsx:293,296` |
| Historial | Tabla de 1203 px en contenedor de 1006: **«Acciones» (Anular, ojo, PDF) queda fuera de vista** hasta desplazar la tabla; solo hay scroll interno (`overflow-auto`) | `InvoiceHistory.tsx:202-215`, celdas `:230-246` |
| Historial | Cuadro «Por qué la rechazó» se corta a la derecha (la fila `colSpan` ocupa 1203 px) | `InvoiceHistory.tsx:293-294` |
| Barra superior | **Cabe**, pero «Mi perfil» y «Cerrar sesión» envuelven a 2 líneas | `NavBar.tsx:49,58`, botón `:68` |
| Drawer factura, NC, Ajustes, Credenciales, Catálogo, Perfil, Login | Sin desborde | — |

## 768×1024 (tablet)

| Pantalla | Problema | Dónde |
|---|---|---|
| Barra superior (todas las páginas con `NavBar`) | Contenido de 949 px en 768: **badge «Producción» y «Cerrar sesión» recortados** (sin acceso a cerrar sesión); «Mi perfil» en 2 líneas | `NavBar.tsx:47-72` (`flex` sin colapso ni `flex-wrap`) |
| Cola | Tabla de 1010 px en 750: **«Fecha», «Estado» y el botón «Facturar» fuera de vista** (el botón principal exige scroll lateral) | `ConsultationQueue.tsx:262-273`, columnas `:289-352`; badge `QueueStateBadge.tsx:109,114` (`max-w-[300px]`) |
| Cola | Filas con mucho alto vacío (el estado hace la fila alta; ver 48214/48217) | `QueueStateBadge.tsx:109-114` |
| Historial | 1203 px en 750: **«Emitida por», «Anulada por», «Estado en la DIAN» y «Acciones» fuera de vista** | `InvoiceHistory.tsx:202-215` |
| Notas crédito | 941 px en 750: **«Estado» y «Emitir nota crédito» fuera de vista** | `CreditNoteQueuePanel.tsx:126-136`, botones `:168` |
| Drawer factura / snapshot / NC parcial | Abren bien (480/560 px, `max-w-full`); **detrás** la tabla queda desplazada | `ui/Drawer.tsx:7,12`, `ConfirmDialog.tsx:97` |
| Catálogo | Columna «Nombre en Provet» truncada a 125 px (6 filas: «Consulta medicina general» 174>125) | `CatalogMapping.tsx:107` (`table-fixed`), `:140-141` |
| Ajustes admin, Perfil | Misma barra recortada (949 px) | `NavBar.tsx` |
| Ajustes empleado, Credenciales, Contraseña, Login | Sin desborde | — |

## 390×844 (móvil)

| Pantalla | Problema | Dónde |
|---|---|---|
| Barra superior | Solo se ven «Inicio» y «Ajustes»; **Credenciales, Catálogo, Mi perfil, badge y «Cerrar sesión» fuera de pantalla** (949 px) | `NavBar.tsx:47-72` |
| Pestañas Cola/Historial/Notas | Caben pero con texto en 2 líneas | `page.tsx:516-518` |
| Cola | **Solo se ven Consulta, Cliente y parte de Paciente** de 1010 px; Total, Pago, Fecha, Estado y «Facturar» fuera de vista. Filtro «Por facturar (22)/Sin finalizar (6)/Todas (28)» con texto cortado verticalmente (`h-[30px]` fijo) | `ConsultationQueue.tsx:262-273`; `ui/SegmentedControl.tsx:30,57` |
| Historial | Tabla 1203 px en 372. Filtro de estado **recortado: «Rechazados» y «Anulados» invisibles** (`overflow-hidden`, 475>338) | `HistoryFilterBar.tsx:57`, `ui/SegmentedControl.tsx:57`; tabla `InvoiceHistory.tsx:202-215` |
| Notas crédito | Tabla 941 px en 372: Valor, Plazo, Estado y acción fuera de vista | `CreditNoteQueuePanel.tsx:126-136` |
| Drawer factura | Ocupa todo el ancho (480 con `max-w-full`) y **cabe**, pero: Correo cortado («maria.prueba0@ejem…»), «Forma de pago» cortada, pie «Ctrl+Enter emite · Esc cierra» cortado (`whitespace-nowrap`); rejillas de 2 columnas muy estrechas | `QuickEditDrawer.tsx:342,508,547,566` |
| NC parcial, Anular (diálogos) | Caben (`max-w-full`); «Motivo» con texto cortado en el `select`; el drawer cubre una cola ilegible | `ConfirmDialog.tsx:97`, `PartialCreditNoteDrawer.tsx:80-154` |
| Credenciales | Encabezado recortado («Cerrar sesión» fuera, contenido 465 px); formulario en `grid-cols-2` de ~160 px por campo; tarjetas Pruebas/Producción cortadas abajo | `credentials/page.tsx:126-135`, `CredentialsForm.tsx:111,161` |
| Catálogo | Contenido 641 px en 390 (`overflow-hidden`): encabezado cortado, **nombre de ítem truncado a 49 px**, selects de Siigo recortados, rejillas 2 col. | `mapping/page.tsx:389-396,460`; `CatalogMapping.tsx:107,140-159`; `PaymentMapping.tsx:66` |
| Ajustes admin/empleado, Perfil | Barra recortada; contenido central cabe | `NavBar.tsx`; `settings/page.tsx:52`, `profile/page.tsx:36` |
| Login, Contraseña | Sin desborde | — |

## Resumen de lo que hay que atacar (insumo de 16.2–16.4)

1. `NavBar` sin colapso: rompe desde ≤768 en **todas** las pantallas (16.3).
2. Tablas de cola, historial y NC con ancho fijo (1010 / 1203 / 941 px): rompen en ≤768; en 1024 solo Historial pierde «Acciones» (16.3/16.4).
3. `SegmentedControl` con `h-[30px]` y `overflow-hidden`: corta en 390 (`ui/SegmentedControl.tsx:30,57`).
4. Ajustes/Credenciales/Catálogo: no usables en 390 (decisión Jean: solo PC + aviso).
5. Drawers y diálogos ya son fluidos con `max-w-full`; falta que sean pantalla completa y que el contenido interno no se corte (`QuickEditDrawer.tsx:342,508`).
6. Truncados menores a 1024: `max-w-[190px]` en cliente (`ConsultationQueue.tsx:293`, `InvoiceHistory.tsx:32,235`).

## Límites

- Los números son del entorno ficticio con fuente del navegador de Playwright (Chromium); no se probó en dispositivos reales ni Safari.
- Líneas = commit actual de `claude/great-ride-8ekqyr`; `src/` no se tocó.
- 1366×768 y 1920×1080 no se repitieron (ya están en `docs/ui/antes/`).
