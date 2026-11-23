/** UX10: textos de duplicados y pulido (auditoría UX 2026-11-23). Solo texto; ninguna regla de emisión. */
import { documentRefText } from "./documentNumberView";

/** G-12: un solo verbo para cualquier 401; no se culpa a las 8 horas si fue Administración. */
export const SESSION_CLOSED_TITLE = "Su sesión se cerró";
export const SESSION_CLOSED_TEXT = "Pasa a las 8 horas o cuando Administración cambia su cuenta. Inicie sesión de nuevo.";
export const SESSION_AGAIN_HINT = "Inicie sesión de nuevo.";

/** L-01: «credenciales» es jerga; el aviso de «olvidó la contraseña» queda solo en el pie de la página. */
export const INVALID_CREDENTIALS_TEXT = "El correo o la contraseña no coinciden. Revíselos e intente de nuevo.";

/** F-06: en Pruebas la factura no llega a la DIAN. */
export const submittingTitle = (production: boolean): string =>
  production ? "Enviando la factura a Siigo y la DIAN…" : "Enviando la factura a Siigo…";

/** F-08: «Facturar factura 11260004512» era redundante. */
export const drawerTitleText = (key: string): string => {
  const ref = documentRefText(key);
  return ref.startsWith("factura ") ? `Emitir factura · Provet ${ref.slice("factura ".length)}` : `Emitir factura · ${ref}`;
};

/** F-10 */
export const EDIT_LOCK_UNKNOWN_TEXT = "Puede seguir; si tiene dudas, pregunte a sus compañeros antes de emitir.";

/** AJ-04 */
export const BILLING_START_BACKDATE_HELP = "Entre hace 1 día y 7 días adelante. Para atrasarla más de 1 día, pídalo a soporte técnico después de revisar Siigo Nube.";

/** CA-04 */
export const DIRECT_EMISSION_CHECKBOX = "Mostrar «Facturar» en las ventas listas";

/** U-03 */
export const USERS_SUBTITLE = "Cree cuentas, restablezca contraseñas y desactive o reactive al equipo.";

/** C-13: una venta de mostrador no tiene paciente. */
export const QUEUE_MISSING_PARTY_HINT = "Revise en Provet que tengan cliente (y paciente, si son consultas).";

/** CR-03 */
export const KEYS_WORK_TEXT = "Las llaves funcionan. Esta pantalla no las guarda: si son nuevas, envíelas a soporte técnico para cargarlas en el servidor.";

/** H-05: «ya están en la DIAN» solo es cierto para una factura aceptada (o anulada). */
export const snapshotLockText = (status: string | undefined): string => {
  if (status === "Rejected") return "La DIAN no la aceptó: se corrige en Siigo Nube.";
  if (status === "Draft") return "La DIAN aún no la tiene aceptada: confírmelo en Siigo Nube.";
  return "Estos datos ya están en la DIAN y no se pueden cambiar. Si hay un error, genere una nota crédito y vuelva a facturar.";
};
