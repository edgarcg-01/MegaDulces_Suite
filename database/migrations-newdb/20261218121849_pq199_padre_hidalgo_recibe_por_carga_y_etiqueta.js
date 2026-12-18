'use strict';
/**
 * `[PQ.199]` — **Padre Hidalgo (01) recibe sus traspasos por la carga del Andén, y etiqueta al cerrar las cajas que
 * llegan sin etiqueta** (anexo T.8 de `FASE_PQ_ANEXO_TRASPASOS.md`, DT41 y DT44).
 *
 * Qué cambia, y nada más:
 *  1. Un renglón `recepcion_traspaso` de la 01, **apagado**: con él, la 01 recibe por carga de traspaso (como la 07 en
 *     su piloto) y cierra sin fechas de renglón (DT26). Apagado = la Suite NO escribe la recepción `U-A-50` en Kepler:
 *     se sigue capturando allá como hoy.
 *  2. `etiqueta_traspaso` de la 01 **encendido**: al cerrar la carga se pide la caducidad de las cajas que llegaron sin
 *     etiqueta y se etiquetan una vez, en la PC del andén.
 *
 * Por qué (Edgar, 2026-12-18: «sí, enciéndelo en padre hidalgo»). Piloto con los dos encargados de recibir de la 01.
 *
 * ── Lo medido antes (sólo lectura, 2026-12-18) ──────────────────────────────────────────────
 *  · `recepcion_traspaso`: sólo la 07 (apagado, tope 1). `etiqueta_traspaso`: la 01, apagado (20261218120514).
 *  · `commercial.warehouses`: la 01 es Padre Hidalgo, `kepler_code` 01.
 *
 * ⛔ Lo que NO hace: no enciende la escritura en Kepler de ninguna sucursal ni toca la 07 ni otro tipo.
 * ⚠️ Sólo datos: se aplica a mano en cuanto se empuja, DESPUÉS de que prod sirva el código de `[PQ.199]`.
 *
 * Idempotente: correrla dos veces deja lo mismo.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUC = '01';
const NOTA_RECEPCION =
  '[PQ.199] La 01 recibe sus traspasos por carga desde el 2026-12-18 (Edgar), piloto con sus encargados de recibir. ' +
  'Apagado = la Suite no escribe la U-A-50 en Kepler.';
const NOTA_ETIQUETA =
  '[PQ.199] ENCENDIDO en la 01 el 2026-12-18 (Edgar): la carga pide la caducidad de las cajas sin etiqueta y las etiqueta al cerrar (DT41).';
const NOTA_ETIQUETA_ANTES =
  'PQ.199 R2: encendido, la carga de traspaso pide la caducidad de las cajas sin etiqueta y las etiqueta al cerrar (DT41). Nace apagado.';

async function leer(knex) {
  return (
    await knex.raw(
      `SELECT tipo, sucursal, encendida, tope_dia FROM commercial.kepler_push_switch
        WHERE tipo IN ('recepcion_traspaso', 'etiqueta_traspaso') ORDER BY tipo, sucursal`,
    )
  ).rows;
}
const linea = (rows) => rows.map((r) => `${r.tipo}/${r.sucursal}:${r.encendida ? 'on' : 'off'}`).join(' ');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  console.log(`  antes:   ${linea(await leer(knex))}`);

  await knex('commercial.kepler_push_switch')
    .insert({ tenant_id: TENANT, sucursal: SUC, tipo: 'recepcion_traspaso', encendida: false, tope_dia: 1, nota: NOTA_RECEPCION })
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
  const r = await knex.raw(
    `UPDATE commercial.kepler_push_switch SET encendida = true, nota = ?, updated_at = now()
      WHERE tenant_id = ? AND tipo = 'etiqueta_traspaso' AND sucursal = ?`,
    [NOTA_ETIQUETA, TENANT, SUC],
  );
  if (r.rowCount !== 1) throw new Error(`etiqueta_traspaso de la ${SUC}: se esperaba 1 renglón y hubo ${r.rowCount}`);

  const despues = await leer(knex);
  console.log(`  despues: ${linea(despues)}`);
  const rec = despues.find((x) => x.tipo === 'recepcion_traspaso' && x.sucursal === SUC);
  const etq = despues.find((x) => x.tipo === 'etiqueta_traspaso' && x.sucursal === SUC);
  if (!rec || rec.encendida) throw new Error('recepcion_traspaso de la 01 no quedó (o quedó encendida: escribiría en Kepler)');
  if (!etq?.encendida) throw new Error('etiqueta_traspaso de la 01 no quedó encendido');
};

/** Deshace exactamente: quita el renglón de recepción de la 01 que puso este `up` y apaga la etiqueta. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, sucursal: SUC, tipo: 'recepcion_traspaso', nota: NOTA_RECEPCION }).del();
  await knex.raw(
    `UPDATE commercial.kepler_push_switch SET encendida = false, nota = ?, updated_at = now()
      WHERE tenant_id = ? AND tipo = 'etiqueta_traspaso' AND sucursal = ?`,
    [NOTA_ETIQUETA_ANTES, TENANT, SUC],
  );
};
