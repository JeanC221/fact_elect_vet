import { getSiigoAccessToken, SiigoAuthError, type SiigoCredentials } from "./siigoAuth";
import { getProvetAccessToken } from "./provetAuth";
import type { ServiceState, ServiceName, ServiceHealth, HealthReport } from "@/schemas/health";

/** Re-export client-safe schema + types (server callers keep one import). */
export { healthReportSchema } from "@/schemas/health";
export type { ServiceState, ServiceName, ServiceHealth, HealthReport } from "@/schemas/health";

const DEGRADED_THRESHOLD_MS = 2000;
const TIMEOUT_MS = 5000;

const LABELS: Record<ServiceName, string> = {
  provet: "Provet Cloud",
  siigo: "Siigo Nube",
  dian: "DIAN (vía Siigo)",
};

/** Worst-state reducer: offline > degraded > unknown > online. O(n). */
export function aggregateOverall(states: ServiceState[]): ServiceState {
  if (states.includes("offline")) return "offline";
  if (states.includes("degraded")) return "degraded";
  if (states.includes("unknown")) return "unknown";
  return "online";
}

/** Map a single ping outcome to a semaphore state. */
export function stateFromResponse(ok: boolean, latencyMs: number): ServiceState {
  if (!ok) return "offline";
  return latencyMs > DEGRADED_THRESHOLD_MS ? "degraded" : "online";
}

const DETAIL: Record<ServiceState, string> = {
  online: "Operativo",
  degraded: "Respuesta lenta",
  offline: "No disponible",
  unknown: "Estado desconocido",
};

/** Ping one service URL with a short timeout and optional custom headers; never throws — returns a ServiceHealth. */
export async function checkService(
  name: ServiceName,
  url: string,
  fetchImpl: typeof fetch = fetch,
  headers?: Record<string, string>,
): Promise<ServiceHealth> {
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const start = Date.now();
  try {
    const init: RequestInit = {
      method: "GET",
      signal: controller.signal,
      ...(headers && { headers }),
    };
    const res = await fetchImpl(url, init);
    const latencyMs = Date.now() - start;
    const state = stateFromResponse(res.ok, latencyMs);
    return { name, label: LABELS[name], state, latencyMs, detail: DETAIL[state], checkedAt };
  } catch {
    return {
      name, label: LABELS[name], state: "offline", latencyMs: null,
      detail: DETAIL.offline, checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Derive DIAN health from Siigo reachability (Siigo is the DIAN stamping proxy). */
function deriveDian(siigo: ServiceHealth): ServiceHealth {
  return {
    name: "dian", label: LABELS.dian, state: siigo.state,
    latencyMs: siigo.latencyMs, detail: DETAIL[siigo.state], checkedAt: siigo.checkedAt,
  };
}

function provetBaseUrl(): string | null {
  return process.env.PROVET_BASE_URL ?? null;
}

/**
 * Provet health the way the queue talks to Provet: OAuth2 token (cached, single-flight) + one authenticated one-record
 * read. The previous check was an unauthenticated GET of the API root, which a real tenant answers with 401/404 — so the
 * semaphore said «No responde» while the queue loaded fine (2026-10-20, tenant 5904). Never throws.
 */
export async function checkProvetHealth(
  baseUrl: string,
  getToken: () => Promise<string> = getProvetAccessToken,
  fetchImpl: typeof fetch = fetch,
): Promise<ServiceHealth> {
  const checkedAt = new Date().toISOString();
  const offline = (): ServiceHealth => ({
    name: "provet", label: LABELS.provet, state: "offline", latencyMs: null, detail: DETAIL.offline, checkedAt,
  });
  let token: string;
  try {
    token = await getToken();
  } catch {
    return offline();
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const start = Date.now();
  try {
    const res = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/consultation/?page=1&page_size=1`, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json", Authorization: `Bearer ${token}` },
    });
    const latencyMs = Date.now() - start;
    const state = stateFromResponse(res.ok, latencyMs);
    return { name: "provet", label: LABELS.provet, state, latencyMs, detail: DETAIL[state], checkedAt };
  } catch {
    return offline();
  } finally {
    clearTimeout(timer);
  }
}

/** Siigo health via real OAuth token request. Never throws: online or offline with error message. */
export async function checkSiigoHealth(credentials?: SiigoCredentials): Promise<ServiceHealth> {
  const name: ServiceName = "siigo";
  const checkedAt = new Date().toISOString();
  const start = Date.now();
  try {
    await getSiigoAccessToken(credentials);
    const latencyMs = Date.now() - start;
    return {
      name, label: LABELS.siigo, state: "online",
      latencyMs, detail: DETAIL.online, checkedAt,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const detail = err instanceof SiigoAuthError
      ? err.message
      : DETAIL.offline;
    return {
      name, label: LABELS.siigo, state: "offline",
      latencyMs, detail, checkedAt,
    };
  }
}

export async function checkHealth(credentials?: SiigoCredentials): Promise<HealthReport> {
  const provetUrl = provetBaseUrl();
  const [provet, siigo] = await Promise.all([
    provetUrl
      ? checkProvetHealth(provetUrl)
      : Promise.resolve<ServiceHealth>({
          name: "provet",
          label: LABELS.provet,
          state: "offline",
          latencyMs: null,
          detail: "Variable de entorno PROVET_BASE_URL no configurada.",
          checkedAt: new Date().toISOString(),
        }),
    checkSiigoHealth(credentials),
  ]);
  const dian = deriveDian(siigo);
  const services = [provet, siigo, dian];
  return {
    services,
    overall: aggregateOverall(services.map((s) => s.state)),
    checkedAt: new Date().toISOString(),
  };
}