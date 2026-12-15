import type { Knex } from 'knex';
import {
  errorDeMotivo,
  MOTIVOS_CAJA,
  MOTIVOS_SURTIDO,
  SIN_MOTIVO_REGISTRADO,
  textoDeMotivo,
  type ChecadoCambio,
  type ChecadoRevisarCambioDto,
  type ChecadoVerdict,
} from '@megadulces/contracts';

/**
 * `[GP.ST.5]` **Checado con los cambios primero** (anexo `FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §3).
 *
 * Un CAMBIO del surtido es un renglón del pedido donde lo surtido (`wave_allocations.qty_allocated`) no es lo pedido
 * (`wave_order_lines.qty_requested`): no hubo, hubo menos, caja por piezas (GP.ST.2). Se deriva de la ola cada vez
 * (regla 2: no se copia); lo único que se guarda es la revisión del checador (`commercial.order_check_change_reviews`).
 *
 * Sólo en olas de Telemarketing (D1 de GP.ST.5): es donde el surtidor deja motivo obligatorio. Lo de Sucursal se checa
 * como hoy. Un cambio sin confirmar no deja terminar el checado; uno «No cuadra» cuenta como diferencia.
 */

/** Las reglas de cantidad del checado (`checado.service.ts`), recibidas para no duplicarlas ni importarlas en círculo. */
export interface ReglasDeCantidad {
  cuadra: (esperado: number, real: number, sePesa: boolean) => boolean;
  enUnidad: (base: number, unidadBase: string | null, unidadPedida: string | null, factorPedida: number | null) => string;
}

