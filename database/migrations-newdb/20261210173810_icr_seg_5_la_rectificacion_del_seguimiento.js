'use strict';
/**
 * `[ICR.SEG.5]` — **La rectificación del seguimiento, como documento** (C0 de C2b).
 *
 * Prevención rectifica producto por producto (Edgar, 2026-12-10): lo que la sucursal encontró menos lo que Kepler tenía
 * al recontar. La rectificación NO es una tabla nueva (ley 9): se apoya en las dos piezas que ya existen.
 *  · La tarea del recuento (`commercial.inventory_count_recounts`) guarda quién rectificó, cuándo y en qué lote:
 *    `rectified_at`, `rectified_by`, `rectified_batch_id`. Las tres van juntas o ninguna (CHECK). Deshacer vale
 *    mientras el lote no sale a Kepler; después, el contraajuste del lote (ley 3).
 *  · El lote del ajuste a Kepler (`commercial.inventory_adjustment_batches`) gana la sección `seguimiento`: un lote de
 *    entrada (N-A-30) y uno de salida (N-D-30) ABIERTOS por folio, a los que se suma cada rectificación del día. Los ya
 *    escritos se quedan como están; por eso el índice de «un lote vivo por sección» deja fuera al seguimiento, y uno
 *    propio exige un solo lote abierto (`generado`, que no sea un contraajuste) por folio y documento.
 *  · El renglón del lote dice de qué recuento salió (`recount_id`, ley 12: la cifra se recorre hasta su documento) y su
 *    cantidad sale de `recuento − Kepler al recontar` (fuente nueva). El libro del lote es `al_recontar`.
 *
 * Compatible con la API desplegada: columnas nullables, los CHECK sólo se AMPLÍAN y el índice viejo sigue cubriendo
 * las secciones de siempre. Idempotente. Los dos lotes que hay hoy en prod no son del seguimiento.
 *
 * @param { import("knex").Knex } knex
 */
const REC = 'commercial.inventory_count_recounts';
const LOTE = 'commercial.inventory_adjustment_batches';
const RENG = 'commercial.inventory_adjustment_batch_lines';

const SECCIONES = ['folio', 'negativos_fuera_del_folio'];
const LIBROS = ['vivo', 'congelado', 'no_medido', 'foto'];
const FUENTES = ['foto', 'foto_y_libro_al_generar', 'libro_al_generar'];
const lista = (xs) => xs.map((x) => `'${x}'::text`).join(', ');

async function falta(knex, tabla, columna) {
  const [schema, table] = tabla.split('.');
  // ⛔ Un constructor de esquema nuevo por pregunta: reusado, acumula las consultas y la segunda contesta la primera.
  return !(await knex.schema.withSchema(schema).hasColumn(table, columna));
}

