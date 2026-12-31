import type { Knex } from 'knex';
import { mismoSku } from './vale-de-la-oc';

/**
 * `[PQ.112.23]` **¿Esta mercancía ya había entrado a Kepler con otra orden?** (DR46, Edgar 2026-12-31). El caso real: se cerraron
 * 22 productos en una orden y los mismos 22 habían entrado once días antes con otras dos. Si alguien captura su vale, la Suite
 * escribiría la orden de entrada y la mercancía quedaría dos veces en la existencia.
 *
 * No decide nada: levanta la pregunta, y la contesta una persona. TODOS los productos tienen que haber entrado con otra orden del
 * mismo proveedor, y además:
 *  a) a un día o menos de cuando se escanearon, sin estar escaneados en esa otra orden (se escaneó con el folio equivocado); o
 *  b) a quince días o menos, con tres productos o más y cuatro de cada cinco con la misma cantidad.
 * ⛔ (a) no vale si la orden ya tiene su propio vale: un proveedor que surte lo mismo cada día la cumpliría siempre.
 * Medido en Padre Hidalgo el 2026-12-31: (b) señala por error a 3 de 471 órdenes; pedir sólo quince días, sin la cantidad, a 125.
 */
export const DIAS_DEL_MISMO_CAMION = 1;
export const DIAS_PARA_PARECERSE = 15;
export const MINIMO_PARA_PARECERSE = 3;
export const IGUALES_PARA_PARECERSE = 0.8;

export interface ProductoComparado {
  sku: string;
  /** En unidad base. */
  base: number;
}

export interface EntradaDeOtraOrden {
  sku: string;
  oc: string;
  entrada: string;
  /** `AAAA-MM-DD`. */
  fecha: string;
  base: number;
  /** Ese producto está escaneado en esa otra orden. */
  escaneado_alli: boolean;
  /** En cuál de las órdenes con las que entró está escaneado TAMBIÉN: en ésta, o en otra de ellas. */
  repetido_en?: string | null;
}

const igual = (a: number, b: number): boolean => Math.abs(a - b) < 0.0005;
const dias = (a: string, b: string): number => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/** Con qué orden entró cada producto, o `null` si no parece la misma mercancía. */
export function conQueEntro(
  productos: readonly ProductoComparado[], dia: string, entradas: readonly EntradaDeOtraOrden[], conValePropio: boolean,
): Map<string, EntradaDeOtraOrden> | null {
  if (!productos.length) return null;
  const delMismoCamion = entradas.filter((e) => dias(e.fecha, dia) <= DIAS_DEL_MISMO_CAMION && !e.escaneado_alli);
  if (!conValePropio) {
    const a = elegir(productos, dia, delMismoCamion);
    if (a) return a;
  }
  if (productos.length < MINIMO_PARA_PARECERSE) return null;
  const b = elegir(productos, dia, entradas.filter((e) => dias(e.fecha, dia) <= DIAS_PARA_PARECERSE));
  if (!b) return null;
  const iguales = productos.filter((p) => igual(p.base, b.get(mismoSku(p.sku))!.base)).length;
  return iguales / productos.length >= IGUALES_PARA_PARECERSE ? b : null;
}

/** De cada producto, su entrada: primero la de la misma cantidad, luego la orden que explica más productos, luego la más cercana. */
function elegir(productos: readonly ProductoComparado[], dia: string, entradas: readonly EntradaDeOtraOrden[]): Map<string, EntradaDeOtraOrden> | null {
  const deCada = new Map(productos.map((p) => [mismoSku(p.sku), entradas.filter((e) => mismoSku(e.sku) === mismoSku(p.sku))]));
  if ([...deCada.values()].some((es) => !es.length)) return null;
  const explica = new Map<string, number>();
  for (const es of deCada.values()) for (const oc of new Set(es.map((e) => e.oc))) explica.set(oc, (explica.get(oc) ?? 0) + 1);
  return new Map(productos.map((p) => {
    const es = [...deCada.get(mismoSku(p.sku))!].sort((x, y) =>
      Number(igual(y.base, p.base)) - Number(igual(x.base, p.base)) || explica.get(y.oc)! - explica.get(x.oc)! || dias(x.fecha, dia) - dias(y.fecha, dia) || x.oc.localeCompare(y.oc));
    return [mismoSku(p.sku), es[0]];
  }));
}

