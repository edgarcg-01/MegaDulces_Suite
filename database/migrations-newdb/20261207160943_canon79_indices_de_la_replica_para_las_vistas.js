'use strict';
/**
 * `[CANON.7.9]` — Los índices que la réplica de ContPAQi necesita para que bancos y balanza se lean POR VISTA
 * (`20261207160945_canon79_contpaqi_copias_a_vistas.js`) sin recorrer un millón de movimientos por consulta.
 *
 * ── Lo medido antes (prod `md`, sólo lectura, 2026-12-07, sid 7688376744939610156) ──────────────────────────
 *  · La vista de bancos, sin estos índices, con las consultas que hacen hoy sus lectores:
 *      un mes de una cuenta (la conciliación) 543 ms · un mes de todas 154 ms · un rango de fechas 134 ms
 *      · ⛔ UN movimiento por su id (el detalle del cuadre 3 vías) **2,668 ms**: la vista entrega `id_movimiento` como
 *      `bigint` —el tipo de la tabla, y sin `setTypeParser` en el repo, el que hace que llegue a JS como texto— y ese
 *      molde le impide al planificador usar la llave entera de la réplica.
 *    La tabla copia contesta lo mismo en ~5 ms.
 *  · La balanza por vista: una cuenta 121–146 ms, sin índice sobre (cuenta, ejercicio, tipo).
 *  · `ct_movimientospoliza` tiene 1,179,060 filas (360 MB); los de banco son 171,281.
 *
 * ── Qué crea ───────────────────────────────────────────────────────────────────────────────────────────────
 *  · `ix_canon79_mov_cuenta`   (idcuenta, ejercicio, periodo): los movimientos de las ~17 cuentas `102…` sin barrer
 *    las otras ~8,800, y el mes de una cuenta sin barrer sus otros años.
 *  · `ix_canon79_mov_id8`      ((id::bigint)): la búsqueda por id a través del molde de la vista.
 *  · `ix_canon79_saldos_cuenta` (idcuenta, ejercicio, tipo): la balanza de una cuenta.
 * El replicador no los toca: vacía y recopia FILAS (por tramos, o `TRUNCATE` en la carga completa), nunca la tabla.
 * Cuestan escritura: cada tramo que la sincronía recopia escribe además en estos índices.
 *
 * ── Después de aplicar ─────────────────────────────────────────────────────────────────────────────────────
 * Repetir las mismas consultas sobre las vistas: el id debe bajar de ~2.7 s a milisegundos. Si no baja, `down()`
 * borra los índices: no cambia ni una fila.
 *
 * Sin la réplica (dev o CI sin datos) no hace nada. `CONCURRENTLY` no bloquea las escrituras, pero no corre dentro
 * de una transacción y, si falla a la mitad, deja el índice INVALID: entonces se NIEGA y dice qué borrar (skill
 * `entrega` §5). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

exports.config = { transaction: false };

const ODS = 'contpaqi_ods';
const INDICES = [
  ['ix_canon79_mov_cuenta', 'ct_movimientospoliza', '(idcuenta, ejercicio, periodo)'],
  ['ix_canon79_mov_id8', 'ct_movimientospoliza', '((id::bigint))'],
  ['ix_canon79_saldos_cuenta', 'ct_saldoscuentas', '(idcuenta, ejercicio, tipo)'],
];

const validez = async (knex, nombre) => (await knex.raw(`
  SELECT i.indisvalid AS valido FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = ? AND c.relname = ?`, [ODS, nombre])).rows[0];

exports.up = async function up(knex) {
  const hay = (await knex.raw(`SELECT to_regclass('${ODS}.ct_movimientospoliza') AS m, to_regclass('${ODS}.ct_saldoscuentas') AS s`)).rows[0];
  if (!hay.m || !hay.s) { console.log(`  · [CANON.7.9] sin la réplica ${ODS} en esta base: nada que indexar`); return; }
  for (const [nombre] of INDICES) {
    const v = await validez(knex, nombre);
    if (v && !v.valido) {
      throw new Error(`[CANON.7.9] el índice ${ODS}.${nombre} quedó INVALID (un CONCURRENTLY anterior falló): bórralo con`
        + ` DROP INDEX CONCURRENTLY ${ODS}.${nombre} y vuelve a aplicar esta migración (skill entrega §5)`);
    }
  }
  for (const [nombre, tabla, expr] of INDICES) {
    await knex.raw(`CREATE INDEX CONCURRENTLY IF NOT EXISTS ${nombre} ON ${ODS}.${tabla} ${expr}`);
    const v = await validez(knex, nombre);
    if (!v || !v.valido) throw new Error(`[CANON.7.9] el índice ${ODS}.${nombre} no quedó válido`);
  }
  await knex.raw(`ANALYZE ${ODS}.ct_movimientospoliza`);
  await knex.raw(`ANALYZE ${ODS}.ct_saldoscuentas`);
  console.log(`  ✓ [CANON.7.9] ${INDICES.map(([n]) => n).join(', ')} listos en ${ODS}`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: borra los tres índices. No cambia filas. */
exports.down = async function down(knex) {
  for (const [nombre] of INDICES) await knex.raw(`DROP INDEX CONCURRENTLY IF EXISTS ${ODS}.${nombre}`);
};
