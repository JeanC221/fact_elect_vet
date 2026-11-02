# H-16 — Catálogo maestro de Provet como fuente del mapeo

> Escrito el 2026-09-18, **antes de tocar código**, según la compuerta de
> evidencia de `docs/proyecto/PROTOCOLO_HALLAZGOS.md §1`.
>
> Evidencia que lo sostiene: `docs/apis/EVIDENCIA_APIS.md §2.3`, §2.11-bis y la medición
> de `scripts/medir-catalogo-item.ts` del 2026-09-18.

## 1. Qué problema resuelve — y no es el que parecía

El planteamiento original era de comodidad: *"la pantalla de mapeo solo enseña
los ítems facturados dentro de `PROVET_SYNC_WINDOW_DAYS`; con el permiso abierto
podría enseñar los 176 del catálogo"*. Eso es cierto, y por sí solo no justifica
una sesión.

Leyendo el código apareció el motivo real. `reconcileMapping`
(`src/mappers/catalogMapping.ts`) reconstruye la lista de ítems a partir de
`provetItems` y **descarta todo mapeo cuya clave no esté en esa lista**:

```ts
items: provetItems.map((it) => ({ provetCode: it.code, siigoProductId: ... }))
```

Su test lo afirma como intencional: *"drops removed provet entries"*. La decisión
es correcta **si `provetItems` es el catálogo autoritativo**. Hoy no lo es: sale
de la ventana de sincronización.

**Consecuencia medible: se mapea un ítem, pasan más días que la ventana sin
facturarlo, y en la siguiente reconciliación el mapeo se borra sin avisar.** Un
ítem estacional —una vacuna de temporada, un alimento de rotación lenta— pierde
su mapeo por no haberse vendido, y reaparece sin mapear el día que se factura.
Eso es fallo silencioso sobre datos que acaban en un documento fiscal, que es
justo lo que este proyecto prohíbe.

H-16 no lo arregla con un guard: lo elimina por construcción. Con `/item/` como
fuente, `provetItems` pasa a ser lo que `reconcileMapping` siempre asumió que
era.

## 2. Una llamada, no siete — medido

`scripts/medir-catalogo-item.ts`, 2026-09-18, sandbox 9174:

| | ids | nombres |
|---|---|---|
| En `/item/` y no en los seis tipos | **0** | **0** |
| En los seis tipos y no en `/item/` | **0** | **0** |

Los 176 de `/item/` y los 176 repartidos entre los seis tipos son **las mismas
filas**, no conjuntos equivalentes. El volcado de campos explica el mecanismo:
los siete endpoints exponen `polymorphic_ctype` y `type_code`. Es herencia
polimórfica —`/item/` es la tabla base y los tipos son subclases sobre el mismo
espacio de ids—, así que `type_code` clasifica cada ítem **sin llamar a los otros
seis endpoints**.

Esto no es solo elegancia. Con **H-15** midiendo que la cola ya se degrada contra
el rate limit (3,8 s → 44 s), añadir seis llamadas por sincronización habría
empeorado un problema abierto. Una llamada lo evita.

### Lo que esta medición NO fija

- **`/laboratoryanalysispanel/` tiene 0 registros.** La unión está verificada
  para cinco de los seis tipos. Que los paneles también vivan en `/item/` es
  **inferencia** desde `polymorphic_ctype`, no medición. Si en producción hay
  paneles y no aparecen en `/item/`, este diseño se queda corto: se detecta
  comparando el conteo de `/item/` contra la suma de los tipos en el tenant real.
- **Es clase A′.** Sandbox, no el tenant de la clínica
  (`docs/proyecto/PROTOCOLO_HALLAZGOS.md`).
- **`/item/` no trae los campos propios de cada tipo** — sin `active_substance`,
  `is_antibiotic`, `dispense_fee`, `unit`, `manufacturer`,
  `minimum_dosage_units`. Para mapear a Siigo no hacen falta: `id`, `code`,
  `name`, `price_with_vat` y `vat_group` están todos en la base. **Si algún día
  se necesita un campo de subclase, hay que volver al endpoint del tipo**, y esa
  llamada vuelve a costar contra el rate limit.

## 3. Cero migración — también medido

La clave del mapeo guardado es `provetCode`. El nombre engaña: no guarda el campo
`code` de Provet. En `src/mappers/provetToQueue.ts:203`:

```ts
const itemCode = extractId(r.item) || `ROW-${extractId(r.url) ?? list.length}`;
```

Es **el id del item de Provet**, extraído de la URI `invoicerow.item`. Y la
medición de arriba prueba que `/item/` devuelve ids de ese mismo espacio.

**Por tanto los mapeos ya guardados siguen casando sin tocar nada.** No hay
migración de datos, ni script de conversión, ni versión de esquema.

El nombre `provetCode` se deja como está: renombrarlo tocaría el esquema Zod, la
columna JSON de Postgres y los datos vivos, para ganar claridad en una sesión que
no va de eso. Queda documentado aquí y en el propio esquema.

## 4. Los `ROW-<n>` — decisión: mostrarlos marcados

Una fila de factura sin enlace a item cae al sintético `ROW-<n>`. Esos códigos no
existen en `/item/`, así que al cambiar de fuente desaparecerían.

