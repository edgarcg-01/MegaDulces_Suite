'use strict';
/**
 * `[ICR.R6a]` — **Por qué se rechaza una captura del inventario.**
 *
 * El 2026-12-08, 523 de 1,885 envíos de capturas regresaron un error 4xx y el servidor no guardó el motivo: no se puede
 * saber si fue un anaquel ajeno, un folio cerrado o la pantalla. Esta tabla guarda una fila por rechazo: folio, persona,
 * código y texto. Es bitácora: se agrega y se lee; la app no la edita ni la borra.
 *
 * Tabla nueva, vacía: no toca ninguna existente. La API desplegada no la usa y el código nuevo funciona sin ella (no
 * escribe). Idempotente.
 *
 * @param { import("knex").Knex } knex
 */
const ESQ = 'commercial';
const T = `${ESQ}.inventory_capture_rejections`;

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_capture_rejections'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_capture_rejections', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()')).primary();
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.uuid('user_id').notNullable();
      t.uuid('scan_uuid');
      t.uuid('aisle_id');
      t.smallint('status_code').notNullable();
      t.string('code', 64);
      t.string('message', 300);
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.index(['tenant_id', 'count_id', 'created_at'], 'idx_inv_capture_rejections_count');
    });
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT fk_inv_capture_rejections_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT fk_inv_capture_rejections_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${T}`);
    await knex.raw(`CREATE POLICY tenant_isolation ON ${T}
      USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`COMMENT ON TABLE ${T} IS 'ICR.R6a Una fila por captura de inventario que el servidor rechazo (4xx): folio, persona, codigo y texto. Bitacora: la app agrega y lee, no edita.'`);
  }
  // Las tablas de commercial nacen editables por la app (privilegios por omisión): se quita.
  await knex.raw(`REVOKE UPDATE, DELETE, TRUNCATE ON ${T} FROM app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT ON ${T} TO app_runtime`);
};

exports.down = async function down(knex) {
  await knex.schema.withSchema(ESQ).dropTableIfExists('inventory_capture_rejections');
};
