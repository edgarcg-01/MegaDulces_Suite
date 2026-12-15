'use strict';
/**
 * `[GP.12.5]` — **La bandeja del EMBARCADO hacia Kepler y su interruptor por sucursal.**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_GP_PLAN_IMPLEMENTACION.md` §2.2 y §6 (E4). ADR-117 (la Suite actualiza en su
 * lugar el estatus de un `U-D-40`). Misma forma que `20261214161838_gp12_4_checado_a_kepler.js`. Esta migración NO
 * enciende nada.
 *
 * ── 1. La bandeja: un renglón por pedido de una carga TERMINADA ─────────────────────────────────────────────
 * `commercial.order_ship_kepler_writes`. «Terminar carga» (GP.15, `EmbarqueCargaService.terminar`) inserta aquí, en la
 * MISMA transacción, cada pedido de la unidad (ley 6). La pasada lo lleva a Kepler con `kepler-pedido-embarcado.ts`.
 * Primer tiempo: sólo los pedidos cuyo CHECADO escribió la Suite (`order_check_kepler_writes.status = 'escrito'`): así
 * se sabe que Kepler tiene los mismos renglones que se checaron, y `kdm2.c54` (embarcada) = `c53` (checada).
 *  · La llave del pedido es única: un pedido se escribe EMBARCADO una vez. Es la llave de idempotencia.
 *  · Estados de CSU.41: `pendiente`, `escribiendo`, `escrito`, `rechazado`, `en_duda`, `apagado`.
 *
 * ── 2. El interruptor: tipo `embarcado_pedido`, sólo la 01 (Padre Hidalgo, el piloto), APAGADO, tope 1 ─────────
 * Sin renglón, las demás quedan apagadas (falla cerrada). Encenderlo pide antes: los GRANT de
 * `ops/prod/kepler-grants/gp120e_estatus_pedido.sql` aplicados y el ensayo `kepler-pedido-embarcado.ensayo.spec.ts`
 * corrido contra un Kepler de pruebas. La *Salida por Embarque* (`U-D-41`: inventario, guía, factura) sigue en Kepler
 * (D26): esto deja el pedido en `c43 = 'A'`, como «Estatus Embarque».
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────────────────────
 *  · NO MEDIDO en prod (sin acceso a `md` el 2026-12-14). La tabla es nueva: sin caminos de inserción previos.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS. `app_runtime` no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'order_ship_kepler_writes';
const TIPO = 'embarcado_pedido';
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
      /** La carga terminada (`commercial.vehicle_loads`) y el checado del pedido. */
      t.uuid('load_id').notNullable();
      t.uuid('check_id').notNullable();
      /** El pedido `U-D-40`: sucursal (`kdm1.c1`), serie (`c5`) y folio (`c6`, 7 dígitos). */
      t.text('branch').notNullable();
      t.integer('order_series').notNullable();
      t.text('order_folio').notNullable();
      /** Renglones que la Suite escribió CHECADO: Kepler debe tener los mismos (si no, cambió y no se escribe). */
      t.integer('lines').notNullable();
      t.text('status').notNullable().defaultTo('pendiente');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      /** Quién terminó la carga y cuándo. */
      t.uuid('shipped_by').notNullable();
      t.timestamp('shipped_at', { useTz: true }).notNullable();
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

  await knex.raw(`CREATE INDEX IF NOT EXISTS ${TABLA}_estado_idx ON commercial.${TABLA} (tenant_id, status, shipped_at)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[GP.12.5] Un renglón por pedido de una carga terminada cuyo CHECADO escribió la Suite: la Suite escribe en Kepler el estatus EMBARCADO del U-D-40 (kdm1.c11, c69, c43 N->A) y la cantidad embarcada (kdm2.c54 = c53). La Salida por Embarque (U-D-41) sigue en Kepler (D26). ADR-117.'`);

  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (GP.12.5, piloto Padre Hidalgo). Se enciende después del de checado, con los GRANT de gp120e aplicados y el ensayo corrido contra un Kepler de pruebas; tope 1 = el canario.',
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
