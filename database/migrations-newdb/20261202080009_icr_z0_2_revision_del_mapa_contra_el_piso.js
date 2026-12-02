'use strict';
/**
 * `[ICR.Z0.2]` — **La cuenta física del mapa contra el sistema, antes del corte.**
 *
 * Con cuadre a cero, el universo de la cobertura es el mapa (`warehouse_bins`). Si el mapa tiene un
 * anaquel que no existe, la compuerta nunca se pone verde; si al piso le falta una etiqueta, el
 * contador no puede decir el nivel (`[ICR.Z1.3]`); y si en el piso hay un anaquel que el mapa no
 * tiene, lo que está ahí nadie lo cuenta y pasa a cero. El capitán recorre la tienda y lo dice, rack
 * por rack, y queda escrito quién y cuándo.
 *
 *  1. `commercial.warehouse_map_reviews`: una revisión por almacén (una sola abierta a la vez), con
 *     quién la empezó y la terminó, y el resumen congelado al terminar (anaqueles revisados, con
 *     etiquetas por imprimir, que no existen, dados de baja, y los que hay en el piso fuera del mapa).
 *  2. `commercial.warehouse_map_review_racks`: el veredicto de cada anaquel en esa revisión —
 *     `ok` (existe y tiene etiqueta en cada nivel) · `faltan_etiquetas` (con los niveles) ·
 *     `no_existe` — con quién y cuándo, y si se dio de baja desde aquí.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-02) ────────────────────────────────────────
 *  800 ubicaciones; Yurécuaro 56 anaqueles / 324 ubicaciones activas. No hay ninguna tabla que
 *  registre una revisión del mapa: la «cuenta física del capitán» del plan no tenía dónde vivir.
 *
 * Aditiva: dos tablas nuevas, nada existente cambia. Sin ella, la pantalla nueva dice «falta
 * actualizar el sistema» (409 `REVISION_SIN_MIGRACION`); nada de lo que ya corre se entera.
 * Idempotente. tenant_id + auditoría + RLS forzado; grant sin DELETE.
 *
 * @param { import("knex").Knex } knex
 */

const ESQ = 'commercial';
const REV = `${ESQ}.warehouse_map_reviews`;
const RACKS = `${ESQ}.warehouse_map_review_racks`;

async function rls(knex, tabla) {
  await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${tabla}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  if (!(await knex.schema.withSchema(ESQ).hasTable('warehouse_map_reviews'))) {
    await knex.schema.withSchema(ESQ).createTable('warehouse_map_reviews', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('warehouse_id').notNullable();
      t.string('status', 12).notNullable().defaultTo('abierta');
      t.uuid('started_by').notNullable();
      t.timestamp('started_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('finished_by');
      t.timestamp('finished_at', { useTz: true });
      t.integer('racks_total');
      t.integer('racks_ok');
      t.integer('racks_faltan_etiquetas');
      t.integer('racks_no_existe');
      t.integer('racks_dados_de_baja');
      t.integer('fuera_del_mapa');
      t.string('fuera_del_mapa_nota', 500);
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.index(['tenant_id', 'warehouse_id', 'started_at'], 'idx_wh_map_reviews_wh');
      t.check(`?? IN ('abierta','terminada')`, ['status'], 'ck_wh_map_reviews_status');
      // Terminar es decir el resumen y quién: o están todos, o ninguno.
      t.check(
        `(status = 'abierta' AND finished_at IS NULL AND finished_by IS NULL)
          OR (status = 'terminada' AND finished_at IS NOT NULL AND finished_by IS NOT NULL
              AND racks_total IS NOT NULL AND fuera_del_mapa IS NOT NULL)`,
        [],
        'ck_wh_map_reviews_terminada',
      );
    });
    await knex.raw(`ALTER TABLE ${REV} ADD CONSTRAINT fk_wh_map_reviews_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${REV} ADD CONSTRAINT fk_wh_map_reviews_wh FOREIGN KEY (tenant_id, warehouse_id) REFERENCES ${ESQ}.warehouses(tenant_id, id) ON DELETE RESTRICT`);
    // Una sola revisión abierta por almacén: dos capitanes no revisan el mismo mapa en paralelo.
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_wh_map_reviews_una_abierta ON ${REV} (tenant_id, warehouse_id) WHERE status = 'abierta'`);
    await rls(knex, REV);
    await knex.raw(`COMMENT ON TABLE ${REV} IS 'ICR.Z0.2 Revision del mapa de ubicaciones contra el piso (cuenta fisica del capitan antes del corte). Una abierta por almacen; al terminar congela el resumen y quien.'`);
  }

  if (!(await knex.schema.withSchema(ESQ).hasTable('warehouse_map_review_racks'))) {
    await knex.schema.withSchema(ESQ).createTable('warehouse_map_review_racks', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('review_id').notNullable();
      t.string('rack_code', 4).notNullable();
      t.string('zona', 1).notNullable();
      t.string('pasillo', 2).notNullable();
      t.smallint('rack').notNullable();
      t.string('verdict', 20).notNullable();
      t.specificType('niveles_sin_etiqueta', 'smallint[]').notNullable().defaultTo(knex.raw(`'{}'::smallint[]`));
      t.uuid('checked_by').notNullable();
      t.timestamp('checked_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('deactivated_by');
      t.timestamp('deactivated_at', { useTz: true });
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.unique(['tenant_id', 'review_id', 'rack_code'], { indexName: 'ux_wh_map_review_racks_rack' });
      t.check(`?? IN ('ok','faltan_etiquetas','no_existe')`, ['verdict'], 'ck_wh_map_review_racks_verdict');
      // «Faltan etiquetas» dice cuáles; los otros dos no llevan niveles.
      t.check(`(verdict = 'faltan_etiquetas') = (cardinality(niveles_sin_etiqueta) > 0)`, [], 'ck_wh_map_review_racks_niveles');
      // Sólo se da de baja lo que se dijo que no existe.
      t.check(`deactivated_at IS NULL OR verdict = 'no_existe'`, [], 'ck_wh_map_review_racks_baja');
    });
    await knex.raw(`ALTER TABLE ${RACKS} ADD CONSTRAINT fk_wh_map_review_racks_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${RACKS} ADD CONSTRAINT fk_wh_map_review_racks_review FOREIGN KEY (review_id) REFERENCES ${REV}(id) ON DELETE CASCADE`);
    await rls(knex, RACKS);
    await knex.raw(`COMMENT ON TABLE ${RACKS} IS 'ICR.Z0.2 Veredicto de cada anaquel en una revision del mapa: ok (existe y tiene etiqueta en cada nivel), faltan_etiquetas (con los niveles), no_existe (y si se dio de baja desde aqui).'`);
  }

  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${REV} TO app_runtime`);
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${RACKS} TO app_runtime`);
  console.log(`[ICR.Z0.2] ${REV} y ${RACKS} listas.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. ⛔ Borra las revisiones: sólo en una base de pruebas. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS ${RACKS}`);
  await knex.raw(`DROP TABLE IF EXISTS ${REV}`);
};
