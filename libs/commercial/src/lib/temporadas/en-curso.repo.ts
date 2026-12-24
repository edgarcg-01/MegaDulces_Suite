/**
 * `[PQ.97]` C1 — Las lecturas de «En curso». Sólo leen; cada función recibe la transacción, como `temporadas.repo.ts`,
 * para que la prueba contra base real y la medición en producción corran ESTE SQL y no una copia.
 *
 * ⛔ Ninguna de las fuentes de analytics tiene RLS (medido en producción el 23-dic): cada consulta filtra la empresa
 *    a mano, y la escalera de costos de Kepler, que no trae empresa, se une por las sucursales de la empresa.
 * ⚠️ Las fechas salen como TEXTO (`to_char`) y entran como parámetro `?::date`: nunca se pegan al SQL.
 * ⚠️ Una ventana `null` (lo que falta de la venta, cuando ya terminó) entra como `NULL`: el `FILTER` no cuenta nada.
 */
import type { Knex } from 'knex';
import { decisionAplica } from './temporadas.repo';
import { ventanasDelFactor, type Asignacion, type FechasLuz, type Ventana, type VentanasFactor } from './luces';
import {
  FUENTE_SIN_IMPUESTOS, armarCeldas, calcularEnCurso, corteDeVenta, finDeLaCola,
  type AlmacenDeLaRed, type EnCurso, type FilaExistencia, type FilaImpuesto, type FilaTransito, type FilaVenta,
} from './en-curso';

type Db = Knex | Knex.Transaction;
const HOY_MX = `(now() AT TIME ZONE 'America/Mexico_City')::date`;
const dia = (col: string, alias: string): string => `to_char(${col}, 'YYYY-MM-DD') AS ${alias}`;
const num = (v: unknown): number => Number(v ?? 0) || 0;
const numONull = (v: unknown): number | null => (v == null ? null : Number(v));

export interface CabeceraEnCurso {
  readonly season_date_id: string;
  readonly season_id: string;
  readonly temporada: string;
  readonly year: number;
  readonly hoy: string;
  readonly este: FechasLuz & { readonly cutoff: string | null; readonly clearance_from: string | null };
  /** `null` = no hay fechas del año anterior (temporada nueva): no hay factores. */
  readonly anterior: FechasLuz | null;
}

export async function leerCabeceraEnCurso(trx: Db, tenant: string, seasonDateId: string): Promise<CabeceraEnCurso | null> {
  const { rows } = await trx.raw(
    `SELECT d.id, d.season_id, s.name AS temporada, d.year, to_char(${HOY_MX}, 'YYYY-MM-DD') AS hoy,
            ${dia('d.sale_from', 'sale_from')}, ${dia('d.sale_to', 'sale_to')}, ${dia('d.cutoff', 'cutoff')}, ${dia('d.clearance_from', 'clearance_from')},
            ${dia('a.sale_from', 'a_sale_from')}, ${dia('a.sale_to', 'a_sale_to')}, ${dia('a.clearance_from', 'a_clearance_from')}
       FROM catalog.season_dates d
       JOIN catalog.seasons s ON s.tenant_id = d.tenant_id AND s.id = d.season_id AND s.deleted_at IS NULL
       LEFT JOIN catalog.season_dates a
         ON a.tenant_id = d.tenant_id AND a.season_id = d.season_id AND a.year = d.year - 1 AND a.deleted_at IS NULL
      WHERE d.tenant_id = ? AND d.id = ? AND d.deleted_at IS NULL`,
    [tenant, seasonDateId],
  );
  if (!rows.length) return null;
  const r = rows[0];
  return {
    season_date_id: r.id, season_id: r.season_id, temporada: r.temporada, year: Number(r.year), hoy: r.hoy,
    este: {
      sale_from: r.sale_from, sale_to: r.sale_to, cutoff: r.cutoff ?? null, clearance_from: r.clearance_from ?? null,
      colaHasta: finDeLaCola({ sale_to: r.sale_to, clearance_from: r.clearance_from ?? null }),
    },
    anterior: r.a_sale_from
      ? { sale_from: r.a_sale_from, sale_to: r.a_sale_to, colaHasta: finDeLaCola({ sale_to: r.a_sale_to, clearance_from: r.a_clearance_from ?? null }) }
      : null,
  };
}

