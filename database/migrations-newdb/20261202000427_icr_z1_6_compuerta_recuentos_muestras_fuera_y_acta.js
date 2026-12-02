'use strict';
/**
 * `[ICR.Z1.6]` + `[ICR.Z1.5]` + `[ICR.UI.1]` — **Las piezas que la compuerta del cuadre a cero
 * publicaba como NO MEDIDAS**, y el acta de cobertura.
 *
 * La compuerta (`libs/commercial/.../compuerta/compuerta.ts`) ya evalúa las cinco condiciones,
 * pero cuatro de sus entradas no existían en el modelo y salían `{ medido: false }`
 * (`PIEZAS_QUE_FALTAN` de `compuerta.sql.ts`). Con eso la compuerta nunca podía ponerse verde y el
 * acta no se podía firmar: el cero no se aplicaba nunca. Estas cuatro tablas son esas piezas, tal
 * como las propuso `PIEZAS_QUE_FALTAN`:
 *
 *  1. `inventory_count_recounts` — el recuento dirigido (condición 2: «pasan a cero» y «faltó en
 *     una de sus ubicaciones») y la revisión de un sobrante (condición 3, `list = 'sobrante'`), en
 *     UNA tabla: es el mismo acto (una persona distinta va y mira).
 *  2. `inventory_count_samples` — la muestra en dos sentidos por zona (condición 5, `[ICR.Z1.5]`):
 *     un renglón por cosa revisada; la zona se aprueba con 20 revisadas y no más de 2 diferencias.
 *  3. `inventory_count_out_of_route` — tránsito, camionetas de ruta y mercancía de terceros
 *     (condición 4), uno por folio y tipo.
 *  5. `inventory_count_supervisor_zones` — la zona de cada supervisor (el capitán ve todas).
 *  4. `inventory_count_coverage_acts` — el acta de cobertura: quién la firmó, cuándo, y la
 *     compuerta tal como estaba en ese instante (`gate` jsonb). Sin acta, el cero no se aplica.
 *
 * ── Lo medido antes (base local, sólo lectura) ──────────────────────────────────────────────
 *  · Ninguna de las cuatro existe (`to_regclass` NULL); la compuerta las declaraba NO MEDIDAS.
 *  · Es tabla real y no vista porque son datos PROPIOS (lo que una persona hizo y firmó), el caso
 *    que la regla 1 permite: no hay de dónde derivarlos.
 *
 * ⛔ No se aplica en prod desde aquí: una por una con `apply-one-migration-prod.js`.
 *
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const S = 'commercial';
const TABLAS = [
  'inventory_count_recounts',
  'inventory_count_samples',
  'inventory_count_out_of_route',
  'inventory_count_coverage_acts',
  'inventory_count_supervisor_zones',
];

/** tenant + audit, igual que el resto de las tablas del conteo. */
function base(t, knex) {
  t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
  t.uuid('tenant_id').notNullable();
  t.uuid('count_id').notNullable().references('id').inTable('commercial.inventory_counts').onDelete('CASCADE');
}
function auditoria(t, knex) {
  t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('created_by').nullable();
  t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  t.uuid('updated_by').nullable();
}

