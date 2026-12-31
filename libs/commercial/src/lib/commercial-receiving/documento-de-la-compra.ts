import type { Knex } from 'knex';
import type { ClaseDeDocumento, DocumentoDeLaCompra } from '@megadulces/contracts';
import { pedidoEnBase } from './avance-de-la-orden';
import { completarFichas, type Fichas } from './lo-que-se-espera';
import { mismoSku, porContar } from './vale-de-la-oc';

const TIPO: Record<ClaseDeDocumento, number> = { compra: 35, vale: 37, entrada: 40 };

/**
 * `[PQ.112.23]` Un documento de Kepler de la compra `oc`, renglón por renglón y sin precios (DR46). `null` si no es de esa compra:
 * el mismo folio suele existir en las tres series, así que se busca por su cadena y no sólo por el número.
 *
 * ⛔ Del vale se enseña lo que dice, tal cual: en la 08 se captura en cajas y en Padre Hidalgo en la unidad base.
 */
export async function leerDocumento(trx: Knex, sucursal: string, oc: string, clase: ClaseDeDocumento, folio: string): Promise<DocumentoDeLaCompra | null> {
  const { rows } = await trx.raw(
    `SELECT x.c5 AS serie, btrim(x.c6) AS folio, to_char(x.c9, 'YYYY-MM-DD') AS fecha, NULLIF(btrim(x.c32), '') AS proveedor
       FROM kepler_ods.kdm1 x
      WHERE x.sucursal = ? AND x.c1 = ? AND x.c2 = 'X' AND x.c3 = 'A' AND x.c4 = ? AND btrim(x.c6) = ? AND btrim(x.c43) <> 'C'
        AND CASE x.c4 WHEN 35 THEN btrim(x.c6) = ? WHEN 37 THEN x.c37 = 35 AND x.c39 = ?
            ELSE x.c37 = 37 AND EXISTS (SELECT 1 FROM kepler_ods.kdm1 v WHERE v.sucursal = x.sucursal AND v.c1 = x.c1 AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c37 = 35 AND v.c6 = x.c39 AND v.c39 = ?) END
      LIMIT 1`, [sucursal, sucursal, TIPO[clase], folio, oc, oc, oc]);
  const doc = (rows as Array<{ serie: number; folio: string; fecha: string; proveedor: string | null }>)[0];
  if (!doc) return null;
  const { rows: lineas } = await trx.raw(
    `SELECT btrim(d.c8) AS sku, NULLIF(btrim(d.c10), '') AS nombre, d.c9::float8 AS cantidad, btrim(COALESCE(d.c11, '')) AS unidad
       FROM kepler_ods.kdm2 d
      WHERE d.sucursal = ? AND d.c1 = ? AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = ? AND d.c5 = ? AND d.c6 = ? AND btrim(COALESCE(d.c8, '')) <> '' AND d.c9 <> 0
      ORDER BY d.c7`, [sucursal, sucursal, TIPO[clase], doc.serie, doc.folio]);
  const ls = lineas as Array<{ sku: string; nombre: string | null; cantidad: number; unidad: string }>;
  const fichas: Fichas = new Map();
  await completarFichas(trx, sucursal, ls.map((l) => l.sku), fichas);
  return {
    clase, folio: doc.folio, fecha: doc.fecha, proveedor_nombre: doc.proveedor,
    renglones: ls.map((l) => {
      const ficha = fichas.get(mismoSku(l.sku));
      const n = Number(l.cantidad);
      const base = clase === 'entrada' ? n : clase === 'compra' ? pedidoEnBase(n, l.unidad, ficha) : null;
      return {
        sku: l.sku, nombre: ficha?.nombre ?? l.nombre, base, unidad_base: ficha?.unidad_base ?? null,
        cantidad: ficha && base != null ? porContar(base, ficha) : null, como_dice: `${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}${l.unidad ? ` ${l.unidad}` : ''}`,
      };
    }),
  };
}
