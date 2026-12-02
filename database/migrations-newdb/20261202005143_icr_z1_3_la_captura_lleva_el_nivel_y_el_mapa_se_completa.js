'use strict';
/**
 * `[ICR.Z1.3]` + `[ICR.Z0.8]` — **La captura lleva el NIVEL, y el conteo completa el mapa.**
 *
 * Edgar, 2026-12-02: *«el inventario sí por rack, pero que el contador nos diga en qué nivel está:
 * primero se lee la etiqueta del rack con nivel, cuenta, termina y lee la etiqueta del nivel 2, y
 * cuenta, y así hasta terminar los niveles del rack»*. El rack sigue siendo la unidad de reparto (un
 * dueño por rack y vuelta); el NIVEL es un atributo de cada captura, y con él el conteo sabe en qué
 * repisa estaba cada producto — que es lo que el mapa de ubicaciones de UB necesita y nadie captura.
 *
 * ── Lo que agrega (todo aditivo, nada se reescribe) ─────────────────────────────────────────
 *
 *  1. `commercial.inventory_count_scan_log.bin_id` uuid NULL → `warehouse_bins(id)`: el nivel
 *     (`warehouse_bins` de ese rack) donde se capturó. ⭐ NULL = como hasta hoy (pantalla vieja o
 *     el montón «sin rack»): nada se reinterpreta. La identidad de la captura (renglón, rack,
 *     persona, vuelta) NO cambia de grano: el nivel no entra en la suma ni en el reemplazo.
 *     `ON DELETE SET NULL`: dar de baja una ubicación no puede borrar una captura.
 *  2. `commercial.inventory_count_level_state` (tabla nueva): el nivel que se declaró **vacío** al
 *     cerrar el rack («Nivel 4: ¿vacío?» → «Vacío»), por folio, rack, vuelta y nivel, con quién y
 *     cuándo. Un rack no se cierra con un nivel sin visitar y sin declarar.
 *  3. `commercial.bin_assignments.origin` / `origin_count_id` / `removed_by_count_id` (NULL): de dónde
 *     salió una asignación (`encontrado_en_conteo` + el folio) y qué folio la quitó (la quita la
 *     aprueba el supervisor por rack; nunca sola). NULL = capturada a mano en UB, como hasta hoy.
 *
 * ── Lo medido antes ─────────────────────────────────────────────────────────────────────────
 *  · Yurécuaro (2026-12-01, plan §18.3): 324 ubicaciones activas en 56 racks; 1,542 de 2,029
 *    productos con existencia (76 %) tienen ubicación, 487 no; 71 ubicaciones sin ningún producto.
 *  · `inventory_count_scan_log`: ninguna fila trae nivel (la columna no existía).
 *
 * ── Seguridad y orden ───────────────────────────────────────────────────────────────────────
 * Columnas nuevas nullable y sin valor por defecto: no reescriben la tabla. La API desplegada no
 * las manda y sigue igual. ⛔ Al revés sí rompe: el código de `[ICR.Z1.3]` LEE `bin_id` al cerrar
 * cada rack y la tabla de niveles al pedir rack, así que esta migración va ANTES de soltarlo, o
 * «Dame el siguiente» / «Terminé» dan 500 y cada captura con nivel también.
 *
 * Idempotente. Tabla nueva con tenant_id + audit + RLS forzado; grant sin DELETE.
 *
 * @param { import("knex").Knex } knex
 */

const ESQ = 'commercial';
const LOG = `${ESQ}.inventory_count_scan_log`;
const NIVELES = `${ESQ}.inventory_count_level_state`;
const ASIG = `${ESQ}.bin_assignments`;

