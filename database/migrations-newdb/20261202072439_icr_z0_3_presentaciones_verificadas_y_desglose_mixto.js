'use strict';
/**
 * `[ICR.Z0.3]` + `[ICR.Z1.4]` — **Presentaciones con factor VERIFICADO** y el **desglose de una
 * captura mixta** («3 cajas + 2 paquetes + 7 piezas» del mismo producto en un nivel).
 *
 * El plan (§ «Tabla de presentaciones verificada»): caja, paquete y pieza con su factor,
 * *verificado abriendo una caja*. ⚠️ La regla «diferencia múltiplo del empaque = error de unidad» no
 * tiene señal en nuestros datos [A4]: la tabla se verifica en el anaquel, NO se deduce.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-02) ────────────────────────────────────────
 *  · [A13] 78 códigos de caja traen un **1 de relleno** del ERP (`resolved_product_box_factor.source
 *    = 'default'`: 2,302 productos, NINGUNO con factor > 1). Ese 1 no es un dato: nunca entra aquí.
 *  · La escalera de Kepler (`analytics.v_kepler_unit_ladder`, vista sobre `kepler_ods.kdii`) resuelve
 *    con testigo de COSTO (factor capturado = costo del peldaño ÷ costo base, unánime entre
 *    sucursales) 8,308 de 8,397 pares (producto, CJA); 12 en disputa, 77 sin testigo. Eso se LEE de
 *    la vista (origen `erp_resuelto`), no se copia a esta tabla (regla 2: no copiar).
 *  · Esta tabla guarda lo que la vista NO sabe: lo que una persona verificó (en el conteo o Compras).
 *
 * ── Lo que agrega (todo aditivo) ────────────────────────────────────────────────────────────
 *  1. `commercial.product_presentations`: (producto, unidad) → `factor` = unidades BASE del producto
 *     por cada unidad (piezas; kilos si el producto es granel por kilo), con `origin`
 *     (`verificado_en_conteo` · `verificado_por_compras` · `erp_resuelto`), quién/cuándo, método y
 *     evidencia (folio, renglón, nota). `status`: `vigente` · `conflicto` (no pisa: queda al lado de
 *     la que contradice) · `retirada`.
 *     ⛔ CHECK: `factor <> 1` (el relleno no se puede guardar) · `erp_resuelto` exige método
 *     `ficha_erp_con_testigo` y nota · lo verificado por una persona exige `verified_by`.
 *     ⭐ Una sola `vigente` por (producto, unidad) — índice único parcial.
 *  2. `commercial.inventory_count_scan_log.presentation_breakdown` (jsonb, NULL): el desglose de una
 *     captura mixta `[{unidad, cantidad, factor, origen, base}]`. NULL = captura de una sola unidad
 *     (todo lo anterior y todo lo que manda la pantalla de hoy).
 *
 * ── Qué se rompe sin ella ───────────────────────────────────────────────────────────────────
 *  · `resolveItem` («Fijar a mano» del supervisor) sobre un renglón SIN equivalencia: guarda la
 *    presentación verificada → sin la tabla daría 500. El código la mira antes (`to_regclass`) y,
 *    si falta, NO falla: resuelve el renglón y devuelve `presentacion: {guardada:false,
 *    motivo:'migracion_pendiente'}` (se declara, no se calla).
 *  · `factorVerificado()` sin la tabla sólo consulta la escalera de Kepler (no falla).
 *  · La columna del desglose no la lee ni la escribe la API desplegada: es para `submitCount` cuando
 *    se enchufe la captura mixta.
 *
 * Idempotente. tenant_id + audit + RLS forzado; grant sin DELETE (se retira con `status`).
 *
 * @param { import("knex").Knex } knex
 */

