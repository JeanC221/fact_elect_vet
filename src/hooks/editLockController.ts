/**
 * Task 5.8 — client side of the soft edit lock (`docs/AUDIT_REPORT.md` §9.2-E).
 * Framework-free so the timing rules are testable with a fake clock; the React
 * wrapper is `useEditLock`.
 *
 * ADVISORY ONLY. Nothing here can stop an emission: every failure ends in a
 * notice, never in a disabled button, and the claim stays the only real lock.
 */

export type EditLockStatus =
  | "idle" // no drawer open
  | "held" // this workstation holds the lock
  | "other" // another workstation holds it (`holder`)
  | "lost" // we held it and another workstation took it over (or it expired and was taken)
  | "unknown"; // the server could not be asked (network, 503): shown, never blocking

export interface EditLockHolder {
  role: "admin" | "employee";
  /** `display_name` of the person; absent for the shared login or a lock from before T8 (Q6: «otro puesto»). */
  name?: string;
  /** PC7: the holder is the caller's own person on another PC (the server compares ids; none reaches the browser). Only a literal `true`. */
  sameUser?: boolean;
  since: string;
  until: string;
}

export interface EditLockSnapshot {
  status: EditLockStatus;
  holder: EditLockHolder | null;
}

export interface EditLockResponse {
  ok: boolean;
  data: unknown;
}

export interface EditLockDeps {
  deviceId: () => string;
  /** `POST`/`DELETE /api/consultations/{id}/editing`. Rejects on a network failure. */
  request: (
    path: string,
    init: { method: "POST" | "DELETE"; headers: Record<string, string>; body?: unknown },
  ) => Promise<EditLockResponse>;
  /** `navigator.sendBeacon`; returns false when it could not queue the request. */
  beacon: (url: string) => boolean;
  isVisible: () => boolean;
}

/** Server default (`EDIT_LOCK_HEARTBEAT_SECONDS`); the response's `heartbeatSeconds` wins. */
export const DEFAULT_HEARTBEAT_MS = 30_000;

export const INITIAL_SNAPSHOT: EditLockSnapshot = { status: "idle", holder: null };

export function editLockPath(consultationId: string): string {
  return `/api/consultations/${encodeURIComponent(consultationId)}/editing`;
}

/** Beacon URL: headers cannot be set, so the release takes the id in the query (§9.2-E). */
export function releaseBeaconUrl(consultationId: string, deviceId: string): string {
  return `${editLockPath(consultationId)}?release=1&deviceId=${encodeURIComponent(deviceId)}`;
}

function parseHolder(value: unknown): EditLockHolder | null {
  if (typeof value !== "object" || value === null) return null;
  const h = value as Record<string, unknown>;
  if ((h.role !== "admin" && h.role !== "employee") || typeof h.since !== "string" || typeof h.until !== "string") {
    return null;
  }
  const name = typeof h.name === "string" ? h.name.trim().slice(0, 200) : "";
  return { role: h.role, ...(name !== "" ? { name } : {}), ...(h.sameUser === true ? { sameUser: true } : {}), since: h.since, until: h.until };
}

type Outcome =
  | { kind: "held"; heartbeatMs: number }
  | { kind: "other"; holder: EditLockHolder | null }
  | { kind: "unknown" };

function parseOutcome(res: EditLockResponse): Outcome {
  const d = typeof res.data === "object" && res.data !== null ? (res.data as Record<string, unknown>) : null;
  if (!res.ok || d === null || typeof d.held !== "boolean") return { kind: "unknown" };
  if (d.held) {
    const s = d.heartbeatSeconds;
    return { kind: "held", heartbeatMs: typeof s === "number" && s >= 5 ? s * 1000 : DEFAULT_HEARTBEAT_MS };
  }
  return { kind: "other", holder: parseHolder(d.holder) };
}

export class EditLockController {
  private snapshot: EditLockSnapshot = INITIAL_SNAPSHOT;
  private consultationId: string | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private heartbeatMs = DEFAULT_HEARTBEAT_MS;
  /** Ever held on this open: tells «lost» (we had it) from «other» (never did). */
  private everHeld = false;
  /** Bumped on every open/close: a response from an earlier drawer is dropped. */
  private generation = 0;
  private inFlight = false;