/**
 * Los almacenes: a qué sucursal suma cada ruta (la que la surte) y cuál es CEDIS.
 * CEDIS = el almacén que no vende al público (`sells_to_public` falso, el dato del catálogo de almacenes).
 * No se deriva de quién surte a quién: 01, 06 y 08 surten a otras sucursales y también venden, así que
 * para mover mercancía entre tiendas son tiendas (medido en prod el 23-dic: la derivación marcaba cuatro CEDIS).
 * Sin el dato (nulo) cuenta como tienda.
 */
export async function leerRed(trx: Db, tenant: string): Promise<AlmacenDeLaRed[]> {
  const { rows } = await trx.raw(
    `SELECT w.code AS codigo,
            CASE WHEN w.code ~ '^RUTA' AND p.code IS NOT NULL AND p.code !~ '^RUTA' THEN p.code ELSE w.code END AS suma_a,
            (w.sells_to_public IS FALSE) AS es_cedis
       FROM commercial.warehouses w
       LEFT JOIN commercial.warehouses p ON p.tenant_id = w.tenant_id AND p.id = w.source_warehouse_id
      WHERE w.tenant_id = ? AND w.deleted_at IS NULL`,
    [tenant],
  );
  return rows.map((r: Record<string, unknown>) => ({ codigo: String(r.codigo), sumaA: String(r.suma_a), esCedis: Boolean(r.es_cedis) }));
}

/** El último día con venta de cada almacén en las dos semanas que terminan hoy (para el corte). */
export async function leerUltimoDia(trx: Db, tenant: string, hoy: string): Promise<{ almacen: string; ultimo: string }[]> {
  const { rows } = await trx.raw(
    `SELECT warehouse_code AS almacen, to_char(max(business_date), 'YYYY-MM-DD') AS ultimo
       FROM analytics.v_sellout_daily
      WHERE tenant_id = ? AND business_date BETWEEN ?::date - 13 AND ?::date
      GROUP BY 1`,
    [tenant, hoy, hoy],
  );
  return rows.map((r: Record<string, unknown>) => ({ almacen: String(r.almacen), ultimo: String(r.ultimo) }));
}

export interface ProductosEnCurso {
  readonly confirmados: string[];
  readonly porDecidir: string[];
  /** Las temporadas vivas de los confirmados, todas, para D12. */
  readonly asignaciones: Asignacion[];
}

/**
 * Los confirmados de esta temporada-año (el estado de hoy, `v_product_season_status`), sus otras temporadas vivas
 * (D12), y los propuestos que nadie ha decidido para este año: la misma regla que la pestaña Productos
 * (`decisionAplica`: lo confirmado «sólo otro año» sigue por decidir).
 */
export async function leerProductosEnCurso(trx: Db, tenant: string, cab: Pick<CabeceraEnCurso, 'season_date_id' | 'season_id' | 'year'>): Promise<ProductosEnCurso> {
  const { rows: conf } = await trx.raw(
    `SELECT DISTINCT sku FROM catalog.v_product_season_status WHERE tenant_id = ? AND season_date_id = ? ORDER BY sku`,
    [tenant, cab.season_date_id],
  );
  const confirmados: string[] = conf.map((r: { sku: string }) => r.sku);
  const { rows: asig } = confirmados.length
    ? await trx.raw(
      `SELECT sku, season_date_id, state, to_char(coalesce(cutoff, sale_to), 'YYYY-MM-DD') AS cierra
         FROM catalog.v_product_season_status WHERE tenant_id = ? AND sku = ANY(?::text[])`,
      [tenant, confirmados],
    )
    : { rows: [] };
  const { rows: cand } = await trx.raw(
    `SELECT DISTINCT sku FROM catalog.v_season_candidates WHERE tenant_id = ? AND season_date_id = ?`,
    [tenant, cab.season_date_id],
  );
  const { rows: dec } = await trx.raw(
    `SELECT sku, decision, recurrence, only_year FROM catalog.season_products
      WHERE tenant_id = ? AND season_id = ? AND deleted_at IS NULL`,
    [tenant, cab.season_id],
  );
  const decididos = new Set((dec as Array<{ sku: string; decision: string; recurrence: string | null; only_year: number | null }>)
    .filter((d) => decisionAplica(d, cab.year)).map((d) => d.sku));
  const yaConf = new Set(confirmados);
  const porDecidir = (cand as Array<{ sku: string }>).map((r) => r.sku).filter((s) => !decididos.has(s) && !yaConf.has(s)).sort();
  return {
    confirmados, porDecidir,
    asignaciones: (asig as Array<{ sku: string; season_date_id: string; state: Asignacion['state']; cierra: string }>)
      .map((a) => ({ sku: a.sku, season_date_id: a.season_date_id, state: a.state, cierra: a.cierra })),
  };
}

