import type { RequisitionVigencia } from './compras.service';

/**
 * `[RQ.1]` + `[PQ.175]` **El aviso de costos vigentes de una requisición**, el mismo en la ficha y en la
 * bandeja. Función pura (sin Angular) para que la regla se pruebe sin levantar el componente.
 *
 * `[PQ.175]` (2026-12-08): el aviso decía «Recalcula antes de aprobar — aprobar está frenado hasta
 * entonces» en tres casos en que no era cierto:
 *  · en una requisición **ya aprobada** (no hay nada que aprobar: lo que importa es que sale a Kepler
 *    con el costo capturado);
 *  · en una pendiente cuyo costo se movió **5 % o menos**: `approve()` la pone al día sola y la aprueba
 *    (`[PQ.26]` D2, Edgar 2026-10-29);
 *  · en una aprobada que ya está en Kepler (o que Kepler frena por duplicada), donde recalcular en la
 *    Suite ya no cambia ninguna OC.
 */

/** Arriba de este cambio del monto, aprobar se frena (`approve()` en el servidor, `[PQ.26]` D2). */
export const CAMBIO_QUE_FRENA = 0.05;

/** Cuánto se movió el monto, como fracción. Sin monto capturado, 1: el servidor frena igual. */
export function cambioDelMonto(v: Pick<RequisitionVigencia, 'monto_capturado' | 'monto_hoy'>): number {
  const antes = Number(v.monto_capturado) || 0;
  return antes > 0 ? Math.abs((Number(v.monto_hoy) || 0) - antes) / antes : 1;
}

export interface AvisoVigencia { tono: 'ok' | 'mal' | 'gris'; icono: string; texto: string }

interface RequisicionVig {
  estado: string;
  vigencia?: RequisitionVigencia | null;
  dias?: number | null;
  kepler_folio?: string | null;
  oc_folio?: string | null;
  /** Si Kepler ya tiene un documento que la frena, no sale: su costo no se escribe (`[PQ.174]`). */
  ya_en_kepler?: readonly unknown[] | null;
}

/** `null` = no hay nada que avisar (ni por aprobar ni aprobada esperando Kepler). */
export function avisoVigencia(r: RequisicionVig, money: (n: number) => string): AvisoVigencia | null {
  const esperaKepler = r.estado === 'approved' && !r.kepler_folio && !r.oc_folio && !r.ya_en_kepler?.length;
  if (r.estado !== 'pending_approval' && !esperaKepler) return null;
  const v = r.vigencia;
  const edad = r.dias != null ? ` · ${r.dias} día(s) parada` : '';
  if (!v || v.vigente == null) {
    return { tono: 'gris', icono: 'pi-question-circle',
      texto: `Sin costo de hoy para comparar${v ? ` en sus ${v.renglones} renglones` : ''}${edad}.` };
  }
  if (v.vigente) {
    const cola = v.sin_medir > 0 ? ` (${v.sin_medir} renglón(es) sin costo de hoy)` : '';
    return { tono: 'ok', icono: 'pi-check-circle',
      texto: `Los ${v.medibles} renglones con costo de hoy conservan el que se capturó${cola}${edad}.` };
  }
  const cambio = cambioDelMonto(v);
  const cola = v.sin_medir > 0 ? ` · ${v.sin_medir} sin costo de hoy` : '';
  const hecho = `${v.movidos} de ${v.medibles} renglones ya no tienen el costo de hoy: ${money(v.monto_capturado)} capturados contra ${money(v.monto_hoy)} actuales, sin impuestos (${(cambio * 100).toFixed(1)} %)${cola}${edad}.`;
  if (esperaKepler) {
    return { tono: 'mal', icono: 'pi-exclamation-triangle', texto: `${hecho} Sale a Kepler con el costo capturado: recalcula si debe salir con el de hoy.` };
  }
  if (cambio > CAMBIO_QUE_FRENA) {
    return { tono: 'mal', icono: 'pi-exclamation-triangle', texto: `${hecho} Recalcula antes de aprobar: arriba de 5 % no se aprueba sola.` };
  }
  return { tono: 'gris', icono: 'pi-info-circle', texto: `${hecho} Al aprobarla se pone al día sola.` };
}
