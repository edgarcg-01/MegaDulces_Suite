'use strict';
/**
 * `[PQ.199]` R1 — **La caja etiquetada se cuenta por su etiqueta en la carga de traspaso** (anexo T.8, DT40 y DT43).
 *
 * Anexo T §12 (`docs/IMPLEMENTACION/FASES/FASE_PQ_ANEXO_TRASPASOS.md`). Una caja se etiqueta una vez en su vida; en un
 * traspaso se escanea su etiqueta y la lectura dice QUÉ caja fue. Tres cosas:
 *
 *  · `receiving_scans.box_id` (nulo): la caja que se leyó. Vacía en todo lo que ya existe y en toda lectura por código de
 *    producto.
 *  · `ux_receiving_scans_caja_viva`: una caja se cuenta UNA vez mientras su lectura esté viva (sin `undone_at`). Deshacer la
 *    libera; repartir la lectura entre embarques primero marca la vieja y luego pone la nueva, así que tampoco choca.
 *  · el evento `traspasada` en `receiving_box_events`: dónde está una caja lo dice su último traspaso (`despues.sucursal`),
 *    no una columna nueva (DT43).
 *  · R2, el interruptor `etiqueta_traspaso` en `kepler_push_switch` (ley 15: lo nuevo se apaga por sucursal). Encendido,
 *    la carga de esa sucursal pide la caducidad de las cajas que llegaron sin etiqueta y las etiqueta al cerrar (DT41).
 *    Nace sólo para Padre Hidalgo (01) y APAGADO: el piloto de Morelia Madero sigue cerrando como hoy. Sin renglón, apagado.
 *
 * Va ANTES que el código. El que hoy está en producción no conoce la columna ni el evento y no le estorban: la columna es
 * nula y sin valor por omisión (no reescribe la tabla) y la restricción sólo se amplía. Idempotente.
 *
 * @param { import("knex").Knex } knex
 */

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'etiqueta_traspaso';
const SUCURSALES = ['01'];
const EVENTOS_ANTES = ['impresa', 'reimpresa', 'caducidad_corregida', 'anulada'];
const EVENTOS = [...EVENTOS_ANTES, 'traspasada'];
const lista = (xs) => xs.map((x) => `'${x}'::text`).join(', ');

/** Los tipos que hoy acepta el CHECK del interruptor, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  const l = tipos.map((t) => `'${t.replace(/[^a-z_]/g, '')}'`).join(',');
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${l}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  if (!(await knex.schema.withSchema('commercial').hasColumn('receiving_scans', 'box_id'))) {
    await knex.raw(`ALTER TABLE commercial.receiving_scans ADD COLUMN box_id uuid REFERENCES commercial.receiving_boxes(id)`);
  }
  await knex.raw(`COMMENT ON COLUMN commercial.receiving_scans.box_id IS
    '[PQ.199] La caja cuya etiqueta se leyó (DT40). NULL: la lectura fue por código de producto. El code de la lectura es entonces C+clave, para que el reparto entre embarques la resuelva igual que una caja.'`);
  await knex.raw(`CREATE UNIQUE INDEX IF NOT EXISTS ux_receiving_scans_caja_viva
    ON commercial.receiving_scans (tenant_id, box_id) WHERE box_id IS NOT NULL AND undone_at IS NULL`);

  await knex.raw(`ALTER TABLE commercial.receiving_box_events DROP CONSTRAINT IF EXISTS receiving_box_events_evento_check`);
  await knex.raw(`ALTER TABLE commercial.receiving_box_events ADD CONSTRAINT receiving_box_events_evento_check
    CHECK (evento = ANY (ARRAY[${lista(EVENTOS)}]))`);

  // R2: el interruptor, apagado.
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex('commercial.kepler_push_switch')
    .insert(SUCURSALES.map((s) => ({
      tenant_id: TENANT, sucursal: s, tipo: TIPO, encendida: false,
      nota: 'PQ.199 R2: encendido, la carga de traspaso pide la caducidad de las cajas sin etiqueta y las etiqueta al cerrar (DT41). Nace apagado.',
    })))
    .onConflict(['tenant_id', 'sucursal', 'tipo']).ignore();
  const { rows: [sw] } = await knex.raw(
    `SELECT count(*)::int n, count(*) FILTER (WHERE encendida)::int encendidas FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO]);
  console.log(`  [PQ.199] caja en la carga: columna box_id, evento 'traspasada' · interruptor '${TIPO}': ${sw.n} renglón(es), ${sw.encendidas} encendido(s)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Con cajas ya contadas o ya traspasadas se perdería dónde está cada una: se dice y no se hace. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: ev } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.receiving_box_events WHERE evento = 'traspasada'`);
  if (ev[0].n > 0) throw new Error(`[PQ.199] hay ${ev[0].n} evento(s) de traspaso de caja: quitar el evento borra dónde está cada caja`);
  if (await knex.schema.withSchema('commercial').hasColumn('receiving_scans', 'box_id')) {
    const { rows } = await knex.raw(`SELECT count(*)::int AS n FROM commercial.receiving_scans WHERE box_id IS NOT NULL`);
    if (rows[0].n > 0) throw new Error(`[PQ.199] hay ${rows[0].n} lectura(s) por etiqueta de caja: quitar la columna borra qué caja se contó`);
  }
  await knex('commercial.kepler_push_switch').where({ tenant_id: TENANT, tipo: TIPO }).del();
  const tipos = (await tiposActuales(knex)).filter((t) => t !== TIPO);
  if (tipos.length) await rehacerCheck(knex, tipos);
  await knex.raw(`ALTER TABLE commercial.receiving_box_events DROP CONSTRAINT IF EXISTS receiving_box_events_evento_check`);
  await knex.raw(`ALTER TABLE commercial.receiving_box_events ADD CONSTRAINT receiving_box_events_evento_check
    CHECK (evento = ANY (ARRAY[${lista(EVENTOS_ANTES)}]))`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.ux_receiving_scans_caja_viva`);
  await knex.raw(`ALTER TABLE commercial.receiving_scans DROP COLUMN IF EXISTS box_id`);
};
