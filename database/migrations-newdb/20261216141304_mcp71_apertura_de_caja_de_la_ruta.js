'use strict';
/**
 * `[MCP.71]` — Abrir en Kepler la caja de la ruta vecinal desde la Suite: el libro de aperturas, el fondo como dato y el
 * interruptor `apertura_caja_ruta`, APAGADO. Anexo TK §19, D-71.1 a D-71.8.
 *
 * ── 1. `commercial.presale_register_openings` ───────────────────────────────────────────────────────────────────
 * Un renglón por petición. Se anota ANTES de escribir en Kepler (`escribiendo`), porque son dos bases: si algo se cae en medio,
 * el siguiente intento le pregunta a Kepler por `kepler_opening` y lo cierra. Una sola en curso por caja (índice único parcial).
 * Aquí vive el fondo entregado: en Kepler `kdpv_folio_caja.c9` (Monto Inicial) está en 0 en las 385 aperturas medidas el
 * 2026-12-16, y el corte lo sumaría al efectivo esperado.
 *
 * ── 2. `commercial.kepler_push_switch.fondo` ────────────────────────────────────────────────────────────────────
 * Cuánto se le deja a la cajera para dar cambio: $500 parejo (D-71.3). Es un dato con dueño, no un número del código (ley 5).
 *
 * ── 3. El interruptor ───────────────────────────────────────────────────────────────────────────────────────────
 * Las seis sucursales cuyas cajas de ruta se midieron. Tope 2: D-71.5 permite un segundo turno el mismo día.
 *
 * ⛔ No enciende nada. ⚠️ Va DESPUÉS de `20261216090312_mcp64…` (usa su columna `caja`) y ANTES de soltar el código.
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const P = 'presale_register_openings';
const T = `commercial.${P}`;
const TIPO = 'apertura_caja_ruta';
const SUCURSALES = ['01', '02', '04', '05', '07', '08'];
const FONDO = 500;
const ESTADOS = ['escribiendo', 'en_duda', 'abierta', 'ya_estaba', 'rechazada'];
const EN_CURSO = ['escribiendo', 'en_duda'];
const NOTA = '[MCP.71] Abrir la caja de la ruta desde la Suite: nace apagado; lo enciende Edgar después del ensayo con ROLLBACK (anexo TK §19).';
const lista = (xs) => xs.map((e) => `'${e}'`).join(',');

/** Los tipos que hoy acepta el CHECK, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck
    CHECK (tipo IN (${lista(tipos.map((t) => t.replace(/[^a-z_]/g, '')))}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El libro ──────────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable(P))) {
    await knex.schema.withSchema('commercial').createTable(P, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('sucursal').notNullable();
      t.integer('caja').notNullable();
      /** El día en México en que se pidió. */
      t.date('business_date').notNullable();
      /** El uuid de la confirmación en la pantalla: repetirla no abre otra. */
      t.uuid('request_id').notNullable();
      t.text('status').notNullable();
      /** `kdpv_folio_caja.c3`: el que se intentó, y al cerrar el que quedó. */
      t.integer('kepler_opening').notNullable();
      /** `c6`: la hora que se mandó, y al cerrar la que quedó. Con ella se reconoce el turno propio. */
      t.text('kepler_opened_at');
      /** La cajera que quedó en Kepler (`c8`). Distinta de `cashier_code` si otro la abrió antes. */
      t.text('kepler_cashier_code');
      /** Claves de Kepler de quien abre (`c7`) y de la cajera que se pidió. */
      t.text('opener_code').notNullable();
      t.text('cashier_code').notNullable();
      t.text('shift').notNullable();
      /** MXN entregados para dar cambio. Kepler no lo lleva. */
      t.decimal('fund', 12, 2).notNullable();
      /** MXN: aviso de retiro (`c46`) y máximo en caja (`c47`). */
      t.decimal('cash_warn', 12, 2).notNullable();
      t.decimal('cash_max', 12, 2).notNullable();
      /** Por qué quedó así. */
      t.text('note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }
  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_${nombre} CHECK (${expr})`);
  };
  await ck('status_ck', `status IN (${lista(ESTADOS)})`);
  await ck('suc_ck', `sucursal ~ '^0[1-9]$' AND caja BETWEEN 1 AND 99`);
  await ck('montos_ck', `fund >= 0 AND cash_warn >= 0 AND cash_max >= cash_warn`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${P}_request_uq ON ${T} (tenant_id, request_id)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${P}_en_curso_uq ON ${T} (tenant_id, sucursal, caja) WHERE status IN (${lista(EN_CURSO)})`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_dia_idx ON ${T} (tenant_id, sucursal, business_date)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${P}_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY ${P}_tenant ON ${T} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // Una tabla nueva puede nacer con DELETE para app_runtime por los privilegios por defecto.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[MCP.71] Un renglón por petición de abrir en Kepler la caja de la ruta vecinal: quién, a nombre de qué cajera, con cuánto fondo (Kepler no lo lleva) y qué contestó Kepler.'`);

  // ── 2. El fondo ──────────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasColumn('kepler_push_switch', 'fondo'))) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD COLUMN fondo numeric(12,2)`);
  }
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_fondo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_fondo_ck CHECK (fondo IS NULL OR fondo >= 0)`);
  await knex.raw(`COMMENT ON COLUMN commercial.kepler_push_switch.fondo IS
    'MXN que se le dejan a la cajera para dar cambio. Sólo la usa apertura_caja_ruta. NULL = sin registrar: no se abre. [MCP.71]'`);

  // ── 3. El interruptor ────────────────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  for (const sucursal of SUCURSALES) {
    await knex.raw(
      `INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, tope_dia, nota, fondo)
       VALUES (?, ?, ?, false, 2, ?, ?) ON CONFLICT DO NOTHING`, [TENANT, sucursal, TIPO, NOTA, FONDO]);
  }
  const { rows } = await knex.raw(
    `SELECT sucursal, encendida, tope_dia, fondo FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? ORDER BY sucursal`, [TENANT, TIPO]);
  for (const r of rows) console.log(`[MCP.71] ${r.sucursal}: ${r.encendida ? 'ENCENDIDA' : 'apagada'} · tope ${r.tope_dia ?? 'sin tope'} · fondo ${r.fondo}`);
};

/** ⛔ El código que lee `fondo` y el libro se regresa antes. Se niega si ya se abrió alguna caja: ese fondo no está en otro lado. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  if (await knex.schema.withSchema('commercial').hasTable(P)) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${T} WHERE status IN ('abierta', ${lista(EN_CURSO)})`);
    if (rows[0].n) throw new Error(`[MCP.71] ${T} tiene ${rows[0].n} apertura(s) reales o sin aclarar: no se borra`);
    await knex.schema.withSchema('commercial').dropTable(P);
  }
  await knex.raw(`DELETE FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`, [TENANT, TIPO]);
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_fondo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP COLUMN IF EXISTS fondo`);
};
