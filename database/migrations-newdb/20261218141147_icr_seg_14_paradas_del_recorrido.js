'use strict';
/**
 * `[ICR.SEG.14]` — **Las paradas del recorrido del seguimiento** (Edgar, 2026-12-18, DS13–DS15; anexo §S.2).
 *
 * El seguimiento se recuenta por lugar: toda la tienda y luego la bodega, pasillo por pasillo. Un producto que está en
 * tienda y en bodega se cuenta en las dos paradas y el sistema suma. Lo contado en cada lugar se guarda en la MISMA
 * tabla de recuentos, como fila hija de la tarea (el patrón de `barrido_hallazgo`): no se crea otra tabla.
 *
 *  1. La lista `seguimiento_parada` entra al CHECK de listas.
 *  2. Su forma (`ck_inv_recounts_seg_parada`): hija de una tarea (`parent_id`), SIN `item_id` (el producto es el de la
 *     madre), nace `hecha` con su cantidad, su unidad, quién y cuándo. Las paradas no se siembran: salen del mapa al
 *     leer, así que no hay paradas pendientes que cancelar ni vencer (y nacer `hecha` ya está en la máquina de estados
 *     `inventory_count_recount`: NULL → hecha).
 *  3. Una sola parada por tarea y ubicación (`uq_inv_recounts_seg_parada`; sin ubicación = «Lo que no tiene lugar»): la
 *     carrera y el doble clic los gana la base (ley 6).
 *
 * ⛔ Por qué SIN `item_id`: la compuerta del inventario, su detalle y el informe del folio cruzan los recuentos con
 * `inventory_count_items` por `item_id`, y la vista del seguimiento (quién contó) y el rastro de un producto también
 * leen por `item_id`. Una parada sin `item_id` no entra a ninguno. El código, además, la excluye por nombre
 * (`SQL_LISTAS_SEGUIMIENTO`): dos candados, porque esas lecturas son listas negras (revisión de los 14 archivos que
 * leen la tabla, 2026-12-18).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-18) ───────────────────────────────────────
 *  · `ck_inv_recounts_list` tiene 16 listas (la última, `diferencia`, de `20261214145104`); ninguna es de paradas.
 *  · La tabla tiene ~3.5 mil renglones; las 135 tareas del seguimiento de La Piedad están canceladas (venció la lista).
 *  · `analytics.state_machine_transitions` (`inventory_count_recount`) permite NULL → hecha.
 *
 * Compatible con el código desplegado: sólo agrega un valor permitido, un CHECK que ninguna fila de hoy cumple (no hay
 * paradas) y un índice parcial vacío.
 *
 * Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const RECUENTOS = 'commercial.inventory_count_recounts';
const LISTAS_ANTES = [
  'pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante', 'dirigido', 'tercer_conteo', 'busqueda',
  'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo', 'seguimiento_buscar',
  'seguimiento_recontar', 'diferencia',
];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, tabla, nombre, expr) {
  await knex.raw(`ALTER TABLE ${tabla} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${tabla} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await check(knex, RECUENTOS, 'ck_inv_recounts_list', `list IN (${lista([...LISTAS_ANTES, 'seguimiento_parada'])})`);
  await check(
    knex,
    RECUENTOS,
    'ck_inv_recounts_seg_parada',
    `list <> 'seguimiento_parada' OR (parent_id IS NOT NULL AND item_id IS NULL AND status = 'hecha'
       AND quantity IS NOT NULL AND qty_unit IS NOT NULL AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL)`,
  );
  await knex.raw(
    `CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_recounts_seg_parada ON ${RECUENTOS}
       (tenant_id, parent_id, COALESCE(bin_id, '00000000-0000-0000-0000-000000000000'::uuid))
     WHERE list = 'seguimiento_parada'`,
  );
  await knex.raw(
    `COMMENT ON INDEX commercial.uq_inv_recounts_seg_parada IS '[ICR.SEG.14] Una parada del recorrido del seguimiento por tarea y ubicacion (sin ubicacion = lo que no tiene lugar).'`,
  );

  const { rows } = await knex.raw(
    `SELECT count(*)::int AS n FROM pg_constraint WHERE conname IN ('ck_inv_recounts_list', 'ck_inv_recounts_seg_parada')
        AND conrelid = ?::regclass AND (conname <> 'ck_inv_recounts_list' OR pg_get_constraintdef(oid) LIKE '%seguimiento_parada%')`,
    [RECUENTOS],
  );
  if (rows[0].n !== 2) throw new Error('[ICR.SEG.14] los CHECK de las paradas no quedaron');
  console.log('[ICR.SEG.14] la tabla de recuentos admite las paradas del recorrido (seguimiento_parada)');
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Falla si ya hay paradas: el CHECK de listas no las admitiría. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(`DROP INDEX IF EXISTS commercial.uq_inv_recounts_seg_parada`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_parada`);
  await check(knex, RECUENTOS, 'ck_inv_recounts_list', `list IN (${lista(LISTAS_ANTES)})`);
};
