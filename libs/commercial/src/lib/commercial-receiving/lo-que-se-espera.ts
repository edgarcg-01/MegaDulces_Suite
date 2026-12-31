import type { Knex } from 'knex';
import type { ProductoParaCaja } from '@megadulces/contracts';
import { pedidoEnBase } from './avance-de-la-orden';
import { leerFichas } from './receiving-boxes.service';
import { mismoSku } from './vale-de-la-oc';

/** `[PQ.112.23]` Lo que se pidió y lo que trae el vale, por orden y producto, en unidad base (DR46). Sólo lee. */

const OC_DOCTYPE = 'XA3501';

export interface ProductoPedido {
  sku: string;
  nombre: string | null;
  /** `null`: pedido en cajas y sin caja en la ficha. */
  base: number | null;
}

export type Fichas = Map<string, ProductoParaCaja>;

/** Lo que pide cada compra. Llena `fichas` con las de sus productos. */
export async function leerPedido(trx: Knex, tenantId: string, sucursal: string, folios: readonly string[], fichas: Fichas): Promise<Map<string, Map<string, ProductoPedido>>> {
  const m = new Map<string, Map<string, ProductoPedido>>();
  if (!folios.length) return m;
  const { rows } = await trx.raw(
    `SELECT folio, btrim(sku) AS sku, NULLIF(btrim(nombre), '') AS nombre, cantidad::float8 AS cantidad, unidad
       FROM analytics.erp_purchase_doc_lines
      WHERE tenant_id = ? AND doctype = ? AND sucursal = ? AND folio = ANY (?::text[]) AND btrim(COALESCE(sku, '')) <> ''
      ORDER BY folio, CASE WHEN btrim(linea) ~ '^[0-9]+$' THEN btrim(linea)::int END NULLS LAST`,
    [tenantId, OC_DOCTYPE, sucursal, [...folios]]);
  const lineas = rows as Array<{ folio: string; sku: string; nombre: string | null; cantidad: number | null; unidad: string | null }>;
  await completarFichas(trx, sucursal, lineas.map((l) => l.sku), fichas);
  for (const l of lineas) {
    const k = mismoSku(l.sku);
    const de = m.get(l.folio) ?? new Map<string, ProductoPedido>();
    const base = l.cantidad == null ? null : pedidoEnBase(Number(l.cantidad), l.unidad, fichas.get(k));
    const ya = de.get(k);
    de.set(k, { sku: l.sku, nombre: fichas.get(k)?.nombre ?? l.nombre, base: !ya ? base : ya.base == null || base == null ? null : ya.base + base });
    m.set(l.folio, de);
  }
  return m;
}

/** Lo que trae el vale vivo de cada compra, sumando si son varios. ⛔ En unidad base: ver `vale-de-la-oc.ts`. */
export async function leerDelVale(trx: Knex, sucursal: string, folios: readonly string[]): Promise<Map<string, Map<string, number>>> {
  const m = new Map<string, Map<string, number>>();
  if (!folios.length) return m;
  const { rows } = await trx.raw(
    `SELECT v.c39 AS folio, upper(btrim(d.c8)) AS sku, sum(d.c9)::float8 AS base
       FROM kepler_ods.kdm1 v
       JOIN kepler_ods.kdm2 d ON d.sucursal = v.sucursal AND d.c1 = v.c1 AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 37 AND d.c5 = v.c5 AND d.c6 = v.c6
      WHERE v.sucursal = ? AND v.c1 = ? AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c37 = 35 AND v.c39 = ANY (?::text[]) AND btrim(v.c43) <> 'C'
        AND btrim(COALESCE(d.c8, '')) <> ''
      GROUP BY v.c39, upper(btrim(d.c8)) HAVING sum(d.c9) > 0`, [sucursal, sucursal, [...folios]]);
  for (const r of rows as Array<{ folio: string; sku: string; base: number }>) {
    const de = m.get(r.folio) ?? new Map<string, number>();
    de.set(r.sku, Number(r.base));
    m.set(r.folio, de);
  }
  return m;
}

export async function completarFichas(trx: Knex, sucursal: string, skus: Iterable<string>, fichas: Fichas): Promise<void> {
  const faltan = [...new Set([...skus].map((s) => s.trim()).filter((s) => s && !fichas.has(mismoSku(s))))];
  for (const f of faltan.length ? await leerFichas(trx, sucursal, faltan) : []) fichas.set(mismoSku(f.sku), f);
}
