/**
 * `[PGP.123]` El tope diario de escritura de gastos a Kepler queda en **50 en las nueve**.
 *
 * Edgar, 2026-12-10: «te dije, sube el tope de todos a 50». La migración anterior
 * (`20261210165121`) usó `GREATEST` y dejó la 00 en 60, que era su tope viejo. El tope
 * es parejo: 50 en las nueve sucursales, la 00 incluida.
 *
 * ── Lo medido antes, en prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-10 ──
 *  · `comprobacion_gasto`: las 9 encendidas · 00=60 · las otras ocho ya en 50.
 *  · Pico de escrituras de la 00 en un solo día, últimos 7: **31**. Bajar su tope de 60 a 50
 *    deja 19 de holgura sobre su día más cargado, así que no la frena.
 *
 * ⛔ No toca `encendida` ni otros tipos.
 *
 * Idempotente: corre dos veces y deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pgp123_tope_50_parejo]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'comprobacion_gasto';
const TOPE = 50;

exports.up = async function up(knex) {
  const antes = await knex('commercial.kepler_push_switch')
    .where({ tenant_id: TENANT, tipo: TIPO }).orderBy('sucursal').select('sucursal', 'tope_dia');

  if (!antes.length) throw new Error(`${TAG} no hay ningún renglón ${TIPO} para el tenant`);
  console.log(`${TAG} ANTES: ${antes.map((r) => `${r.sucursal}=${r.tope_dia ?? 'sin tope'}`).join(' · ')}`);

  const { rowCount } = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = ?, updated_at = now()
      WHERE tenant_id = ?::uuid AND tipo = ? AND tope_dia IS DISTINCT FROM ?`,
    [TOPE, TENANT, TIPO, TOPE],
  );

  const despues = await knex('commercial.kepler_push_switch')
    .where({ tenant_id: TENANT, tipo: TIPO }).orderBy('sucursal').select('sucursal', 'tope_dia');
  console.log(`${TAG} DESPUÉS: ${despues.map((r) => `${r.sucursal}=${r.tope_dia}`).join(' · ')}`);
  console.log(`${TAG} ${rowCount} sucursales cambiaron; las nueve quedan en ${TOPE}.`);

  const fuera = despues.filter((r) => Number(r.tope_dia) !== TOPE);
  if (fuera.length) {
    throw new Error(`${TAG} quedaron sucursales fuera de ${TOPE}: ${fuera.map((r) => `${r.sucursal}=${r.tope_dia}`).join(', ')}`);
  }
};

/**
 * No se revierte: devolver los topes viejos volvería a frenar comprobaciones.
 *
 * @param { import("knex").Knex } knex
 */
exports.down = async function down() {
  console.log(`${TAG} down: no se revierte a propósito.`);
};
