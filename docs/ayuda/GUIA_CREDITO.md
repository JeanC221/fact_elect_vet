# Factura a crédito con recibo de abono: guía por persona · aprobada por Jean 2026-11-16

Plan A2 (`docs/PLAN_A2_FACTURA_CREDITO.md`). Textos de pantalla verificados en `src/`. **⚑ Contable:** lo que lleva ⚑
lo confirma contaduría antes del primer día. Copiado a la ayuda de la app (`src/content/ayuda.ts`: pantalla `pagos`,
nota del Historial y glosario «Factura a crédito», «Recibo hecho», «Forma de pago sin confirmar»).

---

## En una frase (para todas)

El cliente **paga como siempre** (efectivo, datáfono, transferencia). La app hace la **factura «a crédito»** con
vencimiento el mismo día, y después alguien hace en Siigo Nube el **recibo de caja de abono** a esa factura, con la
forma real del pago. «Crédito» es solo el nombre contable: la deuda dura horas, no días. **No** es tarjeta de crédito.

| | Antes | Ahora |
| :--- | :--- | :--- |
| Recibo de caja | Recepción, **antes** de la factura (anticipo) | La dueña, **después** de la factura (abono) |
| Factura | A mano en Siigo Nube, cruzando el anticipo | La app, a crédito |
| Anular una factura | App o Siigo Nube | **Solo** Siigo Nube, con el área que corresponde |

---

## 1. Recepción

**Su día no cambia:** Por facturar → **Facturar** → **Emitir factura**. Cobre y registre el pago en Provet como
siempre.

**Lo nuevo que verá**
- En el panel, la forma de pago dice **«Crédito — abono en Siigo Nube»** y no se puede cambiar. Es normal.
- En el Historial, bajo la factura: **«Haga el recibo de abono a la FV-3-… en Siigo Nube»** (amarillo), con el botón
  **Recibo hecho**. El recibo lo hace la dueña y ella pulsa el botón; usted no tiene que hacer nada.
- En el Historial, **Anular** sale apagado en esas facturas, con el motivo escrito. Si hay que anular, avise al área
  que corresponde: se hace en Siigo Nube.
- En **Notas crédito**, sus devoluciones dicen **Factura a crédito** y no tienen **Emitir nota crédito** ni **Ir a la
  factura**. La nota (o la anulación) la hace el área que corresponde en Siigo Nube; cuando esté hecha, pulse **Ya la
  hice en Siigo** para sacarla de la lista. Si la tiene a mano, anote el número de la nota en Siigo (opcional). La
  columna **Pago** dice si cada factura fue de contado o a crédito, y el filtro **Pago** deja ver solo una *(2026-11-23)*.

**No haga**
- Recibos de anticipo en Siigo Nube para consultas que se facturan en la app: el pago quedaría registrado dos veces.
- Repetir una factura. La regla de oro no cambia: si ve **Resultado sin confirmar** o **Rechazada por la DIAN**, avise a
  administración.

---

## 2. Dueña (administración)

### Activar (una sola vez, con el área que corresponde)
1. **Ajustes → Catálogo**. Si el desplegable de forma de pago está vacío, pulse **Sincronizar catálogos** primero.
2. En **Forma de pago de la factura**, elija **«Crédito, con abono posterior en Siigo Nube»** → **Confirmar cambio**.
3. En **Forma de pago de crédito en Siigo**, elija **Clientes Nacionales** ⚑. No elija «Anticipo de clientes» ni
   «Clientes Extranjero».
4. Pulse **Guardar**. Pida que **recarguen la app en todos los computadores** (o esperar 1 minuto): un computador sin
   recargar no puede emitir hasta hacerlo.

### Cada día ⚑
1. Por cada factura a crédito del día, en Siigo Nube: **recibo de caja → abono a la factura FV-3-…**, por el **total**,
   con la forma real del pago (Caja recepción, Datáfono transitorio, Bancolombia…). La forma real está en Provet, en
   el pago de esa consulta.
2. En la app, **Historial**: en esa factura pulse **Recibo hecho** → **Sí, ya lo hice**. La insignia amarilla «Recibo pendiente» pasa
   a la azul «Recibo hecho · fecha». Solo es una marca en la app: no cambia nada en Siigo.
3. Al cerrar el día, la **cartera de clientes** en Siigo Nube debe quedar en **0**. Si no, falta un recibo: búsquelo
   en el Historial, filtro **Recibos por hacer**, entre las facturas que todavía tienen la insignia amarilla.

> La app no comprueba en Siigo que el recibo exista: confía en quien pulsa el botón (queda en **Auditoría** quién y
> cuándo). El control contable sigue siendo la cartera (paso 3).

### Volver atrás
**Ajustes → Catálogo → Forma de pago de la factura → Contado → Confirmar cambio → Guardar.** Las facturas ya emitidas a
crédito siguen sin poder anularse desde la app: cada devolución sigue la forma de pago de **su** factura, así que en
**Notas crédito** conviven filas de contado (con **Emitir nota crédito**) y de crédito (con **Ya la hice en Siigo**).

---

## 3. Contaduría ⚑

- **Qué emite la app:** factura electrónica de venta (FV-3), timbrada en la DIAN, con **un** pago: la forma
  **Clientes Nacionales** (cuenta 13050501, medio DIAN «Otro»), por el total y con vencimiento = fecha de la factura.
- **Recibos:** los hace la dueña en Siigo Nube, como abono a esa factura. La app no hace recibos.
- **Anulación y notas crédito de una factura a crédito:** la app las **bloquea**. Se hacen en Siigo Nube por usted.
  La pestaña **Notas crédito** las lista con su plazo y se cierran con **Ya la hice en Siigo**: es solo una marca en la
  app (queda en **Auditoría** quién y cuándo), no comprueba nada en Siigo y **no dice nada del recibo de abono** (K-P4).
- **Control diario:** cartera 13050501 de los clientes facturados en el día = 0.
- **Primera factura (antes de seguir):** plan §12, paso 5. Con usted presente: emisión → revisar FV en Siigo Nube
  (forma, vencimiento, DIAN, cartera) → recibo de abono → saldo 0. Si algo no cuadra: volver a Contado y anular en
  Siigo Nube.

**Lo que tiene que confirmar antes del primer día**
1. ¿Clientes Nacionales es la forma correcta (13050501, medio «Otro»)? Si prefiere «Crédito», antes hay que cambiar su
   medio DIAN a «Otro» en Siigo Nube (hoy dice «Transferencia Débito Bancaria»).
2. ¿El recibo lo hace la dueña, o recepción al final del día?
3. Si una factura ya abonada hay que anularla: ¿qué se hace con el recibo? (K-P4, sin respuesta).

---

## Decidido (Jean, 2026-11-16): opción B

Botón **Recibo hecho** en el aviso de cada factura a crédito. Se marca una vez (la primera marca no se pisa), lo puede
pulsar cualquier usuario con sesión y queda en **Auditoría** como «Recibo de abono marcado como hecho». Requiere correr
`docs/sql/SQL_P4_recibo_abono.sql` en Supabase **antes** del despliegue.

---

## NO LO SÉ
- La ruta exacta de menús en Siigo Nube para el recibo de abono (los nombres cambian): que contaduría la confirme.
- Si Siigo Nube deja hacer el abono el mismo día de una factura con vencimiento ese día (debería; lo confirma la
  primera factura).
