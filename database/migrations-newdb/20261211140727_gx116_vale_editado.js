/**
 * `[GX.116]` — **Editar un vale mientras nadie lo aprueba.** (Pedido del usuario con el «sí» de Edgar, 2026-12-11.)
 *
 * Quien capturó un vale corrige lo que aportó —concepto, forma de pago, su detalle y las fotos— mientras sigue en
 * «Espera firma» (`recibida`). Lo que viene de la solicitud de Kepler (importe, proveedor, fecha, sucursal) no se edita
 * aquí (ley 1). La regla vive en `libs/contracts/.../editar-vale.contract.ts`.
 *
 * ## La bitácora: `finance.expense_proof_edits`
 * Sólo inserción, una fila por edición: quién, cuándo, por qué y lo que cambió (`cambios`: campo, antes, después). Es
 * lo que lee quien aprueba para ver el vale marcado «Editado», y lo que cuenta `approve()` para frenar la firma de un
 * vale que cambió mientras lo tenía abierto (D2): la firma manda cuántas ediciones vio; si hay más, 409.
 *
 * ⛔ No se agrega columna a `finance.expense_proofs`: el conteo sale de esta tabla, bajo el candado de fila del vale.
 *
 * Idempotente. Tabla nueva, sin tocar la existente. Como toda migración en prod, una por una (Nunca 9).
 * @param { import("knex").Knex } knex
 */
const T = 'expense_proof_edits';

exports.up = async function up(knex) {
  if (!(await knex.schema.withSchema('finance').hasTable(T))) {
    await knex.schema.withSchema('finance').createTable(T, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('proof_id').notNullable().references('id').inTable('finance.expense_proofs');
      t.text('reason').notNullable();            // el porqué, en una frase (≥10 letras)
      t.jsonb('cambios').notNullable();          // [{ campo, antes, despues }]
      t.text('previous_status').notNullable();   // de qué estado se editó (hoy, siempre recibida)
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('created_by');
    });
  }
  await knex.raw(`ALTER TABLE finance.${T} DROP CONSTRAINT IF EXISTS ${T}_ck`);
  await knex.raw(`ALTER TABLE finance.${T} ADD CONSTRAINT ${T}_ck
                    CHECK (length(btrim(reason)) >= 10 AND jsonb_typeof(cambios) = 'array' AND jsonb_array_length(cambios) > 0)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_${T}_proof ON finance.${T} (tenant_id, proof_id, created_at DESC)`);
  await knex.raw(`ALTER TABLE finance.${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE finance.${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${T}_tenant ON finance.${T}`);
  await knex.raw(`CREATE POLICY ${T}_tenant ON finance.${T} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  // Sólo inserción y lectura: la bitácora no se edita.
  await knex.raw(`GRANT SELECT, INSERT ON finance.${T} TO app_runtime`);
  await knex.raw(`COMMENT ON TABLE finance.${T} IS
    '[GX.116] Bitácora de sólo inserción de las ediciones de un vale en Espera firma: quién, cuándo, por qué y qué cambió. approve() cuenta sus filas para no firmar un vale que cambió mientras se veía.'`);
};

exports.down = async function down(knex) {
  // Sólo sin ediciones: si no, se perdería quién cambió qué en vales que ya se firmaron.
  if (!(await knex.schema.withSchema('finance').hasTable(T))) return;
  const { rows } = await knex.raw(`SELECT count(*)::int n FROM finance.${T}`);
  if (rows[0].n > 0) throw new Error(`[GX.116] down: hay ${rows[0].n} ediciones registradas; no se revierte`);
  await knex.raw(`DROP TABLE IF EXISTS finance.${T}`);
};