async function cambiarCheck(knex, tabla, nombre, definicion) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${definicion})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // ── La tarea del recuento: quién rectificó, cuándo y en qué lote ──
  if (await falta(knex, REC, 'rectified_at')) await knex.raw(`ALTER TABLE ${REC} ADD COLUMN rectified_at timestamptz`);
  if (await falta(knex, REC, 'rectified_by')) await knex.raw(`ALTER TABLE ${REC} ADD COLUMN rectified_by uuid`);
  if (await falta(knex, REC, 'rectified_batch_id'))
    await knex.raw(`ALTER TABLE ${REC} ADD COLUMN rectified_batch_id uuid REFERENCES ${LOTE}(id)`);
  await cambiarCheck(knex, REC, 'ck_inv_recounts_rectificada_completa',
    `(rectified_at IS NULL) = (rectified_by IS NULL) AND (rectified_at IS NULL) = (rectified_batch_id IS NULL)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_inv_recounts_rectified_batch ON ${REC} (rectified_batch_id) WHERE rectified_batch_id IS NOT NULL`);

  // ── El lote: la sección del seguimiento y su libro ──
  await cambiarCheck(knex, LOTE, 'ck_iab_seccion', `seccion = ANY (ARRAY[${lista([...SECCIONES, 'seguimiento'])}])`);
  await cambiarCheck(knex, LOTE, 'ck_iab_libro_fuente', `libro_fuente = ANY (ARRAY[${lista([...LIBROS, 'al_recontar'])}])`);
  // El índice de «un lote vivo por sección» deja fuera al seguimiento: ahí hay muchos lotes escritos y uno abierto.
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_iab_vivo`);
  await knex.raw(`CREATE UNIQUE INDEX uq_iab_vivo ON ${LOTE} (tenant_id, count_id, seccion, documento)
                   WHERE contraajuste_de IS NULL AND estado <> 'contraajustado' AND seccion <> 'seguimiento'`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS uq_iab_seguimiento_abierto ON ${LOTE} (tenant_id, count_id, documento)
                   WHERE seccion = 'seguimiento' AND estado = 'generado' AND contraajuste_de IS NULL`);

  // ── El renglón: de qué recuento salió y de dónde sale su cantidad ──
  if (await falta(knex, RENG, 'recount_id'))
    await knex.raw(`ALTER TABLE ${RENG} ADD COLUMN recount_id uuid REFERENCES ${REC}(id)`);
  await knex.raw(`CREATE INDEX IF NOT EXISTS ix_iabl_recount ON ${RENG} (recount_id) WHERE recount_id IS NOT NULL`);
  await cambiarCheck(knex, RENG, 'ck_iabl_fuente',
    `fuente_cantidad = ANY (ARRAY[${lista([...FUENTES, 'recuento_menos_kepler_al_recontar'])}])`);

  await knex.raw(`COMMENT ON COLUMN ${REC}.rectified_batch_id IS
    'ICR.SEG.5 - Lote del ajuste a Kepler (seccion seguimiento) donde entro la rectificacion de este recuento. Con rectified_at y rectified_by: las tres o ninguna.'`);
  await knex.raw(`COMMENT ON COLUMN ${RENG}.recount_id IS 'ICR.SEG.5 - Recuento del seguimiento del que sale este renglon (recuento menos Kepler al recontar).'`);
};

/**
 * Deshace lo propio. ⛔ Si ya hay lotes del seguimiento, NO baja: los CHECK angostos los rechazarían y borrar un lote
 * asentado está prohibido (ley 3). Se dice y se para.
 */
exports.down = async function down(knex) {
  const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM ${LOTE} WHERE seccion = 'seguimiento'`);
  if (rows[0].n > 0) throw new Error(`[ICR.SEG.5] hay ${rows[0].n} lote(s) del seguimiento: no se deshace.`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_iab_seguimiento_abierto`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_iab_vivo`);
  await knex.raw(`CREATE UNIQUE INDEX uq_iab_vivo ON ${LOTE} (tenant_id, count_id, seccion, documento)
                   WHERE contraajuste_de IS NULL AND estado <> 'contraajustado'`);
  await cambiarCheck(knex, LOTE, 'ck_iab_seccion', `seccion = ANY (ARRAY[${lista(SECCIONES)}])`);
  await cambiarCheck(knex, LOTE, 'ck_iab_libro_fuente', `libro_fuente = ANY (ARRAY[${lista(LIBROS)}])`);
  await knex.raw(`UPDATE ${RENG} SET recount_id = NULL WHERE recount_id IS NOT NULL`);
  await cambiarCheck(knex, RENG, 'ck_iabl_fuente', `fuente_cantidad = ANY (ARRAY[${lista(FUENTES)}])`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_iabl_recount`);
  await knex.raw(`ALTER TABLE ${RENG} DROP COLUMN IF EXISTS recount_id`);
  await knex.raw(`ALTER TABLE ${REC} DROP CONSTRAINT IF EXISTS ck_inv_recounts_rectificada_completa`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ix_inv_recounts_rectified_batch`);
  await knex.raw(`ALTER TABLE ${REC} DROP COLUMN IF EXISTS rectified_batch_id`);
  await knex.raw(`ALTER TABLE ${REC} DROP COLUMN IF EXISTS rectified_by`);
  await knex.raw(`ALTER TABLE ${REC} DROP COLUMN IF EXISTS rectified_at`);
};
