/**
 * `[ICR.PB.4]` — **El preconteo de la bodega: el folio en dos tiempos.** Anexo:
 * `docs/IMPLEMENTACION/FASES/FASE_ICR_ANEXO_PRECONTEO_DE_BODEGA_2026-12-07.md` §3, §3b (B1) y §10.
 *
 * Un 13+13 total se puede abrir **en preconteo** (`status = 'open'`): sin foto de Kepler, sin hora de corte y sin
 * congelar la sucursal. En ese estado sólo cuentan las personas con reserva de un tipo de ubicación (`[ICR.PB.2]`),
 * y sólo en anaqueles cuyos niveles activos son TODOS de su reserva (la bodega pura). El día del inventario el
 * capitán **corta**: en ese instante se toma la foto del libro y se congela, y empieza el conteo general. Las
 * capturas del preconteo ya están en el mismo folio, por el mismo camino (un solo camino de captura, ADR-056).
 *
 * ⛔ Por qué la bodega PURA y no «cualquier anaquel con un nivel de bodega»: un anaquel mixto tiene niveles de piso
 * que se siguen vendiendo hasta el corte. Contarlos el día anterior valdría lo que había ayer, no lo del corte.
 *
 * Aquí viven las piezas sin estado: las condiciones SQL de la cola, la regla de la captura y la foto del corte.
 */
import { ConflictException, ForbiddenException, BadRequestException } from '@nestjs/common';
import type { Knex } from 'knex';
import { leerReserva } from './reserva-por-tipo';
import { es1313 } from './trece-mas-trece/no-aplica-al-13';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El folio está en preconteo: un 13+13 abierto, sin corte. */
export function enPreconteo(folio: { status?: string | null; method?: string | null; cut_at?: unknown } | null | undefined): boolean {
  return !!folio && folio.status === 'open' && es1313(folio) && !folio.cut_at;
}

/** Llaves estables de los rechazos del preconteo (la pantalla y las pruebas las distinguen). */
export const PRECONTEO_SOLO_RESERVADO = 'PRECONTEO_SOLO_RESERVADO';
export const PRECONTEO_SIN_NIVEL = 'PRECONTEO_SIN_NIVEL';

/**
 * En preconteo, una captura sólo entra en un NIVEL de un tipo reservado a quien captura. Sin nivel no se sabe dónde
 * se contó, y lo que no se sabe dónde se contó no se puede sellar.
 */
export async function exigirNivelDeLaReserva(trx: Knex.Transaction, countId: string, uid: string, binId: string | null | undefined): Promise<void> {
  const nivel = String(binId ?? '').trim();
  if (!nivel || !UUID.test(nivel))
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: PRECONTEO_SIN_NIVEL,
      message: 'En el preconteo cada captura va en un nivel del anaquel. Elige el nivel y vuelve a anotar.',
    });
  const reserva = await leerReserva(trx, countId, uid);
  const fila = (await trx('commercial.warehouse_bins').where({ id: nivel }).first('inventory_class')) as { inventory_class?: string | null } | undefined;
  if (!reserva.medida || !reserva.mias.length || !fila?.inventory_class || !reserva.mias.includes(fila.inventory_class))
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: PRECONTEO_SOLO_RESERVADO,
      message: 'El preconteo es sólo de la bodega y de quien la tiene reservada. Lo demás se cuenta después del corte.',
    });
}

/**
 * Condición para el `WHERE` de la cola en preconteo: el anaquel (alias `rack`, un `warehouse_bins`) tiene niveles
 * activos y TODOS son de un tipo de `mias`. Sin reserva propia, ningún anaquel (`false`).
 */
export function condicionDePreconteo(rack: string, mias: readonly string[]): { sql: string; bindings: string[][] } {
  if (!mias.length) return { sql: 'false', bindings: [] };
  const niveles = (extra: string) => `EXISTS (
         SELECT 1 FROM commercial.warehouse_bins pv
          WHERE pv.warehouse_id = ${rack}.warehouse_id
            AND pv.zona IS NOT DISTINCT FROM ${rack}.zona
            AND pv.pasillo IS NOT DISTINCT FROM ${rack}.pasillo
            AND pv.rack = ${rack}.rack
            AND pv.active = true AND COALESCE(pv.estado, 'activa') <> 'baja'${extra})`;
  return {
    sql: `(${rack}.id IS NOT NULL AND ${niveles('')} AND NOT ${niveles(` AND (pv.inventory_class IS NULL OR NOT (pv.inventory_class = ANY(?::text[])))`)})`,
    bindings: [[...mias]],
  };
}

/** Lo que la cola le contesta en preconteo a quien no tiene reserva. */
export const MOTIVO_SIN_PRECONTEO =
  'Este inventario está en preconteo de bodega: sólo cuenta quien tiene la bodega reservada. Tú cuentas después del corte.';

export interface FotoDelLibro {
  countId: string;
  warehouseId: string;
  /** Códigos de promoción que no se siembran (no se cuentan en un anaquel). */
  promociones: string[];
  /** Folio de prueba: sólo estos productos. `null` = el almacén entero. */
  subsetIds: string[] | null;
  /**
   * `true` = es el CORTE de un folio que viene del preconteo: los renglones que ya nacieron (lo preconteado) toman el
   * teórico de la foto y no se duplican. Antes de sembrar, todo teórico vuelve a 0: lo que el libro ya no trae al
   * corte vale 0 al corte, no lo que valía cuando alguien lo encontró.
   */
  alCortar: boolean;
  /**
   * `[ICR.PB.4b]` `true` = sembrar el UNIVERSO del preconteo: los mismos productos, con teórico 0 (no hay foto todavía)
   * y sin pisar lo que ya exista. Al cortar, `alCortar` pone el teórico de la foto a todos.
   */
  sinTeorico?: boolean;
}

