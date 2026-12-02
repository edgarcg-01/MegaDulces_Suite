'use strict';
/**
 * `[ICR.Z1.16]` — **Ayuda automática por niveles** (decisión 22 del PM, pregunta de Edgar del 2-dic:
 * *«¿qué pasa cuando hay gente libre y sólo quedan anaqueles tomados?»*).
 *
 * Hasta hoy la persona veía «No quedan racks libres» y se quedaba parada: el servidor sabía «unirse»
 * al rack entero, pero eso no reparte NADA (los dos cuentan donde quieren y se pisan). La regla nueva:
 * cuando a alguien no le queda anaquel libre de ninguna vuelta, la cola le asigna sola la **mitad
 * superior de los niveles pendientes** del anaquel tomado con más niveles por contar (mínimo 2). Cada
 * nivel tiene UN dueño; el anaquel se cierra cuando todos sus niveles están cerrados.
 *
 * ── Lo que agrega (todo aditivo) ────────────────────────────────────────────────────────────
 *
 *  1. `commercial.inventory_count_level_owner`: el DUEÑO de cada nivel de un anaquel que se partió,
 *     por folio, vuelta y nivel, desde cuándo y quién se lo cedió. ⭐ Sólo tiene filas un anaquel que
 *     se partió: sin filas, el dueño de todos sus niveles es quien tiene el anaquel (como hasta hoy).
 *     `closed_at`/`closed_by` = el dueño ya cerró ese nivel («Terminé» de su parte).
 *  2. `commercial.inventory_count_waiting_counter`: quien pidió trabajo y ya no había anaquel que
 *     partir (pasa a recontador). Lo lee «Atiende ahora» del supervisor; deja de estar en espera en
 *     cuanto tiene un anaquel o niveles abiertos (se deriva al leer, no se «resuelve» a mano).
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · Yurécuaro (plan §18.3, 2026-12-01): 324 ubicaciones activas en 56 racks → 5.8 niveles por rack
 *    en promedio: casi todo anaquel tomado tiene 2+ niveles que repartir.
 *  · Hoy la cola no tiene ninguna fila de esto (las tablas no existían).
 *
 * ── Seguridad y orden ───────────────────────────────────────────────────────────────────────
 * Tablas nuevas, sin tocar las existentes: la API desplegada no las lee y sigue igual. ⛔ Al revés sí
 * rompe: el código de `[ICR.Z1.16]` las LEE en «Dame el siguiente», «Terminé» y en cada captura con
 * nivel; sin esta migración esas tres rutas dan 500. Va DESPUÉS de `20261202005143` (H: niveles).
 *
 * Idempotente. tenant_id + audit + RLS forzado; grant sin DELETE.
 *
 * @param { import("knex").Knex } knex
 */

const ESQ = 'commercial';
const DUENOS = `${ESQ}.inventory_count_level_owner`;
const ESPERA = `${ESQ}.inventory_count_waiting_counter`;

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

  // ── 1. El dueño de cada nivel de un anaquel partido ──────────────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_count_level_owner'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_count_level_owner', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.smallint('pass').notNullable();
      t.uuid('aisle_id').notNullable();
      t.uuid('bin_id').notNullable();
      t.uuid('owner_user_id').notNullable();
      /** Quién tenía el nivel antes de partirlo. NULL = el nivel se quedó con quien ya lo tenía. */
      t.uuid('given_by_user_id');
      t.timestamp('since', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('closed_at', { useTz: true });
      t.uuid('closed_by');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.unique(['tenant_id', 'count_id', 'bin_id', 'pass'], { indexName: 'commercial_inv_level_owner_unica' });
      t.index(['count_id', 'aisle_id', 'pass'], 'idx_inv_level_owner_rack');
      t.check('?? BETWEEN 1 AND 3', ['pass'], 'ck_inv_level_owner_pass');
    });
    await knex.raw(`CREATE INDEX IF NOT EXISTS idx_inv_level_owner_abiertos ON ${DUENOS} (count_id, owner_user_id) WHERE closed_at IS NULL`);
    await knex.raw(`ALTER TABLE ${DUENOS} ADD CONSTRAINT ck_inv_level_owner_cierre CHECK ((closed_at IS NULL) = (closed_by IS NULL))`);
    await knex.raw(`ALTER TABLE ${DUENOS} ADD CONSTRAINT fk_inv_level_owner_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${DUENOS} ADD CONSTRAINT fk_inv_level_owner_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${DUENOS} ADD CONSTRAINT fk_inv_level_owner_rack FOREIGN KEY (aisle_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${DUENOS} ADD CONSTRAINT fk_inv_level_owner_bin FOREIGN KEY (bin_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE CASCADE`);
    await rls(knex, DUENOS);
    await knex.raw(`COMMENT ON TABLE ${DUENOS} IS 'ICR.Z1.16 Dueno de cada nivel de un anaquel que la cola partio para dar ayuda (decision 22). Sin filas para un anaquel = todos sus niveles son de quien lo tiene. closed_at = el dueno ya cerro ese nivel.'`);
  }
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${DUENOS} TO app_runtime`);

  // ── 2. Quien quedó sin nada que partir (pasa a recontador) ───────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_count_waiting_counter'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_count_waiting_counter', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.uuid('user_id').notNullable();
      t.timestamp('since', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.unique(['tenant_id', 'count_id', 'user_id'], { indexName: 'commercial_inv_waiting_counter_unica' });
    });
    await knex.raw(`ALTER TABLE ${ESPERA} ADD CONSTRAINT fk_inv_waiting_counter_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${ESPERA} ADD CONSTRAINT fk_inv_waiting_counter_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await rls(knex, ESPERA);
    await knex.raw(`COMMENT ON TABLE ${ESPERA} IS 'ICR.Z1.16 Persona que pidio trabajo cuando ya no quedaba anaquel con 2 o mas niveles pendientes: pasa a recontador. Esta en espera mientras no tenga anaquel ni niveles abiertos (se deriva al leer).'`);
  }
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${ESPERA} TO app_runtime`);

  console.log(`[ICR.Z1.16] ${DUENOS} y ${ESPERA} listas (vacías: ningún anaquel se ha partido todavía).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS ${ESPERA}`);
  await knex.raw(`DROP TABLE IF EXISTS ${DUENOS}`);
};
