'use strict';
/**
 * `[CAU.1.3]` — **La bitácora de los cobros CFDI que la Suite da de alta en Kepler desde un depósito del banco.**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CAU_COBRANZA_AUTOMATICA.md (R1). Un renglón por depósito (el renglón de la
 * descarga: `finance.bank_statement_lines.id`, estable entre descargas encimadas). Es el mismo corte que
 * `finance.bank_terminal_kepler_writes` (`[CB.103.1]`) y sirve a lo mismo:
 *   1. **Reclamar antes de escribir.** `escribiendo` se pone en una transacción propia ANTES de pedir el alta: dos clics
 *      (o dos personas) no dan de alta el mismo depósito; la llave `(tenant_id, statement_line_id)` y el reclamo
 *      optimista sobre `attempts`.
 *   2. **Qué pasó.** `escrito` (la Suite lo dio de alta y Kepler lo timbró), `cedido` (Kepler ya tenía un cobro vivo del
 *      cliente por ese importe: lo tecleó una persona), `rechazado` (Kepler o la preparación dijo que no; no escribió),
 *      `en_duda` (se mandó el alta y la respuesta no se pudo leer: **se verifica en Kepler antes de repetir**),
 *      `apagado` (el interruptor de la sucursal estaba apagado).
 *   3. **La evidencia congelada** (`evidence`): la propuesta, la petición que se mandó y de dónde salió la hora.
 *
 * ⛔ `DocNew` timbra ante el SAT y no tiene vuelta atrás: la vuelta es la cancelación de Kepler. Por eso `app_runtime`
 * no borra esta tabla: una alta en Kepler no se olvida.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (ley 8). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESTADOS = ['escribiendo', 'escrito', 'cedido', 'rechazado', 'en_duda', 'apagado'];

exports.ESTADOS = ESTADOS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable('bank_customer_payment_kepler_writes'))) {
    await knex.schema.withSchema('finance').createTable('bank_customer_payment_kepler_writes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** El renglón de la descarga del banco: la llave de idempotencia del alta. */
      t.uuid('statement_line_id').notNullable();
      /** La sucursal de Kepler del cliente, donde se da de alta el cobro. */
      t.text('kepler_branch').notNullable();
      /** El código del cliente en esa sucursal (`kdud.c2`). */
      t.text('customer_code').notNullable();
      /** La factura que se salda, como la nombra Kepler (`UD0801-0000951`). */
      t.text('invoice_docto').notNullable();
      /** La clave del banco en el catálogo de Kepler (`kdb1.c1`). */
      t.text('bank_key').notNullable();
      /** El día en que abonó el banco: la fecha del pago que declara el complemento. */
      t.date('deposit_date').notNullable();
      /** Con impuestos: lo que pagó el cliente. */
      t.decimal('amount', 14, 2).notNullable();
      /** Forma de pago del complemento, clave del SAT (`01`, `03`). */
      t.text('payment_form').notNullable();
      t.text('status').notNullable();
      /** El `U-A-7` que cubre el depósito: el de la Suite (`escrito`) o el de la persona (`cedido`). */
      t.text('kepler_folio');
      /** El UUID del timbre, si Kepler lo devolvió. */
      t.text('kepler_uuid');
      t.jsonb('evidence').notNullable();
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      /** Quién dio el clic. */
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'statement_line_id']);
    });
  }
  const T = 'finance.bank_customer_payment_kepler_writes';
  const P = 'bank_customer_payment_kepler_writes';
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_status_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_status_ck CHECK (status IN (${ESTADOS.map((e) => `'${e}'`).join(',')}))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_amount_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_amount_ck CHECK (amount > 0)`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_form_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_form_ck CHECK (payment_form ~ '^[0-9]{2}$')`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS ${P}_folio_ck`);
  // Escrito o cedido = Kepler tiene el cobro: sin folio no se puede decir eso. El `IS NOT NULL` no sobra: un CHECK que
  // da NULL pasa (lo encontró la prueba de base de [CB.103.1]).
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ${P}_folio_ck
    CHECK (status NOT IN ('escrito','cedido') OR (kepler_folio IS NOT NULL AND kepler_folio ~ '^[0-9]{7}$'))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ${P}_estado_idx ON ${T} (tenant_id, status, deposit_date)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${P}_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY ${P}_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  // ⛔ Una tabla nueva de finance puede nacer con DELETE para app_runtime por los privilegios por defecto: se quita todo
  // y se da sólo lo que se usa.
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CAU.1.3] Un renglón por depósito del banco que la Suite da de alta en Kepler como cobro CFDI U-A-7 (o cede porque ya estaba): reclama antes de escribir, guarda el folio, el UUID y la evidencia congelada.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla (nadie más la usa). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('bank_customer_payment_kepler_writes');
};