/**
 * ⭐⭐ La FOTO DEL CORTE de un folio total, del libro con negativos (`analytics.v_inventory_count_book`). La misma
 * consulta abre un folio normal y corta uno que viene del preconteo: dos copias de esta foto divergirían (ADR-056).
 * Todo lo que el libro dice distinto de cero, con su signo, más lo ubicado que el libro da en cero o ni conoce.
 * Devuelve cuántos renglones sembró o actualizó.
 */
export async function sembrarFotoDelLibro(trx: Knex.Transaction, f: FotoDelLibro): Promise<number> {
  if (f.alCortar) {
    await trx('commercial.inventory_count_items').where({ count_id: f.countId }).update({ expected_qty: 0, updated_at: trx.fn.now() });
  }
  const subset = f.subsetIds !== null;
  const r = (await trx.raw(
    `WITH ubicados AS (
       SELECT DISTINCT v.product_id
         FROM commercial.v_product_bin_location v
        WHERE v.warehouse_id = ? AND v.tenant_id = public.current_tenant_id()
     ),
     libro AS (
       SELECT b.tenant_id, b.product_id, b.qty_stock_units, b.display_box_factor, b.unit_source
         FROM analytics.v_inventory_count_book b
        WHERE b.warehouse_id = ? AND b.tenant_id = public.current_tenant_id()
     ),
     universo AS (
       SELECT l.tenant_id, l.product_id,
              -- `[ICR.PB.4b]` Sin foto (el universo del preconteo) el teórico es 0: no se inventa uno.
              CASE WHEN ?::boolean THEN 0 ELSE l.qty_stock_units END AS expected,
              NULLIF(l.display_box_factor, 0) AS factor,
              l.unit_source
         FROM libro l
       UNION ALL
       SELECT public.current_tenant_id(), u.product_id, 0, NULLIF(h.display_box_factor, 0), h.unit_source
         FROM ubicados u
         LEFT JOIN LATERAL (
           SELECT e.display_box_factor, e.unit_source
             FROM analytics.v_erp_stock_on_hand e
            WHERE e.warehouse_id = ? AND e.product_id = u.product_id
              AND e.tenant_id = public.current_tenant_id()
            LIMIT 1
         ) h ON true
        WHERE NOT EXISTS (SELECT 1 FROM libro l2 WHERE l2.product_id = u.product_id)
     )
     INSERT INTO commercial.inventory_count_items
       (tenant_id, count_id, product_id, aisle_id, location, expected_qty, status,
        unit_label, unit_factor, unit_source)
     SELECT un.tenant_id, ?, un.product_id, NULL::uuid, NULL::text, un.expected, 'pending',
            NULL, un.factor, un.unit_source
       FROM universo un
      WHERE NOT (un.product_id = ANY(?::uuid[]))
      ${subset ? 'AND un.product_id = ANY(?::uuid[])' : ''}
     ${f.alCortar
       ? `ON CONFLICT (tenant_id, count_id, product_id) DO UPDATE
            SET expected_qty = EXCLUDED.expected_qty,
                unit_factor  = COALESCE(EXCLUDED.unit_factor, commercial.inventory_count_items.unit_factor),
                unit_source  = COALESCE(EXCLUDED.unit_source, commercial.inventory_count_items.unit_source),
                updated_at   = now()`
       : f.sinTeorico ? 'ON CONFLICT (tenant_id, count_id, product_id) DO NOTHING' : ''}`,
    subset
      ? [f.warehouseId, f.warehouseId, f.sinTeorico === true, f.warehouseId, f.countId, f.promociones, f.subsetIds]
      : [f.warehouseId, f.warehouseId, f.sinTeorico === true, f.warehouseId, f.countId, f.promociones],
  )) as { rowCount?: number };
  return r.rowCount ?? 0;
}

/** El sello de un anaquel preconteado, como lo dice quien lo revisa. */
export type Sello = 'intacto' | 'roto';

export const SELLO_SIN_CORTE = 'SELLO_SIN_CORTE';
export const SELLO_NO_PRECONTEADO = 'SELLO_NO_PRECONTEADO';
export const SELLO_PROPIO = 'SELLO_PROPIO';
export const SELLO_YA_REVISADO = 'SELLO_YA_REVISADO';

/** Valida la forma del pedido de revisar un sello, antes de abrir la transacción. */
export function validarPedidoDeSello(dto: { aisle_id?: unknown; sello?: unknown } | null | undefined): { aisleId: string; sello: Sello } {
  const aisleId = String(dto?.aisle_id ?? '').trim();
  if (!UUID.test(aisleId)) throw new BadRequestException('aisle_id inválido');
  const sello = String(dto?.sello ?? '');
  if (sello !== 'intacto' && sello !== 'roto') throw new BadRequestException("sello debe ser 'intacto' o 'roto'");
  return { aisleId, sello };
}

/** El 409 de un sello que no se puede revisar, con su llave. */
export function rechazoDeSello(code: string, message: string): ConflictException {
  return new ConflictException({ statusCode: 409, error: 'Conflict', code, message });
}
