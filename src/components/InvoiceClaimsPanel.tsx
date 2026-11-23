"use client";

import { PanelSkeleton } from "@/components/ui/PanelSkeleton";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleHelp, Clock, Info, Loader2, Lock, OctagonX, RefreshCw, ScanSearch } from "lucide-react";
import {
  parseClaimsResponse,
  claimReleaseAvailability,
  claimStatusPresentation,
  formatClaimAge,
  releaseConfirmationMessage,
  interpretReleaseResponse,
  interpretReconcileResponse,
  parseHeartbeat,
  heartbeatNotice,
  claimReconcileLines,
  needsReinforcedRelease,
  REINFORCED_RELEASE_WARNING,
  type HeartbeatWire,
  parseCreditNoteClaimsResponse,
  creditNoteClaimPresentation,
  creditNoteReleaseConfirmationMessage,
  extractErrorMessage,
  type ClaimStatusPresentation,
  type InvoiceClaimWire,
  type CreditNoteClaimWire,
} from "@/mappers/invoiceClaimsAdmin";
import { formatCOP } from "@/mappers/consultationQueue";
import { apiRequest } from "@/services/apiClient";
import { documentRefText, documentRefTitle } from "@/mappers/documentNumberView";
import { Alert, type AlertTone } from "@/components/ui/Alert";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import {
  PanelCard,
  PanelItem,
  PanelItemHead,
  PanelList,
  PanelMeta,
  PanelPurpose,
  PanelSub,
  RawMessage,
  SessionExpiredAlert,
} from "@/components/ui/AdminPanel";

/**
 * Admin-only safety net for consultations wedged by a claim.
 *
 * Deliberately minimal: with automatic reconciliation in place, blocked
 * emissions went from roughly one in ten to a rare event, so this is a rescue
 * tool rather than a daily-use screen. It exists because the alternative was
 * hand-written SQL against production — which bypasses the server's refusal to
 * release an `emitted` claim and has already caused a real incident.
 *
 * All decisions (parsing, wording, status handling) live in
 * `@/mappers/invoiceClaimsAdmin`; this file only renders and calls fetch.
 * Access is enforced server-side by ADMIN_ONLY_RULES in proxy.ts, not
 * by hiding this component.
 *
 * T14 14.18a (AD-03…AD-06): presentation only. Releasing asks for a checked box («Ya verifiqué en Siigo Nube…»)
 * and a red button named after the action; the server re-checks everything, as before.
 */

const BADGE_TONE: Record<ClaimStatusPresentation["tone"], BadgeTone> = { warning: "warn", danger: "err", neutral: "neutral" };
const ITEM_TONE: Record<ClaimStatusPresentation["tone"], "warn" | "err" | "neutral"> = { warning: "warn", danger: "err", neutral: "neutral" };

function StatusBadge({ presentation }: { presentation: ClaimStatusPresentation }) {
  const Icon = presentation.tone === "danger" ? CircleHelp : presentation.tone === "warning" ? Clock : Info;
  return (
    <Badge tone={BADGE_TONE[presentation.tone]} icon={<Icon className="h-3 w-3" aria-hidden="true" />}>
      {presentation.label}
    </Badge>
  );
}

type Banner = { tone: "ok" | "warn" | "bad"; text: string } | { tone: "session"; text: string } | null;

const BANNER_ALERT: Record<"ok" | "warn" | "bad", AlertTone> = { ok: "ok", warn: "warn", bad: "err" };
const alertIcon = "mt-0.5 h-4 w-4 shrink-0";

function BannerAlert({ banner }: { banner: NonNullable<Banner> }) {
  if (banner.tone === "session") return <SessionExpiredAlert>{banner.text}</SessionExpiredAlert>;
  const Icon = banner.tone === "ok" ? CheckCircle2 : banner.tone === "warn" ? AlertTriangle : OctagonX;
  return <Alert tone={BANNER_ALERT[banner.tone]} icon={<Icon className={alertIcon} aria-hidden="true" />} title={banner.text} />;
}

/** A list that could not be read: 401 → sign in again; 403 → admin only; anything else → «no sabemos si hay…». */
type LoadProblem = { kind: "session" } | { kind: "forbidden" } | { kind: "error"; title: string; text: string };