/** Las órdenes con las que entró, la que trae más productos primero. */
export function conCuales(entro: ReadonlyMap<string, EntradaDeOtraOrden>): Array<{ oc: string; entrada: string; fecha: string; productos: number }> {
  const m = new Map<string, { oc: string; entrada: string; fecha: string; productos: number }>();
  for (const e of entro.values()) {
    const x = m.get(e.oc);
    if (!x) m.set(e.oc, { oc: e.oc, entrada: e.entrada, fecha: e.fecha, productos: 1 });
    else x.productos++;
  }
  return [...m.values()].sort((a, b) => b.productos - a.productos || a.oc.localeCompare(b.oc));
}

// ── Lectura ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * De cada producto, en cuál de las órdenes con las que entró está escaneado también. ⛔ No siempre es la misma con la que entró él:
 * en el caso real, 17 cajas se escanearon en una de las dos órdenes y Kepler las recibió con la otra.
 */
export async function marcarRepetidos(trx: Knex, sucursal: string, entro: ReadonlyMap<string, Map<string, EntradaDeOtraOrden>>): Promise<void> {
  const ocs = [...new Set([...entro.values()].flatMap((m) => [...m.values()].map((e) => e.oc)))];
  if (!ocs.length) return;
  const { rows } = await trx.raw(
    `SELECT DISTINCT oc_folio, upper(btrim(sku)) AS sku FROM commercial.receiving_scan_lines WHERE sucursal = ? AND oc_folio = ANY (?::text[]) AND estado = 'vigente'`, [sucursal, ocs]);
  const esta = new Set((rows as Array<{ oc_folio: string; sku: string }>).map((r) => `${r.oc_folio}|${r.sku}`));
  for (const m of entro.values()) {
    const con = conCuales(m).map((c) => c.oc);
    for (const [sku, e] of m) m.set(sku, { ...e, repetido_en: [e.oc, ...con].find((oc) => esta.has(`${oc}|${sku}`)) ?? null });
  }
}

/** Lo escaneado vigente de cada orden, por producto y en unidad base, con el día (de México) del último escaneo. */
export interface LoEscaneado {
  dia: string;
  productos: Map<string, { sku: string; nombre: string | null; base: number; cajas: number; por_caja: number | null; sueltas: number; fuera_de_oc: boolean }>;
}

export async function leerLoEscaneado(trx: Knex, sucursal: string, folios: readonly string[]): Promise<Map<string, LoEscaneado>> {
  const m = new Map<string, LoEscaneado>();
  if (!folios.length) return m;
  const { rows } = await trx.raw(
    `SELECT s.oc_folio, upper(btrim(s.sku)) AS clave, min(btrim(s.sku)) AS sku, max(s.nombre) AS nombre, bool_and(s.fuera_de_oc) AS fuera_de_oc,
            COALESCE(sum(b.n), 0)::int AS cajas, min(b.uxc)::float8 AS uxc_min, max(b.uxc)::float8 AS uxc_max,
            (COALESCE(sum(s.sueltas), 0) + COALESCE(sum(s.kilos), 0))::float8 AS sueltas,
            (COALESCE(sum(b.piezas), 0) + COALESCE(sum(s.sueltas), 0) + COALESCE(sum(s.kilos), 0))::float8 AS base,
            to_char(max(s.created_at) AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD') AS dia
       FROM commercial.receiving_scan_lines s
       LEFT JOIN LATERAL (SELECT count(*) AS n, sum(b.uxc) AS piezas, min(b.uxc) AS uxc FROM commercial.receiving_boxes b
                           WHERE b.scan_line_id = s.id AND b.estado = 'vigente') b ON true
      WHERE s.sucursal = ? AND s.oc_folio = ANY (?::text[]) AND s.estado = 'vigente'
      GROUP BY s.oc_folio, upper(btrim(s.sku))`, [sucursal, [...folios]]);
  type F = { oc_folio: string; clave: string; sku: string; nombre: string | null; fuera_de_oc: boolean; cajas: number; uxc_min: number | null; uxc_max: number | null; sueltas: number; base: number; dia: string };
  for (const r of rows as F[]) {
    const x = m.get(r.oc_folio) ?? { dia: r.dia, productos: new Map() };
    if (r.dia > x.dia) x.dia = r.dia;
    x.productos.set(r.clave, {
      sku: r.sku, nombre: r.nombre, base: Number(r.base), cajas: Number(r.cajas), sueltas: Number(r.sueltas), fuera_de_oc: r.fuera_de_oc,
      por_caja: r.uxc_min != null && r.uxc_min === r.uxc_max ? Number(r.uxc_min) : null,
    });
    m.set(r.oc_folio, x);
  }
  return m;
}

