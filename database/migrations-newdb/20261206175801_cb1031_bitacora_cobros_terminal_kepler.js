'use strict';
/**
 * `[CB.103.1]` — **La bitácora de los cobros de terminal que la Suite escribe en Kepler (`U-A-5`).**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md §4 C2. Un renglón por depósito de terminal
 * (el renglón de la descarga del banco: `finance.bank_statement_lines.id`, estable entre descargas encimadas porque se
 * insertan por `line_key`). Sirve a tres cosas:
 *   1. **Reclamar antes de escribir**: la pasada pone `escribiendo` en una transacción propia ANTES de llamar a Kepler;
 *      dos pasadas a la vez no escriben el mismo depósito (la llave `(tenant_id, statement_line_id)` y el reclamo
 *      optimista sobre `attempts`).
 *   2. **Qué pasó y cuándo se reintenta**: `escrito` (la Suite), `cedido` (la tienda ya lo tenía: el folio es el suyo),
 *      `rechazado` con su `next_at`, `en_duda` (un COMMIT que no se supo), `apagado`.
 *   3. **La evidencia congelada** (`evidence`): el depósito, el día de venta probado y el reparto entre cortes, con la
 *      versión del detector.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-06) ─────────────────────────────────────────────────────────
 *  · Noviembre, con el lector y el detector reales de la pasada y sin los cobros de la tienda: 141 depósitos con su
 *    día de venta probado (123 con venta de noviembre). Con la tienda tecleando como tecleó, 0: hoy no se escribiría
 *    nada. Ningún depósito tiene hoy dónde guardar el folio del cobro que la Suite escriba.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18). `app_runtime` no borra: una escritura en Kepler no se
 * olvida. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESTADOS = ['escribiendo', 'escrito', 'cedido', 'rechazado', 'en_duda', 'apagado'];

exports.ESTADOS = ESTADOS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable('bank_terminal_kepler_writes'))) {
    await knex.schema.withSchema('finance').createTable('bank_terminal_kepler_writes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El renglón de la descarga del banco: la llave estable del depósito. Su hash es la referencia del cobro. */
      t.uuid('statement_line_id').notNullable();
      /** El movimiento del libro de Bancos (`client_uuid = 'banco:' || line_key`), para abrirlo desde la pantalla. */
      t.uuid('bank_movement_id');
      /** La sucursal de Kepler donde se escribe (la de la terminal). */
      t.text('kepler_branch').notNullable();
      /** La clave de tesorería en Kepler (`kdm1.c45` del cobro). */
      t.text('account_key').notNullable();
      /** El día en que abonó el banco: `kdm1.c9` del cobro. */
      t.date('deposit_date').notNullable();
      /** El día de venta que probaron juntos el banco y el arqueo. */
      t.date('sale_date').notNullable();
      /** Con impuestos: lo que abonó el banco. */
      t.decimal('amount', 14, 2).notNullable();
      /** `kdm1.c11` = `SUITE-DT-<hash>`: lo que el escritor busca en el Kepler vivo antes de escribir. */
      t.text('reference').notNullable();
      t.text('status').notNullable();
      /** El `U-A-5` que cubre el depósito: el de la Suite (`escrito`) o el de la tienda (`cedido`). */
      t.text('kepler_folio');
      t.integer('kepler_poliza');
      t.text('kepler_poliza_table');
      /** La evidencia congelada: el depósito, el día probado, el reparto entre cortes, la versión del detector. */
      t.jsonb('evidence').notNullable();
      t.integer('attempts').notNullable().defaultTo(0);
      /** Cuándo se reintenta un rechazo pasajero; `null` = no se retoma solo. */
      t.timestamp('next_at', { useTz: true });
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'statement_line_id']);
    });
  }
  const T = 'finance.bank_terminal_kepler_writes';
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_kepler_writes_status_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_kepler_writes_status_ck
    CHECK (status IN (${ESTADOS.map((e) => `'${e}'`).join(',')}))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_kepler_writes_amount_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_kepler_writes_amount_ck CHECK (amount > 0)`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_kepler_writes_folio_ck`);
  // Escrito o cedido = Kepler tiene el cobro: sin folio no se puede decir eso.
  // ⛔ El `IS NOT NULL` no sobra: `NULL ~ '…'` da NULL, y un CHECK que da NULL PASA. Sin él, `escrito` sin folio
  // entraba — lo encontró la prueba de base (test-newdb-cb1031-cobros-terminal-pasada.js, bloque G), no la lectura.
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_kepler_writes_folio_ck
    CHECK (status NOT IN ('escrito','cedido') OR (kepler_folio IS NOT NULL AND kepler_folio ~ '^[0-9]{7}$'))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_kepler_writes_reference_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_kepler_writes_reference_ck CHECK (reference ~ '^SUITE-DT-[0-9a-f]{11}$')`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS bank_terminal_kepler_writes_estado_idx ON ${T} (tenant_id, status, sale_date)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS bank_terminal_kepler_writes_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY bank_terminal_kepler_writes_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CB.103.1] Un renglón por depósito de terminal que la Suite escribe en Kepler como cobro U-A-5 (o cede a la tienda): reclama antes de escribir, guarda el folio, el reintento y la evidencia congelada.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla (nadie más la usa). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('bank_terminal_kepler_writes');
};
