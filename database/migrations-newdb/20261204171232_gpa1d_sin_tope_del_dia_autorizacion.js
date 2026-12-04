'use strict';
/**
 * `[GP.A.1d]` — **Quitar el tope del día de la autorización automática** (`commercial.kepler_push_switch`,
 * tipo `autorizacion`). Decisión de Edgar del 2026-12-04, D-A16: *«no hay tope mientras haya saldo disponible»*,
 * y después, viendo que la 01 conservaba el suyo: *«quita los topes»*.
 *
 * Va junto con el cambio de código del mismo item, que es el que le da sentido: hasta hoy `tope_dia = NULL`
 * significaba «no corras el automático» (D-A14), así que borrar el tope habría APAGADO la 01 en vez de
 * liberarla. Con D-A16 aplicado, `NULL` significa «sin tope».
 *
 * ⛔ **Por eso el orden importa:** esta migración se aplica **después** de que la API nueva esté en prod. Si se
 * aplicara contra la API vieja, la 01 pasaría de autorizar 3 al día a autorizar 0.
 *
 * ── Lo medido antes (prod, sólo lectura, sysid 7688376744939610156, 2026-12-04) ──────────────────────────────
 *  · `tope_dia`: 3 en la **01** (puesto el 2026-12-03 17:55), **NULL en las otras 8**. O sea que esto toca
 *    exactamente **una fila**.
 *  · 30 días de bitácora (`finance.order_authorizations`): 660 decisiones, **0 automáticas**, y las **638**
 *    fallas de la condición 6 todas con el texto «sin tope del día» — el tope de la 01 nunca llegó a usarse.
 *
 * El freno no se va con el tope: lo que cuida el dinero son las condiciones 1-3 de la regla (límite, lo
 * comprometido y lo vencido), que no se tocan.
 *
 * No crea objetos de esquema (sólo UPDATE): la compuerta del despliegue la clasifica NO_MEDIDO.
 * Idempotente: el `up` sólo toca filas que todavía tienen tope; re-correrla no hace nada.
 *
 * @param { import("knex").Knex } knex
 */

const TIPO = 'autorizacion';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  const antes = await knex.raw(
    `SELECT sucursal, tope_dia FROM commercial.kepler_push_switch
      WHERE tipo = ? AND tope_dia IS NOT NULL ORDER BY sucursal`,
    [TIPO],
  );
  // eslint-disable-next-line no-console
  console.log(
    `  [GP.A.1d] con tope antes: ${antes.rows.length ? antes.rows.map((r) => `${r.sucursal}=${r.tope_dia}`).join(', ') : '(ninguna)'}`,
  );

  const res = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = NULL, updated_at = now()
      WHERE tipo = ? AND tope_dia IS NOT NULL`,
    [TIPO],
  );
  // eslint-disable-next-line no-console
  console.log(`  [GP.A.1d] ${res.rowCount ?? 0} sucursal(es) sin tope del día`);

  // Compuerta: ninguna puede quedar con tope. Si quedara, la frase «no hay tope» sería falsa en algún lado y
  // nadie se enteraría hasta que un pedido sano se quedara en la bandeja.
  const quedan = await knex.raw(
    `SELECT count(*)::int AS n FROM commercial.kepler_push_switch WHERE tipo = ? AND tope_dia IS NOT NULL`,
    [TIPO],
  );
  if (quedan.rows[0].n > 0) {
    throw new Error(`[GP.A.1d] ${quedan.rows[0].n} sucursal(es) siguen con tope del día — abortado`);
  }
};

/**
 * ⚠️ No se puede deshacer de verdad: el valor anterior no se guarda en ningún lado, y adivinarlo sería inventar
 * un número de negocio. Lo que hace el `down` es declararlo y devolver el único tope que existía al aplicarse
 * —la 01 en 3, medido el 2026-12-04— y nada más.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const res = await knex.raw(
    `UPDATE commercial.kepler_push_switch
        SET tope_dia = 3, updated_at = now()
      WHERE tipo = ? AND sucursal = '01' AND tope_dia IS NULL`,
    [TIPO],
  );
  // eslint-disable-next-line no-console
  console.log(`  [GP.A.1d] down: la 01 vuelve a tope 3 (${res.rowCount ?? 0} fila). Las demás NO tenían tope.`);
};
