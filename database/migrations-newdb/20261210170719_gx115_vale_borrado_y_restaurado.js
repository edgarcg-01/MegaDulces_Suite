/**
 * `[GX.115]` — **Borrar un vale repetido, y restaurarlo.** (Pedido del usuario con el «sí» de Edgar, 2026-12-10.)
 *
 * Hay vales que «salen duplicados»; rechazarlos no sirve porque se quedan a la vista como «Rechazado». Lo pedido: que
 * desaparezcan de todos lados, con un historial de lo borrado que ven el dueño y quien aprueba, y que se pueda restaurar.
 *
 * ## ⛔ No se borra la fila (ley 3), ni se inventa un estado
 * Un vale borrado queda `status = 'rechazada'` (muerto, como cualquier rechazo) **más** quién, cuándo y por qué:
 * `deleted_at / deleted_by / delete_reason`. Por qué no un estado `borrada` (medido el 2026-12-10): 28 lugares deciden
 * qué está vivo preguntando «lo que no está rechazado» (folio ocupado, factura usada, pago de viaje, Ventanilla, Caja)
 * y se lo habrían contado como VIVO. Así, los dos índices únicos de «vale vivo» (PGP.122) y Caja lo tratan bien sin
 * tocarlos. La regla vive en `libs/contracts/.../borrar-vale.contract.ts`.
 *
 *  1. `deleted_at / deleted_by / delete_reason`: el borrado VIGENTE (lo que pinta el historial y lo que las listas
 *     esconden). Al restaurar se limpian; lo que pasó queda en la bitácora (2). Sólo un rechazado puede estar borrado.
 *  2. `finance.expense_proof_deletions`: sólo inserción, una fila por borrado o restauración. Un vale borrado,
 *     restaurado y vuelto a borrar conserva las tres.
 *
 * Idempotente. Columnas nulas sin default: no reescribe la tabla. Como toda migración en prod, una por una y fuera de
 * horario (Nunca 9).
 * @param { import("knex").Knex } knex
 */
const T = 'expense_proof_deletions';

exports.up = async function up(knex) {
  // 1. El borrado vigente.
  const tiene = async (col) => knex.schema.withSchema('finance').hasColumn('expense_proofs', col);
  if (!(await tiene('deleted_at'))) {
    await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.timestamp('deleted_at', { useTz: true }); });
  }
  if (!(await tiene('deleted_by'))) {
    await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.text('deleted_by'); });
  }
  if (!(await tiene('delete_reason'))) {
    await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.text('delete_reason'); });
  }
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_borrado_ck`);
  await knex.raw(`ALTER TABLE finance.expense_proofs ADD CONSTRAINT expense_proofs_borrado_ck
                    CHECK (deleted_at IS NULL OR (status = 'rechazada' AND length(btrim(coalesce(delete_reason, ''))) >= 10))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_expense_proofs_borrados
                    ON finance.expense_proofs (tenant_id, deleted_at DESC) WHERE deleted_at IS NOT NULL`);
  await knex.raw(`
    COMMENT ON COLUMN finance.expense_proofs.deleted_at IS
      '[GX.115] Cuándo se borró el vale (vigente). No se borra la fila: queda status rechazada y las listas lo esconden. Al restaurar vuelve a NULL; la historia completa está en finance.expense_proof_deletions.';
    COMMENT ON COLUMN finance.expense_proofs.delete_reason IS
      '[GX.115] Por qué se borró, en una frase (≥10 letras). Lo lee quien revisa el historial de borrados.';
  `);

  // 2. La bitácora.
  if (!(await knex.schema.withSchema('finance').hasTable(T))) {
    await knex.schema.withSchema('finance').createTable(T, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('proof_id').notNullable().references('id').inTable('finance.expense_proofs');
      t.text('action').notNullable();            // borrado | restaurado
      t.text('reason');                          // el porqué (obligatorio al borrar)
      t.text('previous_status').notNullable();   // de qué estado salió
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('created_by');
    });
  }
  await knex.raw(`ALTER TABLE finance.${T} DROP CONSTRAINT IF EXISTS ${T}_action_ck`);
  await knex.raw(`ALTER TABLE finance.${T} ADD CONSTRAINT ${T}_action_ck
                    CHECK (action IN ('borrado','restaurado') AND (action <> 'borrado' OR length(btrim(coalesce(reason, ''))) >= 10))`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_proof ON finance.${T} (tenant_id, proof_id, created_at DESC)`);
  await knex.raw(`ALTER TABLE finance.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE finance.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T}_tenant ON finance.${T}`);
  await knex.raw(`CREATE POLICY ${T}_tenant ON finance.${T} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // Sólo inserción y lectura: la bitácora no se edita.
  await knex.raw(`GRANT SELECT, INSERT ON finance.${T} TO app_runtime`);
};

exports.down = async function down(knex) {
  // Sólo se revierte sin vales borrados: si no, volverían a aparecer como rechazos sin decir que se borraron.
  const { rows } = await knex.raw(`SELECT count(*)::int n FROM finance.expense_proofs WHERE deleted_at IS NOT NULL`);
  if (rows[0].n > 0) throw new Error(`[GX.115] down: hay ${rows[0].n} vales borrados; restáuralos antes de revertir`);
  await knex.raw(`DROP TABLE IF EXISTS finance.${T}`);
  await knex.raw(`DROP INDEX IF EXISTS finance.ix_expense_proofs_borrados`);
  await knex.raw(`ALTER TABLE finance.expense_proofs DROP CONSTRAINT IF EXISTS expense_proofs_borrado_ck`);
  for (const col of ['delete_reason', 'deleted_by', 'deleted_at']) {
    if (await knex.schema.withSchema('finance').hasColumn('expense_proofs', col)) {
      await knex.schema.withSchema('finance').alterTable('expense_proofs', (t) => { t.dropColumn(col); });
    }
  }
};