  constructor(
    private readonly deps: EditLockDeps,
    private readonly onChange: (snapshot: EditLockSnapshot) => void,
  ) {}

  getSnapshot(): EditLockSnapshot {
    return this.snapshot;
  }

  /** Drawer opened on `consultationId`: acquire, then renew every heartbeat. */
  open(consultationId: string): void {
    if (this.consultationId === consultationId) return;
    this.close();
    this.consultationId = consultationId;
    this.generation += 1;
    this.everHeld = false;
    this.inFlight = false; // a request of the previous drawer must not block this one
    this.heartbeatMs = DEFAULT_HEARTBEAT_MS;
    this.set({ status: "idle", holder: null });
    void this.send(false);
    this.timer = setInterval(() => this.tick(), this.heartbeatMs);
  }

  /** «Continuar de todos modos»: displace the other workstation. Still advisory. */
  takeover(): void {
    if (this.consultationId !== null) void this.send(true);
  }

  /** Dismiss a lost/unknown notice without touching the lock. */
  dismissNotice(): void {
    if (this.snapshot.status === "lost" || this.snapshot.status === "unknown") {
      this.set({ status: "idle", holder: null });
    }
  }

  /** Drawer closed: stop renewing and release (own lock only — the server checks). */
  close(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    const id = this.consultationId;
    if (id === null) return;
    this.consultationId = null;
    this.generation += 1;
    this.set(INITIAL_SNAPSHOT);
    this.release(id);
  }

  /** `pagehide` (tab closing): `fetch` may be cancelled, a beacon survives. */
  pageHide(): void {
    const id = this.consultationId;
    if (id === null) return;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.consultationId = null;
    this.generation += 1;
    try {
      this.deps.beacon(releaseBeaconUrl(id, this.deps.deviceId()));
    } catch {
      /* the lock expires by itself in 90 s */
    }
  }

  /** The tab became visible again: the lock may have expired while it was hidden. */
  visibilityChanged(): void {
    if (this.consultationId !== null && this.deps.isVisible()) void this.send(false);
  }

  private tick(): void {
    if (this.consultationId === null || !this.deps.isVisible()) return;
    void this.send(false);
  }

  private release(consultationId: string): void {
    // Fire and forget: a failed release only leaves a lock that expires in 90 s.
    try {
      void this.deps
        .request(editLockPath(consultationId), {
          method: "DELETE",
          headers: { "X-Device-Id": this.deps.deviceId() },
        })
        .catch(() => undefined);
    } catch {
      /* same */
    }
  }

  private async send(takeover: boolean): Promise<void> {
    const id = this.consultationId;
    if (id === null || (this.inFlight && !takeover)) return;
    const generation = this.generation;
    this.inFlight = true;
    let outcome: Outcome;
    try {
      const res = await this.deps.request(editLockPath(id), {
        method: "POST",
        headers: { "X-Device-Id": this.deps.deviceId() },
        ...(takeover ? { body: { takeover: true } } : {}),
      });
      outcome = parseOutcome(res);
    } catch {
      outcome = { kind: "unknown" };
    }
    if (generation !== this.generation) {
      // The drawer closed while this request was in flight. If it acquired the
      // lock after our release went out, release again so it does not linger.
      if (outcome.kind === "held") this.release(id);
      return;
    }
    this.inFlight = false;
    this.apply(outcome);
  }

  private apply(outcome: Outcome): void {
    if (outcome.kind === "held") {
      this.everHeld = true;
      this.rearm(outcome.heartbeatMs);
      this.set({ status: "held", holder: null });
    } else if (outcome.kind === "other") {
      this.set({ status: this.everHeld ? "lost" : "other", holder: outcome.holder });
    } else if (this.snapshot.status !== "other" && this.snapshot.status !== "lost") {
      // A failed check never overwrites a known «otro puesto» warning.
      this.set({ status: "unknown", holder: null });
    }
  }

  private rearm(heartbeatMs: number): void {
    if (heartbeatMs === this.heartbeatMs || this.timer === null) return;
    this.heartbeatMs = heartbeatMs;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), heartbeatMs);
  }

  private set(next: EditLockSnapshot): void {
    this.snapshot = next;
    this.onChange(next);
  }
}
