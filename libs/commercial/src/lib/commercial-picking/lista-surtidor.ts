import type { KeplerPickPoolRow, SurtidorListaEstado, SurtidorListaPedido } from '@megadulces/contracts';
import { documentoKepler, ESTATUS_VIGENTE_SQL, keplerOrderId } from './kepler-origen';

/**
 * `[GP.ST.1]` La lista del surtidor: los pedidos de Kepler autorizados de su almacén, para que
 * ESCOJA cuál surte en vez de sólo «tomar el siguiente».
 *
 * Se arma con lo que ya existe, sin otro pool:
 *  · `poolKepler` (los AUTORIZADO fuera de cualquier ola, `POOL_KEPLER_SQL`): los libres;
 *  · `OLAS_VIVAS_KEPLER_SQL` (los que ya están en una ola abierta o en surtido): de quién son;
 *  · `cabecerasKeplerSql` (fecha, hora, cliente, importe y la vendedora de Kepler de todos ellos).
 * La regla de qué se puede tomar es la MISMA de «Tomar siguiente» (`PickingService.asignarOla`):
 * una ola sin dueño se toma si está abierta, o en surtido sólo si la consola la liberó.
 */

/** Pedidos de Kepler en olas vivas del almacén (abierta o en surtido), con su dueño. Parámetros: [warehouse_id]. */
export const OLAS_VIVAS_KEPLER_SQL = `
SELECT btrim(wo.kepler_sucursal) AS sucursal, wo.kepler_serie::int AS serie, btrim(wo.kepler_folio) AS folio,
       pw.id AS wave_id, pw.code AS wave_code, pw.status, pw.assigned_to, pw.liberada_at, pw.started_at,
       COALESCE(NULLIF(btrim(u.nombre), ''), u.username) AS assigned_nombre,
       (SELECT count(*) FROM commercial.wave_orders x WHERE x.wave_id = pw.id)::int AS pedidos_en_ola
  FROM commercial.wave_orders wo
  JOIN commercial.picking_waves pw ON pw.id = wo.wave_id
  LEFT JOIN identity.users u ON u.id = pw.assigned_to
 WHERE pw.warehouse_id = ? AND pw.status IN ('abierta', 'en_surtido')
   AND wo.source = 'kepler' AND wo.kepler_folio IS NOT NULL`;

/**
 * La cabecera vigente de N pedidos por su llave, con la vendedora de Kepler (`c12` → `kduv`, como el
 * Tablero de GP.1) y cuántos renglones trae. `n` = cuántas llaves; los parámetros van de tres en tres
 * (sucursal, serie, folio).
 */
export function cabecerasKeplerSql(n: number): string {
  const vals = Array.from({ length: n }, () => '(?::text, ?::int, ?::text)').join(', ');
  return `
WITH k(sucursal, serie, folio) AS (VALUES ${vals})
SELECT k.sucursal, k.serie, k.folio, hh.fecha, hh.hora, hh.estatus, hh.origen, hh.cliente_code, hh.destino_nombre,
       hh.importe, hh.vendedor_code, v.nombre AS vendedor_nombre, coalesce(lc.renglones, 0) AS renglones
  FROM k
  LEFT JOIN LATERAL (
    SELECT to_char(h.c9::date, 'YYYY-MM-DD')                   AS fecha,
           NULLIF(btrim(h.c62::text), '')                      AS hora,
           ${ESTATUS_VIGENTE_SQL} AS estatus,
           upper(NULLIF(btrim(h.c27::text), ''))               AS origen,
           NULLIF(btrim(h.c10::text), '')                      AS cliente_code,
           NULLIF(btrim(h.c32::text), '')                      AS destino_nombre,
           round(NULLIF(btrim(h.c16::text), '')::numeric, 2)   AS importe,
           NULLIF(btrim(h.c12::text), '')                      AS vendedor_code,
           h.c1 AS k1, h.c2 AS k2, h.c3 AS k3, h.c4 AS k4, h.c5 AS k5, h.c6 AS k6
      FROM kepler_ods.kdm1 h
     WHERE h.c2 = 'U' AND h.c3 = 'D' AND btrim(h.sucursal) = k.sucursal AND (h.c4)::integer = 40
       AND (h.c5)::integer = k.serie AND btrim(h.c6) = k.folio AND btrim(h.c1) = btrim(h.sucursal)
     ORDER BY h.c9 DESC
     LIMIT 1
  ) hh ON true
  LEFT JOIN LATERAL (
    SELECT NULLIF(btrim(u.c3::text), '') AS nombre
      FROM kepler_ods.kduv u
     WHERE btrim(u.sucursal) = k.sucursal AND btrim(u.c2::text) = hh.vendedor_code
     LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT count(*)::int AS renglones
      FROM kepler_ods.kdm2 l
     WHERE l.sucursal = k.sucursal AND l.c1 = hh.k1 AND l.c2 = hh.k2 AND l.c3 = hh.k3 AND l.c4 = hh.k4
       AND l.c5 = hh.k5 AND l.c6 = hh.k6
  ) lc ON true`;
}