**Decisión de Jean (2026-09-18): mostrarlos, marcados.** La pantalla enseña la
unión del catálogo y los `ROW-` que aparezcan en la cola, estos últimos con
distintivo visible.

El argumento para descartarlos era bueno y se registra para que no se reabra a
ciegas: su respaldo usa `list.length`, así que `ROW-3` puede apuntar a otra cosa
en la siguiente sincronización — mapearlos nunca fue fiable. Pero **hacerlos
desaparecer en silencio es peor que enseñarlos marcados como poco fiables**. Que
se vean es lo que permite decidir sobre ellos; que se borren, no.

## 5. `archived` y `hide_on_consultation` — decisión: todos, marcados

`/item/` expone ambos. **Decisión de Jean (2026-09-18): se muestran los 176**,
con distintivo en archivados y ocultos, y ordenados al final.

Filtrarlos habría producido el mismo fallo que H-16 viene a cerrar en otra forma:
una factura histórica con un ítem archivado quedaría sin mapear **y sin manera de
mapearlo desde la interfaz**. Esconder datos a quien mapea no es limpieza, es un
callejón sin salida.

## 6. Forma de la implementación

| Capa | Qué entra |
|---|---|
| `src/schemas/provet.ts` | Esquema Zod del item: `id`, `code`, `name`, `type_code`, `archived`, `hide_on_consultation`, `price_with_vat`, `vat_group` |
| `src/services/provetApi.ts` | `fetchCatalogItems(token)` — `/item/` paginado, **sin** `modified__gte` (un catálogo no se filtra por ventana) y con `page_size` moderado |
| `src/app/api/provet-catalog/route.ts` | `GET`, sesión requerida, solo lectura |
| `src/mappers/catalogMapping.ts` | `ItemMappingRow` gana `archived`, `hidden`, `inCatalog`. Fusión catálogo + `ROW-`. Orden: normales, luego raros |
| `src/components/CatalogMapping.tsx` | Distintivos |

### Detalle que merece nombrarse: `page_size`

`fetchProvetPage` fija `page_size=1000` en la plantilla de URL. Con el peso
documentado (`ceil(page_size / default_page_size)`) eso son **20 peticiones por
llamada**, que es la raíz de H-15.

Este diseño **no cambia ese valor para las rutas existentes**: hacerlo exige
medir el `default_page_size` real por endpoint, y eso es H-15, no H-16. Lo que
hace es añadir un parámetro opcional que **por defecto conserva el 1000 actual**,
y usar 100 solo en el catálogo. Cero cambio de comportamiento en lo que ya
funciona, y la ruta nueva no nace con el problema.

### Por qué el catálogo NO lleva `modified__gte`

`fetchProvetPage` aplica la ventana cuando `windowed` es `true`. El catálogo va
con `false`, y no es un detalle de configuración: **filtrar un catálogo por fecha
de modificación reproduce exactamente el defecto de la §1**, solo que en otra
capa. Un ítem que no se ha editado en 30 días desaparecería del catálogo y su
mapeo se borraría. Es el mismo error con otra ropa.

## 6-bis. Dos defectos que aparecieron al implementar — no estaban en este diseño

Se añaden después, y se dice así, porque el diseño original no los vio.

**A. El catálogo caído reabría el defecto de la §1 por la puerta del error.** Si
`/api/provet-catalog` falla y la pantalla cae a los ítems de la cola,
`reconcileMapping` vuelve a descartar todo mapeo fuera de la ventana, y el
siguiente "Sincronizar" o "Guardar" persiste la pérdida. La ruta devolviendo 502
no basta: el cliente tiene que saber qué hacer con el fallo.
**Regla: una fuente no disponible nunca borra un mapeo guardado.**
`preserveSavedCodes` añade los códigos guardados que la fuente degradada no
trae, y se aplica en los TRES puntos donde la página reconcilia o pinta
(carga, sincronizar, tabla) a través de un único `itemsToReconcile`. No basta
con aplicarlo una vez al cargar: en el primer uso en un dispositivo
`localStorage` está vacío y el mapeo llega después desde el servidor.

**B. Elegir un producto podía no hacer nada.** `handleItemSelect` hacía
`items.map(m => m.provetCode === code ? … : m)`: un código ausente del mapeo
guardado no se actualizaba y la elección se perdía sin aviso. Existía antes de
H-16, pero con una docena de ítems de la cola era raro; con los 176 del
catálogo sería lo normal, y H-16 parecería funcionar mientras perdía cada mapeo
nuevo. `setItemMapping` es un upsert.

Los dos tienen tests y mutaciones muertas. Ninguno los habría cazado un gate:
compilaban, pasaban los tests existentes y hacían build.

## 7. Lo que H-16 explícitamente NO hace

- **No toca `FIXED_PROVET_PAYMENT_METHODS`** (H-17). Es otra decisión, sin tomar.
- **No arregla H-15.** Evita empeorarlo; no lo cierra.
- **No usa los seis endpoints por tipo.** Si algún día hace falta un campo de
  subclase, se abre entonces, con su propia medición del coste.
- **No renombra `provetCode`.**
