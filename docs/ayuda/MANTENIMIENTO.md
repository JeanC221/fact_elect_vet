# Ayuda en la app — mantenimiento

Todos los textos viven en **`src/content/ayuda.ts`** (una sola fuente: paneles, página `/ayuda`, globos «?»). Fuente de redacción: `docs/ayuda/TEXTOS.md`.
Regla: la ayuda se edita **en el mismo PR** que el cambio de la app que la desactualiza. Los tests de `src/content/ayuda.test.ts` fallan si un nombre en **negrita** ya no existe en el código.

## Qué cambio obliga a editar qué texto

| Si cambia… | Edite en `ayuda.ts` | Lo detecta un test |
|---|---|---|
| Nombre de un botón o estado (p. ej. «Facturar», «Por facturar», «Ver motivo y qué hacer») | Los `**…**` que lo citan en `pasos`/`fallas`/`globo` y el `termino` del glosario | Sí (negrita y nombre de glosario deben existir literal en `src/`) |
| Un estado nuevo de la cola (`QueueStateBadge.tsx`, `queueState.ts`) | Glosario (+ `terminos` de «cola») | No: revisar a mano |
| Un estado nuevo del Historial/DIAN (`StatusBadge.tsx`, `mappers/dianStatus.ts`) | Glosario (+ `terminos` de «historial») | No |
| Un estado nuevo de notas crédito (`creditNoteQueueView.ts`) | Pantalla «notas» (`pasos`/`fallas`) y glosario. Hoy: «Falta la factura» y «Hacer en Siigo Nube» (`outside_app`) | Parcial (negritas y nombre del glosario) |
| Regla de `outside_app` (`creditNoteOutsideApp.ts`: factura anterior al inicio) | Pantalla «notas» (paso 3 y 4) y glosario «Hacer en Siigo Nube» | No |
| Pasos de emitir (`QuickEditDrawer.tsx`: campos, «Para emitir falta:», atajos) | Pantalla «facturar» | Parcial (negritas) |
| Plazo de 3 días hábiles (`CREDIT_NOTE_ALERT_BUSINESS_DAYS`, `creditNoteQueue.ts`) | Glosario «Vencida» | No |
| Tiempos de reintento/consulta a la DIAN (5 min…72 h), 30 min de «sin confirmar», 1 h en «Esperando respuesta» | Pantallas «cola» e «historial» (`fallas`) | No |
| Rango de «Inicio de la app» (−1 día / +7 días, `BillingStartCard`) | Pantalla «inicio» | No |
| Modo Pruebas/Producción, llaves, `stampSendFor` | Pantalla «credenciales» y glosario «Pruebas / Producción» | Parcial |
| Catálogo: botones, «Código de respaldo», «Guardar» | Pantalla «catalogo» y glosario | Parcial |
| Un panel de administración nuevo o renombrado (`settings/tools/page.tsx`; el menú: `mappers/settingsNav.ts`) | Pantalla «paneles» | Parcial |
| Duración de sesión (8 h, `sessionCookies.ts`), 10 caracteres de contraseña, pausa de login | Pantalla «entrar» | No |
| Quién ve qué (`proxy.ts`, `routeAuthz.ts`) | Cualquier texto que diga «avise al área que corresponde» | No |
| Se decide pagos/formas de pago (C1/C2) | Escribir la pantalla «pagos» y pasarla a `"aprobado"` | `pendientesDeRevision()` la lista |
| Pantalla nueva | Entrada en `PANTALLAS`, `<AyudaBoton pantalla="id" />` en su cabecera y fila en esta tabla | Sí (cada pantalla debe tener su botón montado) |

## Estados de un texto

- `"aprobado"`: se muestra. Lo aprueba **solo Jean** (no hace falta contaduría: son explicaciones de uso).
- `"porRevisar"`: **no se renderiza** (panel y `/ayuda` dicen «Texto en revisión»; el globo «?» desaparece). Usarlo si un cambio de la app deja un texto dudoso mientras se corrige.
- `pendienteMotivo`: la decisión sigue abierta (hoy, pagos): se muestra «Ayuda pendiente».
- `fiscal: true`: marca los textos que antes llevaban ⚑ (solo informativo, para saber cuáles tocar con más cuidado).
- `pendientesDeRevision()` lista lo que no se muestra; el test `ayuda · textos por revisar` falla si la lista cambia sin avisar.

## Estilo (no negociable)

Sin jerga («claim», «409», «payload», «API», «Draft»); frases cortas en imperativo; nombres **exactos** de pantalla en `**negrita**`; cada pantalla = «Para qué sirve» (1 línea) · «Cómo se usa» (3-5 pasos) · «Si algo sale mal» (1-3 viñetas: qué hacer y a quién avisar). Globo del «?»: máx. 2 frases. El test lo comprueba.

## Dónde está cada pieza

| Pieza | Archivo |
|---|---|
| Textos | `src/content/ayuda.ts` |
| Cuerpo de la ayuda (panel y página) | `src/components/AyudaContenido.tsx` |
| Botón «¿Cómo funciona?» + panel (Drawer: Esc, foco atrapado y devuelto) | `src/components/AyudaBoton.tsx` |
| «?» con globo (Esc, clic fuera, un solo globo abierto) | `src/components/AyudaGlobo.tsx` |
| En «Facturar consulta» la ayuda reemplaza el cuerpo (el formulario sigue montado) | `src/components/QuickEditDrawer.tsx` |
| Página `/ayuda` (`?guia=admin` para administración) | `src/app/ayuda/page.tsx` |
| Enlace «Ayuda» (menú superior y «Menú» del celular) | `src/components/NavBar.tsx` |

## No cubierto por la ayuda

La pantalla de login no tiene botón (la página `/ayuda` exige sesión). «Anular una factura» se lee en `/ayuda` y se alcanza desde el panel del Historial («Ver la guía completa»).
