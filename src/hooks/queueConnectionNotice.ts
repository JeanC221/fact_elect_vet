import type { TranslatedError } from "@/services/errorTranslator";

/** Aviso de conexión de la cola (Q-06, Q-07): qué pasó en lenguaje de recepción; el texto del servidor va aparte. */
export interface QueueConnectionNotice extends TranslatedError {
  /** Texto crudo del servidor (ruta, HTTP, variable de entorno): solo se muestra a administración, plegado. */
  technical?: string;
  /** Ofrece «Reintentar ahora» (las causas que se resuelven solas no lo necesitan). */
  canRetryNow?: boolean;
  /** Ícono del aviso. */
  kind: "offline" | "rate_limited" | "provet_down" | "server_down" | "other";
}

export interface QueueFailure {
  /** `fetch` rechazó (sin internet, DNS, CORS). */
  thrown: boolean;
  /** Estado HTTP; `null` si no hubo respuesta. */
  status: number | null;
  /** `error.message` del cuerpo JSON, si lo hubo. */
  serverMessage: string | null;
  /** `navigator.onLine`; `null` si no se puede leer. */
  online: boolean | null;
  /** Hora de la última lista traída con éxito en esta sesión; `null` si no la hay. */
  lastOkAt: number | null;
  hasRows: boolean;
  pollSeconds: number;
}

const FALLBACK_MESSAGE = "No se pudieron consultar las atenciones en Provet.";

/** «10:41» en hora de Colombia. */
export function formatListTime(at: number): string {
  return new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date(at));
}

function listSentence(f: QueueFailure): string {
  if (f.lastOkAt !== null) return `Se muestra la lista de las ${formatListTime(f.lastOkAt)}; puede faltar lo más reciente.`;
  if (f.hasRows) return "Se muestra la última lista guardada en este equipo; puede faltar lo más reciente.";
  return "";
}

const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

export function classifyQueueFailure(f: QueueFailure): QueueConnectionNotice {
  const base = { severity: "warning" as const, quickAction: "none" as const, retryable: true };
  if (f.thrown || f.online === false) {
    return {
      ...base,
      kind: "offline",
      code: "queue_offline",
      message: "Este equipo no tiene conexión a internet",
      detail: join("Revise el cable de red o el wifi.", listSentence(f), "No facture hasta que vuelva la conexión: la app se pone al día sola."),
    };
  }
  if (f.status === 429 || (f.serverMessage !== null && /HTTP 429\b/.test(f.serverMessage))) {
    return {
      ...base,
      kind: "rate_limited",
      code: "queue_rate_limited",
      message: "Provet está recibiendo demasiadas consultas",
      detail: join(listSentence(f), "Pidió esperar un momento. La lista se actualiza sola en 1 minuto. No hace falta hacer nada."),
      technical: f.serverMessage ?? undefined,
    };
  }
  if ((f.status === 502 || f.status === 503) && f.serverMessage !== null) {
    return {
      ...base,
      kind: "provet_down",
      code: "queue_provet_down",
      message: "Provet no responde",
      detail: join(listSentence(f), `Lo que ya facturó está a salvo. La app vuelve a intentarlo sola cada ${f.pollSeconds} segundos.`),
      technical: f.serverMessage,
      canRetryNow: true,
    };
  }
  if (f.serverMessage === null && (f.status === null || f.status >= 500)) {
    return {
      code: "queue_server_down",
      kind: "server_down",
      message: "El servidor de facturación no responde",
      detail: "No es un problema de este equipo. Espere 2 minutos y pulse «Reintentar». Si sigue igual, avise al área que corresponde.",
      severity: "error",
      quickAction: "none",
      retryable: true,
      canRetryNow: true,
    };
  }
  // 401/403/otros 4xx: su texto es de otra microtarea (14.7); se conserva el del servidor.
  return { ...base, kind: "other", code: "provet_refresh_failed", message: f.serverMessage ?? FALLBACK_MESSAGE, retryable: false };
}

/** ¿Es un aviso de conexión de la cola (trae `kind`) y no un error de emisión o un vacío diagnosticado? */
export function isConnectionNotice(e: TranslatedError | QueueConnectionNotice | null): e is QueueConnectionNotice {
  return e !== null && "kind" in e;
}

/** Al empezar un reintento el aviso de conexión se conserva: limpiarlo dejaba «ya está facturado» mientras Provet respondía. */
export function keepConnectionNotice<T extends TranslatedError | QueueConnectionNotice | null>(prev: T): T | null {
  return isConnectionNotice(prev) ? prev : null;
}
