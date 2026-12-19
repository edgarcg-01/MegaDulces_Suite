'use strict';
/**
 * `[NCC.R1]` — **Un índice para saber qué documento tomó cada renglón de un ticket**, sin recorrer todos los renglones
 * de las globales de una sucursal.
 *
 * ── Lo medido antes (prod `md`, sólo lectura, 2026-12-17, sid 7688376744939610156) ──────────────────────────
 *  · La lista de lo que la global facturó de más parte de las notas de devolución (690 renglones del 1-oct al 17-dic)
 *    y necesita, de cada ticket, qué globales y qué facturas tomaron sus renglones. Esos renglones (`kdm2`, `c19 = 'D'`,
 *    `c20 = 10`) se encuentran por su ORIGEN (`c21` caja, `c22` folio), y no hay índice por origen: cada búsqueda lee
 *    todos los renglones de global de la sucursal. Medido con el guion de `[NCC.0.2]`: 53 s las 8 sucursales, 24 s sólo la 02.
 *  · `kdm2` tiene 7.9 millones de filas (2.6 GB). Con origen en un ticket: 3.0 millones de globales (`c4 = 6`), 111 mil
 *    `U-D-12` y 87 mil `U-D-5`.
 *  · Formatos, en 1.3 millones de renglones desde octubre: `c19` siempre `'D'` exacto, `c22` siempre de 7 caracteres sin
 *    espacios y `c21` entero. Por eso el índice va sobre las columnas tal cual, sin `btrim` ni moldes: la consulta tiene
 *    que compararlas igual para usarlo.
 *  · Sin la búsqueda por origen, la consulta de R1 tarda 259 ms en las globales de noviembre (281 tickets); con ella y
 *    sin índice, 205 s (2026-12-17, hora de México). Todo el costo es esa búsqueda.
 *
 * ── Qué crea ───────────────────────────────────────────────────────────────────────────────────────────────
 *  · `ix_ncc1_kdm2_origen_ticket` (sucursal, c21, c22), sólo de los renglones `U-D` que nacen de un ticket.
 * El replicador escribe filas, nunca la tabla: el índice se mantiene solo y cuesta algo de escritura en cada renglón de
 * venta que llega.
 *
 *
 * ── Cuándo y cómo aplicarla ────────────────────────────────────────────────────────────────────────────────
 * ⛔ **Fuera del horario de las sucursales, y el índice ANTES que el código de R1**: sin él, la lista no termina.
 * `CONCURRENTLY` no bloquea las escrituras, pero lee la tabla entera (2.6 GB) y el replicador escribe `kdm2` todo el
 * tiempo. El aplicador fija `lock_timeout` en 15 s: si pierde esa carrera deja el índice INVALID, y esta migración
 * entonces se NIEGA y dice qué borrar. Receta de la skill `entrega` §5 (precedentes `[WMS-BI.6]` y `[CAH.0.5]`):
 * crearlo antes, como `postgres` (dueño de `kdm2`), con margen y fuera del aplicador, con la misma sentencia:
 *
 *     ssh superoot@192.168.0.222 "PGOPTIONS='-c lock_timeout=900000 -c statement_timeout=0' \
 *       sh ~/ops/prod/pgprod.sh -At -c \
 *       \"CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_ncc1_kdm2_origen_ticket ON kepler_ods.kdm2 (sucursal, c21, c22)
 *          WHERE c2 = 'U' AND c3 = 'D' AND c19 = 'D' AND c20 = 10\""
 *
 * y después esta migración lo encuentra hecho, comprueba que es válido y registra el ledger.
 *
 * ── Después de aplicar ─────────────────────────────────────────────────────────────────────────────────────
 * Volver a correr `database/scripts/ncc1-global-de-mas-prod.js`: un mes de las 8 sucursales debe bajar de 205 s a
 * unos segundos. Si no baja, `down()` borra el índice; no cambia ni una fila.
 *
 * Sin la réplica (dev o CI sin datos) no hace nada. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.config = { transaction: false };

const ODS = 'kepler_ods';
const NOMBRE = 'ix_ncc1_kdm2_origen_ticket';

const validez = async (knex) => (await knex.raw(`
  SELECT i.indisvalid AS valido FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = ? AND c.relname = ?`, [ODS, NOMBRE])).rows[0];

exports.up = async function up(knex) {
  const hay = (await knex.raw(`SELECT to_regclass('${ODS}.kdm2') AS t`)).rows[0];
  if (!hay.t) { console.log(`  · [NCC.R1] sin la réplica ${ODS}.kdm2 en esta base: nada que indexar`); return; }
  const antes = await validez(knex);
  if (antes && !antes.valido) {
    throw new Error(`[NCC.R1] el índice ${ODS}.${NOMBRE} quedó INVALID (un CONCURRENTLY anterior falló): bórralo con`
      + ` DROP INDEX CONCURRENTLY ${ODS}.${NOMBRE} y vuelve a aplicar esta migración (skill entrega §5)`);
  }
  await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${NOMBRE} ON ${ODS}.kdm2 (sucursal, c21, c22)
    WHERE c2 = 'U' AND c3 = 'D' AND c19 = 'D' AND c20 = 10`);
  const despues = await validez(knex);
  if (!despues || !despues.valido) throw new Error(`[NCC.R1] el índice ${ODS}.${NOMBRE} no quedó válido`);
  await knex.raw(`ANALYZE ${ODS}.kdm2`);
  console.log(`  ✓ [NCC.R1] ${NOMBRE} listo en ${ODS}.kdm2`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: borra el índice. No cambia filas. */
exports.down = async function down(knex) {
  await knex.raw(`DROP INDEX CONCURRENTLY IF EXISTS ${ODS}.${NOMBRE}`);
};
