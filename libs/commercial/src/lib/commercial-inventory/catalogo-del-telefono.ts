import type { Knex } from 'knex';
import { factorDeLaEscalera } from './presentaciones/presentaciones.lectura';
import { unidadCanonica } from './presentaciones/presentaciones';

/**
 * ⭐⭐ `[ICR.Z1.19]` — **El catálogo del TELÉFONO: reconocer un escaneo sin esperar al servidor.**
 *
 * Edgar, 2026-12-02: *«en las tiendas la red ya está lenta con pocos usuarios»*. Medido por el PM con
 * 1.5 s de retraso en cada respuesta: escanear → ver el producto tardaba 1.8–1.9 s en CADA escaneo,
 * porque la pantalla esperaba a `GET /resolve`. Con este catálogo, el teléfono baja UNA vez (y luego
 * de fondo) todo lo que la tarjeta necesita, y al escanear resuelve en local, al instante.
 *
 * Por producto del folio: nombre, marca, ubicación del mapa, sus códigos de barras (incluidos los de
 * CAJA, con su unidad), las unidades en que se puede contar con su factor y la unidad por omisión.
 *
 * ⭐ El factor de cada unidad sigue la MISMA regla que la captura (`[ICR.Z0.3]`, agente N2): la nativa
 * vale 1; una presentación verificada (`product_presentations` vigente) manda; si no, la escalera de
 * Kepler con testigo de costo (`factorDeLaEscalera`); y si no hay verificado, `null` («no sé cuántas
 * piezas trae»), nunca el relleno del catálogo. Así lo que la pantalla muestra es lo que el servidor
 * va a guardar.
 *
 * ⛔⛔ **CIEGO**: ni existencia, ni teórico, ni conteos, ni precio, ni costo. La forma de cada renglón
 * la fija `CAMPOS_DEL_CATALOGO` y `filaDelCatalogo` sólo copia esos campos (lo prueba una negativa).
 *
 * Cuatro lecturas por folio, no una por producto: renglones del folio, códigos, unidades del producto
 * y escalera de Kepler (por SKU, con su índice); más las presentaciones si la tabla existe.
 */

/** La lista BLANCA de lo que viaja al teléfono. Cualquier otro campo es un defecto (conteo ciego). */
export const CAMPOS_DEL_CATALOGO = [
  'product_id', 'sku', 'product_name', 'brand_name', 'location', 'unit_default', 'units_available', 'barcodes',
] as const;

export interface UnidadDelTelefono {
  unit: string;
  /** Unidades base por unidad. `null` = sin factor verificado (la captura queda sin equivalencia). */
  factor: number | null;
  factor_origen: 'nativa' | 'verificado_en_conteo' | 'verificado_por_compras' | 'erp_resuelto' | null;
  es_nativa: boolean;
}

export interface FilaDelCatalogoDelTelefono {
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  brand_name: string | null;
  location: string | null;
  unit_default: string | null;
  units_available: UnidadDelTelefono[];
  /** Cada código con la unidad que nombra (el de la caja dice `CJA`). */
  barcodes: { barcode: string; unit: string | null }[];
}

/** Copia SÓLO los campos de la lista blanca. Puro. */
export function filaDelCatalogo(f: FilaDelCatalogoDelTelefono & Record<string, unknown>): FilaDelCatalogoDelTelefono {
  return {
    product_id: f.product_id ?? null,
    sku: f.sku ?? null,
    product_name: f.product_name ?? null,
    brand_name: f.brand_name ?? null,
    location: f.location ?? null,
    unit_default: f.unit_default ?? null,
    units_available: f.units_available ?? [],
    barcodes: f.barcodes ?? [],
  };
}

interface Presentacion { unit: string; factor: number; origin: UnidadDelTelefono['factor_origen']; status: 'vigente' | 'conflicto' }
type FilaDeEscalera = Parameters<typeof factorDeLaEscalera>[0][number];