async function rls(knex, tabla) {
  const T = `${S}.${tabla}`;
  await knex.raw(`ALTER TABLE ${T} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${T} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${T}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${T}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${tabla}_tenant_id_composite ON ${T} (tenant_id, id)`);
  // ⛔⛔ Permisos con `has_table_privilege` (no `information_schema`, que no lista a `app_runtime`):
  // el espejo es `inventory_count_rack_state`, que es la tabla hermana del conteo.
  await knex.raw(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN SELECT rolname,
                      has_table_privilege(rolname, 'commercial.inventory_count_rack_state', 'SELECT') AS leer,
                      has_table_privilege(rolname, 'commercial.inventory_count_rack_state', 'INSERT') AS escribir
                 FROM pg_roles WHERE rolcanlogin
      LOOP
        IF r.leer THEN EXECUTE format('GRANT SELECT ON ${T} TO %I', r.rolname); END IF;
        IF r.escribir THEN EXECUTE format('GRANT INSERT, UPDATE, DELETE ON ${T} TO %I', r.rolname); END IF;
      END LOOP;
    END $$;
  `);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. Recuentos dirigidos y revisiones de sobrante ─────────────────────────────────────────
  if (!(await knex.schema.withSchema(S).hasTable('inventory_count_recounts'))) {
    await knex.schema.withSchema(S).createTable('inventory_count_recounts', (t) => {
      base(t, knex);
      t.uuid('item_id').notNullable().references('id').inTable('commercial.inventory_count_items').onDelete('CASCADE');
      t.uuid('product_id').nullable();
      // La ubicación (rack de `v_warehouse_racks` = `warehouse_bins.id`) donde se recontó.
      // ⭐ NULL = se buscó en TODA la tienda, que es un recuento válido para la compuerta.
      t.uuid('bin_id').nullable();
      t.string('list', 24).notNullable();
      t.string('result', 12).notNullable();
      // Quien FUE a recontar (no necesariamente quien lo registra: eso es `created_by`).
      t.uuid('recounted_by').notNullable();
      t.timestamp('recounted_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('note').nullable();
      auditoria(t, knex);
    });
  }
  await knex.raw(`
    ALTER TABLE ${S}.inventory_count_recounts DROP CONSTRAINT IF EXISTS ck_inv_recounts_list;
    ALTER TABLE ${S}.inventory_count_recounts ADD CONSTRAINT ck_inv_recounts_list
      CHECK (list IN ('pasan_a_cero','falto_en_una_ubicacion','negativo_sin_contar','sobrante'));
    ALTER TABLE ${S}.inventory_count_recounts DROP CONSTRAINT IF EXISTS ck_inv_recounts_result;
    ALTER TABLE ${S}.inventory_count_recounts ADD CONSTRAINT ck_inv_recounts_result
      CHECK (result IN ('encontrado','no_esta'));
  `);
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_inv_recounts_folio ON ${S}.inventory_count_recounts (tenant_id, count_id, item_id)`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.inventory_count_recounts IS '[ICR.Z1.6] Recuento dirigido antes del cero (list pasan_a_cero / falto_en_una_ubicacion) y revisión de sobrante (list sobrante). bin_id NULL = se buscó en toda la tienda. recounted_by = quien fue; created_by = quien lo registró. La compuerta sólo lo cuenta si recounted_by NO contó ese producto.'`,
  );

  // ── 2. Muestra en dos sentidos por zona ([ICR.Z1.5]) ────────────────────────────────────────
  if (!(await knex.schema.withSchema(S).hasTable('inventory_count_samples'))) {
    await knex.schema.withSchema(S).createTable('inventory_count_samples', (t) => {
      base(t, knex);
      // `T` tienda · `B` bodega · `-` sin zona: la misma llave que usa la compuerta.
      t.string('zona', 8).notNullable();
      // Una zona que falla se recuenta entera y se vuelve a muestrear: ronda nueva.
      t.smallint('sample_round').notNullable().defaultTo(1);
      // Cuántos renglones tenía la muestra propuesta (20, o menos si la zona no da para más).
      t.smallint('sample_size').notNullable().defaultTo(20);
      t.string('direction', 24).notNullable();
      t.string('chosen_by', 12).notNullable();
      t.uuid('bin_id').nullable();
      t.uuid('item_id').nullable();
      // Lo que la persona VIO («¿está en el anaquel?»), sin saber si se capturó: la muestra es ciega.
      t.boolean('seen_on_shelf').nullable();
      // Si coincide con la captura: lo calcula el servidor, no la persona.
      t.boolean('matches').notNullable();
      t.text('note').nullable();
      t.uuid('checked_by').notNullable();
      t.timestamp('checked_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      auditoria(t, knex);
    });
  }
  await knex.raw(`
    ALTER TABLE ${S}.inventory_count_samples DROP CONSTRAINT IF EXISTS ck_inv_samples_direction;
    ALTER TABLE ${S}.inventory_count_samples ADD CONSTRAINT ck_inv_samples_direction
      CHECK (direction IN ('anaquel_a_captura','captura_a_anaquel'));
    ALTER TABLE ${S}.inventory_count_samples DROP CONSTRAINT IF EXISTS ck_inv_samples_chosen_by;
    ALTER TABLE ${S}.inventory_count_samples ADD CONSTRAINT ck_inv_samples_chosen_by
      CHECK (chosen_by IN ('azar','dirigida'));
    ALTER TABLE ${S}.inventory_count_samples DROP CONSTRAINT IF EXISTS ck_inv_samples_round;
    ALTER TABLE ${S}.inventory_count_samples ADD CONSTRAINT ck_inv_samples_round CHECK (sample_round BETWEEN 1 AND 20);
  `);
  // Volver a guardar el mismo renglón corrige su resultado, no lo duplica.
  await knex.raw(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_samples_renglon
      ON ${S}.inventory_count_samples (tenant_id, count_id, zona, sample_round, direction, bin_id, item_id) NULLS NOT DISTINCT`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.inventory_count_samples IS '[ICR.Z1.5] Muestra en dos sentidos por zona (anaquel→captura y captura→anaquel), mitad al azar y mitad dirigida. Una zona se aprueba con todos los renglones de su muestra (20, o sample_size si la zona no da para más) revisados en su última ronda y no más de 2 que no coinciden; con más de 2 falla y se recuenta entera (ronda nueva).'`,
  );

  // ── 3. Fuera de recorrido ───────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(S).hasTable('inventory_count_out_of_route'))) {
    await knex.schema.withSchema(S).createTable('inventory_count_out_of_route', (t) => {
      base(t, knex);
      t.string('kind', 12).notNullable();
      t.text('note').notNullable();
      t.specificType('evidence', 'text[]').notNullable().defaultTo(knex.raw(`'{}'::text[]`));
      t.uuid('declared_by').notNullable();
      t.timestamp('declared_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      auditoria(t, knex);
    });
  }
  await knex.raw(`
    ALTER TABLE ${S}.inventory_count_out_of_route DROP CONSTRAINT IF EXISTS ck_inv_out_of_route_kind;
    ALTER TABLE ${S}.inventory_count_out_of_route ADD CONSTRAINT ck_inv_out_of_route_kind
      CHECK (kind IN ('transito','camionetas','terceros'));
    ALTER TABLE ${S}.inventory_count_out_of_route DROP CONSTRAINT IF EXISTS ck_inv_out_of_route_note;
    ALTER TABLE ${S}.inventory_count_out_of_route ADD CONSTRAINT ck_inv_out_of_route_note
      CHECK (length(btrim(note)) >= 3);
  `);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_out_of_route ON ${S}.inventory_count_out_of_route (tenant_id, count_id, kind)`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.inventory_count_out_of_route IS '[ICR.Z1.6] Lo que está fuera del recorrido, declarado antes del cero: tránsito, camionetas de ruta y mercancía de terceros. Uno por folio y tipo; «no hay» también se declara, con nota.'`,
  );

  // ── 4. El acta de cobertura ─────────────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(S).hasTable('inventory_count_coverage_acts'))) {
    await knex.schema.withSchema(S).createTable('inventory_count_coverage_acts', (t) => {
      base(t, knex);
      // La vuelta en que se firmó: hay un acta por vuelta («acta de cobertura, vuelta 1 y vuelta 2»).
      t.smallint('pass').notNullable().defaultTo(1);
      t.uuid('signed_by').notNullable();
      t.timestamp('signed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      // La hora de la lectura de la compuerta con la que se firmó (ICR.UI.3: del mismo instante).
      t.timestamp('read_at', { useTz: true }).notNullable();
      t.jsonb('gate').notNullable();
      auditoria(t, knex);
    });
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_inv_coverage_acts_folio ON ${S}.inventory_count_coverage_acts (tenant_id, count_id, signed_at DESC)`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.inventory_count_coverage_acts IS '[ICR.UI.1] Acta de cobertura del cuadre a cero: la firma la persona con su sesión, sólo con la compuerta verde en ese instante (se revalida en el servidor). gate = la compuerta tal como estaba al firmar. Sin acta, un folio total no pasa a revisión.'`,
  );

  // ── 5. La zona de cada supervisor (decisión del PM, 2026-12-02) ─────────────────────────────
  // El supervisor ve SÓLO su zona; el capitán ve todas y la reparte. Sin fila = sin zona asignada:
  // ve todo, con el aviso dicho (no se inventa una zona).
  if (!(await knex.schema.withSchema(S).hasTable('inventory_count_supervisor_zones'))) {
    await knex.schema.withSchema(S).createTable('inventory_count_supervisor_zones', (t) => {
      base(t, knex);
      t.uuid('user_id').notNullable();
      // `T` tienda · `B` bodega · `-` sin zona: la misma llave que la compuerta.
      t.string('zona', 8).notNullable();
      auditoria(t, knex);
    });
  }
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_supervisor_zones ON ${S}.inventory_count_supervisor_zones (tenant_id, count_id, user_id, zona)`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.inventory_count_supervisor_zones IS '[ICR.Z1.6] Qué zona del mapa supervisa cada supervisor del folio. La llena el capitán en «Asignar». Sin fila, el supervisor ve todo con el aviso «sin zona asignada».'`,
  );

  for (const t of TABLAS) await rls(knex, t);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  for (const t of [...TABLAS].reverse()) await knex.raw(`DROP TABLE IF EXISTS ${S}.${t}`);
};