const desde = (w: Ventana | null): string | null => w?.desde ?? null;
const hasta = (w: Ventana | null): string | null => w?.hasta ?? null;
const menor = (...xs: (string | null)[]): string => xs.filter((x): x is string => x !== null).sort()[0];
const mayor = (...xs: (string | null)[]): string => xs.filter((x): x is string => x !== null).sort().reverse()[0];

/**
 * La venta por almacén, producto y fuente en las ventanas del factor, en UNA lectura del sell-out. Sólo se leen los
 * días que alguna ventana usa: lo de este año y, si hay año anterior, lo del anterior.
 */
export async function leerVentas(trx: Db, tenant: string, skus: readonly string[], v: VentanasFactor, conAnterior: boolean): Promise<FilaVenta[]> {
  if (!skus.length) return [];
  const ant = conAnterior;
  const f = (col: 'units' | 'monto_neto'): string =>
    `coalesce(sum(${col}) FILTER (WHERE business_date BETWEEN ?::date AND ?::date), 0)::float8`;
  const ventanas: Array<[string, 'units' | 'monto_neto', Ventana | null]> = [
    ['u14', 'units', v.u14], ['m14', 'monto_neto', v.u14],
    ['u_temporada', 'units', v.temporada], ['m_temporada', 'monto_neto', v.temporada],
    ['m14_anterior', 'monto_neto', ant ? v.u14Anterior : null], ['m_resto_anterior', 'monto_neto', ant ? v.restoAnterior : null],
    ['m_cola_anterior', 'monto_neto', ant ? v.colaAnterior : null], ['m_temporada_anterior', 'monto_neto', ant ? v.temporadaAnterior : null],
  ];
  const esteDesde = menor(v.u14.desde, v.temporada.desde);
  const esteHasta = mayor(v.u14.hasta, v.temporada.hasta);
  const antDesde = ant ? menor(v.u14Anterior.desde, v.temporadaAnterior.desde, desde(v.restoAnterior), desde(v.colaAnterior)) : null;
  const antHasta = ant ? mayor(v.u14Anterior.hasta, v.temporadaAnterior.hasta, hasta(v.restoAnterior), hasta(v.colaAnterior)) : null;
  const { rows } = await trx.raw(
    `SELECT warehouse_code AS almacen, sku, source AS fuente,
            ${ventanas.map(([alias, col]) => `${f(col)} AS ${alias}`).join(',\n            ')},
            array_agg(DISTINCT unit_kind) FILTER (WHERE unit_kind IS NOT NULL) AS unidades
       FROM analytics.v_sellout_daily
      WHERE tenant_id = ? AND sku = ANY(?::text[])
        AND (business_date BETWEEN ?::date AND ?::date OR business_date BETWEEN ?::date AND ?::date)
      GROUP BY 1, 2, 3`,
    [...ventanas.flatMap(([, , w]) => [desde(w), hasta(w)]), tenant, [...skus], esteDesde, esteHasta, antDesde, antHasta],
  );
  return rows.map((r: Record<string, unknown>) => ({
    almacen: String(r.almacen), sku: String(r.sku), fuente: String(r.fuente),
    u14: num(r.u14), m14: num(r.m14), uTemporada: num(r.u_temporada), mTemporada: num(r.m_temporada),
    m14Anterior: num(r.m14_anterior), mRestoAnterior: num(r.m_resto_anterior),
    mColaAnterior: num(r.m_cola_anterior), mTemporadaAnterior: num(r.m_temporada_anterior),
    unidades: Array.isArray(r.unidades) ? (r.unidades as unknown[]).map(String) : [],
  }));
}

