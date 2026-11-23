/**
 * Plan UX · UX7 — glosario único de la interfaz (lista de términos P-UX3, informe §3.1).
 * Los textos nuevos entran como `porRevisar` hasta el «sí» de Jean (`docs/ayuda/TEXTOS.md`).
 * Un término = una palabra en toda la pantalla; si una cadena necesita otra, se cambia aquí.
 */
export const GLOSARIO = {
  /** G-01: a quién avisar. Recepción avisa a Administración; Administración, a soporte técnico. */
  avisarRecepcion: "Avise a Administración",
  avisarAdministracion: "Avise a soporte técnico",
  /** G-02: el objeto de la cola es la «venta» (consulta o venta de mostrador). */
  colaTitulo: "Ventas por facturar",
  colaColumnaProvet: "N.º Provet",
  /** G-07: la nota crédito de Provet se llama «devolución». */
  devolucion: (id: string | number): string => `Devolución #${id}`,
  /** G-08: mismo estado en facturas y en notas crédito. */
  resultadoSinConfirmar: "Resultado sin confirmar",
  /** G-09: «contraseña» para personas, «llaves» para la API de Siigo. */
  llavesSiigo: "llaves de Siigo",
  /** F-03 / CA-06: Contado/Crédito es la «forma»; Efectivo/Transferencia es el «medio». */
  medioDePago: "Medio de pago",
  medioDePagoProvet: "Medio de pago en Provet",
  /** C-04: descartada a mano frente a «Ya facturada en Siigo» (detectada por la app). */
  descartadaYaEnSiigo: "Descartada · ya en Siigo",
  /** C-11: «FV» es jerga contable. */
  posibleFactura: "Posible factura en Siigo",
  /** G-03 / F-07: nombre real de la sección. */
  seccionCatalogo: "Ajustes → Catálogo",
} as const;
