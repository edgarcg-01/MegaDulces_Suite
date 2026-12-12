'use strict';
/**
 * `[PDV.R0b]` — El libro de la caja no se edita desde la app: se le quitan a `app_runtime` los permisos que el esquema
 * `commercial` le da POR OMISIÓN.
 *
 * ## El defecto que arregla (medido)
 * `20261212091902_commercial_pos_libro_de_la_caja` daba por hecho que `app_runtime` sólo tenía lo que esa migración le
 * otorgaba (SELECT e INSERT, más UPDATE de las tres columnas de la baja). Falso: `20260526100001` dejó un
 * `ALTER DEFAULT PRIVILEGES IN SCHEMA commercial GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime`, así que
 * toda tabla nueva de `commercial` nace con UPDATE y DELETE para la app. Medido en prod el 2026-12-12, recién aplicada
 * la de R0 (clúster `7688376744939610156`), con `has_table_privilege`: UPDATE y DELETE en `pos_devices` y `pos_events`,
 * y UPDATE en `pos_devices.warehouse_code`. Lo vio primero la prueba de integración de R0 en el CI: esperaba 42501
 * (sin permiso) y la base contestó con el disparador.
 *
 * ## Qué cambia y qué no
 *  · `pos_events` ya era inmutable por el disparador (BEFORE UPDATE/DELETE/TRUNCATE); esto agrega la primera capa que
 *    se suponía que existía.
 *  · `pos_devices` SÍ estaba expuesta: la app podía cambiar la sucursal de una caja o borrarla, y el endpoint de R0b
 *    verifica el alcance con esa sucursal. Desde aquí, de una caja sólo se tocan las tres columnas de la baja.
 *
 * ⚠️ Revocar UPDATE a nivel de tabla revoca también los permisos por columna (documentación de REVOKE de Postgres): por
 * eso el UPDATE de las tres columnas de la baja se vuelve a otorgar DESPUÉS.
 *
 * Idempotente (REVOKE y GRANT lo son). Sólo cambia permisos de dos tablas nuevas y vacías: sin candados largos.
 *
 * @param { import("knex").Knex } knex
 */

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const t of ['commercial.pos_devices', 'commercial.pos_events']) {
    await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON ${t} FROM app_runtime`);
  }
  await knex.raw(`GRANT UPDATE (retired_at, retired_by, retired_reason) ON commercial.pos_devices TO app_runtime`);

  // El control, en la misma transacción: si algo de esto no se cumple, la migración no se registra.
  const r = await knex.raw(`
    SELECT has_table_privilege('app_runtime', 'commercial.pos_events', 'UPDATE')                     AS ev_upd,
           has_table_privilege('app_runtime', 'commercial.pos_events', 'DELETE')                     AS ev_del,
           has_table_privilege('app_runtime', 'commercial.pos_devices', 'DELETE')                    AS dev_del,
           has_column_privilege('app_runtime', 'commercial.pos_devices', 'warehouse_code', 'UPDATE') AS dev_suc,
           has_column_privilege('app_runtime', 'commercial.pos_devices', 'retired_at', 'UPDATE')     AS dev_baja,
           has_table_privilege('app_runtime', 'commercial.pos_events', 'INSERT')                     AS ev_ins`);
  const p = r.rows[0];
  if (p.ev_upd || p.ev_del || p.dev_del || p.dev_suc) {
    throw new Error(`[PDV.R0b] app_runtime sigue pudiendo editar el libro de la caja: ${JSON.stringify(p)}`);
  }
  if (!p.dev_baja || !p.ev_ins) throw new Error(`[PDV.R0b] app_runtime perdió lo que sí necesita: ${JSON.stringify(p)}`);
  console.log('  [PDV.R0b] app_runtime: libro de la caja sólo se agrega; de una caja sólo se marcan las columnas de la baja.');
};

/** Devuelve lo que el esquema daba por omisión (el estado de antes, aunque fuera el defecto). */
exports.down = async function down(knex) {
  for (const t of ['commercial.pos_devices', 'commercial.pos_events']) {
    await knex.raw(`GRANT UPDATE, DELETE ON ${t} TO app_runtime`);
  }
};