/**
 * Las unidades de UN producto con su factor verificado. Puro.
 *  · candidatas: las de sus códigos (la del primario es la nativa) y las del producto (venta = nativa
 *    si no hubo primario; compra).
 *  · factor: nativa 1 · presentación en conflicto → null · vigente → su factor · escalera resuelta →
 *    su factor · escalera dice que es la base → 1 · si no, null.
 */
export function unidadesDelProducto(
  codigos: readonly { unit: string | null; is_primary: boolean }[],
  producto: { unit_sale: string | null; unit_purchase: string | null } | null,
  presentaciones: readonly Presentacion[],
  escalera: readonly FilaDeEscalera[],
): { unit_default: string | null; units_available: UnidadDelTelefono[] } {
  const orden: { unit: string; nativa: boolean }[] = [];
  const agregar = (u: string | null | undefined, nativa: boolean) => {
    const c = String(u ?? '').trim();
    if (!c || orden.some((o) => unidadCanonica(o.unit) === unidadCanonica(c))) return;
    orden.push({ unit: c, nativa });
  };
  for (const c of [...codigos].sort((a, b) => Number(b.is_primary) - Number(a.is_primary))) agregar(c.unit, c.is_primary && !orden.some((o) => o.nativa));
  agregar(producto?.unit_sale, !orden.some((o) => o.nativa));
  agregar(producto?.unit_purchase, false);
  const units = orden.map(({ unit, nativa }): UnidadDelTelefono => {
    if (nativa) return { unit, factor: 1, factor_origen: 'nativa', es_nativa: true };
    const canon = unidadCanonica(unit);
    const pres = presentaciones.filter((p) => unidadCanonica(p.unit) === canon);
    if (pres.some((p) => p.status === 'conflicto')) return { unit, factor: null, factor_origen: null, es_nativa: false };
    const vig = pres.find((p) => p.status === 'vigente');
    if (vig) return { unit, factor: Number(vig.factor), factor_origen: vig.origin, es_nativa: false };
    const e = factorDeLaEscalera(escalera, unit);
    if (e.estado === 'resuelto') return { unit, factor: e.factor, factor_origen: 'erp_resuelto', es_nativa: false };
    if (e.estado === 'nativa') return { unit, factor: 1, factor_origen: 'nativa', es_nativa: false };
    return { unit, factor: null, factor_origen: null, es_nativa: false };
  });
  return { unit_default: units.find((u) => u.es_nativa)?.unit ?? null, units_available: units };
}

