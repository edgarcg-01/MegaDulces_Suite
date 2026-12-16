'use strict';
/**
 * `[CSU.GL.3.2]` — **Los pedidos de la factura global de contado a Kepler, y su interruptor por sucursal.** Anexo TF
 * (`docs/IMPLEMENTACION/FASES/FASE_CSU_ANEXO_TICKETS_SIN_FACTURA_2026-12-01.md` §8i, R3), ficha firmada por Edgar el
 * 2026-12-14 (D1 a D7). Esta migración NO enciende nada: sin el interruptor, el usuario propio de Kepler en el secreto y una
 * persona que la pida, no se manda ninguna.
 *
 * ── 1. `finance.global_invoice_kepler_writes` ────────────────────────────────────────────────────────────────
 * Un renglón por pedido. ⛔ `DocNew` timbra ante el SAT y no tiene vuelta atrás, sólo la cancelación de Kepler, así que:
 *   1. **un solo pedido vivo por sucursal y día de venta** (índice único parcial): doble clic, dos personas o un reintento no
 *      timbran dos veces la misma venta. Viven `pendiente`, `escribiendo`, `en_duda` y `escrito`;
 *   2. **se reclama antes de mandar** (`escribiendo`, en su propia transacción);
 *   3. **lo que no se sabe queda `en_duda`** y no se repite solo: se pregunta a Kepler;
 *   4. `history` guarda cada cambio de estado con su hora, su porqué y quién (ley 3). `app_runtime` no borra.
 * `request` son los tickets que la persona vio y pidió (caja, folio e importe): si cambian antes de mandarla, no se manda.
 *
 * ── 2. El interruptor: tipo `factura_global`, sólo la 04, APAGADO y con tope 1 ───────────────────────────────
 * D7: el piloto es la 04, una global. Las demás, sin renglón, quedan apagadas (falla cerrada).
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const P = 'global_invoice_kepler_writes';
const T = `finance.${P}`;
const TIPO = 'factura_global';
const SUCURSALES = ['04'];
const ESTADOS = ['pendiente', 'escribiendo', 'en_duda', 'escrito', 'rechazado', 'descartado', 'de_baja'];
const OCUPAN_EL_DIA = ['pendiente', 'escribiendo', 'en_duda', 'escrito'];
const lista = (xs) => xs.map((e) => `'${e}'`).join(',');

exports.ESTADOS = ESTADOS;
exports.OCUPAN_EL_DIA = OCUPAN_EL_DIA;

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

  // ── 1. Los pedidos ───────────────────────────────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('finance').hasTable(P))) {
    await knex.schema.withSchema('finance').createTable(P, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El servidor de Kepler (`md_NN`) y la plaza del documento. */
      t.text('sucursal').notNullable();
      /** El día de la venta: la fecha del documento, de su póliza y del CFDI. */
      t.date('sale_date').notNullable();
      t.text('status').notNullable();
      /** Cuántos tickets y cuánto suman, con impuestos: lo que la persona vio al pedirla. */
      t.integer('tickets').notNullable();
      t.decimal('amount', 14, 2).notNullable();
      /** Los tickets: `[{caja, folio, importe}]`. */
      t.jsonb('request').notNullable();
      t.uuid('requested_by');
      t.text('requested_by_name');
      t.timestamp('requested_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      /** La `U-D-6` en Kepler (`kdm1.c6`), el UUID de su CFDI y su póliza, si Kepler los dijo. */
      t.text('kepler_folio');
      t.text('kepler_uuid');
      t.text('kepler_policy');
      /** Con impuestos, como quedó en Kepler: difiere por centavos de la suma de los tickets. */
      t.decimal('kepler_total', 14, 2);
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      /** Cada cambio: `[{at, status, note, by}]`. */
      t.jsonb('history').notNullable().defaultTo('[]');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
  }
  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_${nombre}`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_${nombre} CHECK (${expr})`);
  };
  await ck('status_ck', `status IN (${lista(ESTADOS)})`);
  await ck('suc_ck', `sucursal ~ '^0[1-9]$'`);
  await ck('tickets_ck', `tickets > 0 AND amount > 0 AND jsonb_typeof(request) = 'array' AND jsonb_array_length(request) = tickets`);
  // Escrito = Kepler la tiene: sin folio no se puede decir. El `IS NOT NULL` no sobra: un CHECK que da NULL pasa.
  await ck('escrito_ck', `status <> 'escrito' OR (kepler_folio IS NOT NULL AND kepler_folio ~ '^[0-9]{7}$' AND written_at IS NOT NULL)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${P}_dia_vivo_uq ON ${T} (tenant_id, sucursal, sale_date) WHERE status IN (${lista(OCUPAN_EL_DIA)})`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_estado_idx ON ${T} (tenant_id, status)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${P}_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY ${P}_tenant ON ${T} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // ⛔ Una tabla nueva de finance puede nacer con DELETE para app_runtime por los privilegios por defecto.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CSU.GL.3.2] Un renglón por factura global de contado (U-D-6) que una persona pidió desde la Suite: uno vivo por sucursal y día de venta, reclamado antes de mandarlo a Kepler, con lo que contestó y cada cambio de estado.'`);

  // ── 2. El interruptor ────────────────────────────────────────────────────────────────────────────────────────
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false, tope_dia: 1,
      nota: 'Nace apagado (CSU.GL.3.2, D7). Se enciende DESPUÉS del ensayo en una copia, del usuario propio de Kepler y del visto de Edgar; tope 1 = el piloto: una global, con Contabilidad mirando la póliza y el CFDI.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists(P);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
};
