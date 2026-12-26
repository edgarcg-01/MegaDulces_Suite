/**
 * `[PGP.234.2]` **Lo que se va capturando en «Preparar pago» en varias partes sobrevive a un refresco.**
 *
 * Francisco, 2026-12-24: una nómina lleva 20 partes o más y, si la pantalla se cerraba o se refrescaba, se perdía todo lo
 * tecleado. Mismo patrón que la cotización a medias (`[COT.32]`): vive en `localStorage`, con el usuario en la llave (en una
 * PC compartida nadie ve lo de otro), y todo acceso va en try/catch: sin almacenamiento la pantalla sigue igual.
 *
 * ⛔ Es un borrador de ESE navegador, no el registro: el pago no cambia hasta «Partir y preparar», y el servidor lo revisa todo.
 */

export const VERSION_A_MEDIAS = 1;
/** Más viejo que esto ya no es «lo que estaba capturando»: se descarta solo. */
export const VIGENCIA_A_MEDIAS_MS = 7 * 86_400_000;
/** Debe estar en `PREFIJOS_TRABAJO_SIN_ENVIAR` (`@megadulces/ui-web`): si no, un token vencido lo borra. La prueba lo amarra. */
export const PREFIJO_A_MEDIAS = 'pago-a-medias:';

export interface PagoAMedias<P> {
  v: number;
  /** epoch ms del último guardado. */
  guardado: number;
  /** El importe del pago al capturar: si cambió, se dice. */
  importe: number;
  metodo: string | null;
  varias: boolean;
  origen: string | null;
  cuenta: string | null;
  destino: string;
  caja: string;
  partes: P[];
}

export const claveAMedias = (usuario: string, pago: string): string => `${PREFIJO_A_MEDIAS}${usuario}:${pago}`;

function almacen(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** `true` sólo si quedó escrito: la pantalla no dice «se guarda» si el navegador no dejó. */
export function guardarAMedias<P>(clave: string, b: PagoAMedias<P>, s: Storage | null = almacen()): boolean {
  try {
    if (!s) return false;
    s.setItem(clave, JSON.stringify(b));
    return true;
  } catch { return false; }
}

export function borrarAMedias(clave: string, s: Storage | null = almacen()): void {
  try { s?.removeItem(clave); } catch { /* sin almacenamiento no hay nada que borrar */ }
}

/** Lo guardado, o `null` si no hay, venció, es de otra versión o no se puede leer (y entonces lo quita). */
export function leerAMedias<P>(clave: string, ahora = Date.now(), s: Storage | null = almacen()): PagoAMedias<P> | null {
  try {
    const raw = s?.getItem(clave);
    if (!raw) return null;
    let b: PagoAMedias<P> | null = null;
    try { b = JSON.parse(raw) as PagoAMedias<P>; } catch { /* ilegible: se quita abajo */ }
    if (b?.v !== VERSION_A_MEDIAS || !Array.isArray(b.partes) || b.partes.length < 2 || !(ahora - b.guardado < VIGENCIA_A_MEDIAS_MS)) {
      borrarAMedias(clave, s);
      return null;
    }
    return b;
  } catch { return null; }
}

/** Quita los vencidos del usuario: llevan nombres y cuentas, y un pago que ya no se abre nunca los limpiaría. */
export function limpiarVencidos(usuario: string, ahora = Date.now(), s: Storage | null = almacen()): void {
  try {
    const claves = Array.from({ length: s?.length ?? 0 }, (_, i) => s?.key(i) ?? '').filter((k) => k.startsWith(claveAMedias(usuario, '')));
    for (const k of claves) leerAMedias(k, ahora, s);
  } catch { /* sin almacenamiento */ }
}