/** Importe e impuestos de Wincaja por producto en las mismas fechas que se leyó su venta (para llevarla a una sola base). */
export async function leerImpuestos(trx: Db, tenant: string, skus: readonly string[], rangos: readonly Ventana[]): Promise<FilaImpuesto[]> {
  if (!skus.length || !rangos.length) return [];
  const { rows } = await trx.raw(
    `SELECT sku, coalesce(sum(importe), 0)::float8 AS importe, coalesce(sum(coalesce(iva, 0) + coalesce(ieps, 0)), 0)::float8 AS impuestos
       FROM wincaja.v_sales_lines
      WHERE tenant_id = ? AND sku = ANY(?::text[])
        AND (${rangos.map(() => 'business_date BETWEEN ?::date AND ?::date').join(' OR ')})
      GROUP BY 1`,
    [tenant, [...skus], ...rangos.flatMap((w) => [w.desde, w.hasta])],
  );
  return rows.map((r: Record<string, unknown>) => ({ sku: String(r.sku), importe: num(r.importe), impuestos: num(r.impuestos) }));
}

/** Existencia de hoy por almacén y producto, con el costo del ERP o, si no hay, el de la escalera de la ficha (D6). */
export async function leerExistencias(trx: Db, tenant: string, skus: readonly string[]): Promise<FilaExistencia[]> {
  if (!skus.length) return [];
  const { rows } = await trx.raw(
    `WITH lad AS (
       SELECT l.sucursal, l.sku, max(nullif(l.costo1, 0)) AS costo1
         FROM analytics.v_kepler_unit_ladder l
        WHERE l.sku = ANY(?::text[])
          AND l.sucursal IN (SELECT kepler_code FROM commercial.warehouses WHERE tenant_id = ? AND kepler_code IS NOT NULL)
        GROUP BY 1, 2)
     SELECT s.warehouse_code AS almacen, s.sku, coalesce(sum(s.qty_stock_units), 0)::float8 AS existencia,
            max(coalesce(kc.costo_unitario, lad.costo1))::float8 AS costo
       FROM analytics.v_erp_stock_on_hand s
       LEFT JOIN commercial.warehouses w ON w.tenant_id = s.tenant_id AND w.id = s.warehouse_id
       LEFT JOIN analytics.mv_kepler_unit_cost kc
         ON kc.tenant_id = s.tenant_id AND kc.warehouse_id = s.warehouse_id AND kc.product_id = s.product_id
       LEFT JOIN lad ON s.source = 'kepler_ods' AND lad.sucursal = w.kepler_code AND lad.sku = s.sku
      WHERE s.tenant_id = ? AND s.sku = ANY(?::text[])
      GROUP BY 1, 2`,
    [[...skus], tenant, tenant, [...skus]],
  );
  return rows.map((r: Record<string, unknown>) => ({
    almacen: String(r.almacen), sku: String(r.sku), existencia: num(r.existencia), costo: numONull(r.costo),
  }));
}

/**
 * Lo que viene en camino, ponderado por la probabilidad de que llegue (D13; si el plan no la trae, lo crudo), en
 * unidades base (cajas × piezas por caja) y a costo de caja. Es lo mismo que leyó el Excel de Navidad.
 */
export async function leerTransito(trx: Db, tenant: string, skus: readonly string[]): Promise<FilaTransito[]> {
  if (!skus.length) return [];
  const { rows } = await trx.raw(
    `SELECT w.code AS almacen, rp.sku,
            sum(coalesce(rp.transit_eff_cajas, rp.transit_cajas, 0) * greatest(coalesce(rp.display_bf, rp.bf, 1), 1))::float8 AS unidades,
            sum(coalesce(rp.transit_eff_cajas, rp.transit_cajas, 0) * coalesce(rp.caja_cost, 0))::float8 AS costo
       FROM analytics.replenishment_plan rp
       JOIN commercial.warehouses w ON w.tenant_id = rp.tenant_id AND w.id = rp.warehouse_id
      WHERE rp.tenant_id = ? AND rp.sku = ANY(?::text[]) AND coalesce(rp.transit_eff_cajas, rp.transit_cajas, 0) > 0
      GROUP BY 1, 2`,
    [tenant, [...skus]],
  );
  return rows.map((r: Record<string, unknown>) => ({ almacen: String(r.almacen), sku: String(r.sku), unidades: num(r.unidades), costo: num(r.costo) }));
}

