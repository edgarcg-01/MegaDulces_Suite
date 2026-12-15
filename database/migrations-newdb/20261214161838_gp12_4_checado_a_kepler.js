'use strict';
/**
 * `[GP.12.4]` — **La bandeja del CHECADO hacia Kepler y su interruptor por sucursal.**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_GP_PLAN_IMPLEMENTACION.md` §5 (E3). ADR-117 (la Suite actualiza en su lugar el
 * estatus de un `U-D-40`, como PQ.110). Esta migración NO enciende nada.
 *
 * ── 1. La bandeja: un renglón por checado terminado SIN diferencias ─────────────────────────────────────────
 * `commercial.order_check_kepler_writes`. Terminar un checado con el interruptor de su sucursal encendido inserta aquí,
 * en la MISMA transacción, lo que se va a escribir (ley 6). La pasada lo lleva a Kepler con `kepler-pedido-checado.ts`.
 * Primer tiempo (D27): sólo los checados que cuadraron renglón por renglón (`kdm2.c53` = `c52`); los que salieron con
 * diferencias no entran (mueven cantidades e importe: segundo tiempo).
 *  · La llave del pedido es única: un pedido se escribe CHECADO una vez. Es la llave de idempotencia.
 *  · Estados de CSU.41: `pendiente`, `escribiendo`, `escrito`, `rechazado`, `en_duda`, `apagado`.
 *
 * ── 2. El interruptor: tipo `checado_pedido`, sólo la 01 (Padre Hidalgo, el piloto), APAGADO, tope 1 ──────────
 * Sin renglón, las demás quedan apagadas (falla cerrada). Encenderlo pide antes: los GRANT de
 * `ops/prod/kepler-grants/gp120e_estatus_pedido.sql` aplicados y el ensayo `kepler-pedido-checado.ensayo.spec.ts`
 * corrido contra un Kepler de pruebas.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────────────────────
 *  · NO MEDIDO en prod (sin acceso a `md` el 2026-12-14). La tabla es nueva: sin caminos de inserción previos.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS, la llave foránea con el tenant. `app_runtime` no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'order_check_kepler_writes';
const TIPO = 'checado_pedido';
const SUCURSALES = ['01'];
const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado'];
exports.ESTADOS = ESTADOS;

/** Los tipos que hoy acepta el CHECK, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  const lista = tipos.map((t) => `'${t.replace(/[^a-z_]/g, '')}'`).join(',');
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable(TABLA))) {
    await knex.schema.withSchema('commercial').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El checado terminado. */
      t.uuid('check_id').notNullable();
      /** El pedido `U-D-40`: sucursal (`kdm1.c1`), serie (`c5`) y folio (`c6`, 7 dígitos). */
      t.text('branch').notNullable();
      t.integer('order_series').notNullable();
      t.text('order_folio').notNullable();
      /** Renglones del pedido en la Suite al terminar: Kepler debe tener los mismos (si no, cambió y no se escribe). */
      t.integer('lines').notNullable();
      t.text('status').notNullable().defaultTo('pendiente');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      /** Quién terminó el checado y cuándo. */
      t.uuid('checked_by').notNullable();
      t.timestamp('checked_at', { useTz: true }).notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'check_id']);
      t.unique(['tenant_id', 'branch', 'order_series', 'order_folio']);
    });
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(`${TABLA}_status_ck`, `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck(`${TABLA}_pedido_ck`, `branch ~ '^[0-9]{2}$' AND order_series > 0 AND order_folio ~ '^[0-9]{7}$'`);
  await ck(`${TABLA}_lines_ck`, 'lines > 0');
  await ck(`${TABLA}_attempts_ck`, 'attempts >= 0');
  await ck(`${TABLA}_escrito_ck`, `(status = 'escrito') = (written_at IS NOT NULL)`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS ${TABLA}_estado_idx ON commercial.${TABLA} (tenant_id, status, checked_at)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[GP.12.4] Un renglón por checado terminado sin diferencias con su interruptor encendido: la Suite escribe en Kepler el estatus CHECADO del U-D-40 (kdm1.c11, c69) y la cantidad checada (kdm2.c53 = c52). Primer tiempo de D27; ADR-117.'`);

  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (GP.12.4, piloto Padre Hidalgo). Se enciende con los GRANT de gp120e aplicados y el ensayo corrido contra un Kepler de pruebas; tope 1 = el canario.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
