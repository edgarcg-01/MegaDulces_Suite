'use strict';
/**
 * `[ICR.13+13.O6.C0]` — **La estructura del Inventario 13+13 en la base.** El modelo ejecutable
 * (`libs/commercial/src/lib/commercial-inventory/trece-mas-trece/`, 29 pruebas) ya dice qué pasa; esto
 * le da dónde quedar escrito, EXTENDIENDO lo que existe (regla 2: no se copia una tabla) y dejando que
 * la base niegue lo que el método prohíbe (las reglas 5 y 8 de la especificación, como CHECK).
 *
 * ── Qué cambia y por qué ────────────────────────────────────────────────────────────────────
 *  1. `inventory_counts` — el método del folio (`dos_vueltas` = lo de hoy, por omisión; `trece_mas_trece`),
 *     los parámetros congelados al abrir (D-F2/D-F3/D-F6/D-F10: un cambio de parámetros no altera un folio
 *     en curso), la SEMILLA registrada del sorteo (la muestra se puede repetir y auditar) y la pausa del
 *     alto temprano. Un folio 13+13 es de UNA vuelta ciega: `blind_double_count` no puede ser true.
 *  2. `inventory_count_recounts` — ya es «la lista de recuentos» (pasan a cero, faltó en una ubicación,
 *     negativo sin contar, sobrante). Pasa a ser también la COLA de recuento ciego del 13+13: dirigido,
 *     tercer conteo, búsqueda, muestra, recuento completo, escalamiento, anaquel y barrido (+ los hallazgos
 *     del barrido). Una tarea nace PENDIENTE —sin resultado ni persona—, así que `result`, `recounted_by` e
 *     `item_id` dejan de ser NOT NULL en la columna y lo siguen siendo, por CHECK, en las cuatro listas de
 *     hoy: ningún camino que ya inserta cambia (regla 14, recorrido el 2026-12-04: hay UN camino de
 *     producción, `compuerta.service.ts` «registrar recuento», y uno de prueba, `indicadores.it.spec.ts`;
 *     los dos son de esas listas y siempre mandan item_id, result y recounted_by).
 *     ⛔ Regla 5 («nadie recuenta lo suyo») queda en la base: quien toma o hace la tarea no puede estar en
 *     `excluded_user_ids`.
 *  3. `inventory_count_coverage_acts` — el acta del 13+13: las cinco condiciones, la exactitud (cota
 *     inferior de Wilson) contra su meta, y la firma. ⛔ Regla 8 en la base: un acta «cumple» exige las
 *     cinco medidas y cumplidas y la exactitud medida sobre la meta; una forzada exige motivo (≥ 10).
 *  4. `inventory_count_assignments` — el rol `recounter` (recontadores de fuera, §2 de la especificación) y
 *     `work_finished_at`: cuándo la cola dio por terminado al contador. Es el único hecho del conteo que no
 *     queda en otra tabla, y de él sale cuándo se sortea su muestra (el reconciliador lo lee, C1).
 *  5. NUEVA `inventory_count_book_views` — quién vio el teórico (Kepler) de qué producto. Es dato propio
 *     (no existe en ningún lado) y es lo único que permite probar la regla 6 («el recontador no vio el
 *     teórico»): sin el registro, «ciego» es una promesa.
 *
 * ── Lo medido antes (sólo lectura, base de pruebas local) ───────────────────────────────────
 *  · `inventory_count_recounts`: result, recounted_by, recounted_at e item_id NOT NULL; list con CHECK de
 *    4 valores (`ck_inv_recounts_list`). Lectores: compuerta (todas las filas del folio), indicadores
 *    (filtran `list='pasan_a_cero'`), rastro (por renglón) e informe (cuentan encontrado / no_esta). Las
 *    filas del 13+13 llevan `result` sólo en la búsqueda (encontrado / no_esta), así que el informe sigue
 *    contando lo mismo para los folios de hoy.
 *  · `inventory_count_assignments.assignment_role`: CHECK ('counter','supervisor').
 *
 * ⚠️ Sólo agrega columnas NULL (o NOT NULL con DEFAULT), relaja tres NOT NULL que se reponen por CHECK
 *    en las listas de hoy, y crea una tabla: compatible con la API desplegada (no exige nada que no mande).
 * Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const S = 'commercial';
const LEGADO = ['pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante'];
const TAREAS_13 = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo'];
/** Las tareas que, hechas, dejan una cantidad (el barrido padre no: sus hallazgos sí). */
const CON_CANTIDAD = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido_hallazgo'];
/**
 * Las cinco condiciones: un arreglo de 5. ⛔ Cada CHECK se escribe para que NUNCA dé NULL (un NULL hace pasar el
 * CHECK): `IS NOT NULL` explícito, y el largo sólo se pide de un arreglo (jsonb_array_length truena con otra cosa).
 */