function LoadProblemAlert({ problem }: { problem: LoadProblem }) {
  if (problem.kind === "session") return <SessionExpiredAlert>Vuelva a entrar para ver los bloqueos; no se desbloqueó nada.</SessionExpiredAlert>;
  if (problem.kind === "forbidden") {
    return (
      <Alert tone="info" icon={<Lock className={alertIcon} aria-hidden="true" />} title="Esta sección es solo para administración">
        Si necesita desbloquear una consulta, pídaselo al área que corresponde.
      </Alert>
    );
  }
  return (
    <Alert tone="err" icon={<OctagonX className={alertIcon} aria-hidden="true" />} title={problem.title}>
      {problem.text}
    </Alert>
  );
}

const retryText = "Pulse «Actualizar» en un minuto; si sigue igual, avise al área que corresponde.";

/**
 * Confirmación en línea de un desbloqueo (AD-04/AD-06): el resumen que hay que comparar con Siigo queda a la vista, el
 * botón rojo no se habilita hasta marcar la casilla y lleva el nombre exacto de la acción. El foco entra en la casilla;
 * Esc cancela. Nada de esto decide qué se puede desbloquear: eso lo siguen decidiendo el mapper y el servidor.
 */
function UnlockConfirm({
  groupLabel,
  heading,
  warning,
  children,
  ackLabel,
  verb,
  busy,
  onConfirm,
  onCancel,
}: {
  groupLabel: string;
  heading: string;
  warning?: string;
  children: ReactNode;
  ackLabel: ReactNode;
  verb: string;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const checkRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    checkRef.current?.focus();
  }, []);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onCancel();
    }
  };
  return (
    <>
      {warning && (
        <Alert tone="err" icon={<OctagonX className={alertIcon} aria-hidden="true" />} title="La revisión automática nunca buscó esta factura en Siigo">
          {warning}
        </Alert>
      )}
      <div
        role="group"
        aria-label={groupLabel}
        onKeyDown={onKeyDown}
        className="flex flex-col gap-2 rounded-md border border-status-rejected-border bg-status-rejected-bg/40 px-3 py-2.5 text-[13px] text-slate-text"
      >
        <div className="flex items-center gap-1.5 font-semibold text-status-rejected-text">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {heading}
        </div>
        <div>{children}</div>
        <label className="flex items-start gap-2">
          <input ref={checkRef} type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-clinical-blue" />
          <span>{ackLabel}</span>
        </label>
        <div className="flex gap-2">
          <Button variant="danger" onClick={onConfirm} disabled={!acknowledged || busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}
            {verb}
          </Button>
          <Button onClick={onCancel}>Cancelar</Button>
        </div>
      </div>
    </>
  );
}

