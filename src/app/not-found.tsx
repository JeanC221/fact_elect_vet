import { Home, Search } from "lucide-react";
import { buttonClasses } from "@/components/ui/Button";

/** Renders for any unmatched route (broken link, old bookmark, typo in the URL). */
export default function NotFound() {
  return (
    <main className="flex h-screen w-screen items-center justify-center bg-cool-grey p-4">
      <section className="w-full max-w-[440px] space-y-3 rounded-md border border-grid-line bg-pure-white p-6 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-grid-line bg-cool-grey">
            <Search className="h-5 w-5 text-muted" aria-hidden />
          </div>
          <h1 className="text-lg font-semibold text-slate-text">Esta página no existe</h1>
        </div>
        <p className="text-sm text-slate-text">
          La dirección está mal escrita o la página cambió de lugar.
        </p>
        <div className="pt-1">
          <a href="/" className={`${buttonClasses({ variant: "primary", size: "lg" })} w-full`}>
            <Home className="h-3.5 w-3.5" aria-hidden /> Ir a la cola
          </a>
        </div>
      </section>
    </main>
  );
}