/** Lo que entró con las órdenes `ocs`, por orden de entrada y producto, sin las canceladas. */
export async function leerLoQueEntro(trx: Knex, sucursal: string, ocs: readonly string[]): Promise<EntradaDeOtraOrden[]> {
  if (!ocs.length) return [];
  const { rows } = await trx.raw(
    `SELECT x.*, EXISTS (SELECT 1 FROM commercial.receiving_scan_lines s
                          WHERE s.sucursal = ? AND s.oc_folio = x.oc AND s.estado = 'vigente' AND upper(btrim(s.sku)) = x.sku) AS escaneado_alli
       FROM (
     SELECT v.c39 AS oc, btrim(e.c6) AS entrada, to_char(max(e.c9), 'YYYY-MM-DD') AS fecha, upper(btrim(d.c8)) AS sku, sum(d.c9)::float8 AS base
       FROM kepler_ods.kdm1 v
       JOIN kepler_ods.kdm1 e ON e.sucursal = v.sucursal AND e.c1 = v.c1 AND e.c2 = 'X' AND e.c3 = 'A' AND e.c4 = 40 AND e.c37 = 37 AND e.c39 = v.c6 AND btrim(e.c43) <> 'C'
       JOIN kepler_ods.kdm2 d ON d.sucursal = e.sucursal AND d.c1 = e.c1 AND d.c2 = 'X' AND d.c3 = 'A' AND d.c4 = 40 AND d.c5 = e.c5 AND d.c6 = e.c6
      WHERE v.sucursal = ? AND v.c1 = ? AND v.c2 = 'X' AND v.c3 = 'A' AND v.c4 = 37 AND v.c37 = 35 AND v.c39 = ANY (?::text[]) AND btrim(COALESCE(d.c8, '')) <> ''
      GROUP BY v.c39, btrim(e.c6), upper(btrim(d.c8)) HAVING sum(d.c9) > 0) x`, [sucursal, sucursal, sucursal, [...ocs]]);
  return (rows as EntradaDeOtraOrden[]).map((r) => ({ ...r, base: Number(r.base) }));
}

/** Las que Compras (o quien recibe) ya contestó que llegaron aparte. */
export async function lasQueLlegaronAparte(trx: Knex, sucursal: string, folios: readonly string[]): Promise<Set<string>> {
  if (!folios.length) return new Set();
  const { rows } = await trx.raw(
    `SELECT DISTINCT oc_folio FROM commercial.receiving_order_events WHERE sucursal = ? AND oc_folio = ANY (?::text[]) AND kind = 'separate_goods'`, [sucursal, [...folios]]);
  return new Set((rows as Array<{ oc_folio: string }>).map((r) => r.oc_folio));
}

/**
 * De las recepciones CERRADAS `folios`, las que parecen haber entrado ya. La usa la pasada que escribe en Kepler: esas no se
 * escriben hasta que alguien conteste.
 */
export async function cerradasQueYaEntraron(trx: Knex, tenantId: string, sucursal: string, folios: readonly string[]): Promise<Map<string, string[]>> {
  const r = new Map<string, string[]>();
  const escaneado = await leerLoEscaneado(trx, sucursal, folios);
  if (!escaneado.size) return r;
  const aparte = await lasQueLlegaronAparte(trx, sucursal, folios);
  const { rows } = await trx.raw(
    `SELECT folio, btrim(proveedor_code) AS proveedor FROM analytics.erp_purchase_orders
      WHERE tenant_id = ? AND sucursal = ? AND doc_date >= CURRENT_DATE - 180
        AND btrim(proveedor_code) IN (SELECT btrim(proveedor_code) FROM analytics.erp_purchase_orders WHERE tenant_id = ? AND sucursal = ? AND folio = ANY (?::text[]) AND btrim(COALESCE(proveedor_code, '')) <> '')`,
    [tenantId, sucursal, tenantId, sucursal, [...escaneado.keys()]]);
  const ordenes = rows as Array<{ folio: string; proveedor: string }>;
  const entradas = await leerLoQueEntro(trx, sucursal, ordenes.map((o) => o.folio));
  for (const [folio, x] of escaneado) {
    if (aparte.has(folio)) continue;
    const proveedor = ordenes.find((o) => o.folio === folio)?.proveedor;
    const hermanas = new Set(ordenes.filter((o) => o.proveedor === proveedor && o.folio !== folio).map((o) => o.folio));
    const entro = conQueEntro([...x.productos.values()], x.dia, entradas.filter((e) => hermanas.has(e.oc)), true);
    if (entro) r.set(folio, conCuales(entro).map((c) => c.oc));
  }
  return r;
}
