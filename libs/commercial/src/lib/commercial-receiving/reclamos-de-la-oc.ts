import type { Knex } from 'knex';
import { cantidadEnPalabras, type ProductoParaCaja } from '@megadulces/contracts';
import { costoConImpuestos, diferenciasPorProducto, type CostoDelRenglon } from './diferencias-con-el-vale';
import type { RenglonDelVale } from './kepler-orden-entrada';
import type { RecibidoDelProducto, ValeDeLaOc } from './orden-entrada-kepler.pasada';
import { leerFichas } from './receiving-boxes.service';
import { claimAmount } from './receiving-claim';
import { classifyReceivingOrigin } from './receiving-origin';
import { almacenDeSucursal } from './receiving-transfer-expiry';
import { responsableDelReclamo } from './reclamo-responsable';
import { mismoSku, porContar } from './vale-de-la-oc';

export interface CierreConDiferencias {
  tenantId: string;
  /** La fila de `commercial.purchase_entry_kepler_writes`. */
  cierreId: string;
  sucursal: string;
  ocFolio: string;
  vale: ValeDeLaOc;
  delVale: readonly RenglonDelVale[];
  recibido: readonly RecibidoDelProducto[];
  /** ISO: cuándo se cerró la recepción. Desde ahí se cuenta la espera, aunque el vale llegue días después. */
  cerradaEn: string;
}

/** Lo que se le dice a Compras de una recepción que no cuadró. */
export interface PasadoACompras {
  sucursal: string;
  ocFolio: string;
  valeFolio: string;
  proveedor: string | null;
  faltan: number;
  sobran: number;
}

/** «1 caja y 3 pz», si el producto se cuenta en cajas y llega a una; si no, su unidad base ya lo dice y no hay nada que agregar. */
function enCajas(cuanto: number, ficha: ProductoParaCaja | undefined): string | null {
  const c = ficha?.caja ? porContar(cuanto, ficha) : null;
  return c && c.cajas > 0 ? `${cantidadEnPalabras(c, ficha!.unidad_base)} (caja de ${ficha!.caja!.uxc})` : null;
}

/**
 * `[PQ.112.19]` **Pasa a Compras lo que no cuadró al cerrar la recepción de una OC**: un reclamo por producto en la bandeja que
 * ya usa (`commercial.receiving_claims`), dentro de la transacción de quien cierra. Repetirlo no duplica (la llave es el cierre
 * y el producto) ni pisa lo que Compras ya decidió. `null` si todo cuadra, o si ya se había pasado.
 *
 * El importe va con impuestos, del costo del propio vale; un producto que el vale no trae queda sin importe, no en $0.
 */
export async function pasarDiferenciasACompras(trx: Knex.Transaction, c: CierreConDiferencias, quien: { userId: string | null }): Promise<PasadoACompras | null> {
  const diferencias = diferenciasPorProducto(c.delVale, c.recibido);
  if (!diferencias.length) return null;

  const almacen = await almacenDeSucursal(trx, c.sucursal);
  if (!almacen) throw new Error(`La sucursal ${c.sucursal} no tiene almacén en la Suite: no se puede pasar la diferencia a Compras.`);
  const { rows: oc } = await trx.raw(
    `SELECT proveedor_code, proveedor_nombre FROM analytics.erp_purchase_orders WHERE tenant_id = ? AND sucursal = ? AND folio = ? LIMIT 1`,
    [c.tenantId, c.sucursal, c.ocFolio]);
  const proveedor = (oc as Array<{ proveedor_code: string | null; proveedor_nombre: string | null }>)[0] ?? { proveedor_code: null, proveedor_nombre: null };
  const { responsible, supplier, transferOrigin } = await responsableDelReclamo(
    trx, classifyReceivingOrigin(proveedor.proveedor_code, proveedor.proveedor_nombre), proveedor.proveedor_code);

  const { rows: costos } = await trx.raw(
    `SELECT btrim(c8) AS sku, c9::float8 AS cantidad, c13::float8 AS importe, nullif(btrim(c17::text), '') AS iva, nullif(btrim(c18::text), '') AS ieps
       FROM kepler_ods.kdm2 WHERE sucursal = ? AND c1 = ? AND c2 = 'X' AND c3 = 'A' AND c4 = 37 AND c5 = ? AND c6 = ?`,
    [c.sucursal, c.sucursal, c.vale.serie, c.vale.folio]);
  const costo = costoConImpuestos((costos as CostoDelRenglon[]).map((r) => ({ ...r, cantidad: Number(r.cantidad), importe: Number(r.importe) })));
  const fichas = new Map((await leerFichas(trx, c.sucursal, diferencias.map((d) => d.sku))).map((f) => [mismoSku(f.sku), f]));
  const { rows: productos } = await trx.raw(
    `SELECT upper(btrim(sku)) AS sku, (array_agg(id ORDER BY id))[1] AS id FROM catalog.products
      WHERE upper(btrim(sku)) = ANY(?) AND deleted_at IS NULL GROUP BY 1`, [diferencias.map((d) => d.sku)]);
  const productoDe = new Map((productos as Array<{ sku: string; id: string }>).map((p) => [p.sku, p.id]));

  const filas = diferencias.map((d) => {
    const ficha = fichas.get(d.sku);
    const unitario = costo.get(d.sku) ?? null;
    const importe = claimAmount(d.cuanto, unitario);
    return {
      tenant_id: c.tenantId, entry_write_id: c.cierreId, warehouse_id: almacen.id, product_id: productoDe.get(d.sku) ?? null,
      folio: c.vale.folio, sku: d.sku, product_name: ficha?.nombre?.slice(0, 200) ?? null,
      kind: d.kind, expected_qty: d.en_vale, received_qty: d.recibido, qty_claimed: d.cuanto, qty_unit: ficha?.unidad_base ?? null,
      responsible_kind: responsible.responsible_kind, responsible_code: proveedor.proveedor_code, responsible_label: responsible.responsible_label,
      supplier_id: supplier?.id ?? null, responsible_warehouse_id: transferOrigin?.warehouse_id ?? null,
      unit_cost: unitario, amount: importe, amount_source: importe == null ? 'sin_dato' : 'con_impuesto',
      status: 'open', opened_at: c.cerradaEn, notes: enCajas(d.cuanto, ficha),
      dedup_key: `recv-oc:${c.cierreId}:${d.sku}`, created_by: quien.userId,
    };
  });
  const nuevas: Array<{ kind: string }> = await trx('commercial.receiving_claims').insert(filas).onConflict(['tenant_id', 'dedup_key']).ignore().returning(['kind']);
  if (!nuevas.length) return null;
  return {
    sucursal: c.sucursal, ocFolio: c.ocFolio, valeFolio: c.vale.folio, proveedor: responsible.responsible_label,
    faltan: nuevas.filter((n) => n.kind === 'faltante').length, sobran: nuevas.filter((n) => n.kind === 'sobrante').length,
  };
}
