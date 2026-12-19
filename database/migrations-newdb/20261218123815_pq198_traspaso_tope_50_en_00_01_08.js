'use strict';
/**
 * `[PQ.198]` — **El tope diario de traspasos sube de 5 a 50 en CEDIS (00), la 01 y la 08.**
 *
 * Qué cambia, y nada más: las 3 filas `traspaso` de `commercial.kepler_push_switch` de esas sucursales quedan con
 * `tope_dia = 50`. Siguen encendidas como estaban; las otras 6 sucursales se quedan con su tope de 5.
 *
 * Por qué (Edgar, 2026-12-18: «sí, sube el tope a 50»). Los pedidos de sucursal que genera Autoabasto pasan de
 * 5 por día en esos servidores, y lo que no sale el mismo día se reintenta hasta el final del día siguiente y luego
 * se cierra (`[PQ.198]`): con tope 5, una parte se cerraría sin haber llegado nunca a Kepler.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-18) ──────────────────────────────────────────────
 *  · 102 requisiciones de sucursal aprobadas sin documento en Kepler, todas del 17 y 18-dic, todas con
 *    «Tope diario del servidor alcanzado: 5 de 5 pedidos de sucursal hoy»: 78 en la 00, 12 en la 01 y 12 en la 08.
 *  · Interruptor `traspaso`: encendido en las 9 sucursales, tope 5, sin nota (último cambio el 2026-12-13).
 *
 * ⛔ Lo que NO hace: no enciende nada, no toca ningún otro tipo ni otra sucursal (filtra `tipo = 'traspaso'` y las 3),
 *    no agrega filas: si una sucursal no tiene la suya, se declara y no se inventa.
 *
 * ⚠️ Sólo hace UPDATE: la compuerta del despliegue la clasifica NO_MEDIDO. Se aplica a mano, en cuanto se empuja.
 *
 * Idempotente: correrla dos veces deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */

const TIPO = 'traspaso';
const TOPE = 50;
const TOPE_ANTES = 5;
const SUCURSALES = ['00', '01', '08'];
const NOTA =
  '[PQ.198] Traspasos (pedidos de sucursal) a Kepler: tope 50/dia en 00, 01 y 08 desde el 2026-12-18 (Edgar), ' +
  'porque Autoabasto genera mas de 5 por dia y con tope 5 quedaban 102 sin salir. Antes: tope 5.';

async function leer(knex) {
  return (
    await knex.raw(
      `SELECT sucursal, encendida, tope_dia FROM commercial.kepler_push_switch WHERE tipo = ? ORDER BY sucursal`,
      [TIPO],
    )
  ).rows;
}
const linea = (rows) => rows.map((r) => `${r.sucursal}:${r.encendida ? 'on' : 'off'}/${r.tope_dia ?? 'NULL'}`).join(' ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('kepler_push_switch'))) {
    console.log('  commercial.kepler_push_switch no existe: nada que hacer');
    return;
  }
  const antes = await leer(knex);
  console.log(`  antes:   ${linea(antes)}`);
  const faltan = SUCURSALES.filter((s) => !antes.some((r) => r.sucursal === s));
  if (faltan.length) console.log(`  ⛔ sin fila ${TIPO} (no se inventa): ${faltan.join(', ')}`);

  const r = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = ?, nota = ?, updated_at = now()
      WHERE tipo = ? AND sucursal = ANY(?)`,
    [TOPE, NOTA, TIPO, SUCURSALES],
  );
  console.log(`  filas tocadas: ${r.rowCount} (esperado ${SUCURSALES.length - faltan.length})`);

  const despues = await leer(knex);
  console.log(`  despues: ${linea(despues)}`);
  const mal = despues.filter((d) => SUCURSALES.includes(d.sucursal) && Number(d.tope_dia) !== TOPE);
  if (mal.length) throw new Error(`no quedaron con tope ${TOPE}: ${linea(mal)}`);
  const otros = (
    await knex.raw(`SELECT count(*)::int n FROM commercial.kepler_push_switch WHERE nota = ? AND NOT (tipo = ? AND sucursal = ANY(?))`,
      [NOTA, TIPO, SUCURSALES])
  ).rows[0].n;
  console.log(`  control: otras filas con esta nota: ${otros} (esperado 0)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: las 3 vuelven a tope 5 y sin nota, como estaban el 2026-12-18. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasTable('kepler_push_switch'))) return;
  await knex.raw(
    `UPDATE commercial.kepler_push_switch SET tope_dia = ?, nota = NULL, updated_at = now()
      WHERE tipo = ? AND sucursal = ANY(?) AND nota = ?`,
    [TOPE_ANTES, TIPO, SUCURSALES, NOTA],
  );
  console.log(`  revertido: ${linea(await leer(knex))}`);
};
