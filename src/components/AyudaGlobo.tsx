"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { esAprobado, terminoPorId } from "@/content/ayuda";
import { AyudaTexto } from "@/components/AyudaContenido";

const EVENTO_ABRIR = "ayuda-globo-abrir";
const ANCHO = 300;
const MARGEN = 8;

/** Qué hace una tecla sobre el «?» o su globo: Esc cierra y devuelve el foco; Enter/Espacio los maneja el propio botón. */
export function teclaDelGlobo(key: string, abierto: boolean): "cerrar" | null {
  return abierto && key === "Escape" ? "cerrar" : null;
}

/** Posición fija (viewport) del globo bajo el «?», sin salirse de la pantalla; sube si no cabe abajo. */
export function posicionGlobo(
  r: { left: number; top: number; bottom: number },
  vw: number,
  vh: number,
  alto = 140,
): { left: number; top: number; arriba: boolean } {
  const left = Math.max(MARGEN, Math.min(r.left - 12, vw - ANCHO - MARGEN));
  const arriba = r.bottom + 8 + alto > vh && r.top - 8 - alto > 0;
  return { left, top: arriba ? r.top - 8 : r.bottom + 8, arriba };
}

/**
 * «?» con globo junto a un término que confunde. Es un botón (clic, Enter o Espacio: en tablet no hay mouse).
 * Esc o clic fuera cierran; con Esc el foco vuelve al «?». Un solo globo abierto a la vez.
 * Si el término no existe o está «porRevisar», no pinta nada.
 */
export function AyudaGlobo({ term }: { term: string }) {
  const t = terminoPorId(term);
  const id = useId();
  const botonRef = useRef<HTMLButtonElement>(null);
  const globoRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arriba: boolean } | null>(null);
  const abierto = pos !== null;

  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => {
      if (teclaDelGlobo(e.key, true) !== "cerrar") return;
      e.stopPropagation();
      setPos(null);
      botonRef.current?.focus();
    };
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (botonRef.current?.contains(n) || globoRef.current?.contains(n)) return;
      setPos(null);
    };
    const onOtro = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) setPos(null); };
    const cerrar = () => setPos(null);
    // En `window` y en captura: corre antes que el `document` de un Drawer (que se registró primero y también escucha Esc);
    // así el primer Esc cierra solo el globo y el segundo, el cajón.
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("mousedown", onDown);
    window.addEventListener(EVENTO_ABRIR, onOtro);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener(EVENTO_ABRIR, onOtro);
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [abierto, id]);

  if (!t || !esAprobado(t)) return null;

  const alternar = () => {
    if (abierto) { setPos(null); return; }
    const r = botonRef.current?.getBoundingClientRect();
    if (!r) return;
    window.dispatchEvent(new CustomEvent(EVENTO_ABRIR, { detail: id }));
    setPos(posicionGlobo(r, window.innerWidth, window.innerHeight));
  };

  return (
    <span className="inline-flex align-middle">
      <button
        ref={botonRef}
        type="button"
        aria-label={`Qué es: ${t.termino}`}
        aria-expanded={abierto}
        aria-describedby={abierto ? id : undefined}
        onClick={(e) => { e.stopPropagation(); alternar(); }}
        className={`ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full border p-0 text-xs font-bold leading-none ${abierto ? "border-clinical-blue bg-clinical-blue text-pure-white" : "border-input-border bg-pure-white text-clinical-blue hover:border-clinical-blue"}`}
      >
        ?
      </button>
      {abierto && pos && (
        <div
          ref={globoRef}
          id={id}
          role="dialog"
          aria-label={t.termino}
          style={{ position: "fixed", left: pos.left, top: pos.top, width: ANCHO, transform: pos.arriba ? "translateY(-100%)" : undefined }}
          className="z-[60] max-w-[calc(100vw-16px)] whitespace-normal rounded-md border border-clinical-blue bg-pure-white px-3 py-2.5 text-left text-[13px] font-normal normal-case leading-snug tracking-normal text-slate-text shadow-[0_8px_24px_rgba(15,23,42,0.18)]"
        >
          <AyudaTexto>{t.globo}</AyudaTexto>
          <Link href={`/ayuda#g-${t.id}`} className="mt-1.5 block text-xs font-semibold text-clinical-blue underline underline-offset-2">Ver más en la ayuda</Link>
        </div>
      )}
    </span>
  );
}
