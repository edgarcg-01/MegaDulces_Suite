'use strict';
/**
 * `[ICR.8E.33]` — **El ajuste inicial: qué parte del dinero revisa Prevención, y cómo se lee lo demás.**
 *
 * Edgar, 2026-12-27: «dos tercios, y lo demás se hace el ajuste (…) se cierra parcial, y una vez Prevención termine, se
 * finaliza el inventario».
 *
 *  1. La parte del dinero es una regla de Dirección (ley 5): pregunta `inventario.prevencion.parte_del_dinero`. Lo dicho
 *     por chat entra como PROPUESTA; mientras no se conteste, el cierre usa esos dos tercios y dice de dónde salieron.
 *  2. El cierre «inicial» escribe la clase `I` (se ajustó sin confirmar). La vista del seguimiento la mandaba a
 *     «sin_diferencia», que es falso: ahora es `ajuste_inicial`. No se siembra: a Prevención sólo va la clase `P`.
 *
 * La vista se cambia sobre su definición VIVA, no con una copia: si otra migración la cambió, su cambio se conserva. Si
 * no se reconoce el lugar, truena sin tocar nada. Idempotente; no borra nada.
 *
 * @param { import("knex").Knex } knex
 */
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const VISTA = 'commercial.v_inventory_count_followup';
const KEY = 'inventario.prevencion.parte_del_dinero';
const FINAL = /ELSE 'sin_diferencia'::text/g;

const definicion = async (knex) => (await knex.raw(`SELECT pg_get_viewdef(to_regclass('${VISTA}'), true) AS d`)).rows[0].d;
const reemplazar = (knex, sql) => knex.raw(`CREATE OR REPLACE VIEW ${VISTA} WITH (security_invoker = true) AS ${sql}`.replace(/\?/g, '\\?'));

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  await knex.raw(
    `INSERT INTO platform.business_definitions
       (tenant_id, key, area, consumer, question, decides, value_type, unit, suggested_value, suggested_source)
     SELECT ?::uuid, ?, 'direccion', 'Cierre del inventario 13+13', ?, ?, 'percent', '% del dinero en diferencia', ?::jsonb, ?
      WHERE EXISTS (SELECT 1 FROM identity.tenants WHERE id = ?::uuid)
     ON CONFLICT (tenant_id, key) DO NOTHING`,
    [TENANT, KEY,
      '¿Qué parte del dinero en diferencia (a costo, sin IVA) revisa Prevención antes de finalizar un inventario?',
      'Los productos sin confirmar que más dinero traen, hasta juntar esta parte, se quedan como Kepler y pasan a Prevención; los demás se ajustan a lo contado en el ajuste inicial. Mientras no se conteste, se usan dos tercios.',
      JSON.stringify(66.67), 'Edgar, 2026-12-27, por chat, al cerrar INV-2026-00031', TENANT]);

  const d = await definicion(knex);
  if (!d) { console.log(`[ICR.8E.33] no existe ${VISTA}: nada que cambiar.`); return; }
  if (d.includes(`'ajuste_inicial'`)) return;
  if ((d.match(FINAL) ?? []).length !== 1) throw new Error(`[ICR.8E.33] ${VISTA} cambió: no reconozco dónde va la clase I. No se tocó.`);
  await reemplazar(knex, d.replace(FINAL, `WHEN r.close_class::text = 'I'::text THEN 'ajuste_inicial'::text\n                    ELSE 'sin_diferencia'::text`));
  if (!(await definicion(knex)).includes(`'ajuste_inicial'`)) throw new Error('[ICR.8E.33] la vista no quedó con el grupo nuevo.');
};

/** Quita el grupo de la vista. La pregunta se queda: puede tener ya una respuesta de Dirección. */
exports.down = async function down(knex) {
  const d = await definicion(knex);
  if (d?.includes(`'ajuste_inicial'`)) await reemplazar(knex, d.replace(/\s*WHEN r\.close_class::text = 'I'::text THEN 'ajuste_inicial'::text/, ''));
};
