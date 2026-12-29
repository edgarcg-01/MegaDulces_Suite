/**
 * `[RD.CAJA.6]` `[RD.CAJA.8]` Las rutas de una sucursal, los traspasos que falta recibir en el camión y el día de cada ruta.
 *
 * Sólo LEE: el traspaso es de Kepler y sale de la vista que ya existe (`analytics.v_rd_route_shipment_lines`), y su nota, del
 * encabezado (`kepler_ods.kdm1`): es lo único que separa la carga del día de un ajuste de inventario. Lo que pasó en el camión sale del libro de la caja (`commercial.pos_events`). Recibir la carga o regresar mercancía NO se escribe aquí: son
 * actos que el equipo sube por la misma puerta que sus ventas (`pos-libro.ts`).
 *
 * El costo del traspaso no viaja: quien vende no lo necesita.
 */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Knex } from 'knex';
import {
  ACTOS_DEL_DIA, DIAS_EMBARQUE, diaDeRuta, esAjusteDeInventario, rutaDelEquipo,
  type CargaPrevia, type DiaDeRuta, type EmbarqueDeRuta, type EventoDeRuta,
} from '@megadulces/contracts/pos/ruta-directa';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Las rutas de Ruta Directa que carga una sucursal. Vacío = esa sucursal no tiene camionetas. */
export async function rutasDeSucursal(trx: Knex.Transaction, tenantId: string, suc: string): Promise<string[]> {
  const r = await trx.raw(`SELECT route_no FROM analytics.mv_rd_route_identity WHERE tenant_id = ? AND suc_emisor = ? ORDER BY route_no`, [tenantId, suc]);
  return r.rows.map((x: { route_no: string }) => x.route_no);
}

export interface EquipoDeRuta { warehouse_code: string; ruta: string }

/** De qué sucursal y ruta es un equipo. Lo dice la central, no quien pregunta. */
export async function equipoDeRuta(trx: Knex.Transaction, tenantId: string, deviceId: string): Promise<EquipoDeRuta> {
  if (!UUID.test(deviceId)) throw new BadRequestException('El id del equipo no es un UUID.');
  const d = await trx('commercial.pos_devices').where({ tenant_id: tenantId, id: deviceId }).whereNull('retired_at').first('warehouse_code', 'label');
  if (!d) throw new NotFoundException('Este equipo no está registrado.');
  const ruta = rutaDelEquipo(d.label);
  if (!ruta) throw new BadRequestException('Este equipo no es de una ruta.');
  return { warehouse_code: String(d.warehouse_code).trim(), ruta };
}

/**
 * Los traspasos de los últimos días que ningún equipo de esa ruta ha recibido, del más nuevo al más viejo. El mismo producto
 * en la misma unidad viene a veces en dos renglones: se junta, porque en el camión es una sola pila. Los que ajustan el
 * inventario también viajan, marcados: quien los ve decide, y ninguno desaparece sin explicación.
 */
export async function embarquesPorRecibir(trx: Knex.Transaction, tenantId: string, e: EquipoDeRuta, hoy: string): Promise<EmbarqueDeRuta[]> {
  const r = await trx.raw(
    `WITH l AS (
       SELECT coalesce(btrim(serie), '') AS serie, folio, business_date, sku, upper(btrim(unidad)) AS unidad,
              max(coalesce(nullif(btrim(producto_erp), ''), sku)) AS producto, sum(qty) AS qty
         FROM analytics.v_rd_route_shipment_lines
        WHERE tenant_id = ? AND route_no = ? AND business_date > ?::date - ?::int AND business_date <= ?::date
        GROUP BY 1, 2, 3, 4, 5)
     SELECT l.serie, l.folio, to_char(l.business_date, 'YYYY-MM-DD') AS fecha, l.sku, l.unidad, l.producto, round(l.qty, 3)::float AS qty,
            nullif(btrim(concat_ws(' ', k.c24, k.c25, k.c26)), '') AS nota
       FROM l
       LEFT JOIN kepler_ods.kdm1 k ON k.sucursal = ? AND k.c1 = ? AND k.c2 = 'U' AND k.c3 = 'D' AND k.c4 = 41 AND k.c5::text = l.serie AND k.c6 = l.folio
      WHERE NOT EXISTS (
        SELECT 1 FROM commercial.pos_events ev
         WHERE ev.tenant_id = ? AND ev.warehouse_code = ? AND ev.kind = 'carga_recibida' AND ev.occurred_at >= ?::date - 30
           AND ev.payload->>'ruta' = ? AND ev.payload->>'folio' = l.folio AND ev.payload->>'serie' = l.serie)
      ORDER BY l.business_date DESC, l.folio DESC, l.serie, l.producto, l.unidad`,
    [tenantId, e.ruta, hoy, DIAS_EMBARQUE, hoy, e.warehouse_code, e.warehouse_code, tenantId, e.warehouse_code, hoy, e.ruta],
  );
  const por = new Map<string, EmbarqueDeRuta>();
  for (const x of r.rows as { serie: string; folio: string; fecha: string; sku: string; unidad: string; producto: string; qty: number; nota: string | null }[]) {
    const k = x.serie + '|' + x.folio;
    if (!por.has(k)) por.set(k, { serie: x.serie, folio: x.folio, fecha: x.fecha, renglones: [], nota: x.nota, ajuste: esAjusteDeInventario(x.nota) });
    por.get(k)!.renglones.push({ sku: x.sku, producto: x.producto, unidad: x.unidad, cantidad: Number(x.qty) });
  }
  return [...por.values()];
}

