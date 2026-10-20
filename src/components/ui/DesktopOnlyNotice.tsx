import type { ReactNode } from "react";
import Link from "next/link";
import { Home, Monitor, User } from "lucide-react";
import { buttonClasses } from "./Button";

interface DesktopOnlyNoticeProps {
  title: string;
  children: ReactNode;
  /** Versión corta (sin botones) para un bloque dentro de una página que sí se usa en el celular. */
  compact?: boolean;
}

/** Aviso «Use un computador» (T16 R-08): solo se ve bajo 640 px; el contenido real va en `hidden sm:…`. */
export function DesktopOnlyNotice({ title, children, compact = false }: DesktopOnlyNoticeProps) {
  if (compact) {
    return (
      <section className="flex w-full items-start gap-2.5 rounded-md border border-grid-line bg-pure-white p-3 sm:hidden">
        <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-slate-text">{title}</h2>
          <p className="text-[13px] text-muted">{children}</p>
        </div>
      </section>
    );
  }
  return (
    <section className="flex w-full max-w-[400px] flex-col gap-3 rounded-md border border-grid-line bg-pure-white p-4 sm:hidden">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-info-bg text-clinical-blue">
        <Monitor className="h-[22px] w-[22px]" aria-hidden="true" />
      </span>
      <h1 className="text-lg font-semibold text-slate-text">{title}</h1>
      <p className="text-sm text-slate-text">{children}</p>
      <Link href="/" className={`${buttonClasses({ variant: "primary", size: "lg" })} w-full`}>
        <Home className="h-4 w-4" aria-hidden="true" /> Volver a la cola
      </Link>
      <Link href="/settings/profile" className={`${buttonClasses({ variant: "secondary", size: "lg" })} w-full`}>
        <User className="h-4 w-4" aria-hidden="true" /> Mi perfil
      </Link>
    </section>
  );
}
