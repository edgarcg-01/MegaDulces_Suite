'use strict';
/**
 * `[ICR.Z.P2]` — Qué etiquetas de nivel se mandaron a imprimir: `commercial.warehouse_bin_label_prints`.
 *
 * El conteo nuevo (ICR.Z1.3) exige **una etiqueta con código de barras en cada nivel de cada anaquel**
 * (`TC061`, `TC062`…): el contador dice en qué nivel está escaneándola. Para etiquetar una sucursal entera
 * hace falta saber **cuáles ya salieron** y reimprimir sólo las que faltan. Ese dato no existe en ningún
 * ERP (es papel pegado en un anaquel), así que es tabla propia (regla 1: tabla real sólo para datos propios).
 *
 * Una fila = un nivel (`warehouse_bins.id`) mandado a imprimir una vez, con quién, cuándo, en qué papel y
 * en qué tanda (`print_batch_id`: todas las etiquetas de un mismo clic).
 *
 * ⚠️ Lo que registra es «se mandó a imprimir desde la Suite», NO «está pegada en el anaquel». Las etiquetas
 * impresas antes de esta tabla (por el mapa de ubicaciones, UB.RF.10) no quedaron registradas: la pantalla
 * lo dice junto al filtro «sólo las que no se han impreso».
 *
 * Lo que garantiza la BASE:
 *  · El nivel es de ESE almacén: FK compuesta (tenant, almacén, id) contra `warehouse_bins`
 *    (el índice único lo crea UB.3, `commercial_wh_bins_tenant_wh_id`).
 *  · Papel conocido (CHECK con coalesce: un NULL no pasa).
 *  · Nunca se borra (sin DELETE): es la historia de lo impreso.
 *
 * Tabla nueva: sin caminos de inserción previos (regla 14 no aplica). Compatible con la API desplegada
 * (no la conoce): sin esta migración la pantalla imprime igual y declara «no se sabe qué ya se imprimió».
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const T = 'commercial.warehouse_bin_label_prints';
const PAPELES = ['rollo_55x25', 'rollo_60x29', 'carta_30', 'carta_10', 'rollo_medida'];

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema('commercial').hasTable('warehouse_bin_label_prints'))) {
    await knex.schema.withSchema('commercial').createTable('warehouse_bin_label_prints', (t) => {
      t.uuid('tenant_id').notNullable().defaultTo(knex.raw('public.current_tenant_id()'));
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('warehouse_id').notNullable();
      t.uuid('bin_id').notNullable();
      // El código AL MOMENTO de imprimir: si mañana se renombra el nivel, la fila dice qué papel salió.
      t.string('code', 40).notNullable();
      t.string('paper', 20).notNullable();
      t.uuid('print_batch_id').notNullable();
      t.timestamp('printed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('printed_by').notNullable();
      t.string('printed_by_name', 160).notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').notNullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by').notNullable();
      t.primary(['tenant_id', 'id']);
    });

    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT warehouse_bin_label_prints_bin_fk
      FOREIGN KEY (tenant_id, warehouse_id, bin_id) REFERENCES commercial.warehouse_bins (tenant_id, warehouse_id, id)`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT warehouse_bin_label_prints_paper_ck
      CHECK (coalesce(paper IN (${PAPELES.map((p) => `'${p}'`).join(', ')}), false))`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT warehouse_bin_label_prints_code_ck
      CHECK (coalesce(length(btrim(code)) > 0, false))`);

    // «¿Qué niveles de este almacén ya salieron?»: el filtro de la pantalla.
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_wh_bin_label_prints_wh_bin
      ON ${T} (tenant_id, warehouse_id, bin_id, printed_at DESC)`);
  }

  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS warehouse_bin_label_prints_tenant ON ${T}`);
  await knex.raw(`CREATE POLICY warehouse_bin_label_prints_tenant ON ${T}
    USING (tenant_id = public.current_tenant_id())
    WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Sin DELETE: los privilegios por omisión de `commercial` ya se lo dan a toda tabla nueva (medido en
  // GP.11.2), así que se quita explícito. El rol puede no existir en una base de pruebas.
  const { rows: rol } = await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`);
  if (rol.length) {
    await knex.raw(`GRANT SELECT, INSERT ON ${T} TO app_runtime`);
    await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON ${T} FROM app_runtime`);
  }

  await knex.raw(`COMMENT ON TABLE ${T} IS
    '[ICR.Z.P2] Etiquetas de nivel (warehouse_bins.code, ej. TC061) mandadas a imprimir desde /almacen/ubicaciones: quién, cuándo, en qué papel y en qué tanda. Es «se mandó a imprimir», no «está pegada». Dato propio; nunca se borra.'`);

  // ── COMPUERTA: RLS habilitado y forzado ──────────────────────────────────────────────────────
  const { rows } = await knex.raw(`
    SELECT c.relrowsecurity AS on, c.relforcerowsecurity AS forced
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'commercial' AND c.relname = 'warehouse_bin_label_prints'`);
  if (!rows[0]?.on || !rows[0]?.forced) throw new Error('[ICR.Z.P2] RLS no quedó habilitado y forzado en warehouse_bin_label_prints.');
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`DROP TABLE IF EXISTS ${T}`);
};
