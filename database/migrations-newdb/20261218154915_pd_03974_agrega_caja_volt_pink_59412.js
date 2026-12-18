'use strict';
/**
 * `[MCP.40]` — **PD-2026-03974 (VERDURAS FANY, Padre Hidalgo) lleva 1 caja de VOLT PINK ENERGY LATA 473ML (59412).**
 *
 * Qué cambia, y nada más: un renglón nuevo en ese pedido —1 caja de 12 piezas del producto con clave de Kepler
 * 59412, a $173.73 con IVA— y los totales del pedido suben exactamente ese importe. Queda asentado en
 * `order_status_history` (confirmed → confirmed) con quién lo pidió y por qué.
 *
 * Por qué: Edgar, 2026-12-18 (Revisión de pedidos en Padre Hidalgo): «59412. pedido pd226-974. una caja. agrégale
 * esa caja con una migración ya». Elegido en la sesión: renglón nuevo en PD-2026-03974 (no corregir PD-2026-04341).
 *
 * ── Lo medido antes (sólo lectura, prod 192.168.0.222:5434, 2026-12-18) ──────────────────────────────────────
 *  · PD-2026-03974: confirmed, sin documento de Kepler ligado, surtido «completo» el 16-dic, revisión pendiente.
 *    Un solo renglón (ALTOS ROLLO 20 kg, $1,171.40) con solicitud de quitar desde el 16-dic. Totales: subtotal
 *    1009.83 · IVA 161.57 · total 1171.40 · saldo 1171.40.
 *  · Producto f33792c0… = clave 59412 «VOLT PINK ENERGY LATA (473ML) /1», IVA 16 %, IEPS 0, factor de venta 12.
 *  · Testigo del precio: catálogo POS de Kepler (pv_cat_prod_pos, 59412): Unidad Tres «Caja», factor 12,
 *    PV 173.73 con IVA (IVA capturado −16 = el precio lo incluye). Sin IVA: 149.77; IVA: 23.96.
 *
 * ⛔ Lo que NO hace: no toca el renglón de ALTOS ROLLO ni su solicitud de quitar, no cambia el estado del pedido,
 *    no escribe en Kepler. Si el pedido ya no está confirmado o ya tiene documento de Kepler, no hace nada.
 *
 * ⚠️ Sólo hace INSERT/UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano, una sola.
 *
 * Idempotente: el renglón y el asiento llevan id fijo; si el renglón ya existe, no vuelve a sumar.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ORDER_ID = 'c342ee8c-a6d7-401f-b39e-3ab5c6454507';
const CODE = 'PD-2026-03974';
const PRODUCT_ID = 'f33792c0-b6d5-4c4d-ae05-8514e107d53c';
const SKU = '59412';
const LINE_ID = 'a7f3c1e2-5b9d-4e8a-9c41-0d3974059412';
const HIST_ID = 'b8e4d2f3-6c0e-4f9b-8d52-1e3974059412';

// 1 caja = 12 piezas; PV de la caja en Kepler 173.73 con IVA 16 %.
const PIEZAS = 12;
const TOTAL = 173.73;
const SUBTOTAL = 149.77; // round(173.73 / 1.16, 2)
const IVA = 23.96; // TOTAL - SUBTOTAL
const UNIT_PRICE = 12.4806; // round(173.73 / 1.16 / 12, 4), sin IVA por pieza

const MOTIVO =
  '[MCP.40] Se agrega 1 caja (12 pzas) de VOLT PINK ENERGY LATA 473ML, clave 59412, a $173.73 con IVA ' +
  '(PV de la caja en Kepler). Pedido de Edgar, 2026-12-18, por migración.';

async function pedido(knex) {
  return (
    await knex.raw(
      `SELECT code, status, subtotal::numeric, tax_total::numeric, total::numeric, balance_due::numeric,
              (SELECT count(*)::int FROM commercial.order_kepler_documents d
                WHERE d.order_id = o.id AND d.unlinked_at IS NULL) AS ligados
         FROM commercial.orders o WHERE o.tenant_id = ? AND o.id = ?`,
      [TENANT, ORDER_ID],
    )
  ).rows[0];
}
const linea = (p) => `${p.code} ${p.status} sub ${p.subtotal} iva ${p.tax_total} total ${p.total} saldo ${p.balance_due}`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const p = await pedido(knex);
  if (!p || p.code !== CODE) {
    console.log(`  ⛔ ${CODE} no existe con ese id: nada que hacer`);
    return;
  }
  console.log(`  antes:   ${linea(p)}`);
  const ya = (await knex.raw(`SELECT 1 FROM commercial.order_lines WHERE id = ?`, [LINE_ID])).rows.length;
  if (ya) {
    console.log('  el renglón ya existe: nada que hacer');
    return;
  }
  if (p.status !== 'confirmed') throw new Error(`${CODE} está «${p.status}», no confirmed: no se agrega`);
  if (Number(p.ligados) > 0) throw new Error(`${CODE} ya tiene documento de Kepler ligado: no se agrega`);
  const prod = (await knex.raw(`SELECT btrim(sku) AS sku FROM catalog.products WHERE tenant_id = ? AND id = ?`, [TENANT, PRODUCT_ID])).rows[0];
  if (!prod || prod.sku !== SKU) throw new Error(`el producto ${PRODUCT_ID} no tiene la clave ${SKU}`);

  const sig = (await knex.raw(
    `SELECT coalesce(max(line_number), 0) + 1 AS n FROM commercial.order_lines WHERE tenant_id = ? AND order_id = ?`,
    [TENANT, ORDER_ID])).rows[0].n;

  await knex.raw(
    `INSERT INTO commercial.order_lines
       (id, tenant_id, order_id, product_id, line_number, quantity, requested_quantity, unit_price, tax_rate,
        discount_percent, discount_amount, line_subtotal, line_tax, line_total, qty_unit, qty_factor,
        qty_factor_source, erp_gross_total, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.16, 0, 0, ?, ?, ?, 'CJA', ?, 'kepler_c84', ?, ?)`,
    [LINE_ID, TENANT, ORDER_ID, PRODUCT_ID, sig, PIEZAS, PIEZAS, UNIT_PRICE, SUBTOTAL, IVA, TOTAL, PIEZAS, TOTAL, MOTIVO],
  );
  const u = await knex.raw(
    `UPDATE commercial.orders
        SET subtotal = subtotal + ?, tax_total = tax_total + ?, total = total + ?, balance_due = balance_due + ?,
            updated_at = now()
      WHERE tenant_id = ? AND id = ?`,
    [SUBTOTAL, IVA, TOTAL, TOTAL, TENANT, ORDER_ID],
  );
  if (u.rowCount !== 1) throw new Error(`se esperaba 1 pedido actualizado y fueron ${u.rowCount}`);

  const d = await pedido(knex);
  await knex.raw(
    `INSERT INTO commercial.order_status_history
       (id, tenant_id, order_id, from_status, to_status, changed_by, changed_by_username, reason, snapshot)
     VALUES (?, ?, ?, 'confirmed', 'confirmed', NULL, 'migracion', ?, ?::jsonb)`,
    [HIST_ID, TENANT, ORDER_ID, MOTIVO, JSON.stringify({
      total: String(d.total), subtotal: String(d.subtotal), tax_total: String(d.tax_total), balance_due: String(d.balance_due),
      line_added: { line_id: LINE_ID, line_number: sig, sku: SKU, product: 'VOLT PINK ENERGY LATA (473ML) /1', qty_unit: 'CJA', pieces: PIEZAS, total: TOTAL },
    })],
  );
  console.log(`  despues: ${linea(d)} · renglón ${sig}`);

  // Control: el total del pedido es la suma de sus renglones (antes también lo era: 1 renglón = 1171.40).
  const s = (await knex.raw(
    `SELECT sum(line_total)::numeric t FROM commercial.order_lines WHERE tenant_id = ? AND order_id = ?`, [TENANT, ORDER_ID])).rows[0].t;
  if (Number(s).toFixed(2) !== Number(d.total).toFixed(2)) throw new Error(`no cuadra: renglones ${s} contra total ${d.total}`);
  console.log(`  control: suma de renglones ${s} = total ${d.total}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: quita el renglón, resta su importe y borra su asiento. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const del = await knex.raw(`DELETE FROM commercial.order_lines WHERE id = ?`, [LINE_ID]);
  if (del.rowCount === 1) {
    await knex.raw(
      `UPDATE commercial.orders
          SET subtotal = subtotal - ?, tax_total = tax_total - ?, total = total - ?, balance_due = balance_due - ?,
              updated_at = now()
        WHERE tenant_id = ? AND id = ?`,
      [SUBTOTAL, IVA, TOTAL, TOTAL, TENANT, ORDER_ID],
    );
  }
  await knex.raw(`DELETE FROM commercial.order_status_history WHERE id = ?`, [HIST_ID]);
  const p = await pedido(knex);
  if (p) console.log(`  revertido: ${linea(p)}`);
};
