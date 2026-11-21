import type { ReactNode } from "react";
import { Info } from "lucide-react";
import {
  AYUDA_PENDIENTE,
  TEXTO_EN_REVISION,
  esAprobado,
  terminosVisibles,
  trozosDeTexto,
  type AyudaPantalla,
  type AyudaTermino,
} from "@/content/ayuda";

/** Texto con `**negrita**` (nombres exactos de botones y estados). */
export function AyudaTexto({ children }: { children: string }) {
  return (
    <>
      {trozosDeTexto(children).map((t, i) => (t.negrita ? <b key={i} className="font-semibold">{t.texto}</b> : <span key={i}>{t.texto}</span>))}
    </>
  );
}

const H4 = "text-xs font-bold uppercase tracking-wide text-muted";

function Seccion({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className={H4}>{titulo}</h3>
      {children}
    </section>
  );
}

interface Props {
  pantalla: AyudaPantalla;
  /** Celular: solo se consulta, así que se avisa arriba. */
  soloConsulta?: boolean;
  /** Para pruebas: glosario alterno. */
  glosario?: AyudaTermino[];
}

/** Estado vacío de un texto que no se puede mostrar: «Texto en revisión» o «Ayuda pendiente». */
export function AyudaNoDisponible({ pendienteMotivo }: { pendienteMotivo?: string }) {
  return (
    <div className="rounded-md border border-dashed border-input-border px-3 py-2.5 text-[13px] text-slate-text">
      <p className="font-semibold">{pendienteMotivo ? AYUDA_PENDIENTE : TEXTO_EN_REVISION}</p>
      <p className="mt-0.5 text-muted">
        {pendienteMotivo ?? "Este texto todavía no está aprobado. Si tiene dudas, pregunte al área que corresponde."}
      </p>
    </div>
  );
}

/**
 * Cuerpo de la ayuda de una pantalla: Para qué sirve · Cómo se usa · Si algo sale mal. Lo usan el panel de cada pantalla y la
 * página /ayuda (misma fuente: src/content/ayuda.ts). Un texto «porRevisar» NO se pinta: solo dice «Texto en revisión».
 */
export function AyudaContenido({ pantalla, soloConsulta = false, glosario }: Props) {
  if (!esAprobado(pantalla)) return <AyudaNoDisponible pendienteMotivo={pantalla.pendienteMotivo} />;
  const terminos = terminosVisibles(pantalla, glosario);
  return (
    <div className="flex flex-col gap-4 text-sm text-slate-text">
      {soloConsulta && (
        <div role="status" className="flex items-start gap-2 rounded-md border border-info-border bg-info-bg px-3 py-2 text-[13px] text-info-text">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span><b className="font-semibold">Solo consulta.</b> Para facturar, use un computador o una tablet.</span>
        </div>
      )}
      <Seccion titulo="Para qué sirve">
        <p><AyudaTexto>{pantalla.paraQue}</AyudaTexto></p>
      </Seccion>
      <Seccion titulo={pantalla.listaEnVezDePasos ?? "Cómo se usa"}>
        {pantalla.listaEnVezDePasos ? (
          <ul className="flex list-disc flex-col gap-1 pl-5">{pantalla.pasos.map((p) => <li key={p}><AyudaTexto>{p}</AyudaTexto></li>)}</ul>
        ) : (
          <ol className="flex list-decimal flex-col gap-1 pl-5">{pantalla.pasos.map((p) => <li key={p}><AyudaTexto>{p}</AyudaTexto></li>)}</ol>
        )}
      </Seccion>
      <Seccion titulo="Si algo sale mal">
        <ul className="flex flex-col gap-1.5">
          {pantalla.fallas.map((f) => (
            <li key={f} className="rounded-md border border-status-draft-border bg-status-draft-bg px-2.5 py-1.5 text-[13px] text-status-draft-text">
              <AyudaTexto>{f}</AyudaTexto>
            </li>
          ))}
        </ul>
      </Seccion>
      {pantalla.nota && <p className="text-[13px] text-muted"><AyudaTexto>{pantalla.nota}</AyudaTexto></p>}
      {terminos.length > 0 && (
        <Seccion titulo="Qué significa cada palabra">
          <dl className="flex flex-col divide-y divide-grid-line text-[13px]">
            {terminos.map((t) => (
              <div key={t.id} className="grid grid-cols-[minmax(0,9rem)_1fr] gap-x-3 py-1.5 max-sm:grid-cols-1">
                <dt className="font-semibold">{t.termino}</dt>
                <dd><AyudaTexto>{t.globo}</AyudaTexto></dd>
              </div>
            ))}
          </dl>
        </Seccion>
      )}
    </div>
  );
}