const CINCO = "(conditions IS NOT NULL AND CASE WHEN jsonb_typeof(conditions) = 'array' THEN jsonb_array_length(conditions) = 5 ELSE false END)";
const lista = (xs) => xs.map((x) => `'${x}'`).join(',');

async function agregar(knex, tabla, columna, ddl) {
  if (!(await knex.schema.withSchema(S).hasColumn(tabla, columna))) await knex.raw(`ALTER TABLE ${S}.${tabla} ADD COLUMN ${columna} ${ddl}`);
}
async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${S}.${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${S}.${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El folio ──────────────────────────────────────────────────────────────────────────────
  await agregar(knex, 'inventory_counts', 'method', `varchar(20) NOT NULL DEFAULT 'dos_vueltas'`);
  await agregar(knex, 'inventory_counts', 'method_params', 'jsonb NULL');
  await agregar(knex, 'inventory_counts', 'sample_seed', 'text NULL');
  await agregar(knex, 'inventory_counts', 'paused_until', 'timestamptz NULL');
  await agregar(knex, 'inventory_counts', 'paused_reason', 'text NULL');
  await check(knex, 'inventory_counts', 'ck_inv_counts_method', `method IN ('dos_vueltas','trece_mas_trece')`);
  await check(
    knex,
    'inventory_counts',
    'ck_inv_counts_13_13',
    `method <> 'trece_mas_trece' OR (blind_double_count IS NOT TRUE AND method_params IS NOT NULL AND jsonb_typeof(method_params) = 'object'
       AND sample_seed IS NOT NULL AND length(btrim(sample_seed)) > 0)`,
  );
  await check(knex, 'inventory_counts', 'ck_inv_counts_pausa', `paused_until IS NULL OR (paused_reason IS NOT NULL AND length(btrim(paused_reason)) >= 3)`);
  await knex.raw(
    `COMMENT ON COLUMN ${S}.inventory_counts.method IS '[ICR.13+13] dos_vueltas = doble conteo ciego por rack (lo de antes); trece_mas_trece = una vuelta ciega, reparto contra Kepler, recuento dirigido y muestra 13+13 por contador (especificación §2).'`,
  );
  await knex.raw(`COMMENT ON COLUMN ${S}.inventory_counts.sample_seed IS '[ICR.13+13] Semilla registrada del sorteo de la muestra: con ella la muestra se repite idéntica (auditoría).'`);

  // ── 2. La cola de recuento ciego ────────────────────────────────────────────────────────────
  const R = 'inventory_count_recounts';
  await agregar(knex, R, 'status', 'varchar(12) NULL');
  await agregar(knex, R, 'quantity', 'numeric(14,3) NULL');
  await agregar(knex, R, 'excluded_user_ids', 'uuid[] NULL');
  await agregar(knex, R, 'reviewed_user_id', 'uuid NULL');
  await agregar(knex, R, 'sample_round', 'smallint NULL');
  await agregar(knex, R, 'aisle_id', 'uuid NULL');
  await agregar(knex, R, 'taken_by', 'uuid NULL');
  await agregar(knex, R, 'taken_at', 'timestamptz NULL');
  await agregar(knex, R, 'cancel_reason', 'text NULL');
  await agregar(knex, R, 'parent_id', `uuid NULL REFERENCES ${S}.${R}(id) ON DELETE CASCADE`);
  // Los NOT NULL de las listas de hoy pasan a CHECK (abajo) ANTES de soltarlos: nunca hay un instante sin la regla.
  await check(knex, R, 'ck_inv_recounts_legado', `list NOT IN (${lista(LEGADO)}) OR (result IS NOT NULL AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL AND item_id IS NOT NULL)`);
  for (const c of ['result', 'recounted_by', 'recounted_at', 'item_id']) await knex.raw(`ALTER TABLE ${S}.${R} ALTER COLUMN ${c} DROP NOT NULL`);
  await check(knex, R, 'ck_inv_recounts_list', `list IN (${lista([...LEGADO, ...TAREAS_13])})`);
  await check(knex, R, 'ck_inv_recounts_status', `status IS NULL OR status IN ('pendiente','tomada','hecha','cancelada')`);
  await check(knex, R, 'ck_inv_recounts_13_status', `list IN (${lista(LEGADO)}) OR status IS NOT NULL`);
  await check(knex, R, 'ck_inv_recounts_13_tomada', `status IS DISTINCT FROM 'tomada' OR (taken_by IS NOT NULL AND taken_at IS NOT NULL)`);
  await check(knex, R, 'ck_inv_recounts_13_hecha', `status IS DISTINCT FROM 'hecha' OR (recounted_by IS NOT NULL AND recounted_at IS NOT NULL)`);
  await check(knex, R, 'ck_inv_recounts_13_cancelada', `status IS DISTINCT FROM 'cancelada' OR (cancel_reason IS NOT NULL AND length(btrim(cancel_reason)) >= 3)`);
  await check(knex, R, 'ck_inv_recounts_13_cantidad', `list NOT IN (${lista(CON_CANTIDAD)}) OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL`);
  await check(knex, R, 'ck_inv_recounts_13_cantidad_pos', `quantity IS NULL OR quantity >= 0`);
  // ⛔ Regla 5: nadie toma ni hace un recuento de lo que contó.
  await check(
    knex,
    R,
    'ck_inv_recounts_13_ciego',
    `NOT COALESCE(taken_by = ANY(excluded_user_ids), false) AND NOT COALESCE(recounted_by = ANY(excluded_user_ids), false)`,
  );
  await check(
    knex,
    R,
    'ck_inv_recounts_13_forma',
    // ⭐ En las tareas de RENGLÓN, `item_id` NULL = el nivel que una persona declaró vacío: también es un renglón
    // suyo y la muestra puede caer ahí (anexo, paso 4.1). El nivel (`bin_id`) sí es obligatorio.
    `(list <> 'muestra' OR (sample_round IS NOT NULL AND sample_round IN (1,2) AND reviewed_user_id IS NOT NULL AND bin_id IS NOT NULL))
     AND (list NOT IN ('recuento_completo','escalamiento') OR (reviewed_user_id IS NOT NULL AND bin_id IS NOT NULL))
     AND (list <> 'anaquel' OR (aisle_id IS NOT NULL AND bin_id IS NOT NULL))
     AND (list NOT IN ('dirigido','tercer_conteo','busqueda') OR item_id IS NOT NULL)
     AND (list <> 'barrido' OR (aisle_id IS NOT NULL AND parent_id IS NULL))
     AND (list <> 'barrido_hallazgo' OR (parent_id IS NOT NULL AND item_id IS NOT NULL AND bin_id IS NOT NULL))`,
  );
  // Una sola tarea VIVA por producto (dirigido, tercer conteo, búsqueda) y por renglón (las de renglón): la carrera la gana la base.
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_13_viva_producto ON ${S}.${R} (tenant_id, count_id, list, item_id)
      WHERE status IN ('pendiente','tomada') AND list IN ('dirigido','tercer_conteo','busqueda')`,
  );
  await knex.raw(
    // ⛔ COALESCE y no `item_id` a secas: con el nivel vacío (item NULL), dos NULL no chocan en un índice único y entrarían
    // DOS tareas vivas sobre el mismo nivel. La prueba de estructura lo rompe a propósito.
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_13_viva_renglon ON ${S}.${R} (tenant_id, count_id, list, COALESCE(item_id, '00000000-0000-0000-0000-000000000000'::uuid), bin_id)
      WHERE status IN ('pendiente','tomada') AND list IN ('muestra','recuento_completo','escalamiento','anaquel')`,
  );
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_13_viva_barrido ON ${S}.${R} (tenant_id, count_id, aisle_id)
      WHERE status IN ('pendiente','tomada') AND list = 'barrido'`,
  );
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_inv_recounts_13_cola ON ${S}.${R} (tenant_id, count_id, status, list) WHERE status IN ('pendiente','tomada')`);
  await knex.raw(
    `COMMENT ON TABLE ${S}.${R} IS '[ICR.Z1.6] Recuento dirigido antes del cero (list pasan_a_cero / falto_en_una_ubicacion) y revisión de sobrante (list sobrante). [ICR.13+13] También la cola de recuento ciego del 13+13: dirigido, tercer_conteo, busqueda, muestra (por contador, sample_round 1|2), recuento_completo, escalamiento, anaquel, barrido y barrido_hallazgo (parent_id). Una tarea nace pendiente; excluded_user_ids = quienes la contaron (CHECK: nadie la toma ni la hace). reviewed_user_id = de quién es el trabajo que se revisa.'`,
  );

  // ── 3. El acta del 13+13 ───────────────────────────────────────────────────────────────────
  const A = 'inventory_count_coverage_acts';
  await agregar(knex, A, 'method', 'varchar(20) NULL');
  await agregar(knex, A, 'cumple', 'boolean NULL');
  await agregar(knex, A, 'forced_reason', 'text NULL');
  await agregar(knex, A, 'exactitud_inferior', 'numeric(8,6) NULL');
  await agregar(knex, A, 'exactitud_meta', 'numeric(8,6) NULL');
  await agregar(knex, A, 'exactitud_medida', 'boolean NULL');
  await agregar(knex, A, 'conditions', 'jsonb NULL');
  await check(knex, A, 'ck_inv_acts_method', `method IS NULL OR method IN ('dos_vueltas','trece_mas_trece')`);
  await check(
    knex,
    A,
    'ck_inv_acts_13_13',
    `method IS DISTINCT FROM 'trece_mas_trece' OR (cumple IS NOT NULL AND exactitud_medida IS NOT NULL AND exactitud_meta IS NOT NULL
       AND ${CINCO})`,
  );
  // ⛔ Regla 8: nunca «cumple» con algo sin medir o sin cumplir; una forzada dice por qué.
  await check(
    knex,
    A,
    'ck_inv_acts_cumple',
    `cumple IS NOT TRUE OR (exactitud_medida IS TRUE AND exactitud_inferior IS NOT NULL AND exactitud_meta IS NOT NULL
       AND exactitud_inferior >= exactitud_meta AND ${CINCO}
       AND NOT jsonb_path_exists(conditions, '$[*] \\? (@.medida != true || @.cumple != true)'))`, // `\\?`: knex toma un `?` suelto por parámetro
  );
  await check(knex, A, 'ck_inv_acts_forzada', `cumple IS NOT FALSE OR (forced_reason IS NOT NULL AND length(btrim(forced_reason)) >= 10)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_acts_13_13 ON ${S}.${A} (tenant_id, count_id) WHERE method = 'trece_mas_trece'`);

  // ── 4. El rol de recontador de fuera ────────────────────────────────────────────────────────
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments DROP CONSTRAINT IF EXISTS commercial_inv_assign_role_valid`);
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments ADD CONSTRAINT commercial_inv_assign_role_valid CHECK (assignment_role IN ('counter','supervisor','recounter'))`);
  // Cuándo la cola le dijo al contador «no queda nada para ti»: de ahí sale su muestra. Sólo un contador termina.
  await agregar(knex, 'inventory_count_assignments', 'work_finished_at', 'timestamptz NULL');
  await check(knex, 'inventory_count_assignments', 'ck_inv_assign_termino', `work_finished_at IS NULL OR assignment_role = 'counter'`);

  // ── 5. Quién vio el teórico ─────────────────────────────────────────────────────────────────
  const V = 'inventory_count_book_views';
  if (!(await knex.schema.withSchema(S).hasTable(V))) {
    await knex.schema.withSchema(S).createTable(V, (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable().references('id').inTable(`${S}.inventory_counts`).onDelete('CASCADE');
      t.uuid('product_id').nullable();
      t.uuid('user_id').notNullable();
      t.timestamp('seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.string('source', 60).notNullable();
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by').nullable();
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by').nullable();
    });
  }
  await check(knex, V, 'ck_inv_book_views_source', `length(btrim(source)) >= 3`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS idx_inv_book_views_quien ON ${S}.${V} (tenant_id, count_id, user_id, product_id)`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ${V}_tenant_id_composite ON ${S}.${V} (tenant_id, id)`);
  await knex.raw(`ALTER TABLE ${S}.${V} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${S}.${V} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${S}.${V}`);
  await knex.raw(`CREATE POLICY tenant_isolation ON ${S}.${V} USING (tenant_id = public.current_tenant_id()) WITH CHECK (tenant_id = public.current_tenant_id())`);
  // Los mismos permisos que la cola de racks (quien lee o escribe ahí, lee o escribe aquí).
  await knex.raw(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN SELECT rolname,
                      has_table_privilege(rolname, 'commercial.inventory_count_rack_state', 'SELECT') AS leer,
                      has_table_privilege(rolname, 'commercial.inventory_count_rack_state', 'INSERT') AS escribir
                 FROM pg_roles WHERE rolcanlogin
      LOOP
        IF r.leer THEN EXECUTE format('GRANT SELECT ON ${S}.${V} TO %I', r.rolname); END IF;
        IF r.escribir THEN EXECUTE format('GRANT INSERT, UPDATE, DELETE ON ${S}.${V} TO %I', r.rolname); END IF;
      END LOOP;
    END $$;
  `);
  await knex.raw(
    `COMMENT ON TABLE ${S}.${V} IS '[ICR.13+13] Quién vio el teórico (Kepler) de qué producto en un folio; product_id NULL = vio la lista completa. La cola de recuento no le da a esa persona un recuento de ese producto (regla 6: el recontador es ciego).'`,
  );
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Se niega si ya hay datos del 13+13 (deshacer no borra filas). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const R = 'inventory_count_recounts';
  const A = 'inventory_count_coverage_acts';
  const { rows } = await knex.raw(
    `SELECT (SELECT count(*) FROM ${S}.${R} WHERE list NOT IN (${lista(LEGADO)}))::int AS tareas,
            (SELECT count(*) FROM ${S}.inventory_counts WHERE method = 'trece_mas_trece')::int AS folios,
            (SELECT count(*) FROM ${S}.inventory_count_assignments WHERE assignment_role = 'recounter' OR work_finished_at IS NOT NULL)::int AS recontadores`,
  );
  const x = rows[0];
  if (x.tareas || x.folios || x.recontadores)
    throw new Error(`[ICR.13+13] No se deshace: ya hay ${x.folios} folios 13+13, ${x.tareas} tareas y ${x.recontadores} recontadores. Deshacer no borra filas.`);
  await knex.raw(`DROP TABLE IF EXISTS ${S}.inventory_count_book_views`);
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments DROP CONSTRAINT IF EXISTS ck_inv_assign_termino`);
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments DROP COLUMN IF EXISTS work_finished_at`);
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments DROP CONSTRAINT IF EXISTS commercial_inv_assign_role_valid`);
  await knex.raw(`ALTER TABLE ${S}.inventory_count_assignments ADD CONSTRAINT commercial_inv_assign_role_valid CHECK (assignment_role IN ('counter','supervisor'))`);
  await knex.raw(`DROP INDEX IF EXISTS ${S}.uq_inv_acts_13_13`);
  for (const c of ['ck_inv_acts_method', 'ck_inv_acts_13_13', 'ck_inv_acts_cumple', 'ck_inv_acts_forzada']) await knex.raw(`ALTER TABLE ${S}.${A} DROP CONSTRAINT IF EXISTS ${c}`);
  for (const c of ['method', 'cumple', 'forced_reason', 'exactitud_inferior', 'exactitud_meta', 'exactitud_medida', 'conditions']) await knex.raw(`ALTER TABLE ${S}.${A} DROP COLUMN IF EXISTS ${c}`);
  for (const i of ['uq_inv_recounts_13_viva_producto', 'uq_inv_recounts_13_viva_renglon', 'uq_inv_recounts_13_viva_barrido', 'idx_inv_recounts_13_cola']) await knex.raw(`DROP INDEX IF EXISTS ${S}.${i}`);
  for (const c of ['ck_inv_recounts_status', 'ck_inv_recounts_13_status', 'ck_inv_recounts_13_tomada', 'ck_inv_recounts_13_hecha', 'ck_inv_recounts_13_cancelada', 'ck_inv_recounts_13_cantidad', 'ck_inv_recounts_13_cantidad_pos', 'ck_inv_recounts_13_ciego', 'ck_inv_recounts_13_forma'])
    await knex.raw(`ALTER TABLE ${S}.${R} DROP CONSTRAINT IF EXISTS ${c}`);
  await check(knex, R, 'ck_inv_recounts_list', `list IN (${lista(LEGADO)})`);
  for (const c of ['result', 'recounted_by', 'recounted_at', 'item_id']) await knex.raw(`ALTER TABLE ${S}.${R} ALTER COLUMN ${c} SET NOT NULL`);
  await knex.raw(`ALTER TABLE ${S}.${R} DROP CONSTRAINT IF EXISTS ck_inv_recounts_legado`);
  for (const c of ['parent_id', 'cancel_reason', 'taken_at', 'taken_by', 'aisle_id', 'sample_round', 'reviewed_user_id', 'excluded_user_ids', 'quantity', 'status']) await knex.raw(`ALTER TABLE ${S}.${R} DROP COLUMN IF EXISTS ${c}`);
  for (const c of ['ck_inv_counts_method', 'ck_inv_counts_13_13', 'ck_inv_counts_pausa']) await knex.raw(`ALTER TABLE ${S}.inventory_counts DROP CONSTRAINT IF EXISTS ${c}`);
  for (const c of ['paused_reason', 'paused_until', 'sample_seed', 'method_params', 'method']) await knex.raw(`ALTER TABLE ${S}.inventory_counts DROP COLUMN IF EXISTS ${c}`);
};
