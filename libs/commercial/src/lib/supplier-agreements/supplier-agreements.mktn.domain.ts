import type { AreaAcuerdo, EstadoAcuerdo, EstadoMktn } from '@megadulces/contracts';
import { AcuerdosError } from './supplier-agreements.domain';

/**
 * `[PQ.3.10.2]` La liga de un acuerdo de Mercadotecnia con su MKTN001 — el dominio, sin base de datos (C1).
 *
 * Plan: anexo C §10.24 (DC12, DC46 segundo tramo, DC55, DC56). La base vuelve a exigir lo que cabe en una fila (sólo
 * Mercadotecnia, quién y cuándo, un MKTN001 por acuerdo); lo que cruza tablas —el proveedor, el estado del MKTN001, si
 * ya cumple otro acuerdo— sólo se puede exigir aquí. La misma regla arma la lista para elegir y frena la escritura.
 *
 * DC56: un acuerdo de Mercadotecnia se cumple A MANO, con nota. La liga se ve; no se exige ni cierra nada sola.
 */

/** El acuerdo, como lo necesita la liga. */
export interface AcuerdoParaLigar {
  readonly id: string;
  readonly area: AreaAcuerdo;
  readonly status: EstadoAcuerdo;
  readonly promo_agreement_id: string | null;
}

/** El MKTN001, como lo necesita la liga. */
export interface MktnParaLigar {
  readonly id: string;
  readonly status: EstadoMktn;
  readonly borrado: boolean;
  /** `true` = su clave de proveedor es la de la reunión; `false` = es otra; `null` = el MKTN001 no guarda la clave. */
  readonly mismo_proveedor: boolean | null;
  /** El acuerdo que ya cumple (cualquiera), o `null`. */
  readonly ligado_a: string | null;
}

const conflicto = (m: string) => new AcuerdosError('conflicto', m);

/** Por qué ESTE acuerdo no se liga a ningún MKTN001 (o `null` si sí). */
export function porQueNoSeLiga(a: Pick<AcuerdoParaLigar, 'area' | 'status'>): string | null {
  if (a.area !== 'marketing') return 'Sólo un acuerdo de Mercadotecnia se liga a un MKTN001.';
  if (a.status === 'cancelled') return 'El acuerdo está cancelado: ya no se liga a un MKTN001.';
  return null;
}

/** Por qué ESE MKTN001 no se le liga a `acuerdoId` (o `null` si sí). El que ya es suyo sí (ligar dos veces no cambia nada). */
export function porQueNoEste(acuerdoId: string, p: MktnParaLigar): string | null {
  if (p.borrado) return 'Ese MKTN001 ya no existe en Mercadotecnia.';
  if (p.status === 'cancelado') return 'Ese MKTN001 está cancelado: no cumple el acuerdo.';
  if (p.mismo_proveedor === false) return 'Ese MKTN001 es de otro proveedor.';
  if (p.ligado_a && p.ligado_a.toLowerCase() !== acuerdoId.toLowerCase()) return 'Ese MKTN001 ya cumple otro acuerdo: quítale esa liga primero.';
  return null;
}

/**
 * Exige que `a` se pueda ligar a `p`. Regresa `true` si ya estaba ligado a ese mismo (no hay nada que escribir).
 * Un acuerdo con OTRO MKTN001 no se cambia en silencio: primero se quita la liga.
 */
export function validarLiga(a: AcuerdoParaLigar, p: MktnParaLigar): boolean {
  const motivo = porQueNoSeLiga(a);
  if (motivo) throw conflicto(motivo);
  if (a.promo_agreement_id && a.promo_agreement_id.toLowerCase() === p.id.toLowerCase()) return true;
  if (a.promo_agreement_id) throw conflicto('Este acuerdo ya está ligado a otro MKTN001: quita esa liga primero.');
  if (p.borrado) throw new AcuerdosError('no_encontrado', 'Ese MKTN001 ya no existe en Mercadotecnia.');
  const este = porQueNoEste(a.id, p);
  if (este) throw conflicto(este);
  return false;
}

/** Exige que haya una liga que quitar. Se puede quitar en cualquier estado (libera al MKTN001 para otro acuerdo). */
export function validarQuitar(a: Pick<AcuerdoParaLigar, 'promo_agreement_id'>): void {
  if (!a.promo_agreement_id) throw conflicto('El acuerdo no está ligado a ningún MKTN001.');
}

/** Por qué no se le puede cambiar el área a un acuerdo (o `null` si sí): el ligado a su MKTN001 se queda en Mercadotecnia. */
export function porQueNoCambiaArea(promoAgreementId: string | null, nueva: AreaAcuerdo): string | null {
  if (promoAgreementId && nueva !== 'marketing') return 'Este acuerdo está ligado a su MKTN001: quita la liga antes de cambiarle el área.';
  return null;
}

/** La razón de que un MKTN001 no se ofrezca, para contarla. */
export type FueraDeLaLista = 'otro_proveedor' | 'cancelados' | 'de_otro_acuerdo';

/** A qué cuenta va un MKTN001 que no se ofrece (o `null` si se ofrece). El borrado no llega aquí: no se lee. */
export function fueraPorque(acuerdoId: string, p: MktnParaLigar): FueraDeLaLista | null {
  if (p.status === 'cancelado') return 'cancelados';
  if (p.mismo_proveedor === false) return 'otro_proveedor';
  if (p.ligado_a && p.ligado_a.toLowerCase() !== acuerdoId.toLowerCase()) return 'de_otro_acuerdo';
  return null;
}

interface Ordenable {
  readonly id: string;
  readonly mismo_proveedor: boolean | null;
  readonly fecha_negociacion: string;
}

/** Para elegir: los del mismo proveedor primero, después los que no guardan la clave; lo negociado más nuevo arriba. */
export function ordenarCandidatos<T extends Ordenable>(xs: readonly T[]): T[] {
  const rango = (p: Ordenable) => (p.mismo_proveedor === true ? 0 : 1);
  return [...xs].sort((x, y) => {
    if (rango(x) !== rango(y)) return rango(x) - rango(y);
    if (x.fecha_negociacion !== y.fecha_negociacion) return x.fecha_negociacion > y.fecha_negociacion ? -1 : 1;
    return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  });
}