/** Un renglón del pedido en la ola, con la revisión del checador si la hay. */
export interface FilaCambio {
  product_id: string;
  sku: string | null;
  nombre: string | null;
  qty_unit: string | null;
  requested: number | string;
  allocated: number | string | null;
  qty_presentacion: number | string | null;
  unidad_presentacion: string | null;
  reason_code: string | null;
  note: string | null;
  verdict: string | null;
  review_reason: string | null;
  review_note: string | null;
  reviewed_at: Date | string | null;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Lo pedido en la unidad en que se pidió («1 CJA»); sin presentación, en la base. */
function pedidoTexto(f: FilaCambio, r: ReglasDeCantidad): { texto: string; unidad: string | null; factor: number | null } {
  const req = Number(f.requested) || 0;
  const pres = Number(f.qty_presentacion) || 0;
  const u = f.unidad_presentacion ? String(f.unidad_presentacion).toUpperCase() : null;
  if (pres > 0 && u) {
    const factor = r3(req / pres);
    return { texto: r.enUnidad(req, f.qty_unit, u, factor), unidad: u, factor };
  }
  return { texto: r.enUnidad(req, f.qty_unit, null, null), unidad: null, factor: null };
}

/** Los cambios del pedido, en el orden de la lista. Lo surtido igual a lo pedido no es cambio. */
export function armarCambios(filas: readonly FilaCambio[], r: ReglasDeCantidad): ChecadoCambio[] {
  const out: ChecadoCambio[] = [];
  for (const f of filas) {
    const req = Number(f.requested) || 0;
    const sur = Number(f.allocated) || 0;
    const sePesa = String(f.qty_unit ?? '').toUpperCase() === 'KG';
    if (r.cuadra(req, sur, sePesa)) continue;
    const p = pedidoTexto(f, r);
    const verdict = f.verdict === 'cuadra' || f.verdict === 'no_cuadra' ? (f.verdict as ChecadoVerdict) : null;
    out.push({
      product_id: f.product_id,
      sku: f.sku,
      producto: f.nombre,
      pedido_texto: p.texto,
      surtido_texto: r.enUnidad(sur, f.qty_unit, p.unidad, p.factor),
      motivo_texto: f.reason_code ? textoDeMotivo(MOTIVOS_SURTIDO, f.reason_code, f.note) : SIN_MOTIVO_REGISTRADO,
      revision: verdict
        ? {
            verdict: verdict,
            reason_code: verdict === 'no_cuadra' ? f.review_reason : null,
            motivo_texto: verdict === 'no_cuadra' && f.review_reason ? textoDeMotivo(MOTIVOS_CAJA, f.review_reason, f.review_note) : null,
            revisado_at: f.reviewed_at instanceof Date ? f.reviewed_at.toISOString() : String(f.reviewed_at ?? ''),
          }
        : null,
    });
  }
  return out;
}

/** Cuántos cambios faltan por confirmar. Con uno, el checado no se termina. */
export function sinConfirmar(cambios: readonly ChecadoCambio[] | undefined): number {
  return (cambios ?? []).filter((c) => !c.revision).length;
}

/** Los cambios que el checador marcó «No cuadra»: son diferencias del checado. */
export function noCuadran(cambios: readonly ChecadoCambio[] | undefined): ChecadoCambio[] {
  return (cambios ?? []).filter((c) => c.revision?.verdict === 'no_cuadra');
}

/** ¿La revisión que manda la pantalla es válida? «No cuadra» con motivo de `MOTIVOS_CAJA`; «Cuadra» sin motivo. */
export function errorDeRevision(dto: Partial<ChecadoRevisarCambioDto> | null | undefined): string | null {
  const v = dto?.verdict;
  if (v !== 'cuadra' && v !== 'no_cuadra') return 'Elige «Cuadra» o «No cuadra».';
  if (v === 'cuadra') return null;
  return errorDeMotivo(MOTIVOS_CAJA, { reason_code: dto?.reason_code ?? '', note: dto?.note ?? null });
}

/** ¿Ya existe la tabla de revisiones? Sin la migración, los cambios no se muestran ni frenan (se registra en el log). */
export async function hayRevisiones(trx: Knex | Knex.Transaction): Promise<boolean> {
  const { rows } = await trx.raw(`SELECT to_regclass('commercial.order_check_change_reviews') IS NOT NULL AS hay`);
  return !!rows[0]?.hay;
}

/**
 * Los cambios del surtido de un checado, con su revisión. `undefined` = no aplica (no es de Telemarketing) o no se
 * puede medir (tabla sin migrar): la pantalla no pinta nada y el checado sigue como hoy.
 */
export async function leerCambios(trx: Knex.Transaction, checkId: string, r: ReglasDeCantidad): Promise<ChecadoCambio[] | undefined> {
  if (!(await hayRevisiones(trx))) return undefined;
  const { rows } = await trx.raw(
    `SELECT wol.product_id, p.sku, p.nombre, wol.qty_unit,
            wol.qty_requested AS requested, wa.qty_allocated AS allocated, wol.qty_presentacion, wol.unidad_presentacion,
            wl.reason_code, wl.note,
            rv.verdict, rv.reason_code AS review_reason, rv.note AS review_note, rv.reviewed_at,
            pw.origen
       FROM commercial.order_checks oc
       JOIN commercial.picking_waves pw ON pw.id = oc.wave_id
       JOIN commercial.wave_order_lines wol ON wol.wave_id = oc.wave_id AND wol.order_id = oc.order_id
       LEFT JOIN catalog.products p ON p.id = wol.product_id
       LEFT JOIN commercial.wave_allocations wa ON wa.wave_id = wol.wave_id AND wa.order_id = wol.order_id AND wa.product_id = wol.product_id
       LEFT JOIN commercial.wave_lines wl ON wl.wave_id = wol.wave_id AND wl.product_id = wol.product_id
       LEFT JOIN commercial.order_check_change_reviews rv ON rv.check_id = oc.id AND rv.product_id = wol.product_id
      WHERE oc.id = ?
      ORDER BY p.nombre NULLS LAST, p.sku NULLS LAST, wol.product_id`,
    [checkId],
  );
  const filas = rows as Array<FilaCambio & { origen: string | null }>;
  if (!filas.length || filas[0].origen !== 'TELEMARK') return undefined;
  return armarCambios(filas, r);
}
