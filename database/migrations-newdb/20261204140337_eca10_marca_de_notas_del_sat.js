'use strict';
/**
 * `[ECA.10.2]` — **La marca de quien revisa una nota de crédito del SAT que Kepler no descontó** (anexo NS de ECA,
 * D-NS1 y D-NS4). Finanzas › Deuda con proveedores › Notas del SAT: cada nota se marca «capturada en Kepler»,
 * «reclamada al proveedor» o «no aplica» (con motivo).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-04) ────────────────────────────────────────
 *  · 2,316 notas recibidas vigentes en 2026; 313 notas en 250 grupos que Kepler no descontó ($1,408,037.68).
 *  · La tabla no existe y nada la lee hoy: la lee y la escribe sólo `NotasSatService`.
 *
 * Es una decisión humana (HITL), no una copia de nada (regla 2): tabla propia. Cambiar la marca o quitarla es un UPDATE
 * (`undone_at`) más, si cambia, un INSERT: nada se borra y queda la historia. Una sola marca viva por nota.
 * Tabla nueva: `tenant_id` + auditoría + RLS (regla 18). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const TABLA = 'sat_credit_note_reviews';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable(TABLA))) {
    await knex.schema.withSchema('finance').createTable(TABLA, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.text('cfdi_uuid').notNullable();          // fiscal.cfdis.uuid de la nota (tipo E), en minúsculas
      t.text('status').notNullable();             // capturada_en_kepler | reclamada_al_proveedor | no_aplica
      t.text('reason');                           // obligatorio en no_aplica
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('created_by').notNullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('updated_by');
      t.timestamp('undone_at', { useTz: true });  // la marca se cambió o se quitó
      t.text('undone_by');
    });
  }
  const ck = async (nombre, expr) => {
    await knex.raw(`ALTER TABLE finance.${TABLA} DROP CONSTRAINT IF EXISTS ${TABLA}_${nombre}`);
    await knex.raw(`ALTER TABLE finance.${TABLA} ADD CONSTRAINT ${TABLA}_${nombre} CHECK (${expr})`);
  };
  await ck('uuid_ck', `cfdi_uuid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'`);
  await ck('status_ck', `status IN ('capturada_en_kepler', 'reclamada_al_proveedor', 'no_aplica')`);
  await ck('reason_ck', `reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 300`);
  await ck('no_aplica_ck', `status <> 'no_aplica' OR length(btrim(coalesce(reason, ''))) >= 3`);
  await ck('undo_ck', `(undone_at IS NULL) = (undone_by IS NULL)`);
  // Una sola marca viva por nota: dos personas a la vez no la marcan dos veces.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_${TABLA}_viva ON finance.${TABLA} (tenant_id, cfdi_uuid)
                    WHERE undone_at IS NULL`);
  await knex.raw(`ALTER TABLE finance.${TABLA} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE finance.${TABLA} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS ${TABLA}_tenant ON finance.${TABLA}`);
  await knex.raw(`CREATE POLICY ${TABLA}_tenant ON finance.${TABLA} USING (tenant_id = current_tenant_id()) WITH CHECK (tenant_id = current_tenant_id())`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON finance.${TABLA} TO app_runtime`);
};

/**
 * Deshace lo que hizo el `up` sin borrar decisiones humanas (regla 5): si alguien ya marcó notas, la tabla se conserva
 * y se dice; sólo vacía se quita.
 */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('finance').hasTable(TABLA))) return;
  // Con RLS forzada y sin tenant en la sesión, contar daría 0 y se borraría la tabla con marcas adentro. Con
  // row_security apagado, un rol que no puede saltarse la RLS TRUENA aquí en vez de contar cero (la revisión lo encontró).
  await knex.raw(`SET LOCAL row_security = off`);
  const n = Number((await knex.raw(`SELECT count(*)::int AS n FROM finance.${TABLA}`)).rows[0].n);
  if (n > 0) {
    // eslint-disable-next-line no-console
    console.log(`[ECA.10.2] finance.${TABLA} tiene ${n} marca(s) hechas por personas: se conserva (regla 5).`);
    return;
  }
  await knex.schema.withSchema('finance').dropTableIfExists(TABLA);
};