const ESQ = 'commercial';
const T = `${ESQ}.product_presentations`;
const LOG = `${ESQ}.inventory_count_scan_log`;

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

  // ── 1. Presentaciones verificadas ────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasTable('product_presentations'))) {
    await knex.schema.withSchema(ESQ).createTable('product_presentations', (t) => {
      t.uuid('id').notNullable().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('product_id').notNullable();
      /** La unidad tal como se cuenta (`CJA`, `PAQ`, `DSP`, `BOL`, `KG`…), en mayúsculas y sin espacios. */
      t.text('unit').notNullable();
      /** Unidades BASE del producto por cada `unit` (piezas; kilos si el producto es granel por kilo). */
      t.decimal('factor', 14, 4).notNullable();
      t.text('origin').notNullable();
      t.text('status').notNullable().defaultTo('vigente');
      /** Cómo se obtuvo: `declarado` (la persona dijo el número) · `derivado_del_total` (total fijado ÷ unidades contadas) · `ficha_erp_con_testigo`. */
      t.text('method').notNullable();
      /** Con `status='conflicto'`: la presentación vigente que contradice (NULL si contradice a la escalera de Kepler). */
      t.uuid('conflicts_with');
      /** Con `status='conflicto'` contra Kepler: el factor que la escalera resolvía con testigo. */
      t.decimal('erp_factor', 14, 4);
      t.uuid('verified_by');
      t.timestamp('verified_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.text('evidence_folio');
      t.uuid('evidence_count_id');
      t.uuid('evidence_item_id');
      t.text('evidence_note');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.timestamp('deleted_at', { useTz: true });
      t.uuid('deleted_by');
      t.primary(['id']);
      t.index(['tenant_id', 'product_id', 'unit'], 'idx_product_presentations_producto_unidad');
    });
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_origin CHECK (origin IN ('verificado_en_conteo','verificado_por_compras','erp_resuelto'))`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_status CHECK (status IN ('vigente','conflicto','retirada'))`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_method CHECK (method IN ('declarado','derivado_del_total','ficha_erp_con_testigo'))`);
    // ⛔ El 1 de relleno del ERP no es un factor: una presentación que no es la base vale ≠ 1.
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_factor CHECK (factor > 0 AND factor <> 1 AND factor <= 100000)`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_unit CHECK (unit = upper(btrim(unit)) AND unit <> '')`);
    // ⛔ Un factor del ERP sólo entra RESUELTO con testigo y con la nota que lo dice; nunca como «verificado».
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_erp CHECK (
      (origin = 'erp_resuelto') = (method = 'ficha_erp_con_testigo')
      AND (origin <> 'erp_resuelto' OR evidence_note IS NOT NULL))`);
    // Lo verificado por una persona dice quién.
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_quien CHECK (origin = 'erp_resuelto' OR verified_by IS NOT NULL)`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_conflicto CHECK (status = 'conflicto' OR (conflicts_with IS NULL AND erp_factor IS NULL))`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT ck_product_presentations_baja CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))`);
    await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_product_presentations_vigente ON ${T} (tenant_id, product_id, unit) WHERE status = 'vigente' AND deleted_at IS NULL`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT fk_product_presentations_tenant FOREIGN KEY (tenant_id) REFERENCES identity.tenants(id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT fk_product_presentations_product FOREIGN KEY (tenant_id, product_id) REFERENCES catalog.products(tenant_id, id) ON DELETE RESTRICT`);
    await knex.raw(`ALTER TABLE ${T} ADD CONSTRAINT fk_product_presentations_conflicto FOREIGN KEY (conflicts_with) REFERENCES ${T}(id) ON DELETE RESTRICT`);
    await rls(knex, T);
    await knex.raw(`COMMENT ON TABLE ${T} IS 'ICR.Z0.3 Presentacion (producto, unidad) con su factor VERIFICADO: unidades base (piezas, o kilos en granel por kilo) por cada unidad. origin: verificado_en_conteo (el supervisor lo fijo a mano en un renglon sin equivalencia), verificado_por_compras, erp_resuelto (escalera de Kepler con testigo de costo; normalmente se LEE de analytics.v_kepler_unit_ladder y no se copia). status conflicto = contradice a la vigente o a Kepler: no la pisa. El 1 de relleno del ERP no se puede guardar (CHECK factor <> 1).'`);
  }
  await knex.raw(`GRANT SELECT, INSERT, UPDATE ON ${T} TO app_runtime`);

  // ── 2. El desglose de una captura mixta ──────────────────────────────────────────────────
  if (!(await knex.schema.withSchema(ESQ).hasColumn('inventory_count_scan_log', 'presentation_breakdown'))) {
    await knex.schema.withSchema(ESQ).alterTable('inventory_count_scan_log', (t) => {
      t.jsonb('presentation_breakdown');
    });
    await knex.raw(`COMMENT ON COLUMN ${LOG}.presentation_breakdown IS 'ICR.Z1.4 Desglose de una captura mixta del mismo producto en un nivel: [{unidad, cantidad, factor, origen, base}]. base NULL = esa parte no tiene factor verificado (la captura queda sin equivalencia). NULL = captura de una sola unidad.'`);
  }

  console.log(`[ICR.Z0.3] ${T} lista (vacía) y ${LOG}.presentation_breakdown agregada.`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${LOG} DROP COLUMN IF EXISTS presentation_breakdown`);
  await knex.raw(`DROP TABLE IF EXISTS ${T}`);
};
