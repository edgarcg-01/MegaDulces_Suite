'use strict';
/**
 * `[ICR.RD1b]` — La base del conteo y reconteo de diferencias (Edgar, 2026-12-14, D30–D36).
 *
 * El modelo (`[ICR.RD1]`, `trece-mas-trece/modelo.ts` con `flujo_diferencias` = 1) pide una tarea nueva: el reconteo
 * ciego de UNA ubicación (renglón: anaquel, nivel, producto) de un producto que no cuadró contra Kepler. Y una hora de
 * corte: el supervisor (o el capitán) corta, y lo que no se alcanzó a recontar pasa a Prevención con nombre (D33).
 *
 *  1. La lista `diferencia` en `inventory_count_recounts`: entra al CHECK de listas, exige cantidad al hacerse, exige
 *     su renglón completo (anaquel, nivel y producto), y una sola viva por renglón (la carrera la gana la base, ley 6).
 *  2. La hora de corte en el folio: `recount_cutoff_at` y `recount_cutoff_by`, los dos o ninguno. Es distinta de
 *     `cut_at` (el corte de Kepler del preconteo).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-14) ───────────────────────────────────────
 *  · `ck_inv_recounts_list` tiene 15 listas; ninguna es `diferencia`. La tabla tiene ~3.3 mil renglones.
 *  · La máquina de estados de R3b (`inventory_count_recount`) va por `status`, no por lista: no cambia.
 *  · `inventory_counts` no tiene ninguna columna de corte del reconteo (sólo `cut_at`).
 *
 * Compatible con el código desplegado: sólo agrega valores permitidos y columnas que admiten nulo. Ningún folio abre
 * todavía el flujo de diferencias (`parametrosParaAbrir` sigue en la versión 2).
 *
 * Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const RECUENTOS = 'commercial.inventory_count_recounts';
const FOLIOS = 'commercial.inventory_counts';
const LISTAS_ANTES = [
  'pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante', 'dirigido', 'tercer_conteo', 'busqueda',
  'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo', 'seguimiento_buscar',
  'seguimiento_recontar',
];
const CON_CANTIDAD_ANTES = ['dirigido', 'tercer_conteo', 'busqueda', 'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido_hallazgo'];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function columna(knex, tabla, nombre, tipo) {
  const [schema, t] = tabla.split('.');
  const { rows } = await knex.raw(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?`,
    [schema, t, nombre],
  );
  if (!rows.length) await knex.raw(`ALTER TABLE ${tabla} ADD COLUMN ${nombre} ${tipo}`);
}

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  // 1) La lista `diferencia`.
  await check(knex, RECUENTOS, 'ck_inv_recounts_list', `list IN (${lista([...LISTAS_ANTES, 'diferencia'])})`);
  await check(
    knex,
    RECUENTOS,
    'ck_inv_recounts_13_cantidad',
    `list NOT IN (${lista([...CON_CANTIDAD_ANTES, 'diferencia'])}) OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL`,
  );
  await check(knex, RECUENTOS, 'ck_inv_recounts_dif_forma', `list <> 'diferencia' OR (aisle_id IS NOT NULL AND bin_id IS NOT NULL AND item_id IS NOT NULL AND status IS NOT NULL)`);
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_dif_viva_renglon ON ${RECUENTOS} (tenant_id, count_id, item_id, bin_id)
      WHERE status IN ('pendiente','tomada') AND list = 'diferencia'`,
  );

  // 2) La hora de corte del reconteo.
  await columna(knex, FOLIOS, 'recount_cutoff_at', 'timestamptz NULL');
  await columna(knex, FOLIOS, 'recount_cutoff_by', 'uuid NULL');
  await check(knex, FOLIOS, 'ck_inv_counts_recount_cutoff', `(recount_cutoff_at IS NULL) = (recount_cutoff_by IS NULL)`);
  await knex.raw(
    `COMMENT ON COLUMN ${FOLIOS}.recount_cutoff_at IS '[ICR.RD1b] Hora de corte del reconteo de diferencias (D33): lo que no se alcanzó a recontar pasa a Prevención. Distinta de cut_at (el corte de Kepler).'`,
  );
  await knex.raw(`COMMENT ON COLUMN ${FOLIOS}.recount_cutoff_by IS '[ICR.RD1b] Quién cortó el reconteo de diferencias: el supervisor o el capitán del folio.'`);

  const { rows } = await knex.raw(
    `SELECT (SELECT count(*) FROM pg_constraint WHERE conname IN ('ck_inv_recounts_dif_forma','ck_inv_counts_recount_cutoff'))::int AS checks,
            (SELECT count(*) FROM pg_indexes WHERE schemaname = 'commercial' AND indexname = 'uq_inv_recounts_dif_viva_renglon')::int AS indices,
            (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name IN ('recount_cutoff_at','recount_cutoff_by'))::int AS columnas`,
  );
  const r = rows[0];
  if (r.checks !== 2 || r.indices !== 1 || r.columnas !== 2) throw new Error(`[ICR.RD1b] quedó incompleta: ${JSON.stringify(r)}`);
  console.log(`[ICR.RD1b] lista «diferencia» y hora de corte: ${r.checks} checks, ${r.indices} índice, ${r.columnas} columnas`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. Falla si ya hay tareas `diferencia` (no se borran). */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`ALTER TABLE ${FOLIOS} DROP CONSTRAINT IF EXISTS ck_inv_counts_recount_cutoff`);
  await knex.raw(`ALTER TABLE ${FOLIOS} DROP COLUMN IF EXISTS recount_cutoff_by`);
  await knex.raw(`ALTER TABLE ${FOLIOS} DROP COLUMN IF EXISTS recount_cutoff_at`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_inv_recounts_dif_viva_renglon`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_dif_forma`);
  await check(knex, RECUENTOS, 'ck_inv_recounts_13_cantidad', `list NOT IN (${lista(CON_CANTIDAD_ANTES)}) OR status IS DISTINCT FROM 'hecha' OR quantity IS NOT NULL`);
  await check(knex, RECUENTOS, 'ck_inv_recounts_list', `list IN (${lista(LISTAS_ANTES)})`);
};
