import type { CapturaPropia } from './conteo-anaquel';

/**
 * ⭐⭐ `[ICR.Z1.25]` **Lo anotado en ESTE teléfono sobrevive a que la app se cierre.**
 *
 * Edgar, prueba de campo 2-dic: *«en el sistema de caché luego menciona cuántos productos llevabas pero
 * no cuáles; se cierra y muchas veces regresa a la interfaz de "iniciar conteo"»*. «Hoy llevas N» viene
 * del servidor; la LISTA («Lo anotado en este anaquel», Corregir, Deshacer) vivía sólo en memoria, así
 * que al cerrar la app desaparecía.
 *
 * Se guarda la copia de lo que este teléfono anotó, por folio y por persona (otra persona en el mismo
 * teléfono no ve lo ajeno). ⛔ NO se guarda la fase, el anaquel ni el estado del conteo: eso sigue
 * viniendo del servidor (`[ICR.T0]`). Deshacer y Corregir van al servidor por `scan_uuid`, que valida.
 */
const PREFIJO = 'ic-anotado:';
/** El mismo tope que la memoria de la pantalla (`.slice(-400)`). */
export const TOPE_ANOTADO = 400;

const clave = (folio: string, usuario: string): string => `${PREFIJO}${usuario}:${folio}`;

function esCaptura(x: unknown, folio: string): x is CapturaPropia {
  if (!x || typeof x !== 'object') return false;
  const c = x as Partial<CapturaPropia>;
  return typeof c.scan_uuid === 'string' && c.count_id === folio && typeof c.cantidad === 'number' && typeof c.ts === 'number';
}

export function leerAnotadoDelTelefono(folio: string | null | undefined, usuario: string | null | undefined): CapturaPropia[] {
  if (!folio || !usuario) return [];
  try {
    const crudo = JSON.parse(localStorage.getItem(clave(folio, usuario)) ?? '[]') as unknown;
    return Array.isArray(crudo) ? crudo.filter((c) => esCaptura(c, folio)).slice(-TOPE_ANOTADO) : [];
  } catch {
    return [];
  }
}

export function guardarAnotadoDelTelefono(
  folio: string | null | undefined,
  usuario: string | null | undefined,
  capturas: readonly CapturaPropia[],
): void {
  if (!folio || !usuario) return;
  try {
    localStorage.setItem(clave(folio, usuario), JSON.stringify(capturas.filter((c) => c.count_id === folio).slice(-TOPE_ANOTADO)));
  } catch { /* sin almacenamiento: dura mientras la app esté abierta */ }
}
