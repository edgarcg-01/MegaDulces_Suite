/**
 * `[PGP.123]` El tope diario de escritura de gastos a Kepler sube a **50 por sucursal**.
 *
 * Pedido de Edgar el 2026-12-10: «aumenta el límite de los gastos, se pueden subir 50 por sucursal»
 * (la escritura a Kepler, no los archivos de evidencia).
 *
 * ── Lo medido antes, en prod, sólo lectura, system_identifier 7688376744939610156, 2026-12-10 ──
 *  · `commercial.kepler_push_switch` tipo `comprobacion_gasto`: las 9 encendidas, topes
 *    00=60 · 01=15 · 02=12 · 03=10 · 04=10 · 05=10 · 06=15 · 07=12 · 08=20.
 *  · **El tope frena de verdad**: 14 vales en `retry` por «Tope diario», 9 de la 05 y 5 de la 08;
 *    la 08 rebotó el mismo 2026-12-10 a las 22:49 y su reintento quedó para el día siguiente.
 *  · Escrituras logradas en 7 días, con su pico en un solo día: 00 124 (pico 31) · 01 27 (11) ·
 *    02 12 (5) · 03 9 (4) · 04 12 (8) · 05 7 (4) · 06 56 (**pico 15 = su tope**) · 07 15 (4) ·
 *    08 60 (15). El pico de toda la flota es 31: 50 deja holgura sobre lo que hoy se escribe.
 *
 * `GREATEST`, no `50` a secas: el pedido es AUMENTAR. La 00 ya tiene 60 y se queda en 60 —
 * ponerle 50 sería bajarle el tope en la migración que lo sube.
 *
 * ⛔ No toca `encendida`: una sucursal apagada sigue apagada. No toca otros tipos: `solicitud_gasto`
 * ya va sin tope, y `cancela_solicitud_gasto` sigue en 1 y apagada.
 *
 * El endpoint `setKeplerSwitch` sólo admite compra, traspaso y telemarketing, así que este tipo
 * no se administra desde ninguna pantalla: por eso su tope se mueve por migración.
 *
 * Idempotente: corre dos veces y deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */
const TAG = '[pgp123_tope_gastos_50]';
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'comprobacion_gasto';
const TOPE = 50;

exports.up = async function up(knex) {
  const antes = await knex('commercial.kepler_push_switch')
    .where({ tenant_id: TENANT, tipo: TIPO })
    .orderBy('sucursal')
    .select('sucursal', 'tope_dia', 'encendida');

  if (!antes.length) {
    throw new Error(`${TAG} no hay ningún renglón ${TIPO} para el tenant: ¿falta la migración de PGP.123?`);
  }

  console.log(`${TAG} ANTES: ${antes.map((r) => `${r.sucursal}=${r.tope_dia ?? 'sin tope'}`).join(' · ')}`);

  // `tope_dia` nulo = sin tope: ya es más holgado que 50, no se toca.
  const { rowCount } = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = GREATEST(tope_dia, ?), updated_at = now(), updated_by = ?
      WHERE tenant_id = ?::uuid AND tipo = ? AND tope_dia IS NOT NULL AND tope_dia < ?`,
    [TOPE, TAG, TENANT, TIPO, TOPE],
  );

  const despues = await knex('commercial.kepler_push_switch')
    .where({ tenant_id: TENANT, tipo: TIPO })
    .orderBy('sucursal')
    .select('sucursal', 'tope_dia');

  console.log(`${TAG} DESPUÉS: ${despues.map((r) => `${r.sucursal}=${r.tope_dia ?? 'sin tope'}`).join(' · ')}`);
  console.log(`${TAG} ${rowCount} sucursales subieron a ${TOPE}; las demás ya estaban en ${TOPE} o más.`);

  const cortas = despues.filter((r) => r.tope_dia !== null && Number(r.tope_dia) < TOPE);
  if (cortas.length) {
    throw new Error(`${TAG} quedaron sucursales por debajo de ${TOPE}: ${cortas.map((r) => `${r.sucursal}=${r.tope_dia}`).join(', ')}`);
  }
};

/**
 * No se revierte: devolver los topes viejos (10, 12, 15, 20) volvería a frenar vales que ya pasaron.
 * Para bajar un tope se escribe la migración que lo baja, con su medición.
 *
 * @param { import("knex").Knex } knex
 */
exports.down = async function down() {
  console.log(`${TAG} down: no se revierte a propósito — bajar un tope vuelve a frenar comprobaciones.`);
};
