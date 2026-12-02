'use strict';
/**
 * `[ICR.Z1.9]` `[ICR.Z7]` — **Los lotes de ajuste que salen a Kepler, con su acuse** (etapa 7 del plan
 * `FASE_ICR_PLAN_CUADRE_A_CERO.md`: «el inventario termina con el último ajuste, no con el último
 * conteo»).
 *
 * ── Por qué una tabla y no el `inventory_kepler_exports` que ya existe ───────────────────────
 * `inventory_kepler_exports` (`[IC.7]`, mig `20260929130000`) guarda UN acuse por folio y nunca
 * guardó QUÉ se exportó: el archivo se armaba al vuelo con `variance` de la Suite (costo
 * `COALESCE(..., 0)`, unidad del catálogo) y lo que salía no quedaba en ningún lado. El cuadre a
 * cero necesita tres cosas que esa tabla no puede dar:
 *   1. **Un documento Kepler por lote**: entrada `N-A-30`, salida `N-D-30` y, aparte, la entrada de
 *      los negativos que quedaron FUERA del folio (a1). Cada uno lleva su propio folio de Kepler y
 *      su propio acuse.
 *   2. **Los renglones congelados** contra la FOTO del corte: lo exportado no se recalcula después
 *      (un lote exportado no se edita; se corrige con un contraajuste ligado, etapa 7 del plan).
 *   3. **Idempotencia** demostrable: la huella de los renglones dice si generar otra vez dio lo
 *      mismo, y la llave única impide dos lotes vivos del mismo documento.
 * No es copia de nada (regla 2): son datos PROPIOS de la Suite (qué se mandó, quién lo capturó).
 *
 * ── Y el interruptor del escritor directo, APAGADO ───────────────────────────────────────────
 * `KeplerInventarioSinkAdapter` (`[ICR.K7]`) existe y nunca se ejerció. Se le da su fila en
 * `commercial.kepler_push_switch` (tipo `inventario_fisico`) **apagada en las nueve sucursales**,
 * para que la pantalla pueda decir «no se puede aquí» en vez de ofrecer un botón que falla.
 * Encenderla lo decide Edgar, no un despliegue. Idempotente: no pisa una fila existente.
 *
 * ── Lo medido antes (base LOCAL de pruebas, sólo lectura) ────────────────────────────────────
 *  · `commercial.inventory_kepler_exports`: 1 fila de acuse por folio, sin renglones.
 *  · `commercial.kepler_push_switch_tipo_ck` no incluye `inventario_fisico` (grep de las 5
 *    migraciones que lo amplían): sin ampliarlo, el INSERT del interruptor viola el CHECK.
 *  · Prod NO se midió desde aquí (regla 3 / K8): se aplica con `apply-one-migration-prod.js`.
 *
 * Idempotente: `hasTable`, `IF NOT EXISTS`, `ON CONFLICT DO NOTHING`.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const SUCURSALES = ['00', '01', '02', '03', '04', '05', '06', '07', '08'];
const TIPO = 'inventario_fisico';
const NOTA = '[ICR.Z7] Escritor directo del ajuste de inventario fisico (N-A-45 + N-A-30 + N-D-30). NUNCA ejercido contra Kepler: nace apagado; lo enciende Edgar.';

const L = 'commercial.inventory_adjustment_batches';
const R = 'commercial.inventory_adjustment_batch_lines';

async function tiposActuales(knex) {
  const { rows } = await knex.raw(
    `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return null;
  return [...rows[0].d.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
}
const lista = (xs) => xs.map((x) => `'${x}'`).join(',');

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── 1. El lote: un documento de Kepler ────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('inventory_adjustment_batches'))) {
    await knex.schema.withSchema('commercial').createTable('inventory_adjustment_batches', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('count_id').notNullable().references('id').inTable('commercial.inventory_counts');
      t.text('folio').notNullable();
      t.uuid('warehouse_id').notNullable();
      t.text('kepler_code');
      t.text('seccion').notNullable();
      t.text('documento').notNullable();
      // La fecha del corte: el documento de Kepler va fechado al corte, no al día en que se captura.
      t.timestamp('fecha_corte', { useTz: true }).notNullable();
      t.text('fecha_corte_fuente').notNullable();
      t.date('fecha_documento').notNullable();
      t.text('huella').notNullable();
      // De dónde salieron los negativos (a1/a3/a5): 'vivo' se congela para las generaciones siguientes.
      t.text('libro_fuente').notNullable();
      t.integer('renglones').notNullable();
      t.decimal('cantidad_total', 18, 4).notNullable();
      // ⛔ A COSTO y SIN IVA. Sólo suma los renglones CON costo; los sin costo se cuentan aparte.
      t.decimal('importe_sin_iva', 18, 2).notNullable();
      t.integer('renglones_sin_costo').notNullable();
      t.text('estado').notNullable().defaultTo('generado');
      t.text('via');
      t.timestamp('exportado_at', { useTz: true });
      t.uuid('exportado_por');
      t.text('kepler_folio');
      t.timestamp('acusado_at', { useTz: true });
      t.uuid('acusado_por');
      t.text('acuse_notas');
      t.uuid('contraajuste_de');
      t.uuid('contraajustado_por_lote');
      t.text('motivo_contraajuste');
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
    });
    await knex.raw(`
      ALTER TABLE ${L}
        ADD CONSTRAINT ck_iab_seccion CHECK (seccion IN ('folio', 'negativos_fuera_del_folio')),
        ADD CONSTRAINT ck_iab_documento CHECK (documento IN ('N-A-30', 'N-D-30')),
        ADD CONSTRAINT ck_iab_fuente_corte CHECK (fecha_corte_fuente IN ('cut_at', 'created_at')),
        ADD CONSTRAINT ck_iab_estado CHECK (estado IN ('generado', 'exportado', 'acusado', 'contraajustado')),
        ADD CONSTRAINT ck_iab_via CHECK (via IS NULL OR via IN ('archivo', 'escritor')),
        ADD CONSTRAINT ck_iab_libro_fuente CHECK (libro_fuente IN ('vivo', 'congelado', 'no_medido', 'foto')),
        -- Un lote exportado dice quién y cuándo; uno acusado, además, el folio de Kepler y quién lo capturó.
        ADD CONSTRAINT ck_iab_exportado_firmado CHECK (
          estado = 'generado' OR (exportado_at IS NOT NULL AND exportado_por IS NOT NULL AND via IS NOT NULL)),
        ADD CONSTRAINT ck_iab_acuse_firmado CHECK (
          estado <> 'acusado' OR (kepler_folio IS NOT NULL AND btrim(kepler_folio) <> ''
                                  AND acusado_at IS NOT NULL AND acusado_por IS NOT NULL)),
        -- Un contraajuste sin motivo no deja a quién preguntarle.
        ADD CONSTRAINT ck_iab_contraajuste_motivo CHECK (
          contraajuste_de IS NULL OR (motivo_contraajuste IS NOT NULL AND btrim(motivo_contraajuste) <> '')),
        ADD CONSTRAINT ck_iab_numeros CHECK (renglones > 0 AND cantidad_total > 0 AND renglones_sin_costo >= 0
                                             AND renglones_sin_costo <= renglones),
        ADD CONSTRAINT fk_iab_contraajuste_de FOREIGN KEY (contraajuste_de) REFERENCES ${L}(id)`);
  }
  // ⭐ La idempotencia vive en la base, no en un `if`: UN lote vivo por folio × sección × documento,
  // y UN contraajuste por lote.
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_iab_vivo
    ON ${L} (tenant_id, count_id, seccion, documento)
    WHERE contraajuste_de IS NULL AND estado <> 'contraajustado'`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_iab_un_contraajuste
    ON ${L} (tenant_id, contraajuste_de) WHERE contraajuste_de IS NOT NULL`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_iab_count ON ${L} (tenant_id, count_id)`);

  // ── 2. Sus renglones, congelados ──────────────────────────────────────────────────────────
  if (!(await knex.schema.withSchema('commercial').hasTable('inventory_adjustment_batch_lines'))) {
    await knex.schema.withSchema('commercial').createTable('inventory_adjustment_batch_lines', (t) => {
      t.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
      t.uuid('tenant_id').notNullable();
      t.uuid('batch_id').notNullable().references('id').inTable(L).onDelete('CASCADE');
      t.integer('renglon').notNullable();
      t.uuid('product_id');
      t.text('sku').notNullable();
      t.text('nombre');
      // Toda cantidad dice su unidad: la unidad BASE de Kepler (la de kdil).
      t.text('unidad').notNullable();
      t.text('caso').notNullable();
      t.decimal('foto', 18, 4);
      t.decimal('contado', 18, 4);
      t.decimal('libro_al_generar', 18, 4);
      t.text('fuente_cantidad').notNullable();
      t.decimal('cantidad', 18, 4).notNullable();
      // ⛔ Costo NETO de Kepler, SIN IVA. NULL = sin costo coherente, declarado; nunca 0.
      t.decimal('costo_unitario', 18, 6);
      t.text('costo_fuente');
      t.text('costo_veredicto');
      t.decimal('importe_sin_iva', 18, 2);
      t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('created_by');
      t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
      t.uuid('updated_by');
      t.unique(['batch_id', 'renglon']);
      t.unique(['batch_id', 'sku']);
    });
    await knex.raw(`
      ALTER TABLE ${R}
        ADD CONSTRAINT ck_iabl_caso CHECK (caso IN (
          'sobrante', 'faltante', 'no_contado_pasa_a_cero', 'negativo_no_contado',
          'negativo_aplastado_no_contado', 'negativo_aplastado_contado', 'negativo_fuera_del_folio')),
        ADD CONSTRAINT ck_iabl_fuente CHECK (fuente_cantidad IN ('foto', 'foto_y_libro_al_generar', 'libro_al_generar')),
        ADD CONSTRAINT ck_iabl_cantidad CHECK (cantidad > 0),
        ADD CONSTRAINT ck_iabl_costo CHECK (costo_unitario IS NULL OR costo_unitario > 0),
        ADD CONSTRAINT ck_iabl_importe_con_costo CHECK ((costo_unitario IS NULL) = (importe_sin_iva IS NULL))`);
  }
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_iabl_batch ON ${R} (tenant_id, batch_id)`);

  // ── 3. Un lote que salió no se edita: candado en la base ──────────────────────────────────
  // El servicio ya lo impide; el disparador es la segunda capa (un `UPDATE` a mano o un camino
  // nuevo no puede reescribir lo que Kepler ya tiene).
  await knex.raw(`
    CREATE OR REPLACE FUNCTION commercial.fn_iabl_congelado() RETURNS trigger
    LANGUAGE plpgsql AS $$
    DECLARE e text;
    BEGIN
      SELECT estado INTO e FROM commercial.inventory_adjustment_batches
       WHERE id = COALESCE(OLD.batch_id, NEW.batch_id);
      IF e IS NOT NULL AND e <> 'generado' THEN
        RAISE EXCEPTION '[ICR.Z7] el lote % ya está %: sus renglones no se editan, se contraajustan',
          COALESCE(OLD.batch_id, NEW.batch_id), e USING ERRCODE = 'check_violation';
      END IF;
      RETURN COALESCE(NEW, OLD);
    END $$`);
  await knex.raw(`DROP TRIGGER IF EXISTS tg_iabl_congelado ON ${R}`);
  await knex.raw(`CREATE TRIGGER tg_iabl_congelado BEFORE INSERT OR UPDATE OR DELETE ON ${R}
    FOR EACH ROW EXECUTE FUNCTION commercial.fn_iabl_congelado()`);

  // ── 4. RLS y permisos ─────────────────────────────────────────────────────────────────────
  for (const [tabla, pol] of [[L, 'p_iab_tenant'], [R, 'p_iabl_tenant']]) {
    await knex.raw(`ALTER TABLE ${tabla} ENABLE ROW LEVEL SECURITY`);
    await knex.raw(`ALTER TABLE ${tabla} FORCE ROW LEVEL SECURITY`);
    await knex.raw(`DROP POLICY IF EXISTS ${pol} ON ${tabla}`);
    await knex.raw(`CREATE POLICY ${pol} ON ${tabla}
      USING (tenant_id = public.current_tenant_id())
      WITH CHECK (tenant_id = public.current_tenant_id())`);
  }
  await knex.raw(`DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    -- DELETE: sólo para retirar un lote GENERADO que el cálculo ya no produce (el servicio lo acota).
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ${L} TO app_runtime';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON ${R} TO app_runtime';
  END IF; END $$`);
  await knex.raw(`COMMENT ON TABLE ${L} IS
    '[ICR.Z7] Lote de ajuste de un inventario fisico TOTAL hacia Kepler: un documento (N-A-30 entrada o N-D-30 salida) por seccion (folio, o negativos fuera del folio), calculado contra la FOTO del corte y fechado al corte. Generado -> exportado (archivo o escritor) -> acusado (folio Kepler + quien lo capturo). Un lote exportado no se edita: se contraajusta con un lote ligado. Valores a costo SIN IVA.'`);
  await knex.raw(`COMMENT ON TABLE ${R} IS
    '[ICR.Z7] Renglones congelados de un lote de ajuste: cantidad en la unidad base de Kepler, costo neto SIN IVA con su fuente (NULL = sin costo coherente, nunca 0), y de donde salio la cantidad (foto del corte o libro al generar).'`);

  // ── 5. El interruptor del escritor directo, APAGADO ───────────────────────────────────────
  const hay = await knex.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
  if (!hay.rows[0]?.ok) {
    console.log('[ICR.Z7] commercial.kepler_push_switch no existe: el interruptor queda sin fila (el servicio lo lee como apagado).');
    return;
  }
  const tipos = await tiposActuales(knex);
  if (tipos && !tipos.includes(TIPO)) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista([...tipos, TIPO])}))`);
  }
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  for (const sucursal of SUCURSALES) {
    await knex.raw(
      `INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, nota)
       VALUES (?, ?, ?, false, ?) ON CONFLICT DO NOTHING`, [TENANT, sucursal, TIPO, NOTA]);
  }
  const t = (await knex.raw(
    `SELECT count(*)::int AS filas, count(*) FILTER (WHERE encendida)::int AS encendidas
       FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`, [TENANT, TIPO])).rows[0];
  console.log(`[ICR.Z7] lotes de ajuste listos; interruptor '${TIPO}': ${t.filas} fila(s), ${t.encendidas} encendida(s).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP TABLE IF EXISTS ${R}`);
  await knex.raw(`DROP FUNCTION IF EXISTS commercial.fn_iabl_congelado()`);
  await knex.raw(`DROP TABLE IF EXISTS ${L}`);
  const hay = await knex.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
  if (!hay.rows[0]?.ok) return;
  // Sólo las filas apagadas: si alguien encendió una sucursal, bajar la migración no le quita el permiso.
  await knex.raw(`DELETE FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? AND encendida = false`, [TENANT, TIPO]);
  const quedan = (await knex.raw(`SELECT count(*)::int AS n FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO])).rows[0].n;
  const tipos = await tiposActuales(knex);
  if (!quedan && tipos && tipos.includes(TIPO)) {
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT kepler_push_switch_tipo_ck`);
    await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista(tipos.filter((x) => x !== TIPO))}))`);
  }
};
