import type { LoQueTrae } from './captura-mixta';
import type { OtraUbicacion } from './otras-ubicaciones';
import type { ParteContada } from './seguimiento.logic';

/**
 * `[ICR.SEG.31]` Lo escrito y no guardado, en este teléfono: con varias ubicaciones se camina entre una y otra, y Android cierra la
 * pantalla en el camino. Una llave por persona, producto y lugar. **Nunca lanza**: sin almacenamiento, la pantalla sigue igual.
 */
export interface BorradorDelConteo { texto: string; unidad: string | null; partes: ParteContada[]; otras: OtraUbicacion[]; trae: LoQueTrae }

const PREFIJO = 'icr.seguimiento.borrador.';
/** Una jornada: lo mismo que dura apartado un producto empezado (`[ICR.SEG.22]`). Después, el anaquel ya cambió. */
const CADUCA_MS = 8 * 60 * 60 * 1000;

const llave = (uid: string, tarea: string, bin: string | null): string => `${PREFIJO}${uid}|${tarea}|${bin ?? ''}`;

export function guardarBorrador(uid: string | null, tarea: string, bin: string | null, b: BorradorDelConteo | null, ahora = Date.now()): void {
  if (!uid) return;
  try {
    if (!b || (!b.texto.trim() && !b.partes.length && !b.otras.length)) localStorage.removeItem(llave(uid, tarea, bin));
    else localStorage.setItem(llave(uid, tarea, bin), JSON.stringify({ ...b, en: ahora }));
  } catch { /* sin almacenamiento: sólo no se recupera */ }
}

export function leerBorrador(uid: string | null, tarea: string, bin: string | null, ahora = Date.now()): BorradorDelConteo | null {
  if (!uid) return null;
  try {
    const x = JSON.parse(localStorage.getItem(llave(uid, tarea, bin)) ?? 'null') as (BorradorDelConteo & { en?: number }) | null;
    if (!x || ahora - (x.en ?? 0) > CADUCA_MS || typeof x.texto !== 'string' || !Array.isArray(x.partes) || !Array.isArray(x.otras)) return null;
    return { texto: x.texto, unidad: x.unidad ?? null, partes: x.partes, otras: x.otras, trae: x.trae ?? {} };
  } catch {
    return null;
  }
}

/** Los de otros productos que ya caducaron no se quedan en el teléfono para siempre. */
export function limpiarBorradoresViejos(ahora = Date.now()): void {
  try {
    for (const k of Object.keys(localStorage).filter((x) => x.startsWith(PREFIJO))) {
      const en = (JSON.parse(localStorage.getItem(k) ?? '{}') as { en?: number }).en ?? 0;
      if (ahora - en > CADUCA_MS) localStorage.removeItem(k);
    }
  } catch { /* nada que limpiar */ }
}