/**
 * La última carga que un equipo contó en un día anterior SIN haber vendido después: es con la que salió. En Padre Hidalgo el
 * traspaso se captura en la tarde, ya de regreso, para el día siguiente. Una carga con ventas posteriores ya es de aquel día.
 */
async function cargasPrevias(trx: Knex.Transaction, tenantId: string, fecha: string, equipos: string[]): Promise<Map<string, CargaPrevia>> {
  const r = await trx.raw(
    `SELECT DISTINCT ON (c.device_id) c.device_id, c.occurred_at, c.payload->>'folio' AS folio, jsonb_array_length(c.payload->'renglones') AS renglones
       FROM commercial.pos_events c
      WHERE c.tenant_id = ? AND c.device_id = ANY(?::uuid[]) AND c.kind = 'carga_recibida' AND jsonb_typeof(c.payload->'renglones') = 'array'
        AND c.occurred_at >= (?::date - ?::int)::timestamp AT TIME ZONE 'America/Mexico_City'
        AND c.occurred_at < (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'
        AND NOT EXISTS (SELECT 1 FROM commercial.pos_events t
                         WHERE t.tenant_id = c.tenant_id AND t.device_id = c.device_id AND t.seq > c.seq AND t.kind = 'ticket_cerrado'
                           AND t.occurred_at < (?::date)::timestamp AT TIME ZONE 'America/Mexico_City')
      ORDER BY c.device_id, c.seq DESC`,
    [tenantId, equipos, fecha, DIAS_EMBARQUE, fecha, fecha],
  );
  return new Map(r.rows.map((x: { device_id: string; occurred_at: Date; folio: string | null; renglones: number }) =>
    [x.device_id, { at: new Date(x.occurred_at).toISOString(), folio: x.folio ?? '', renglones: Number(x.renglones) }]));
}

/** El día de cada equipo de ruta que hizo algo en esa fecha (México). `sucursales` null = todas las del alcance. */
export async function diasDeRuta(trx: Knex.Transaction, tenantId: string, fecha: string, sucursales: string[] | null): Promise<DiaDeRuta[]> {
  if (sucursales && !sucursales.length) return [];
  const r = await trx.raw(
    `SELECT e.device_id, e.seq, e.kind, e.occurred_at, e.received_at, e.warehouse_code, e.actor, e.authorized_by, e.payload, d.label
       FROM commercial.pos_events e
       JOIN commercial.pos_devices d ON d.tenant_id = e.tenant_id AND d.id = e.device_id
      WHERE e.tenant_id = ? AND d.label ~ '^Ruta [0-9]' AND e.kind = ANY(?::text[])
        AND e.occurred_at >= (?::date)::timestamp AT TIME ZONE 'America/Mexico_City'
        AND e.occurred_at < (?::date + 1)::timestamp AT TIME ZONE 'America/Mexico_City'
        ${sucursales ? 'AND e.warehouse_code = ANY(?::text[])' : ''}
      ORDER BY e.device_id, e.seq`,
    [tenantId, [...ACTOS_DEL_DIA], fecha, fecha, ...(sucursales ? [sucursales] : [])],
  );
  const por = new Map<string, { label: string; eventos: EventoDeRuta[] }>();
  for (const x of r.rows) {
    const g = por.get(x.device_id) ?? { label: x.label as string, eventos: [] };
    g.eventos.push({
      device_id: x.device_id, seq: Number(x.seq), kind: x.kind, occurred_at: new Date(x.occurred_at).toISOString(), received_at: new Date(x.received_at).toISOString(),
      warehouse_code: String(x.warehouse_code), actor: x.actor, authorized_by: x.authorized_by, payload: x.payload,
    });
    por.set(x.device_id, g);
  }
  if (!por.size) return [];
  const previas = await cargasPrevias(trx, tenantId, fecha, [...por.keys()]);
  return [...por].map(([id, g]) => diaDeRuta(g.eventos, g.label, previas.get(id) ?? null))
    .sort((a, b) => a.warehouse_code.localeCompare(b.warehouse_code) || (a.ruta ?? '').localeCompare(b.ruta ?? '', 'es', { numeric: true }));
}
