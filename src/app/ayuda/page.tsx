import Link from "next/link";
import { NavBar } from "@/components/NavBar";
import { AyudaContenido, AyudaNoDisponible, AyudaTexto } from "@/components/AyudaContenido";
import { Alert } from "@/components/ui/Alert";
import {
  DIA_RECEPCION,
  GLOSARIO,
  NOTA_PERSONAL_ADMIN,
  REGLA_DE_ORO,
  RUTINA_ADMIN,
  esAprobado,
  pantallasDe,
  type Audiencia,
} from "@/content/ayuda";

export const metadata = { title: "Ayuda" };

const TAB = (activa: boolean) =>
  `inline-flex h-9 items-center rounded-t-md border border-b-0 border-grid-line px-3.5 text-sm font-semibold ${activa ? "bg-pure-white text-slate-text shadow-[inset_0_3px_0_#0052CC]" : "bg-transparent text-muted hover:bg-pure-white/60"}`;

/**
 * /ayuda — guía de recepción y guía de administración (misma fuente que los paneles: src/content/ayuda.ts).
 * Server component sin estado: la guía activa viaja en `?guia=admin`. Lo ve cualquiera con sesión (el proxy ya lo exige;
 * recepción solo ve avisos «avise al área que corresponde»).
 */
export default async function AyudaPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const guia: Audiencia = (await searchParams).guia === "admin" ? "admin" : "recepcion";
  const pantallas = pantallasDe(guia);
  const glosario = GLOSARIO.filter(esAprobado);
  const inicio = guia === "admin" ? "rutina" : "dia";

  return (
    <main className="flex h-screen w-screen flex-col bg-cool-grey">
      <NavBar />
      <div className="scrollbar-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-6 pt-3">
        <div className="mx-auto flex w-full max-w-5xl flex-col">
          <h1 className="mb-2 text-lg font-semibold text-slate-text">Ayuda</h1>
          <nav aria-label="Guías" className="flex gap-1">
            <Link href="/ayuda" aria-current={guia === "recepcion" ? "page" : undefined} className={TAB(guia === "recepcion")}>Recepción</Link>
            <Link href="/ayuda?guia=admin" aria-current={guia === "admin" ? "page" : undefined} className={TAB(guia === "admin")}>Administración</Link>
          </nav>
          <div className="grid gap-5 rounded-b-md rounded-tr-md border border-grid-line bg-pure-white p-4 lg:grid-cols-[200px_minmax(0,1fr)]">
            <nav aria-label="Temas" className="flex flex-col gap-0.5 text-[13px] lg:sticky lg:top-0 lg:self-start">
              <span className="px-2.5 pb-1 text-[11px] font-bold uppercase tracking-wide text-muted">Empiece aquí</span>
              <a href={`#${inicio}`} className="rounded-md px-2.5 py-1.5 text-slate-text hover:bg-cool-grey">{guia === "admin" ? "Su rutina" : "Su día en 4 pasos"}</a>
              <span className="px-2.5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted">Pantallas</span>
              {pantallas.map((p) => (
                <a key={p.id} href={`#${p.id}`} className="rounded-md px-2.5 py-1.5 text-slate-text hover:bg-cool-grey">{p.titulo}</a>
              ))}
              <a href="#glosario" className="mt-2 rounded-md px-2.5 py-1.5 font-semibold text-clinical-blue hover:bg-cool-grey">Qué significa cada palabra</a>
            </nav>
            <div className="flex min-w-0 flex-col gap-8">
              <section id={inicio} aria-labelledby={`${inicio}-t`} className="flex scroll-mt-3 flex-col gap-3">
                <h2 id={`${inicio}-t`} className="text-base font-semibold text-slate-text">{guia === "admin" ? "Su rutina" : "Su día en 4 pasos"}</h2>
                <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-slate-text">
                  {(guia === "admin" ? RUTINA_ADMIN : DIA_RECEPCION).map((t) => <li key={t}><AyudaTexto>{t}</AyudaTexto></li>)}
                </ol>
                {guia === "recepcion" ? (
                  <Alert tone="warn" title="Regla de oro"><AyudaTexto>{REGLA_DE_ORO}</AyudaTexto></Alert>
                ) : (
                  <p className="text-[13px] text-muted">{NOTA_PERSONAL_ADMIN.replaceAll("`", "")}</p>
                )}
              </section>
              {pantallas.map((p) => (
                <section key={p.id} id={p.id} aria-labelledby={`${p.id}-t`} className="flex scroll-mt-3 flex-col gap-3 border-t border-grid-line pt-5">
                  <h2 id={`${p.id}-t`} className="text-base font-semibold text-slate-text">{p.titulo}</h2>
                  <AyudaContenido pantalla={p} />
                </section>
              ))}
              <section id="glosario" aria-labelledby="glosario-t" className="flex scroll-mt-3 flex-col gap-3 border-t border-grid-line pt-5">
                <h2 id="glosario-t" className="text-base font-semibold text-slate-text">Qué significa cada palabra</h2>
                {glosario.length === 0 ? (
                  <AyudaNoDisponible />
                ) : (
                  <dl className="flex flex-col divide-y divide-grid-line text-[13px]">
                    {glosario.map((t) => (
                      <div key={t.id} id={`g-${t.id}`} className="grid scroll-mt-3 grid-cols-[minmax(0,12rem)_1fr] gap-x-4 py-2 max-sm:grid-cols-1">
                        <dt className="font-semibold text-slate-text">{t.termino}</dt>
                        <dd className="text-slate-text"><AyudaTexto>{t.globo}</AyudaTexto></dd>
                      </div>
                    ))}
                  </dl>
                )}
              </section>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
