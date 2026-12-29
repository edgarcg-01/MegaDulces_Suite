'use strict';
/**
 * `[ICR.SEG.28]` — **Volver a contar un producto del seguimiento** (Edgar, 2026-12-29).
 *
 * Prevención ve un conteo dudoso y lo manda contar otra vez, con su motivo. Lo contado no se borra ni se edita (ley 3): la
 * tarea queda `cancelada`, con quién, cuándo y por qué, en su propia lista (`seguimiento_sustituida`), y nace otra tarea
 * `pendiente` del mismo producto para que la cuente otra persona.
 *
 *  1. La lista `seguimiento_sustituida` entra al CHECK de listas, con su forma: conserva producto, cantidad y quién contó, y
 *     nunca estuvo rectificada (eso ya va en un documento: se deshace primero).
 *  2. El mapa de estados del recuento admite `hecha → cancelada`. Hasta hoy la base lo rechaza (`FUERA_DEL_MAPA`).
 *
 * ⭐ Por qué una lista propia y no sólo el estado: las lecturas del seguimiento (la vista de Prevención, los avances, la etapa
 * del cierre y el ajuste a Kepler) y el índice «una tarea por producto» se ciñen a las dos listas de tareas. Fuera de ellas,
 * la sustituida no se cuenta dos veces en ninguna, sin tocar la vista ni el índice.
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-29) ────────────────────────────────────────
 *  · Padre Hidalgo (INV-2026-00034): nueve productos con un conteo que no se sostiene, y ninguna acción del sistema para
 *    pedirlos otra vez. Hacerlo a mano en la base está prohibido con la lista abierta.
 *  · `ck_inv_recounts_list` tiene 17 listas (la última, `seguimiento_parada`, de `20261218141147`).
 *
 * Compatible con el código desplegado: agrega un valor permitido, un CHECK que ninguna fila de hoy cumple y un renglón por
 * tenant en el mapa. Ningún camino de hoy escribe `hecha → cancelada`.
 *
 * Idempotente. No borra nada.
 *
 * @param { import("knex").Knex } knex
 */

const RECUENTOS = 'commercial.inventory_count_recounts';
const MAPA = 'analytics.state_machine_transitions';
const MAQUINA = 'inventory_count_recount';
const DUENO = 'ICR.SEG.28 · autorizado por Edgar el 2026-12-29';
const LISTAS_ANTES = [
  'pasan_a_cero', 'falto_en_una_ubicacion', 'negativo_sin_contar', 'sobrante', 'dirigido', 'tercer_conteo', 'busqueda',
  'muestra', 'recuento_completo', 'escalamiento', 'anaquel', 'barrido', 'barrido_hallazgo', 'seguimiento_buscar',
  'seguimiento_recontar', 'diferencia', 'seguimiento_parada',
];
const lista = (xs) => xs.map((x) => `'${x}'`).join(', ');

async function check(knex, nombre, expr) {
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ${nombre}`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} ADD CONSTRAINT ${nombre} CHECK (${expr})`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);

  await check(knex, 'ck_inv_recounts_list', `list IN (${lista([...LISTAS_ANTES, 'seguimiento_sustituida'])})`);
  await check(
    knex,
    'ck_inv_recounts_seg_sustituida',
    `list <> 'seguimiento_sustituida' OR (status IS NOT DISTINCT FROM 'cancelada' AND item_id IS NOT NULL AND quantity IS NOT NULL
       AND recounted_by IS NOT NULL AND recounted_at IS NOT NULL AND rectified_at IS NULL)`,
  );

  // El mapa tiene RLS forzada: se escribe tenant por tenant, y sólo en los que ya tienen la máquina del recuento.
  const { rows: tenants } = await knex.raw(`SELECT id FROM identity.tenants ORDER BY id`);
  let con = 0;
  for (const { id } of tenants) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [id]);
    const { rows: [maquina] } = await knex.raw(`SELECT count(*)::int AS n FROM ${MAPA} WHERE tenant_id = ?::uuid AND machine = ?`, [id, MAQUINA]);
    if (!maquina.n) continue;
    await knex.raw(
      `INSERT INTO ${MAPA} (tenant_id, machine, from_status, to_status, owner, note)
       SELECT ?::uuid, ?, 'hecha', 'cancelada', ?, 'Prevencion pide volver a contarlo: lo contado queda en seguimiento_sustituida y nace otra tarea.'
        WHERE NOT EXISTS (SELECT 1 FROM ${MAPA} WHERE tenant_id = ?::uuid AND machine = ? AND from_status = 'hecha' AND to_status = 'cancelada')`,
      [id, MAQUINA, DUENO, id, MAQUINA],
    );
    con += 1;
  }

  const { rows: [q] } = await knex.raw(
    `SELECT count(*)::int AS n FROM pg_constraint WHERE conrelid = ?::regclass
        AND ((conname = 'ck_inv_recounts_list' AND pg_get_constraintdef(oid) LIKE '%seguimiento_sustituida%') OR conname = 'ck_inv_recounts_seg_sustituida')`,
    [RECUENTOS],
  );
  if (q.n !== 2) throw new Error('[ICR.SEG.28] los CHECK de la tarea sustituida no quedaron');
  if (!con) throw new Error('[ICR.SEG.28] ningún tenant tiene la máquina de estados del recuento: no se pudo agregar «hecha → cancelada»');
  console.log(`[ICR.SEG.28] la tabla de recuentos admite tareas sustituidas y el mapa admite «hecha → cancelada» (${con} tenant)`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`. Falla si ya hay tareas sustituidas: el CHECK de listas no las admitiría. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await check(knex, 'ck_inv_recounts_list', `list IN (${lista(LISTAS_ANTES)})`);
  await knex.raw(`ALTER TABLE ${RECUENTOS} DROP CONSTRAINT IF EXISTS ck_inv_recounts_seg_sustituida`);
  const { rows: tenants } = await knex.raw(`SELECT id FROM identity.tenants ORDER BY id`);
  for (const { id } of tenants) {
    await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [id]);
    await knex.raw(`DELETE FROM ${MAPA} WHERE tenant_id = ?::uuid AND machine = ? AND from_status = 'hecha' AND to_status = 'cancelada' AND owner = ?`, [id, MAQUINA, DUENO]);
  }
};
