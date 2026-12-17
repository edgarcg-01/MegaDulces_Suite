'use strict';
/**
 * `[PQ.112.6]` — **El freno del reinicio de acumulados pasa a ser un dato de la sucursal** (anexo R §3g, ley 5).
 *
 * El escritor de la orden de entrada (`kepler-orden-entrada.ts`) no escribía si el último movimiento de un producto era
 * de otro mes, porque Kepler podría reiniciar sus acumulados y la Suite no lo reproduce. Medido después, ese freno no
 * corresponde a lo que hace Kepler en la mayoría de las sucursales.
 *
 * ── Lo medido antes (sólo lectura, ODS de prod, 2026-12-16) ───────────────────────────────────────────────────
 *  · Productos con entrada en diciembre cuyo movimiento anterior era de otro mes: en la 01, 02, 04, 05, 06, 07 y 08
 *    TODOS conservan sus entradas acumuladas (`kdik.c5`) iguales a la suma de su kardex (`kdij`, `c30 = 'E'`) desde que
 *    la sucursal arrancó en este Kepler (la 01: 407 de 407, 73 con más de un mes sin moverse). Control negativo con
 *    `c5 + 1`: ningún producto cuadra.
 *  · Sólo la 00 y la 03 reinician, producto por producto y sin fecha común que esté en el ODS.
 *  · Costo del freno por mes en la 01: entre el 37 % y el 50 % de sus vales de octubre a diciembre se iban a mano.
 *
 * ── Lo que hace ───────────────────────────────────────────────────────────────────────────────────────────────
 *  · `commercial.kepler_push_switch.reinicia_acumulados`, `true` por defecto: lo no medido frena (falla cerrada).
 *  · Lo pone en `false` sólo en el renglón `orden_entrada` de la 01, el único que existe. Las otras seis medidas se
 *    marcan cuando se les dé su renglón; la 00 y la 03 se quedan en `true`.
 *  · Con `false`, la pasada no frena por mes, pero antes de escribir revisa en el ODS que el acumulado de cada producto
 *    siga cuadrando con su kardex: si la sucursal empezara a reiniciar, ese producto deja de cuadrar y la OC va a mano.
 *
 * Idempotente. Crea una columna, así que la compuerta del despliegue la puede medir.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'orden_entrada';
const SIN_REINICIO = ['01'];
const NOTA = 'reinicia_acumulados=false (2026-12-16): en la 01 los acumulados nunca se reiniciaron desde su arranque en este Kepler (anexo R §3g); la pasada revisa cada producto contra su kardex antes de escribir.';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('kepler_push_switch', 'reinicia_acumulados'))) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD COLUMN reinicia_acumulados boolean NOT NULL DEFAULT true`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.kepler_push_switch.reinicia_acumulados IS
    '[PQ.112.6] true: Kepler de esta sucursal puede reiniciar los acumulados de un producto, y la orden de entrada no se escribe si su último movimiento es de otro mes. false: medido que no reinicia; la pasada revisa cada producto contra su kardex del ODS antes de escribir. Anexo R §3g.'`);

  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  const n = await knex('commercial.kepler_push_switch')
    .where({ tenant_id: TENANT, tipo: TIPO }).whereIn('sucursal', SIN_REINICIO).where('reinicia_acumulados', true)
    .update({
      reinicia_acumulados: false,
      nota: knex.raw(`CASE WHEN coalesce(nota, '') = '' THEN ? ELSE nota || ' · ' || ? END`, [NOTA, NOTA]),
      updated_at: knex.fn.now(),
    });
  const { rows } = await knex.raw(
    `SELECT sucursal, encendida, reinicia_acumulados FROM commercial.kepler_push_switch WHERE tipo = ? ORDER BY sucursal`, [TIPO]);
  console.log(`  [PQ.112.6] reinicia_acumulados: ${n} renglón(es) cambiado(s) · ${rows.map((r) => `${r.sucursal}:${r.encendida ? 'encendida' : 'apagada'}:${r.reinicia_acumulados ? 'reinicia' : 'no reinicia'}`).join(', ')}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más: la columna (con ella se va el valor) y la nota. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).whereIn('sucursal', SIN_REINICIO)
    .update({ nota: knex.raw(`nullif(replace(replace(nota, ' · ' || ?, ''), ?, ''), '')`, [NOTA, NOTA]) });
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP COLUMN IF EXISTS reinicia_acumulados`);
};
