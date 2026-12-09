'use strict';
/**
 * `[CB.103.7]` — **La bitácora de los cortes cobrados de más que la Suite corrige en Kepler.**
 *
 * Plan: docs/IMPLEMENTACION/FASES/FASE_CB_ANEXO_DEPOSITOS_DE_TERMINAL.md (CB.103.7). Edgar, 2026-12-09: «todo lo que
 * necesite correcciones hagámoslo nosotros». La pasada de los cobros de terminal mueve lo que sobra de un corte de una
 * aplicación del cobro de la tienda a otra del mismo cobro (`reasignarCorteDeMas`). En Kepler eso NO deja huella de
 * quién lo hizo —el documento es de la tienda: no se le cambia el capturista ni la referencia—, así que la huella vive
 * aquí: un renglón por corrección intentada, con el antes y el después de los dos cortes.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-09) ─────────────────────────────────────────────────────────
 *  · Del 25-nov al 9-dic, 4 cortes cobrados de más (los cuatro de la 06) y los cuatro con una sola caja destino que
 *    tenía aplicado el mismo cobro de la tienda. Ninguna tabla guarda hoy quién corrige un corte en Kepler.
 *
 * Llave: (tenant, sucursal, cobro de la tienda, corte de más, caja destino, lo aplicado antes). Un plan igual no se
 * intenta dos veces; si la tienda cambia algo, el plan nuevo trae otro «aplicado antes» y es otro renglón.
 * Tabla nueva con `tenant_id` + auditoría + RLS (regla 18). `app_runtime` no borra. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESTADOS = ['reasignado', 'rechazado'];

exports.ESTADOS = ESTADOS;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable('bank_terminal_corte_reassignments'))) {
    await knex.schema.withSchema('finance').createTable('bank_terminal_corte_reassignments', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      /** La sucursal de Kepler. */
      t.text('kepler_branch').notNullable();
      /** El `U-A-5` de la tienda cuyas aplicaciones se repartieron distinto. */
      t.text('cobro_folio').notNullable();
      /** El día de venta de los dos cortes (por el arqueo). */
      t.date('sale_date').notNullable();
      /** Con impuestos: lo que se movió. */
      t.decimal('amount', 14, 2).notNullable();
      /** El corte cobrado de más: folio, «Caja k-f», lo que el cobro le tenía aplicado y su saldo antes y después. */
      t.text('from_corte').notNullable();
      t.text('from_reference').notNullable();
      t.decimal('from_applied_before', 14, 2).notNullable();
      t.decimal('from_balance_before', 14, 2);
      t.decimal('from_balance_after', 14, 2);
      /** La caja del mismo día que quedó debiendo. */
      t.text('to_corte').notNullable();
      t.text('to_reference').notNullable();
      t.decimal('to_applied_before', 14, 2).notNullable();
      t.decimal('to_balance_before', 14, 2);
      t.decimal('to_balance_after', 14, 2);
      t.text('status').notNullable();
      t.integer('kepler_poliza');
      t.text('kepler_poliza_table');
      /** Qué pasó, en llano. */
      t.text('note');
      t.integer('attempts').notNullable().defaultTo(1);
      /** Cuándo se reintenta un rechazo pasajero; `null` = no se retoma solo. */
      t.timestamp('next_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['tenant_id', 'kepler_branch', 'cobro_folio', 'from_corte', 'to_corte', 'from_applied_before'],
        { indexName: 'bank_terminal_corte_reassignments_plan_uq' });
    });
  }
  const T = 'finance.bank_terminal_corte_reassignments';
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_corte_reassignments_status_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_corte_reassignments_status_ck
    CHECK (status IN (${ESTADOS.map((e) => `'${e}'`).join(',')}))`);
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_corte_reassignments_amount_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_corte_reassignments_amount_ck CHECK (amount > 0)`);
  // Reasignado = Kepler lo tiene: sin la póliza y el después de los dos cortes no se puede decir eso.
  // ⛔ El `IS NOT NULL` no sobra: un CHECK que da NULL PASA (la lección del bloque G de CB.103.1).
  await knex.raw(`ALTER TABLE ${T} DROP CONSTRAINT IF EXISTS bank_terminal_corte_reassignments_hecho_ck`);
  await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT bank_terminal_corte_reassignments_hecho_ck
    CHECK (status <> 'reasignado' OR (kepler_poliza IS NOT NULL AND from_balance_after IS NOT NULL AND to_balance_after IS NOT NULL))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS bank_terminal_corte_reassignments_dia_idx ON ${T} (tenant_id, sale_date)`);

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS bank_terminal_corte_reassignments_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY bank_terminal_corte_reassignments_tenant ON ${T}
                    USING (tenant_id = current_tenant_id())
                    WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`REVOKE ALL ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[CB.103.7] Un renglón por corte cobrado de más que la Suite corrige en Kepler (mueve lo que sobra entre dos aplicaciones del mismo cobro de la tienda): la huella de quién lo movió, con el antes y el después.'`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`: la tabla (nadie más la usa). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.schema.withSchema('finance').dropTableIfExists('bank_terminal_corte_reassignments');
};
