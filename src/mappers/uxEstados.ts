/** UX4 — textos y reglas de los estados que no deben afirmar «0» ni culpar a quien no es. */

/** C-02: Provet no respondió y no hay filas: no se sabe cuántas hay, así que no se muestra ninguna cuenta. */
export const queueHasNoData = (connectionIssue: boolean, rowCount: number): boolean => connectionIssue && rowCount === 0;

/** H-01: la lectura falló y no hay filas: «0 documentos» y «Mostrando 0 de 0» afirmarían que no hay nada. */
export const historyHasNoData = (loadError: string | null, rowCount: number): boolean => loadError !== null && rowCount === 0;

export const QUEUE_NO_DATA_SUBTITLE = "Sin datos de Provet";
export const HISTORY_NO_DATA_SUBTITLE = "Sin datos";

const HISTORY_CONNECTION_ERROR = "Es un problema de conexión con el servidor, no de sus facturas: no se perdió nada. La app vuelve a intentarlo sola cada 20 segundos.";
const HISTORY_UNEXPECTED_ERROR = "El servidor respondió algo inesperado. No se muestra el historial para no confundir. Reintente en un minuto.";

/** H-02: si la respuesta llegó bien (`ok`) pero no se pudo leer, no fue la conexión. */
export const historyLoadError = (responseOk: boolean): string => (responseOk ? HISTORY_UNEXPECTED_ERROR : HISTORY_CONNECTION_ERROR);

/** N-01: el fallo puede ser de la base o de la red, no solo de Provet. */
export const CN_LOAD_ERROR_TITLE = "No se pudo cargar la lista de notas crédito";
export const CN_LOAD_ERROR_BODY = "No sabemos si hay devoluciones por emitir. No se perdió nada; pulse Reintentar en un minuto.";
