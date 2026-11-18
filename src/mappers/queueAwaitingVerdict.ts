import type { QueueStateStatus } from "@/mappers/queueStateWire";

/**
 * Al volver al menú, la cola sale de sessionStorage SIN el veredicto del servidor
 * (`queueState` se descarta a propósito: un estado viejo no habla por el servidor).
 * Sin veredicto no se aplica la fecha de corte, así que mostrarlas pinta la cola
 * «vieja» unos segundos. Mientras la consulta viva está en vuelo, se muestra el
 * esqueleto en lugar de esas filas. Con error de red (sin consulta en vuelo) se
 * siguen mostrando, con su aviso de conexión.
 */
export function awaitingLiveVerdict(a: { status: QueueStateStatus | null; isRefreshing: boolean; rowCount: number }): boolean {
  return a.status === null && a.isRefreshing && a.rowCount > 0;
}
