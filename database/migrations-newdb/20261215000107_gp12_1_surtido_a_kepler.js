'use strict';
/**
 * `[GP.12.1]` `[GP.12.2]` `[GP.12.3]` — **La bandeja del SURTIDO hacia Kepler, sus dos interruptores y el «Reintentar».**
 *
 * Plan: `docs/IMPLEMENTACION/FASES/FASE_GP_PLAN_IMPLEMENTACION.md` §2.1, §2.2 y §5 (E3); ficha
 * `FASE_GP_ANEXO_SURTIDO_TLMK_2026-12-09.md` §11.1. ADR-117. Misma forma que `20261214161838_gp12_4_checado_a_kepler.js`.
 * Esta migración NO enciende nada.
 *
 * ── 1. La bandeja: un renglón por pedido de Telemarketing surtido en la Suite ──────────────────────────────
 * `commercial.order_pick_kepler_writes`. Cerrar la ola (`PickingService.finishPicking`) inserta aquí, en la MISMA
 * transacción, cada pedido Kepler que salió `completo` (R1) o con claves sin surtir (`diferencias`, R2), si el
 * interruptor de su modo está encendido en su sucursal (ley 6). La pasada lo lleva a Kepler con `kepler-pedido-surtido.ts`.
 *  · `expected`: lo surtido por clave en unidad base (`[{ sku, pedido, surtido }]`), congelado al arrancar y repartido
 *    al cerrar: contra eso se compara el pedido de Kepler antes de escribir (si cambió, no se escribe).
 *  · La llave del pedido es única: un pedido se escribe SURTIDO una vez. Es la llave de idempotencia.
 *  · Estados de CSU.41: `pendiente`, `escribiendo`, `escrito`, `rechazado`, `en_duda`, `apagado`.
 *
 * ── 2. Los interruptores: `surtido_pedido` (R1) y `surtido_pedido_diferencias` (R2), sólo la 01, APAGADOS, tope 1 ───
 * R2 borra renglones y recalcula importe: va con OTRO interruptor, para encenderse después de R1 y con su firma.
 *
 * ── 3. `[GP.12.3]` Reintentar desde «Por capturar en Kepler» ─────────────────────────────────────────────────
 * `retried_by` / `retried_at` en las TRES bandejas (surtido, checado, embarcado): quién pidió el último reintento y
 * cuándo. Columnas nuevas, nulas, en tablas de dos días sin datos en prod (NO MEDIDO: sin acceso a `md`).
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS forzado. `app_runtime` no borra. Idempotente; `down` exacto.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TABLA = 'order_pick_kepler_writes';
const TIPOS = ['surtido_pedido', 'surtido_pedido_diferencias'];
const SUCURSALES = ['01'];
const ESTADOS = ['pendiente', 'escribiendo', 'escrito', 'rechazado', 'en_duda', 'apagado'];
const OTRAS = ['order_check_kepler_writes', 'order_ship_kepler_writes'];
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
      /** La ola cerrada y el pedido (`wave_orders.order_id`, derivado de la llave de Kepler). */
      t.uuid('wave_id').notNullable();
      t.uuid('order_id').notNullable();
      /** El pedido `U-D-40`: sucursal (`kdm1.c1`), serie (`c5`) y folio (`c6`, 7 dígitos). */
      t.text('branch').notNullable();
      t.integer('order_series').notNullable();
      t.text('order_folio').notNullable();
      /** `completo` (R1) o `diferencias` (R2): cada uno con su interruptor. */
      t.text('mode').notNullable();
      /** Lo surtido por clave, en unidad base: `[{ sku, pedido, surtido }]`. */
      t.jsonb('expected').notNullable();
      /** Claves surtidas (informativo; la cuenta de renglones de Kepler la hace la regla al escribir). */
      t.integer('lines').notNullable();
      t.text('status').notNullable().defaultTo('pendiente');
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      /** Quién cerró el surtido y cuándo. */
      t.uuid('picked_by');
      t.timestamp('picked_at', { useTz: true }).notNullable();
      /** `[GP.12.3]` Quién pidió el último reintento y cuándo. */
      t.uuid('retried_by');
      t.timestamp('retried_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'branch', 'order_series', 'order_folio']);
    });
  }

  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE commercial.${TABLA} DROP CONSTRAINT IF EXISTS ${nombre}`);
    await knex.raw(`ALTER TABLE commercial.${TABLA} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
  };
  await ck(`${TABLA}_status_ck`, `status IN (${ESTADOS.map((e) => `'${e}'`).join(',')})`);
  await ck(`${TABLA}_mode_ck`, `mode IN ('completo','diferencias')`);
  await ck(`${TABLA}_pedido_ck`, `branch ~ '^[0-9]{2}$' AND order_series > 0 AND order_folio ~ '^[0-9]{7}$'`);
  await ck(`${TABLA}_lines_ck`, 'lines > 0');
  await ck(`${TABLA}_attempts_ck`, 'attempts >= 0');
  await ck(`${TABLA}_expected_ck`, `jsonb_typeof(expected) = 'array' AND jsonb_array_length(expected) > 0`);
  await ck(`${TABLA}_escrito_ck`, `(status = 'escrito') = (written_at IS NOT NULL)`);

  await knex.raw(`CREATE INDEX IF NOT EXISTS ${TABLA}_estado_idx ON commercial.${TABLA} (tenant_id, status, mode, picked_at)`);

  await knex.raw(`ALTER TABLE commercial.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE commercial.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON commercial.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON commercial.${TABLA}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON commercial.${TABLA} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON commercial.${TABLA} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE commercial.${TABLA} IS
    '[GP.12.1][GP.12.2] Un renglón por pedido U-D-40 de Telemarketing surtido en la Suite con el interruptor de su modo encendido: la Suite escribe en Kepler SURTIDO (kdm1.c11, c69; kdm2.c52 = c56) y, en modo diferencias, borra las claves sin surtir, renumera c7 y recalcula c13-c16/c42 con totalesCotizacion. ADR-117.'`);

  // [GP.12.3] Reintentar en las otras dos bandejas.
  for (const otra of OTRAS) {
    if (!(await knex.schema.withSchema('commercial').hasTable(otra))) continue;
    if (!(await knex.schema.withSchema('commercial').hasColumn(otra, 'retried_by'))) {
      await knex.schema.withSchema('commercial').alterTable(otra, (t) => { t.uuid('retried_by'); });
    }
    if (!(await knex.schema.withSchema('commercial').hasColumn(otra, 'retried_at'))) {
      await knex.schema.withSchema('commercial').alterTable(otra, (t) => { t.timestamp('retried_at', { useTz: true }); });
    }
  }

  const tipos = await tiposActuales(knex);
  const faltan = TIPOS.filter((t) => !tipos.includes(t));
  if (tipos.length && faltan.length) await rehacerCheck(knex, [...tipos, ...faltan]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(TIPOS.flatMap((tipo) => SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo, encendida: false, tope_dia: 1,
      nota: tipo === 'surtido_pedido'
        ? 'Nace apagado (GP.12.1, R1: SURTIDO sin diferencias, piloto Padre Hidalgo). Se enciende con los GRANT de gp120e aplicados, el ensayo corrido contra un Kepler de pruebas (D-K2) y la firma de D-K1; tope 1 = el canario.'
        : 'Nace apagado (GP.12.2, R2: SURTIDO con claves sin surtir; borra renglones, renumera y recalcula el importe). NO se enciende sin la foto antes/después de un SURTIDO con faltante y la firma de Edgar.',
    }))))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT }).whereIn('tipo', TIPOS).del();
  const tipos = (await tiposActuales(knex)).filter((t) => !TIPOS.includes(t));
  if (tipos.length) await rehacerCheck(knex, tipos);
  for (const otra of OTRAS) {
    if (!(await knex.schema.withSchema('commercial').hasTable(otra))) continue;
    for (const c of ['retried_by', 'retried_at']) {
      if (await knex.schema.withSchema('commercial').hasColumn(otra, c)) {
        await knex.schema.withSchema('commercial').alterTable(otra, (t) => { t.dropColumn(c); });
      }
    }
  }
  await knex.raw(`DROP TABLE IF EXISTS commercial.${TABLA}`);
};