/** El nombre de cada producto en el catálogo de la Suite (el que no está, no sale: la pantalla dice «sin ficha»). */
export async function leerNombres(trx: Db, tenant: string, skus: readonly string[]): Promise<Map<string, string>> {
  if (!skus.length) return new Map();
  const { rows } = await trx.raw(
    `SELECT DISTINCT ON (sku) sku, nombre FROM catalog.products
      WHERE tenant_id = ? AND sku = ANY(?::text[]) AND deleted_at IS NULL
      ORDER BY sku, updated_at DESC NULLS LAST`,
    [tenant, [...skus]],
  );
  return new Map(rows.map((r: { sku: string; nombre: string | null }) => [r.sku, String(r.nombre ?? '')]));
}

/** El nombre y el año de otras temporadas-año (D12: «se cuenta en»). */
export async function leerTemporadasPorId(trx: Db, tenant: string, ids: readonly string[]): Promise<Map<string, { temporada: string; year: number }>> {
  if (!ids.length) return new Map();
  const { rows } = await trx.raw(
    `SELECT d.id, s.name AS temporada, d.year
       FROM catalog.season_dates d
       JOIN catalog.seasons s ON s.tenant_id = d.tenant_id AND s.id = d.season_id
      WHERE d.tenant_id = ? AND d.id = ANY(?::uuid[])`,
    [tenant, [...ids]],
  );
  return new Map(rows.map((r: { id: string; temporada: string; year: number }) => [r.id, { temporada: r.temporada, year: Number(r.year) }]));
}

/**
 * Una huella del calendario y las decisiones de la empresa: cambia cuando alguien confirma o descarta un producto,
 * confirma o corrige fechas, o activa o borra una temporada, en cualquiera (D12 cruza temporadas). Va en la llave de
 * lo guardado, para que una decisión se vea en «En curso» al instante y en las dos réplicas, sin esperar a que caduque.
 *
 * Es la suma de un hash de cada renglón COMPLETO, no el último `updated_at`: no depende de que quien escribe lo
 * actualice, ni del orden en que terminan dos transacciones (`now()` es la hora en que empezó cada una).
 */
export async function leerHuellaTemporadas(trx: Db, tenant: string): Promise<string> {
  const { rows } = await trx.raw(
    `SELECT (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(t::text, 0)), 0)::text FROM catalog.season_products t WHERE t.tenant_id = ?) || '/' ||
            (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(t::text, 0)), 0)::text FROM catalog.season_dates t WHERE t.tenant_id = ?) || '/' ||
            (SELECT count(*)::text || ':' || coalesce(sum(hashtextextended(t::text, 0)), 0)::text FROM catalog.seasons t WHERE t.tenant_id = ?) AS h`,
    [tenant, tenant, tenant],
  );
  return String(rows[0]?.h ?? '');
}

export type ResultadoEnCurso =
  | { readonly estado: 'no_encontrada' }
  | { readonly estado: 'sin_corte'; readonly cabecera: CabeceraEnCurso }
  | { readonly estado: 'terminada'; readonly cabecera: CabeceraEnCurso; readonly corte: string }
  | { readonly estado: 'listo'; readonly cabecera: CabeceraEnCurso; readonly quienDetiene: string; readonly enCurso: EnCurso; readonly ms: Readonly<Record<string, number>> };

/**
 * Lo que fija una corrida con fecha, SÓLO para compararla contra el Excel que se corrió ese día (prueba de paridad).
 * La API no lo pasa: el corte lo da la venta y la cola, `finDeLaCola`.
 */
export interface FijoParaComparar {
  readonly corte?: string;
  /** El día desde el que se cuenta lo que falta (D15). Con `corte` + 1 da la regla del Excel de Navidad 2026. */
  readonly hoy?: string;
  readonly colaHasta?: string;
  readonly colaHastaAnterior?: string;
}

/**
 * Cómo se lee lo que no cambia. La venta de Wincaja es historia (dejó de alimentarse en sep-2026): la API guarda sus
 * impuestos más tiempo que el resto, y aquí le pasa su lector. Sin lector, se lee de la base.
 */
