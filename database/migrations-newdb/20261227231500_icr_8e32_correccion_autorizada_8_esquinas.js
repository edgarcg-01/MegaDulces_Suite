'use strict';
/**
 * `[ICR.8E.32]` — Corrección autorizada de 24 productos del inventario de 8 Esquinas (INV-2026-00031).
 *
 * ── La decisión (Edgar, 2026-12-27) ───────────────────────────────────────
 * «Hagamos el ajuste de los anaqueles repetidos y productos cruzados», «con una migración». El acta ya está firmada y
 * ninguna pantalla fija una cantidad en ese estado. Todavía no se cierra: el ajuste espera el reporte de Prevención.
 *
 * ── Qué escribe ───────────────────────────────────────────────────────────
 * Sólo `final_qty`, `reason_code` y la nota de 24 renglones. Las capturas, los recuentos y el acta quedan como están.
 * El cierre (`cerrarConAjuste`) respeta la cantidad marcada en vez de mandar el producto a Prevención. No toca Kepler.
 *
 *  · Repetidos: la misma mercancía de bodega quedó anotada en BB01, BB02 y BB03. Vale el primer anaquel que la tenga
 *    y lo de la tienda se suma completo. Causa del catálogo: `error_sistema` (renglón doble).
 *  · Cruzados: a uno le falta casi lo que al otro le sobra, o Kepler trae uno en negativo. Queda lo contado; lo que
 *    nadie encontró, en cero. Causa del catálogo: `producto_parecido`.
 *
 * ── No trae cantidades ────────────────────────────────────────────────────
 * El repo es público: las cantidades se calculan aquí, de las capturas. Si algo no cuadra (las capturas no suman lo
 * contado, un repetido queda a más de 5 % de Kepler, un par no se compensa) la migración falla y no escribe nada.
 *
 * Idempotente: un renglón con `final_qty` no se vuelve a tocar. En una base sin el folio, lo dice y no hace nada.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const FOLIO = 'INV-2026-00031';
const MARCA = '[Corrección autorizada 2026-12-27]';
const REPETIDOS = ['44273', '70001', '70002', '70003', '70004', '70005', '70019', '70031', '70046', '70056', '70122', '70212', '70233', '70263'];
const PARES = [['70027', '70028'], ['40095', '40348'], ['95467', '95405'], ['65890', '65112'], ['70117', '70259']];
const TOLERANCIA = 0.05;

const r3 = (n) => Math.round(n * 1000) / 1000;

exports.up = async function up(knex) {
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const folio = await knex('commercial.inventory_counts').where({ tenant_id: TENANT, folio: FOLIO }).forUpdate().first('id', 'status');
  console.log(`\n  ${FOLIO} — corrección autorizada`);
  if (!folio) {
    console.log('    ! El folio no existe en esta base: no hay nada que corregir.');
    return;
  }
  const skus = [...REPETIDOS, ...PARES.flat()];
  const { rows } = await knex.raw(
    `WITH vivas AS (
       -- quantity_native ya está en la unidad de Kepler: no se vuelve a multiplicar por el factor.
       SELECT l.item_id, substr(b.code, 1, 4) AS rack, l.quantity_native AS base
         FROM commercial.inventory_count_scan_log l
         LEFT JOIN commercial.warehouse_bins b ON b.id = l.bin_id
        WHERE l.count_id = :id AND l.capture_kind = 'add'
          AND NOT EXISTS (SELECT 1 FROM commercial.inventory_count_scan_log u WHERE u.count_id = l.count_id AND u.undoes_scan_uuid = l.scan_uuid)
     )
     SELECT i.id, p.sku, i.expected_qty::float8 AS kepler, i.count_1::float8 AS contado, i.final_qty,
            COALESCE(sum(v.base), 0)::float8 AS todo,
            COALESCE(sum(v.base) FILTER (WHERE v.rack NOT IN ('BB01', 'BB02', 'BB03')), 0)::float8 AS resto,
            COALESCE(sum(v.base) FILTER (WHERE v.rack = 'BB01'), sum(v.base) FILTER (WHERE v.rack = 'BB02'),
                     sum(v.base) FILTER (WHERE v.rack = 'BB03'), 0)::float8 AS bodega
       FROM commercial.inventory_count_items i
       JOIN catalog.products p ON p.id = i.product_id
       LEFT JOIN vivas v ON v.item_id = i.id
      WHERE i.count_id = :id AND i.tenant_id = :tenant AND p.sku = ANY(:skus)
      GROUP BY i.id, p.sku, i.expected_qty, i.count_1, i.final_qty`,
    { id: folio.id, tenant: TENANT, skus },
  );
  const por = new Map(rows.map((x) => [x.sku, x]));
  const falla = (m) => { throw new Error(`${FOLIO}: ${m}. No se escribió nada.`); };
  if (rows.length !== skus.length) falla(`se esperaban ${skus.length} renglones y hay ${rows.length}`);
  if (rows.every((x) => x.final_qty !== null)) {
    console.log('    = Ya estaba corregido: no se toca.');
    return;
  }
  if (rows.some((x) => x.final_qty !== null)) falla('unos renglones ya traen cantidad final y otros no');
  if (folio.status !== 'ready_to_reconcile') falla(`el folio está en «${folio.status}» y la corrección va con el acta firmada y sin cerrar`);

  for (const x of rows) {
    if (Math.abs(x.todo - (x.contado ?? 0)) > 0.001) falla(`las capturas de ${x.sku} no suman lo contado`);
    x.final = r3(x.resto + x.bodega);
  }
  for (const s of REPETIDOS) {
    const x = por.get(s);
    if (!(x.final < x.contado)) falla(`${s} no está repetido`);
    if (Math.abs(x.final - x.kepler) > Math.abs(x.kepler) * TOLERANCIA) falla(`${s}, contado una vez, queda lejos de Kepler`);
  }
  for (const [a, b] of PARES)
    if (!((por.get(a).final - por.get(a).kepler) * (por.get(b).final - por.get(b).kepler) < 0)) falla(`${a} y ${b} no se compensan`);

  const escribe = (s, causa, porque) =>
    knex('commercial.inventory_count_items').where({ id: por.get(s).id, count_id: folio.id }).whereNull('final_qty').update({
      final_qty: por.get(s).final,
      reason_code: causa,
      notes: knex.raw(`concat_ws(chr(10), NULLIF(notes, ''), ?::text)`, [`${MARCA} ${porque}`]),
      updated_at: knex.fn.now(),
    });
  let n = 0;
  for (const s of REPETIDOS) n += await escribe(s, 'error_sistema', 'La bodega se anotó en más de un anaquel (BB01, BB02, BB03): se cuenta una vez.');
  for (const [a, b] of PARES)
    for (const [s, otro] of [[a, b], [b, a]]) n += await escribe(s, 'producto_parecido', `Cruzado con ${otro}: queda lo contado.`);
  if (n !== skus.length) falla(`se escribieron ${n} de ${skus.length}`);
  console.log(`    ✓ ${REPETIDOS.length} repetidos y ${PARES.length * 2} cruzados corregidos. El folio sigue sin cerrar.`);
};

exports.down = async function down(knex) {
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const folio = await knex('commercial.inventory_counts').where({ tenant_id: TENANT, folio: FOLIO }).first('id', 'status');
  if (!folio) return;
  if (folio.status === 'reconciled') throw new Error(`${FOLIO} ya se cerró con esta corrección: se corrige con otro ajuste, no se quita.`);
  await knex.raw(
    `UPDATE commercial.inventory_count_items
        SET final_qty = NULL, reason_code = NULL, updated_at = now(),
            notes = NULLIF(btrim(regexp_replace(notes, '\\n*\\[Corrección autorizada 2026-12-27\\][^\\n]*', ''), chr(10)), '')
      WHERE count_id = ? AND strpos(COALESCE(notes, ''), ?) > 0`,
    [folio.id, MARCA],
  );
};
