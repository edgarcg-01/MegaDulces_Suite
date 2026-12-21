'use strict';
/**
 * `[ICR.RD13]` — El reconteo de diferencias en una unidad sin equivalencia (Edgar, 2026-12-21: «siempre debemos ofrecer
 * todas las unidades de medida» y, de lo que se recuenta en una unidad cuya equivalencia no se conoce, «que pase a
 * Prevención»).
 *
 * Un reconteo así no tiene número en la unidad del producto: lo tecleado («2» en «CJA») queda en la nota y en
 * `qty_unit`, `quantity` queda vacía y `qty_factor_source = 'sin_equivalencia'` lo marca. `ck_inv_recounts_13_cantidad`
 * exigía cantidad a toda `diferencia` hecha: ahora la exige salvo a ésta. Sólo a la lista `diferencia`: las demás listas
 * siguen exigiendo cantidad como antes.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-21) ───────────────────────────────────────
 *  · `ck_inv_recounts_13_cantidad` incluye `diferencia` desde RD1b (20261214145104).
 *  · Ningún folio usó todavía el flujo de diferencias con gente.
 *
 * Compatible con el código desplegado: sólo permite un caso más (el código de antes nunca escribe cantidad vacía en una
 * `diferencia` hecha). Idempotente. No borra datos. El `down` vuelve a la regla de RD1b, y falla (a propósito) si ya hay
 * un reconteo sin equivalencia: borrarlo no es la salida.
 *
 * @param { import("knex").Knex } knex
 */

const RECUENTOS = 'commercial.inventory_count_recounts';
const CON_CANTIDAD = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido_hallazgo'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, nombre, expr) {
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(
    knex,
    'ck_inv_recounts_13_cantidad',
    `list NOT IN (${lista(CON_CANTIDAD)}) AND (list <> 'diferencia' OR qty_factor_source IS NOT DISTINCT FROM 'sin_equivalencia')
       OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL`,
  );
};

exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, 'ck_inv_recounts_13_cantidad', `list NOT IN (${lista([...CON_CANTIDAD, 'diferencia'])}) OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL`);
};
