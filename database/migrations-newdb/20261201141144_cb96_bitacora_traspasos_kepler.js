'use strict';
/**
 * `[CB.96]` — **La bitácora de los traspasos que la Suite escribe en Kepler (`N-A-26`).**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_TRASPASOS_ENTRE_CUENTAS.md §3 C2. Un renglón por traspaso (el par de
 * renglones del banco: salida y entrada). Sirve a tres cosas:
 *   1. **Reclamar antes de escribir**: la pasada pone `escribiendo` en una transacción propia ANTES de llamar a Kepler;
 *      dos pasadas a la vez no escriben el mismo traspaso (la llave `(tenant_id, pair_key)`).
 *   2. **La confirmación de una persona** de lo que la evidencia no alcanza para escribir solo (`confirmado`).
 *   3. **La evidencia congelada** (`evidence`): las dos piernas del banco tal como llegaron, la evidencia y la versión
 *      del detector. De aquí sale el PDF de soporte (`[CB.96b]`, DTR3): siempre el mismo, no lo que diga el banco hoy.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-01) ─────────────────────────────────────────────────────────
 *  · ene–nov 2026: 223 traspasos que la Suite escribiría sola ($48,260,500) y 117 por confirmar; un renglón por cada
 *    uno que se escriba, se ligue o se confirme. Ningún traspaso tiene hoy dónde guardar su folio de Kepler.
 *
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18). `app_runtime` no borra: una escritura en Kepler no se
 * olvida. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESTADOS = ['confirmado', 'escribiendo', 'escrito', 'ligado', 'rechazado', 'en_duda', 'apagado'];

exports.ESTADOS = ESTADOS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable('bank_transfer_kepler_writes'))) {
    await knex.schema.withSchema('finance').createTable('bank_transfer_kepler_writes', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** Los dos renglones del banco, `<salida>|<entrada>` (descarga o libro): la llave estable del traspaso. */
      t.text('pair_key').notNullable();
      /** La fecha del banco (la salida): `kdm1.c9` del `N-A-26`. */
      t.date('movement_date').notNullable();
      t.decimal('amount', 14, 2).notNullable();
      t.uuid('origin_account_id');
      t.uuid('destination_account_id');
      /** Las claves de tesorería de Kepler (`kdb1.c1`): `kdm1.c45` / `c47`. */
      t.text('origin_kepler_key');
      t.text('destination_kepler_key');
      t.text('status').notNullable();
      /** Quién confirmó un «por confirmar» (la evidencia no alcanzaba para escribirlo solo). */
      t.uuid('confirmed_by');
      /** El nombre de usuario de quien confirmó, como lo dice el PDF de soporte. */
      t.text('confirmed_by_name');
      t.timestamp('confirmed_at', { useTz: true });
      t.text('kepler_branch').notNullable().defaultTo('00');
      t.text('kepler_folio');
      t.integer('kepler_poliza');
      t.text('kepler_poliza_table');
      /** `kdm1.c26` = `SUITE TR-<hash>`: lo que la pasada busca en el Kepler vivo antes de escribir. */
      t.text('kepler_marker');
      /** La evidencia congelada: las dos piernas como llegaron, la evidencia, la versión del detector. */
      t.jsonb('evidence').notNullable();
      t.integer('attempts').notNullable().defaultTo(0);
      /** Qué pasó, en llano: se lee en la pantalla. */
      t.text('note');
      t.timestamp('written_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'pair_key']);
    });
  }
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes DROP CONSTRAINT IF EXISTS bank_transfer_kepler_writes_status_ck`);
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes ADD CONSTRAINT bank_transfer_kepler_writes_status_ck
    CHECK (status IN (${ESTADOS.map((e) => `'${e}'`).join(',')}))`);
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes DROP CONSTRAINT IF EXISTS bank_transfer_kepler_writes_amount_ck`);
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes ADD CONSTRAINT bank_transfer_kepler_writes_amount_ck CHECK (amount > 0)`);
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes DROP CONSTRAINT IF EXISTS bank_transfer_kepler_writes_escrito_ck`);
  // Escrito o ligado = Kepler tiene el documento: sin folio no se puede decir eso.
  await knex.raw(`ALTER TABLE finance.bank_transfer_kepler_writes ADD CONSTRAINT bank_transfer_kepler_writes_escrito_ck
    CHECK (status NOT IN ('escrito','ligado') OR kepler_folio ~ '^[0-9]{7}$')`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS bank_transfer_kepler_writes_estado_idx
    ON finance.bank_transfer_kepler_writes (tenant_id, status, movement_date)`);

  await knex.raw('ALTER TABLE finance.bank_transfer_kepler_writes ENABLE ROW LEVEL SECURITY');
  await knex.raw('ALTER TABLE finance.bank_transfer_kepler_writes FORCE ROW LEVEL SECURITY');
  await knex.raw('DROP POLICY IF EXISTS bank_transfer_kepler_writes_tenant ON finance.bank_transfer_kepler_writes');
  await knex.raw(`CREATE POLICY bank_transfer_kepler_writes_tenant ON finance.bank_transfer_kepler_writes
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw('REVOKE ALL ON finance.bank_transfer_kepler_writes FROM app_runtime');
  await knex.raw('GRANT SELECT, INSERT, UPDATE ON finance.bank_transfer_kepler_writes TO app_runtime');
  await knex.raw(`COMMENT ON TABLE finance.bank_transfer_kepler_writes IS
    '[CB.96] Un renglón por traspaso entre cuentas propias que la Suite escribe, liga o tiene confirmado para Kepler (N-A-26): reclama antes de escribir, guarda el folio y la evidencia congelada del PDF de soporte.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla (nadie más la usa). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('bank_transfer_kepler_writes');
};