export interface FilaOlaViva {
  sucursal: string;
  serie: number;
  folio: string;
  wave_id: string;
  wave_code: string;
  status: string;
  assigned_to: string | null;
  assigned_nombre: string | null;
  liberada_at: Date | string | null;
  started_at: Date | string | null;
  pedidos_en_ola: number;
}

export interface CabeceraLista {
  sucursal: string;
  serie: number;
  folio: string;
  fecha: string | null;
  hora: string | null;
  estatus: string | null;
  origen: string | null;
  cliente_code: string | null;
  destino_nombre: string | null;
  importe: number | string | null;
  vendedor_code: string | null;
  vendedor_nombre: string | null;
  renglones: number | string | null;
}

const llave = (x: { sucursal: string; serie: number | string; folio: string }) =>
  `${String(x.sucursal).trim()}/${Number(x.serie)}/${String(x.folio).trim()}`;

const iso = (v: Date | string | null | undefined): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

/**
 * Une el pool, las olas vivas y las cabeceras en la lista. Pura: se prueba sin base.
 *  · `tuyo`         la ola es de quien consulta (la retoma).
 *  · `tomado`       la ola es de otra persona, o se está surtiendo desde Reparto sin dueño.
 *  · `en_tanda`     va en una ola SIN dueño con otros pedidos: tomarlo es tomar la tanda completa.
 *  · `libre`        fuera de ola, o en una ola de él solo sin dueño.
 *  · `sin_catalogo` fuera de ola, con claves que no están en el catálogo: no puede entrar a una ola.
 * Un pedido cancelado en Kepler no se ofrece (salvo que ya sea tuyo: lo tienes que cerrar).
 * Con `origen`, sólo los de ese origen. Orden: lo más viejo primero (fecha, hora, folio).
 */
export function armarListaSurtidor(p: {
  pool: KeplerPickPoolRow[];
  olas: FilaOlaViva[];
  cabeceras: CabeceraLista[];
  userId: string | null;
  origen: string | null;
}): SurtidorListaPedido[] {
  const cab = new Map(p.cabeceras.map((c) => [llave(c), c]));
  const porLlave = new Map<string, SurtidorListaPedido>();

  for (const r of p.pool) {
    const c = cab.get(llave(r));
    porLlave.set(llave(r), {
      id: r.id,
      sucursal: r.sucursal,
      serie: r.serie,
      folio: r.folio,
      code: r.code,
      fecha: r.fecha,
      hora: r.hora,
      origen: r.origen,
      cliente_code: r.cliente_code,
      customer_name: r.customer_name,
      vendedor_code: c?.vendedor_code ?? null,
      vendedor_nombre: c?.vendedor_nombre ?? null,
      lines: r.lines,
      total: r.total,
      estado: r.sin_catalogo > 0 ? 'sin_catalogo' : 'libre',
      sin_catalogo: r.sin_catalogo,
      wave_id: null,
      wave_code: null,
      tomado_por: null,
      tomado_desde: null,
      pedidos_en_ola: 0,
    });
  }

  for (const o of p.olas) {
    const k = llave(o);
    const c = cab.get(k);
    const tuyo = !!p.userId && o.assigned_to === p.userId;
    if (c?.estatus === 'CANCELADO' && !tuyo) continue;
    const tomable = !o.assigned_to && (o.status === 'abierta' || (o.status === 'en_surtido' && !!o.liberada_at));
    let estado: SurtidorListaEstado;
    if (tuyo) estado = 'tuyo';
    else if (!tomable) estado = 'tomado';
    else estado = Number(o.pedidos_en_ola) > 1 ? 'en_tanda' : 'libre';
    const serie = Number(o.serie);
    porLlave.set(k, {
      id: keplerOrderId({ sucursal: o.sucursal, serie, folio: o.folio }),
      sucursal: o.sucursal,
      serie,
      folio: o.folio,
      code: documentoKepler({ serie, folio: o.folio }),
      fecha: c?.fecha ?? '',
      hora: c?.hora ?? null,
      origen: c?.origen ?? null,
      cliente_code: c?.cliente_code ?? null,
      customer_name: c?.destino_nombre ?? null,
      vendedor_code: c?.vendedor_code ?? null,
      vendedor_nombre: c?.vendedor_nombre ?? null,
      lines: Number(c?.renglones) || 0,
      total: c?.importe == null ? null : Number(c.importe),
      estado,
      sin_catalogo: 0,
      wave_id: o.wave_id,
      wave_code: o.wave_code,
      tomado_por: estado === 'tomado' || estado === 'tuyo' ? o.assigned_nombre : null,
      tomado_desde: estado === 'tomado' || estado === 'tuyo' ? iso(o.started_at) : null,
      pedidos_en_ola: Number(o.pedidos_en_ola) || 0,
    });
  }

  const origen = p.origen ? p.origen.trim().toUpperCase() : null;
  return [...porLlave.values()]
    .filter((r) => !origen || r.origen === origen || r.estado === 'tuyo')
    .sort((a, b) =>
      (a.fecha || '9999').localeCompare(b.fecha || '9999') ||
      (a.hora || '99:99').localeCompare(b.hora || '99:99') ||
      a.folio.localeCompare(b.folio),
    );
}
