"use client";

import { useState } from "react";
import Link from "next/link";
import { CircleHelp } from "lucide-react";
import { guiaHref, pantallaPorId } from "@/content/ayuda";
import { AyudaContenido } from "@/components/AyudaContenido";
import { Drawer } from "@/components/ui/Drawer";
import { buttonClasses } from "@/components/ui/Button";
import { useIsReadOnlyViewport } from "@/hooks/useIsReadOnlyViewport";

/** Clases del botón «¿Cómo funciona?»: azul claro con texto (Q1), mismo lugar en cada pantalla. */
export const AYUDA_BOTON_CLASSES = `${buttonClasses({ variant: "secondary", size: "md" })} whitespace-nowrap border-info-border bg-info-bg text-info-text hover:border-clinical-blue`;

/** Versión pequeña (28 px) para cabeceras apretadas, como la del panel «Facturar consulta». */
export const AYUDA_BOTON_SM_CLASSES = AYUDA_BOTON_CLASSES.replace(buttonClasses({ variant: "secondary", size: "md" }), buttonClasses({ variant: "secondary", size: "sm" }));

interface PanelProps {
  /** Id de la pantalla en `src/content/ayuda.ts`. */
  pantalla: string;
  open: boolean;
  onClose: () => void;
  soloConsulta?: boolean;
}

/** Panel lateral con la ayuda de una pantalla. Esc cierra; el foco queda dentro y vuelve al botón (Drawer). */
export function AyudaPanel({ pantalla, open, onClose, soloConsulta = false }: PanelProps) {
  const p = pantallaPorId(pantalla);
  if (!p) return null;
  return (
    <Drawer open={open} onClose={onClose} title={<>Cómo funciona: {p.titulo}</>} closeLabel="Cerrar la ayuda"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Link href={guiaHref(p)} className="text-[13px] font-semibold text-clinical-blue underline underline-offset-2 hover:text-clinical-blue-hover">Ver la guía completa</Link>
          <button type="button" onClick={onClose} className={buttonClasses({ variant: "secondary", size: "md" })}>Cerrar</button>
        </div>
      }
    >
      <AyudaContenido pantalla={p} soloConsulta={soloConsulta} />
    </Drawer>
  );
}

/** «¿Cómo funciona?» (en celular «Ayuda»): abre el panel de ayuda de la pantalla. */
/** AJ-02: `label` distingue dos botones en la misma pantalla (cada uno abre un texto distinto). */
export function AyudaBoton({ pantalla, className, label = "¿Cómo funciona?" }: { pantalla: string; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const soloConsulta = useIsReadOnlyViewport();
  if (!pantallaPorId(pantalla)) return null;
  return (
    <>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={(e) => { e.currentTarget.focus(); setOpen(true); }} className={className ? `${AYUDA_BOTON_CLASSES} ${className}` : AYUDA_BOTON_CLASSES}>
        <CircleHelp className="h-4 w-4" aria-hidden="true" />
        <span className="max-sm:hidden">{label}</span>
        <span className="sm:hidden">Ayuda</span>
      </button>
      <AyudaPanel pantalla={pantalla} open={open} onClose={() => setOpen(false)} soloConsulta={soloConsulta} />
    </>
  );
}