/** El catálogo del teléfono de un folio (sólo lectura, dentro de la transacción de quien llama). */
export async function catalogoDelTelefono(
  trx: Knex | Knex.Transaction,
  folio: { id: string; warehouse_id: string; stock_source?: string | null },
): Promise<FilaDelCatalogoDelTelefono[]> {
  // Folio de `inventory.products` (sin product_id): lo mismo que el catálogo de siempre.
  if (folio.stock_source === 'inventory') {
    const { rows } = await trx.raw(
      `SELECT i.product_sku AS sku, ip.codigo_barras AS barcode, ip.nombre AS product_name
         FROM commercial.inventory_count_items i
         LEFT JOIN inventory.products ip ON ip.sku = i.product_sku
        WHERE i.count_id = ? LIMIT 20000`,
      [folio.id],
    );
    return (rows as { sku: string | null; barcode: string | null; product_name: string | null }[]).map((r) =>
      filaDelCatalogo({
        product_id: null, sku: r.sku, product_name: r.product_name, brand_name: null, location: null,
        unit_default: null, units_available: [], barcodes: r.barcode ? [{ barcode: r.barcode, unit: null }] : [],
      }),
    );
  }

  const { rows: items } = await trx.raw(
    `SELECT DISTINCT i.product_id, p.sku, p.nombre AS product_name, b.nombre AS brand_name,
            p.unit_sale, p.unit_purchase, p.barcode AS barcode_producto
       FROM commercial.inventory_count_items i
       LEFT JOIN public.products p ON p.id = i.product_id
       LEFT JOIN catalog.products cp ON cp.id = i.product_id
       LEFT JOIN catalog.brands b ON b.id = cp.brand_id
      WHERE i.count_id = ? AND i.product_id IS NOT NULL
      LIMIT 20000`,
    [folio.id],
  );
  const productos = items as {
    product_id: string; sku: string | null; product_name: string | null; brand_name: string | null;
    unit_sale: string | null; unit_purchase: string | null; barcode_producto: string | null;
  }[];
  if (!productos.length) return [];
  const ids = productos.map((p) => p.product_id);
  const skus = [...new Set(productos.map((p) => (p.sku ?? '').trim()).filter(Boolean))];

  const { rows: codigos } = await trx.raw(
    `SELECT product_id, barcode, unit, is_primary
       FROM catalog.product_barcodes
      WHERE deleted_at IS NULL AND product_id = ANY(?::uuid[])`,
    [ids],
  );
  const { rows: ubic } = await trx.raw(
    `SELECT v.product_id,
            string_agg(v.bin_code, ' · ' ORDER BY v.pick_sequence NULLS LAST, v.bin_code) AS codigos
       FROM commercial.v_product_bin_location v
      WHERE v.warehouse_id = ?::uuid AND v.product_id = ANY(?::uuid[])
      GROUP BY v.product_id`,
    [folio.warehouse_id, ids],
  );
  const { rows: esc } = skus.length
    ? await trx.raw(
        `SELECT sku, sucursal, u1_label, u2_label, u3_label, f2_cap, f3_cap, f2_costo, f3_costo
           FROM analytics.v_kepler_unit_ladder WHERE sku = ANY(?::text[])`,
        [skus],
      )
    : { rows: [] };
  const hayPres = ((await trx.raw(`SELECT to_regclass('commercial.product_presentations') IS NOT NULL AS hay`)).rows as { hay: boolean }[])[0]?.hay === true;
  const { rows: pres } = hayPres
    ? await trx.raw(
        `SELECT product_id, unit, factor::float8 AS factor, origin, status
           FROM commercial.product_presentations
          WHERE tenant_id = public.current_tenant_id() AND deleted_at IS NULL
            AND status IN ('vigente','conflicto') AND product_id = ANY(?::uuid[])`,
        [ids],
      )
    : { rows: [] };

  const porProducto = <T extends { product_id: string }>(filas: readonly T[]) => {
    const m = new Map<string, T[]>();
    for (const f of filas) m.set(f.product_id, [...(m.get(f.product_id) ?? []), f]);
    return m;
  };
  const codigosDe = porProducto(codigos as { product_id: string; barcode: string; unit: string | null; is_primary: boolean }[]);
  const presDe = porProducto(pres as (Presentacion & { product_id: string })[]);
  const ubicDe = new Map((ubic as { product_id: string; codigos: string | null }[]).map((u) => [u.product_id, u.codigos]));
  const escDe = new Map<string, FilaDeEscalera[]>();
  for (const e of esc as (FilaDeEscalera & { sku: string })[]) escDe.set(e.sku.trim(), [...(escDe.get(e.sku.trim()) ?? []), e]);

  return productos.map((p) => {
    const cs = codigosDe.get(p.product_id) ?? [];
    const { unit_default, units_available } = unidadesDelProducto(cs, p, presDe.get(p.product_id) ?? [], escDe.get((p.sku ?? '').trim()) ?? []);
    const barcodes = cs.map((c) => ({ barcode: c.barcode, unit: c.unit }));
    if (p.barcode_producto && !barcodes.some((b) => b.barcode === p.barcode_producto)) barcodes.push({ barcode: p.barcode_producto, unit: null });
    return filaDelCatalogo({
      product_id: p.product_id, sku: p.sku, product_name: p.product_name, brand_name: p.brand_name,
      location: ubicDe.get(p.product_id) ?? null, unit_default, units_available, barcodes,
    });
  });
}