export interface OpcionesEnCurso {
  readonly leerImpuestos?: (skus: readonly string[], rangos: readonly Ventana[]) => Promise<FilaImpuesto[]>;
}

/**
 * Todo «En curso» de una temporada-año, de la base a las luces. `ms` dice cuánto tardó cada lectura (D10 se mide,
 * no se supone).
 */
export async function leerEnCurso(
  trx: Db, tenant: string, seasonDateId: string, fijo: FijoParaComparar = {}, opciones: OpcionesEnCurso = {},
): Promise<ResultadoEnCurso> {
  const ms: Record<string, number> = {};
  const medir = async <T>(nombre: string, fn: () => Promise<T>): Promise<T> => {
    const t0 = Date.now();
    try { return await fn(); } finally { ms[nombre] = Date.now() - t0; }
  };
  const leida = await medir('cabecera', () => leerCabeceraEnCurso(trx, tenant, seasonDateId));
  if (!leida) return { estado: 'no_encontrada' };
  const cabecera: CabeceraEnCurso = {
    ...leida,
    este: { ...leida.este, colaHasta: fijo.colaHasta ?? leida.este.colaHasta },
    anterior: leida.anterior ? { ...leida.anterior, colaHasta: fijo.colaHastaAnterior ?? leida.anterior.colaHasta } : null,
  };
  const red = await medir('red', () => leerRed(trx, tenant));
  const cedis = new Set(red.filter((a) => a.esCedis).map((a) => a.codigo));
  let corte = fijo.corte ?? null;
  let quienDetiene = '';
  if (!corte) {
    const c = corteDeVenta(cabecera.hoy, await medir('ultimo_dia', () => leerUltimoDia(trx, tenant, cabecera.hoy)), cedis);
    if (!c) return { estado: 'sin_corte', cabecera };
    corte = c.corte;
    quienDetiene = c.quienDetiene;
  }
  const productos = await medir('productos', () => leerProductosEnCurso(trx, tenant, cabecera));
  const skus = [...new Set([...productos.confirmados, ...productos.porDecidir])];
  // Las ventanas van antes de leer: con ellas se acota la lectura del sell-out. Sin año anterior se piden contra
  // este mismo año y las del anterior no se leen (`conAnterior`), igual que en `calcularEnCurso`.
  // Lo que falta y la cola se cuentan desde hoy, el día de la existencia que se lee abajo (D15).
  const hoy = fijo.hoy ?? cabecera.hoy;
  const v = ventanasDelFactor(cabecera.este, cabecera.anterior ?? cabecera.este, corte, hoy);
  if (!v) return { estado: 'terminada', cabecera, corte };
  const conAnterior = cabecera.anterior !== null;
  const ventas = await medir('ventas', () => leerVentas(trx, tenant, skus, v, conAnterior));
  const rangosWincaja: Ventana[] = [{ desde: cabecera.este.sale_from, hasta: corte }];
  if (cabecera.anterior) rangosWincaja.push({ desde: cabecera.anterior.sale_from, hasta: cabecera.anterior.colaHasta });
  const hayWincaja = ventas.some((x) => x.fuente === FUENTE_SIN_IMPUESTOS);
  const lector = opciones.leerImpuestos ?? ((k: readonly string[], r: readonly Ventana[]) => leerImpuestos(trx, tenant, k, r));
  const impuestos = hayWincaja ? await medir('impuestos', () => lector(skus, rangosWincaja)) : [];
  const existencias = await medir('existencias', () => leerExistencias(trx, tenant, skus));
  const transitos = await medir('transito', () => leerTransito(trx, tenant, skus));
  const armadas = armarCeldas(red, new Set(productos.confirmados), ventas, impuestos, existencias, transitos);
  const enCurso = calcularEnCurso({
    seasonDateId, este: cabecera.este, anterior: cabecera.anterior, corte, hoy,
    confirmados: productos.confirmados, porDecidir: productos.porDecidir, asignaciones: productos.asignaciones, armadas,
  });
  if (!enCurso) return { estado: 'terminada', cabecera, corte };
  return { estado: 'listo', cabecera, quienDetiene, enCurso, ms };
}