async function existeConstraint(knex, nombre, tabla) {
  const { rows } = await knex.raw(
    `SELECT 1 FROM pg_constraint WHERE conname = ? AND conrelid = ?::regclass`,
    [nombre, tabla],
  );
  return rows.length > 0;
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El nivel de la captura ────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasColumn('inventory_count_scan_log', 'bin_id'))) {
    await knex.raw(`ALTER TABLE ${LOG} ADD COLUMN bin_id uuid`);
    // ⛔ `COMMENT ON` pide un LITERAL sin comillas simples adentro (así falló ICR.M44 en prod).
    await knex.raw(`COMMENT ON COLUMN ${LOG}.bin_id IS 'ICR.Z1.3 El nivel (warehouse_bins del rack aisle_id) donde se capturo. NULL = sin nivel (pantalla vieja o monton sin rack). Atributo de la captura: NO entra en su identidad (renglon, rack, persona, vuelta).'`);
  }
  if (!(await existeConstraint(knex, 'inventory_count_scan_log_bin_fk', LOG))) {
    // NOT VALID: todas las filas existentes traen NULL; no hace falta recorrer la bitácora.
    await knex.raw(
      `ALTER TABLE ${LOG} ADD CONSTRAINT inventory_count_scan_log_bin_fk
         FOREIGN KEY (bin_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE SET NULL NOT VALID`,
    );
  }
  // `[ICR.Z1.3]` La HORA DEL TELÉFONO de la captura (la cola sin red ya la manda como `captured_at`):
  // `applied_at` es cuándo llegó al servidor, que sin señal puede ser una hora después. Con ésta,
  // «detenido» se mide con la hora real del conteo. NULL = pantalla vieja o un valor inválido.
  if (!(await knex.schema.withSchema(ESQ).hasColumn('inventory_count_scan_log', 'client_captured_at'))) {
    await knex.raw(`ALTER TABLE ${LOG} ADD COLUMN client_captured_at timestamptz`);
    await knex.raw(`COMMENT ON COLUMN ${LOG}.client_captured_at IS 'ICR.Z1.3 Hora del telefono en que se capturo (captured_at de la cola sin red). applied_at es cuando llego al servidor. NULL = no la mando o era invalida.'`);
  }
  await knex.raw(
    `CREATE INDEX IF NOT EXISTS idx_inv_scanlog_count_bin ON ${LOG} (count_id, bin_id) WHERE bin_id IS NOT NULL`,
  );

  // ── 2. Los niveles declarados vacíos ─────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_count_level_state'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_count_level_state', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.uuid('aisle_id').notNullable();
      t.smallint('pass').notNullable();
      t.uuid('bin_id').notNullable();
      t.boolean('empty').notNullable().defaultTo(true);
      t.uuid('declared_by').notNullable();
      t.timestamp('declared_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.unique(['tenant_id', 'count_id', 'bin_id', 'pass'], { indexName: 'commercial_inv_level_state_unica' });
      t.index(['count_id', 'aisle_id', 'pass'], 'idx_inv_level_state_rack');
      t.check('?? BETWEEN 1 AND 3', ['pass'], 'ck_inv_level_state_pass');
    });
    await knex.raw(`ALTER TABLE ${NIVELES} ADD CONSTRAINT fk_inv_level_state_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${NIVELES} ADD CONSTRAINT fk_inv_level_state_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${NIVELES} ADD CONSTRAINT fk_inv_level_state_rack FOREIGN KEY (aisle_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${NIVELES} ADD CONSTRAINT fk_inv_level_state_bin FOREIGN KEY (bin_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${NIVELES} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${NIVELES} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${NIVELES}`);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON ${NIVELES}
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`COMMENT ON TABLE ${NIVELES} IS 'ICR.Z1.3 Un nivel de un rack que la persona declaro VACIO al cerrar el rack, por folio y vuelta. Un nivel sin captura y sin fila aqui no se visito: el rack no se cierra. empty = true siempre (false queda para una correccion futura).'`);
  }
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${NIVELES} TO app_runtime`);

  // ── 3. El origen de una asignación del mapa ──────────────────────────────────────────────
  for (const [col, tipo, nota] of [
    ['origin', 'varchar(30)', 'ICR.Z0.8 De donde salio la asignacion: encontrado_en_conteo (la agrego el conteo). NULL = capturada a mano en UB.'],
    ['origin_count_id', 'uuid', 'ICR.Z0.8 El folio de conteo que la encontro (con origin = encontrado_en_conteo).'],
    ['removed_by_count_id', 'uuid', 'ICR.Z0.8 El folio de conteo cuya propuesta de quitar aprobo el supervisor (va con deleted_at y deleted_by).'],
  ]) {
    if (!(await knex.schema.withSchema(ESQ).hasColumn('bin_assignments', col))) {
      await knex.raw(`ALTER TABLE ${ASIG} ADD COLUMN ${col} ${tipo}`);
      await knex.raw(`COMMENT ON COLUMN ${ASIG}.${col} IS '${nota}'`);
    }
  }
  if (!(await existeConstraint(knex, 'ck_bin_assignments_origin', ASIG))) {
    await knex.raw(
      `ALTER TABLE ${ASIG} ADD CONSTRAINT ck_bin_assignments_origin CHECK (
         origin IS NULL OR (origin = 'encontrado_en_conteo' AND origin_count_id IS NOT NULL))`,
    );
  }

  // ── 4. «Lo cuenta otro» (simulación del 2-dic) ───────────────────────────────────────────
  // La cola puede darle el SEGUNDO conteo de un anaquel a quien contó en el primero, en otro
  // anaquel, un producto que también vive aquí. Su captura no puede entrar (segregación por
  // vuelta), pero el contador no se bloquea: el par (producto, anaquel, vuelta) queda aquí para
  // que lo cuente otra persona y lo vean la compuerta y «Atiende ahora».
  if (!(await knex.schema.withSchema(ESQ).hasTable('inventory_count_needs_other_counter'))) {
    await knex.schema.withSchema(ESQ).createTable('inventory_count_needs_other_counter', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable();
      t.uuid('item_id').notNullable();
      t.uuid('product_id');
      t.uuid('aisle_id').notNullable();
      t.smallint('pass').notNullable();
      t.uuid('bin_id');
      t.uuid('reported_by').notNullable();
      t.timestamp('reported_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.primary(['id']);
      t.unique(['tenant_id', 'count_id', 'item_id', 'aisle_id', 'pass'], { indexName: 'commercial_inv_other_counter_unica' });
      t.index(['count_id', 'pass'], 'idx_inv_other_counter_count');
    });
    const OTRO = `${ESQ}.inventory_count_needs_other_counter`;
    await knex.raw(`ALTER TABLE ${OTRO} ADD CONSTRAINT fk_inv_other_counter_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${OTRO} ADD CONSTRAINT fk_inv_other_counter_count FOREIGN KEY (count_id) REFERENCES ${ESQ}.inventory_counts(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${OTRO} ADD CONSTRAINT fk_inv_other_counter_item FOREIGN KEY (item_id) REFERENCES ${ESQ}.inventory_count_items(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${OTRO} ADD CONSTRAINT fk_inv_other_counter_rack FOREIGN KEY (aisle_id) REFERENCES ${ESQ}.warehouse_bins(id) ON DELETE CASCADE`);
    await knex.raw(`ALTER TABLE ${OTRO} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${OTRO} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${OTRO}`);
    await knex.raw(`
      CREATE POLICY tenant_isolation ON ${OTRO}
        USING (tenant_id = public.current_tenant_id())
        WITH CHECK (tenant_id = public.current_tenant_id())`);
    await knex.raw(`COMMENT ON TABLE ${OTRO} IS 'ICR.Z1.3 Producto que la cola le dio a contar (segundo conteo) a quien ya lo conto en el primero, en otro anaquel. No se le bloquea: el par (producto, anaquel, vuelta) queda aqui para que lo cuente otra persona. Pendiente mientras no haya captura viva de otra persona en ese anaquel y vuelta.'`);
  }
  await knex.raw(`GRANT SELECT, INSERT ON ${ESQ}.inventory_count_needs_other_counter TO app_runtime`);

  const [{ n }] = (await knex.raw(`SELECT count(*)::int AS n FROM ${LOG}`)).rows;
  console.log(`[ICR.Z1.3] ${LOG}.bin_id (nullable): ${n} captura(s) existentes quedan sin nivel, como fueron capturadas.`);
  console.log(`[ICR.Z1.3] ${NIVELES} lista · [ICR.Z0.8] ${ASIG}.origin/origin_count_id/removed_by_count_id (nullable).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${ASIG} DROP CONSTRAINT IF EXISTS ck_bin_assignments_origin`);
  await knex.raw(`ALTER TABLE ${ASIG} DROP COLUMN IF EXISTS removed_by_count_id`);
  await knex.raw(`ALTER TABLE ${ASIG} DROP COLUMN IF EXISTS origin_count_id`);
  await knex.raw(`ALTER TABLE ${ASIG} DROP COLUMN IF EXISTS origin`);
  await knex.raw(`DROP TABLE IF EXISTS ${ESQ}.inventory_count_needs_other_counter`);
  await knex.raw(`DROP TABLE IF EXISTS ${NIVELES}`);
  await knex.raw(`DROP INDEX IF EXISTS ${ESQ}.idx_inv_scanlog_count_bin`);
  await knex.raw(`ALTER TABLE ${LOG} DROP CONSTRAINT IF EXISTS inventory_count_scan_log_bin_fk`);
  await knex.raw(`ALTER TABLE ${LOG} DROP COLUMN IF EXISTS client_captured_at`);
  await knex.raw(`ALTER TABLE ${LOG} DROP COLUMN IF EXISTS bin_id`);
};
