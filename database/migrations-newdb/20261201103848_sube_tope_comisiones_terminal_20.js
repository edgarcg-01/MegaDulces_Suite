'use strict';
/**
 * `[CB.62.10]` — **El tope diario de las comisiones de terminal pasa de 5 a 20 días por sucursal.**
 * Pedido por Edgar el 2026-12-01, para poder poner al día el represamiento.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-01) ────────────────────────────────────────
 *  · A 5 por día la sucursal 01 **se topó el 29-nov** y un día de venta por **$504.54** no se
 *    escribió: `bank_commission_kepler_days` lo guarda como `rechazado` con el motivo
 *    «Tope diario del servidor 01 alcanzado: 5 de 5 solicitudes hoy».
 *  · ⛔ **El contador es COMPARTIDO con PGP**, y por eso se topó: ese día la 01 tuvo 3
 *    solicitudes de comisiones **y 2 de vales de gasto**, y el adapter cuenta todas las
 *    `X-A-15` con marca `SUITE SG-%` del día, no sólo las de comisiones.
 *  · Lo represado: **492 de 800 cargos** de comisión sin resolver, y Finanzas sigue capturando
 *    del orden de 300 gastos y 1,500 pagos al mes a mano.
 *  · Volumen real por sucursal y día, medido del 20-nov al 1-dic: el **máximo es 5** solicitudes
 *    de la Suite (de todos los procesos juntos). 20 no es un riesgo en el día a día; es el
 *    margen para los días de puesta al día.
 *
 * ⚠️ **Efecto lateral declarado.** Como el contador es compartido, en un día de puesta al día las
 * comisiones pueden consumir el cupo que `solicitud_gasto` le deja a PGP en las sucursales cuyo
 * tope es menor (03, 04 y 05 están en 10). No se toca `solicitud_gasto` acá: es otro dial y otro
 * dominio. Si estorba, se sube ése aparte.
 *
 * ⛔ **No toca `encendida`.** Sólo el tope, y sólo donde hoy vale 5: una fila que alguien ya haya
 * movido a mano se queda como está.
 *
 * ⚠️ Esta migración sólo hace UPDATE y no crea ningún objeto de esquema, así que la compuerta del
 *    despliegue la clasifica NO_MEDIDO y FRENA al equipo hasta que se aplique a mano.
 *    **Aplicarla ANTES de mergear**, con `node scripts/apply-one-migration-prod.js`.
 *
 * Idempotente: corre dos veces y la segunda no cambia ninguna fila (el `WHERE tope_dia = 5` ya no
 * machea). El `down` la devuelve a 5 sólo donde este `up` la dejó en 20.
 *
 * @param { import("knex").Knex } knex
 */

const TIPO = 'comisiones_terminal';
const TOPE_VIEJO = 5;
const TOPE_NUEVO = 20;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const existe = await knex.schema.hasTable('commercial.kepler_push_switch');
  if (!existe) return;
  const r = await knex('commercial.kepler_push_switch')
    .where({ tipo: TIPO, tope_dia: TOPE_VIEJO })
    .update({
      tope_dia: TOPE_NUEVO,
      nota: 'Tope 5 -> 20 el 2026-12-01, pedido por Edgar para poner al dia el represamiento de comisiones. A 5/dia la 01 se topo el 29-nov y un dia de $504.54 no se escribio; el contador es compartido con PGP (3 de comisiones + 2 de vales ese dia).',
      updated_at: knex.fn.now(),
    });
  // Medido el 2026-12-01: 8 filas en 5 (las 9 sucursales menos el CEDIS `00`, que no tiene
  // terminal de venta y por eso no tiene renglón). Si cambió, se dice — no se falla: una
  // migración idempotente tiene que poder correr sobre un estado ya movido.
  if (r !== 8) {
    // eslint-disable-next-line no-console
    console.log(`[CB.62.10] El tope pasó en ${r} fila(s); el 2026-12-01 había 8 en ${TOPE_VIEJO}.`);
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const existe = await knex.schema.hasTable('commercial.kepler_push_switch');
  if (!existe) return;
  await knex('commercial.kepler_push_switch')
    .where({ tipo: TIPO, tope_dia: TOPE_NUEVO })
    .update({ tope_dia: TOPE_VIEJO, updated_at: knex.fn.now() });
};
