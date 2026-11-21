import { useEffect, useState } from "react";

/**
 * A clock that re-renders its component every `everyMs` (default 30 s): the only trigger of «Actualizado hace X» in the
 * credit-note tab. It reads no server data; the list itself refreshes on mount, after a write and on «Actualizar».
 */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs]);
  return now;
}
