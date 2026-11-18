// H-5 (Plan NC): guarda un Blob como archivo descargado. El enlace se agrega al DOM y la URL del objeto
// se revoca con retraso: revocarla en el mismo turno del clic corta la descarga en algunos navegadores.
export const REVOKE_DELAY_MS = 10_000;

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
