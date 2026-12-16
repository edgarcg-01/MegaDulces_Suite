'use strict';
/**
 * `[ICR.R6c]` — **El interruptor del inventario real, por sucursal, APAGADO en las nueve** (D43, Edgar 2026-12-16).
 *
 * Un inventario TOTAL que no es de prueba es un evento con gente a la vez: congela la tienda y su ajuste va a Kepler.
 * La veda dice que no se hace sin el simulacro de esa sucursal aprobado; hasta hoy nada lo impedía. Esta migración
 * agrega el tipo `inventario_real` a `commercial.kepler_push_switch` (la pieza por sucursal y tipo que ya existe,
 * ley 9) y le pone un renglón APAGADO a cada sucursal que ya tiene el del escritor de inventario (`inventario_fisico`):
 * la lista sale del dato, no de una constante (ley 5).
 *
 * ── Lo medido antes (prod, sólo lectura, 2026-12-16) ─────────────────────────────────────────────────────────
 *  · `inventario_fisico` tiene 9 renglones (00 a 08), los 9 apagados; `inventario_real` no existe en el CHECK.
 *  · El código ya lee una sucursal conocida sin renglón como apagada: aplicar esta migración no cambia qué se puede
 *    abrir; deja el renglón con su nota y permite encenderlo desde la pantalla.
 *
 * Idempotente. No enciende nada.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const TIPO = 'inventario_real';
const DE_DONDE = 'inventario_fisico';
const NOTA = '[ICR.R6c] Nace apagado (D43). Se enciende por sucursal cuando su simulacro con gente está aprobado.';
const lista = (xs) => xs.map((x) => `'${x.replace(/[^a-z_]/g, '')}'`).join(',');

/** Los tipos que hoy acepta el CHECK, leídos de la propia restricción: no se reescribe una lista de memoria. */
async function tiposActuales(knex) {
  const { rows } = await knex.raw(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE conrelid = 'commercial.kepler_push_switch'::regclass AND conname = 'kepler_push_switch_tipo_ck'`);
  if (!rows.length) return [];
  return [...rows[0].def.matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]);
}

async function rehacerCheck(knex, tipos) {
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch DROP CONSTRAINT IF EXISTS kepler_push_switch_tipo_ck`);
  await knex.raw(`ALTER TABLE commercial.kepler_push_switch ADD CONSTRAINT kepler_push_switch_tipo_ck CHECK (tipo IN (${lista(tipos)}))`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await knex.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
  if (!hay.rows[0]?.ok) {
    console.log('[ICR.R6c] commercial.kepler_push_switch no existe: sin renglones (el servicio lo lee como «sin tabla» y no abre un real).');
    return;
  }
  const tipos = await tiposActuales(knex);
  if (tipos.length && !tipos.includes(TIPO)) await rehacerCheck(knex, [...tipos, TIPO]);
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  await knex.raw(
    `INSERT INTO commercial.kepler_push_switch (tenant_id, sucursal, tipo, encendida, nota)
     SELECT tenant_id, sucursal, ?, false, ? FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?
     ON CONFLICT (tenant_id, sucursal, tipo) DO NOTHING`, [TIPO, NOTA, TENANT, DE_DONDE]);
  const t = (await knex.raw(
    `SELECT count(*)::int AS filas, count(*) FILTER (WHERE encendida)::int AS encendidas, string_agg(sucursal, ',' ORDER BY sucursal) AS suc
       FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ?`, [TENANT, TIPO])).rows[0];
  console.log(`[ICR.R6c] interruptor '${TIPO}': ${t.filas} renglón(es) (${t.suc ?? '—'}), ${t.encendidas} encendido(s).`);
};

/** Deshace EXACTAMENTE lo que hizo el `up`, ni una fila más. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const hay = await knex.raw(`SELECT to_regclass('commercial.kepler_push_switch') IS NOT NULL AS ok`);
  if (!hay.rows[0]?.ok) return;
  await knex.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
  // Sólo los apagados: si alguien encendió una sucursal, bajar la migración no se lo quita en silencio.
  await knex.raw(`DELETE FROM commercial.kepler_push_switch WHERE tenant_id = ? AND tipo = ? AND encendida = false`, [TENANT, TIPO]);
  const quedan = (await knex.raw(`SELECT count(*)::int AS n FROM commercial.kepler_push_switch WHERE tipo = ?`, [TIPO])).rows[0].n;
  if (quedan === 0) {
    const tipos = (await tiposActuales(knex)).filter((x) => x !== TIPO);
    if (tipos.length) await rehacerCheck(knex, tipos);
  }
};