export function InvoiceClaimsPanel() {
  const [claims, setClaims] = useState<InvoiceClaimWire[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<LoadProblem | null>(null);
  const [releasingId, setReleasingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner>(null);
  const [heartbeat, setHeartbeat] = useState<HeartbeatWire | null>(null);
  const [isReconciling, setIsReconciling] = useState(false);
  // «Actualizar» also reloads the partial credit-note section (it calls the same `load` it already had).
  const [ncReload, setNcReload] = useState(0);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadProblem(null);
    try {
      const { ok, status, data } = await apiRequest("/api/invoice-claims", { cache: "no-store" });
      if (!ok) {
        setClaims(null);
        setLoadProblem(
          status === 401
            ? { kind: "session" }
            : status === 403
              ? { kind: "forbidden" }
              : { kind: "error", title: "No se pudo leer la lista de bloqueos", text: `No sabemos si hay consultas bloqueadas. ${retryText}` },
        );
        return;
      }
      const parsed = parseClaimsResponse(data);
      if (parsed === null) {
        setClaims(null);
        setLoadProblem({ kind: "error", title: "No se pudo leer la lista de bloqueos", text: `El servidor respondió algo que no se entiende, así que no se muestra ninguna lista. ${retryText}` });
        return;
      }
      setClaims(parsed);
      setHeartbeat(parseHeartbeat(data));
    } catch {
      setClaims(null);
      setLoadProblem({ kind: "error", title: "No se pudo leer la lista de bloqueos", text: `No hay conexión con el servidor y no sabemos si hay consultas bloqueadas. Pulse «Actualizar» cuando vuelva la conexión.` });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRelease = useCallback(
    async (consultationId: string) => {
      setConfirmingId(null);
      setReleasingId(consultationId);
      setBanner(null);
      try {
        const { status, data } = await apiRequest(`/api/invoice-claims?consultationId=${encodeURIComponent(consultationId)}`, {
          method: "DELETE",
        });
        const outcome = interpretReleaseResponse(status, data, consultationId);
        if (status === 401) {
          setBanner({ tone: "session", text: "Vuelva a entrar; no se desbloqueó nada." });
        } else {
          setBanner({
            tone: outcome.kind === "released" ? "ok" : outcome.kind === "blocked" ? "warn" : "bad",
            text: outcome.message,
          });
        }
        // Reload on `blocked` too: a 409 means the claim turned `emitted` between the list load and this click,
        // and `listOpenClaims` filters `emitted` out — so the row on screen no longer exists server-side.
        if (outcome.kind !== "error") await load();
      } catch {
        setBanner({ tone: "bad", text: `No se pudo desbloquear ${documentRefText(consultationId)}: no hubo conexión con el servidor. No se desbloqueó nada; intente de nuevo.` });
      } finally {
        setReleasingId(null);
      }
    },
    [load],
  );

  const handleReconcile = useCallback(async () => {
    setIsReconciling(true);
    setBanner(null);
    try {
      const { status, data } = await apiRequest("/api/claims/reconcile", { method: "POST" });
      const outcome = interpretReconcileResponse(status, data);
      if (status === 401) {
        setBanner({ tone: "session", text: "Vuelva a entrar; no se revisó nada." });
      } else {
        setBanner({ tone: outcome.kind === "ok" ? "ok" : outcome.kind === "warn" ? "warn" : "bad", text: outcome.message });
      }
      // Reload after errors too: the pass may have resolved claims before it was cut short.
      await load();
    } catch {
      setBanner({ tone: "bad", text: "No hubo conexión con el servidor: no se sabe si la revisión en Siigo llegó a correr. Pulse «Actualizar» para ver cómo quedó la lista." });
    } finally {
      setIsReconciling(false);
    }
  }, [load]);

  const notice = heartbeat ? heartbeatNotice(heartbeat) : null;
  const blockedCount = claims?.length ?? 0;

  return (
    <PanelCard
      title="Emisiones bloqueadas"
      badge={
        blockedCount > 0 ? (
          <Badge tone="err" icon={<Lock className="h-3 w-3" aria-hidden="true" />}>
            {blockedCount} {blockedCount === 1 ? "bloqueada" : "bloqueadas"}
          </Badge>
        ) : undefined
      }
      actions={
        <>
          <Button size="sm" onClick={() => void handleReconcile()} disabled={isReconciling || isLoading} title="Tarda hasta 2 minutos">
            {isReconciling ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />}
            {isReconciling ? "Revisando en Siigo…" : "Revisar ahora en Siigo"}
          </Button>
          <Button size="sm" onClick={() => { void load(); setNcReload((n) => n + 1); }} disabled={isLoading} aria-label="Actualizar la lista de emisiones bloqueadas">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} aria-hidden="true" /> Actualizar
          </Button>
        </>
      }
    >
      <PanelPurpose>
        rescatar consultas que quedaron trabadas porque una emisión falló a mitad de camino. Normalmente está vacío. «Revisar ahora en Siigo» busca sus documentos (tarda hasta 2 min).
      </PanelPurpose>

      {notice && <Alert tone={notice.tone === "bad" ? "err" : "warn"} icon={<Clock className={alertIcon} aria-hidden="true" />} title={notice.text} />}

      {banner && <BannerAlert banner={banner} />}

      {loadProblem && <LoadProblemAlert problem={loadProblem} />}

      {isLoading && claims === null && !loadProblem && (
        <PanelSkeleton rows={4} label="Consultando…" />
      )}

      {claims !== null && claims.length === 0 && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="No hay consultas bloqueadas">
          Es lo normal. Si una emisión falla a mitad de camino, aparecerá aquí.
        </Alert>
      )}

      {claims !== null && claims.length > 0 && (
        <PanelList label="Consultas bloqueadas">
          {claims.map((c) => {
            const presentation = claimStatusPresentation(c.status, c.lastError);
            const availability = claimReleaseAvailability(c);
            const isConfirming = confirmingId === c.consultationId;
            const isReleasing = releasingId === c.consultationId;
            const reconcileLines = claimReconcileLines(c);
            const reinforced = needsReinforcedRelease(c);
            return (
              <PanelItem key={c.consultationId} tone={ITEM_TONE[presentation.tone]}>
                <PanelItemHead who={documentRefTitle(c.consultationId)} end={<StatusBadge presentation={presentation} />} />
                <PanelMeta>
                  Bloqueada {formatClaimAge(c.claimedAt)}
                  {c.invoiceId ? ` · Factura ${c.invoiceId}` : ""}
                </PanelMeta>
                <div className="text-[13px] text-muted">{presentation.hint}</div>
                {c.lastError && <RawMessage label="Mensaje de Siigo (textual)">{c.lastError}</RawMessage>}
                {reconcileLines && (
                  <div className="flex flex-col gap-0.5 text-xs text-muted">
                    <span>{reconcileLines.checked}</span>
                    {reconcileLines.absent && <span>{reconcileLines.absent}</span>}
                    {reconcileLines.provenLabel && (
                      <span className="flex items-center gap-1 self-start rounded-md border border-status-accepted-border bg-status-accepted-bg px-2 py-0.5 font-semibold text-status-accepted-text">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        {reconcileLines.provenLabel}
                      </span>
                    )}
                  </div>
                )}

                {availability.blockedReason && (
                  <div className="flex items-start gap-1.5 text-xs text-muted">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {availability.blockedReason}
                  </div>
                )}
                {availability.releasable && !isConfirming && (
                  <div>
                    <Button size="sm" onClick={() => setConfirmingId(c.consultationId)} disabled={isReleasing}>
                      {isReleasing ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                      Desbloquear…
                    </Button>
                  </div>
                )}

                {isConfirming && (
                  <UnlockConfirm
                    groupLabel={`Confirmar desbloqueo de ${documentRefText(c.consultationId)}`}
                    heading={`Antes de desbloquear ${documentRefText(c.consultationId)}`}
                    warning={reinforced ? REINFORCED_RELEASE_WARNING : undefined}
                    ackLabel={
                      <>
                        Ya verifiqué en Siigo Nube que <b>NO existe</b> una factura emitida para {documentRefText(c.consultationId)}.
                      </>
                    }
                    verb={`Desbloquear ${documentRefText(c.consultationId)}`}
                    busy={isReleasing}
                    onConfirm={() => void handleRelease(c.consultationId)}
                    onCancel={() => setConfirmingId(null)}
                  >
                    {releaseConfirmationMessage(c.consultationId)}
                  </UnlockConfirm>
                )}
              </PanelItem>
            );
          })}
        </PanelList>
      )}
      <CreditNoteClaimsSection reloadToken={ncReload} authAlreadyShown={loadProblem?.kind === "session" || loadProblem?.kind === "forbidden"} />
    </PanelCard>
  );
}


/**
 * C-19 — partial credit-note claims (`/api/credit-note-claims`). Same rescue
 * rules as above: a `resolved` claim is never releasable (the server refuses
 * it too), and an unreadable list is an error, never "nothing blocked".
 */
function CreditNoteClaimsSection({ reloadToken, authAlreadyShown }: { reloadToken: number; authAlreadyShown: boolean }) {
  const [claims, setClaims] = useState<CreditNoteClaimWire[] | null>(null);
  const [problem, setProblem] = useState<LoadProblem | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<Banner>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const { ok, status, data } = await apiRequest("/api/credit-note-claims", { cache: "no-store" });
      const parsed = ok ? parseCreditNoteClaimsResponse(data) : null;
      if (parsed === null) {
        setClaims(null);
        setProblem(
          status === 401
            ? { kind: "session" }
            : status === 403
              ? { kind: "forbidden" }
              : { kind: "error", title: "No se pudo leer la lista de notas crédito parciales bloqueadas", text: `No sabemos si hay devoluciones bloqueadas. ${retryText}` },
        );
        return;
      }
      setClaims(parsed);
    } catch {
      setClaims(null);
      setProblem({ kind: "error", title: "No se pudo leer la lista de notas crédito parciales bloqueadas", text: "No hay conexión con el servidor y no sabemos si hay devoluciones bloqueadas. Pulse «Actualizar» cuando vuelva la conexión." });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, reloadToken]);

  const release = useCallback(async (id: string) => {
    setConfirmingId(null);
    setBusyId(id);
    setBanner(null);
    try {
      const { status, data } = await apiRequest(`/api/credit-note-claims?provetCreditNoteId=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (status === 200) {
        setBanner({ tone: "ok", text: `Devolución #${id} desbloqueada. Ya se puede emitir desde «Notas crédito».` });
      } else if (status === 401) {
        setBanner({ tone: "session", text: "Vuelva a entrar; no se desbloqueó nada." });
      } else {
        setBanner({ tone: "bad", text: extractErrorMessage(data) ?? `No se pudo desbloquear la devolución #${id}.` });
      }
      await load();
    } catch {
      setBanner({ tone: "bad", text: `No se pudo desbloquear la devolución #${id}: no hubo conexión con el servidor. No se desbloqueó nada; intente de nuevo.` });
    } finally {
      setBusyId(null);
    }
  }, [load]);

  const count = claims?.length ?? 0;

  return (
    <>
      <div className="mt-2 border-t border-grid-line pt-2">
        <PanelSub>
          Notas crédito parciales bloqueadas
          {count > 0 && <Badge tone="err">{count}</Badge>}
        </PanelSub>
      </div>
      {banner && <BannerAlert banner={banner} />}
      {problem && !(authAlreadyShown && problem.kind !== "error") && <LoadProblemAlert problem={problem} />}
      {claims === null && !problem && <PanelSkeleton rows={2} label="Consultando notas crédito bloqueadas…" />}
      {claims !== null && claims.length === 0 && (
        <Alert tone="ok" icon={<CheckCircle2 className={alertIcon} aria-hidden="true" />} title="No hay notas crédito parciales bloqueadas." />
      )}
      {claims !== null && claims.length > 0 && (
        <PanelList label="Notas crédito parciales bloqueadas">
          {claims.map((c) => {
            const p = creditNoteClaimPresentation(c.status, c.siigoCreditNoteId);
            const isConfirming = confirmingId === c.provetCreditNoteId;
            const isBusy = busyId === c.provetCreditNoteId;
            return (
              <PanelItem key={c.provetCreditNoteId} tone={ITEM_TONE[p.tone]}>
                <PanelItemHead who={`Devolución #${c.provetCreditNoteId} de Provet`} detail={`· consulta #${c.originalConsultationId}`} end={<StatusBadge presentation={p} />} />
                <PanelMeta>
                  {formatCOP(c.amountCents / 100)} sobre la factura {c.siigoInvoiceId} · bloqueada {formatClaimAge(c.claimedAt)}
                </PanelMeta>
                {p.hint && <div className="text-[13px] text-muted">{p.hint}</div>}
                {c.lastError && <RawMessage label="Mensaje de Siigo (textual)">{c.lastError}</RawMessage>}
                {p.releasable && !isConfirming && (
                  <div>
                    <Button size="sm" disabled={isBusy} onClick={() => setConfirmingId(c.provetCreditNoteId)}>
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Lock className="h-3.5 w-3.5" aria-hidden="true" />}
                      Desbloquear…
                    </Button>
                  </div>
                )}
                {isConfirming && (
                  <UnlockConfirm
                    groupLabel={`Confirmar desbloqueo de la devolución #${c.provetCreditNoteId}`}
                    heading={`Antes de desbloquear la devolución #${c.provetCreditNoteId}`}
                    ackLabel={
                      <>
                        Ya verifiqué en Siigo Nube que <b>NO existe</b> esa nota crédito.
                      </>
                    }
                    verb={`Desbloquear devolución #${c.provetCreditNoteId}`}
                    busy={isBusy}
                    onConfirm={() => void release(c.provetCreditNoteId)}
                    onCancel={() => setConfirmingId(null)}
                  >
                    {creditNoteReleaseConfirmationMessage(c.provetCreditNoteId)}
                  </UnlockConfirm>
                )}
              </PanelItem>
            );
          })}
        </PanelList>
      )}
    </>
  );
}
