'use strict';
/**
 * `[ICR.SEG.2.1]` — **La siembra del seguimiento después del inventario** (C1): dónde vive la lista que recibe la
 * sucursal, con un dueño por producto, y de dónde salen sus reglas.
 *
 * ── Por qué ────────────────────────────────────────────────────────────────────────────────
 * C0 dejó una vista que DECIDE qué se busca y qué se recuenta con dos números escritos en el SQL (clase A y $500). La
 * ley 5 pide que una regla de negocio sea un dato con dueño y vigencia, y la lista que recibe la sucursal tiene que
 * quedar FIJA el día que se crea: la clase ABC de la vista es la de hoy y cambia.
 *
 * ── Qué hace ───────────────────────────────────────────────────────────────────────────────
 *  1. Las tareas viven en `commercial.inventory_count_recounts`, como los recuentos del 13+13 (el plan aprobado:
 *     «se reusan los recuentos»): ya guardan quién la tomó (`taken_by`), a quién excluye (`excluded_user_ids`, con
 *     el candado `ck_inv_recounts_13_ciego`) y el resultado. Dos listas nuevas: `seguimiento_buscar` y
 *     `seguimiento_recontar`, con un solo renglón por producto y folio (`uq_inv_recounts_seg_producto`), producto
 *     obligatorio y cantidad obligatoria al hacerla.
 *  2. `commercial.inventory_count_followups`: el encabezado de la lista, uno por folio. Congela las reglas con las
 *     que se sembró (diferencia mínima, clases, días y las respuestas de las que salieron), el vencimiento y las
 *     1 o 2 personas designadas. Es una máquina de estados: `abierta` → `terminada`, con quién, cuándo y por qué.
 *  3. Tres preguntas a Dirección en `platform.business_definitions` (Fase DP). Lo que Edgar decidió el 2026-12-09 por
 *     chat (DS1–DS3) entra como PROPUESTA, no como respuesta (ADR-056 y el contrato de DP: lo dicho fuera del sistema
 *     no tiene usuario, fecha ni motivo). Mientras no se contesten, la siembra no corre y lo dice.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-10) ───────────────────────────────────────
 *  · `inventory_count_recounts`: 3,311 renglones, ninguno vivo en un folio cerrado (ICR.SEG.1.0) y ninguno de estas
 *    listas. Las 13 listas del CHECK `ck_inv_recounts_list` son las mismas en prod y en la base del CI.
 *  · Los lectores del folio que no filtraban por lista (el informe y la compuerta) las apartan en el mismo commit. El
 *    modelo del 13+13 y la toma de tareas ya leen sólo sus listas (`LISTAS_13`, `TOMABLES`); el rastro de un producto
 *    sí las muestra, a propósito. La cola de anaqueles las contaría como «tomadas» si alguien abre un folio ya cerrado.
 *  · `platform.business_definitions`: 1 pregunta del inventario (`inventario.icr.umbral_aprobacion_ajuste`), sin
 *    respuesta. Ninguna respuesta en toda la tabla.
 *
 * Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const RECUENTOS = 'commercial.inventory_count_recounts';
const SEG = 'commercial.inventory_count_followups';
const LISTAS_SEG = `'seguimiento_buscar', 'seguimiento_recontar'`;
const LISTAS_ANTES = [
  'pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante', 'dirigido', 'tercer_conteo', 'busqueda',
  'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo',
];
const ORIGEN = 'Edgar, 2026-12-09, por chat en la sesión del plan del seguimiento (decisiones DS1 a DS3)';

const PREGUNTAS = [
  {
    key: 'inventario.seguimiento.diferencia_minima',
    value_type: 'money',
    unit: 'MXN a costo, sin IVA',
    choices: null,
    suggested: 500,
    question: '¿Desde qué diferencia (a costo y sin IVA) un producto del inventario entra al seguimiento de la sucursal?',
    decides: 'Entra a la lista que la sucursal busca o recuenta después del inventario lo que tiene una diferencia de este monto o más; lo que no tiene valor medible (sin costo o con la unidad en duda) entra siempre. Mientras no se conteste, no se siembra ninguna lista.',
  },
  {
    key: 'inventario.seguimiento.clases_abc',
    value_type: 'choices',
    unit: null,
    choices: [{ value: 'A', label: 'A' }, { value: 'B', label: 'B' }, { value: 'C', label: 'C' }],
    suggested: ['A'],
    question: '¿Qué clases ABC del almacén entran al seguimiento de la sucursal después del inventario?',
    decides: 'Sólo los productos de estas clases se buscan o se recuentan; lo demás que se escribió a cero queda como merma, sin buscarlo. Mientras no se conteste, no se siembra ninguna lista.',
  },
  {
    key: 'inventario.seguimiento.plazo_dias',
    value_type: 'number',
    unit: 'días después del cierre',
    choices: null,
    suggested: 7,
    question: '¿Cuántos días tiene la sucursal para buscar y recontar lo del seguimiento después del cierre del inventario?',
    decides: 'La lista vence al final de ese día, contado desde el cierre del folio: lo que no se contó se cancela como «no se contó» y no se rectifica. Mientras no se conteste, no se siembra ninguna lista.',
  },
];

/** Da a la tabla nueva los mismos permisos que `inventory_count_items` (como `[ICR.Z1]`). */
async function proteger(knex, tabla) {
  await knex.raw(`
    DO $$
    DECLARE r RECORD;
    BEGIN
      FOR r IN SELECT rolname,
                      has_table_privilege(rolname, 'commercial.inventory_count_items', 'SELECT') AS leer,
                      has_table_privilege(rolname, 'commercial.inventory_count_items', 'UPDATE') AS escribir
                 FROM pg_roles WHERE rolcanlogin
      LOOP
        IF r.leer THEN EXECUTE format('GRANT SELECT ON ${tabla} TO %I', r.rolname); END IF;
        IF r.escribir THEN EXECUTE format('GRANT INSERT, UPDATE ON ${tabla} TO %I', r.rolname); END IF;
      END LOOP;
    END $$;
  `);
  const { rows } = await knex.raw(
    `SELECT rolname FROM pg_roles
      WHERE rolcanlogin
        AND has_table_privilege(rolname, 'commercial.inventory_count_items', 'SELECT')
        AND NOT has_table_privilege(rolname, '${tabla}', 'SELECT')`);
  if (rows.length) throw new Error(`[ICR.SEG.2.1] estos roles leen el folio y NO ${tabla}: ${rows.map((r) => r.rolname).join(', ')}`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // 1) Las dos listas nuevas en la tabla de recuentos.
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_list`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ck_inv_recounts_list
    CHECK (list IN (${LISTAS_ANTES.map((l) => `'${l}'`).join(', ')}, ${LISTAS_SEG}))`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_forma`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ck_inv_recounts_seg_forma
    CHECK (list NOT IN (${LISTAS_SEG}) OR (item_id IS NOT NULL AND status IS NOT NULL))`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_cantidad`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ck_inv_recounts_seg_cantidad
    CHECK (list NOT IN (${LISTAS_SEG}) OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL)`);
  // Un solo renglón por producto y folio, en cualquier estado: sembrar dos veces no duplica (ley 6).
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_seg_producto
    ON ${RECUENTOS} (tenant_id, count_id, item_id) WHERE list IN (${LISTAS_SEG})`);

  // 2) El encabezado de la lista.
  await knex.raw(`
    CREATE TABLE IF NOT EXISTS ${SEG} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL,
      count_id uuid NOT NULL REFERENCES commercial.inventory_counts(id) ON DELETE CASCADE,
      warehouse_id uuid NOT NULL,
      status text NOT NULL DEFAULT 'abierta',
      min_variance_value numeric(14, 2) NOT NULL,
      abc_classes text[] NOT NULL,
      days smallint NOT NULL,
      due_at timestamptz NOT NULL,
      rule_answers jsonb NOT NULL,
      products_search integer NOT NULL,
      products_recount integer NOT NULL,
      assignees uuid[] NOT NULL DEFAULT '{}',
      closed_at timestamptz,
      closed_by uuid,
      close_reason text,
      created_at timestamptz NOT NULL DEFAULT now(),
      created_by uuid,
      updated_at timestamptz NOT NULL DEFAULT now(),
      updated_by uuid,
      CONSTRAINT uq_inv_followups_folio UNIQUE (tenant_id, count_id),
      CONSTRAINT ck_inv_followups_status CHECK (status IN ('abierta', 'terminada')),
      CONSTRAINT ck_inv_followups_cierre CHECK ((status = 'terminada') = (closed_at IS NOT NULL)),
      CONSTRAINT ck_inv_followups_motivo CHECK (
        (status = 'terminada') = (close_reason IS NOT NULL)
        AND (close_reason IS NULL OR close_reason IN ('se_conto_todo', 'vencio_el_plazo', 'sin_productos'))),
      CONSTRAINT ck_inv_followups_reglas CHECK (min_variance_value >= 0 AND days > 0 AND cardinality(abc_classes) >= 1),
      CONSTRAINT ck_inv_followups_productos CHECK (products_search >= 0 AND products_recount >= 0),
      CONSTRAINT ck_inv_followups_personas CHECK (cardinality(assignees) <= 2)
    )`);
  await knex.raw(`ALTER TABLE ${SEG} ENABLE ROW LEVEL SECURITY`);
  await knex.raw(`ALTER TABLE ${SEG} FORCE ROW LEVEL SECURITY`);
  await knex.raw(`DROP POLICY IF EXISTS tenant_isolation ON ${SEG}`);
  await knex.raw(`
    CREATE POLICY tenant_isolation ON ${SEG}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  await knex.raw(`COMMENT ON TABLE ${SEG} IS '[ICR.SEG.2.1] La lista del seguimiento después del inventario, una por folio cerrado del 13+13. Congela las reglas con las que se sembró (rule_answers: la respuesta de platform.business_definitions de cada una) y el vencimiento. Sus tareas son los recuentos de las listas seguimiento_buscar y seguimiento_recontar del mismo folio. abierta -> terminada (se_conto_todo, vencio_el_plazo o sin_productos).'`);
  await proteger(knex, SEG);

  // 3) Las tres preguntas a Dirección, con lo que Edgar dijo por chat como propuesta.
  const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
  if (bd.r) {
    for (const p of PREGUNTAS) {
      await knex.raw(
        `INSERT INTO platform.business_definitions
           (tenant_id, key, area, consumer, question, decides, value_type, choices, unit, suggested_value, suggested_source)
         VALUES (?, ?, 'direccion', 'commercial.inventory_count_followups', ?, ?, ?, ?::jsonb, ?, ?::jsonb, ?)
         ON CONFLICT (tenant_id, key) DO NOTHING`,
        [TENANT, p.key, p.question, p.decides, p.value_type, p.choices ? JSON.stringify(p.choices) : null, p.unit,
          JSON.stringify(p.suggested), ORIGEN],
      );
    }
  }
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: [usa] } = await knex.raw(`SELECT count(*)::int AS n FROM ${RECUENTOS} WHERE list IN (${LISTAS_SEG})`);
  if (usa.n > 0) throw new Error(`[ICR.SEG.2.1] hay ${usa.n} tareas del seguimiento: no se deshace sobre datos vivos`);
  const { rows: [bd] } = await knex.raw(`SELECT to_regclass('platform.business_definitions') AS r`);
  if (bd.r) {
    await knex.raw(
      `DELETE FROM platform.business_definitions d
        WHERE d.tenant_id = ? AND d.key = ANY(?)
          AND NOT EXISTS (SELECT 1 FROM platform.business_definition_answers a WHERE a.definition_id = d.id)`,
      [TENANT, PREGUNTAS.map((p) => p.key)],
    );
  }
  await knex.raw(`DROP TABLE IF EXISTS ${SEG}`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_inv_recounts_seg_producto`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_cantidad`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_forma`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_list`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ck_inv_recounts_list
    CHECK (list IN (${LISTAS_ANTES.map((l) => `'${l}'`).join(', ')}))`);
};
