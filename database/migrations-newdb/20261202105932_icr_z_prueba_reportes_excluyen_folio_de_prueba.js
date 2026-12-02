'use strict';
/**
 * `[ICR.Z.PRUEBA]` — **Las vistas de reportes reales excluyen el folio de prueba.**
 *
 * Va DESPUÉS de `20261202105205` (que crea `commercial.inventory_counts.es_prueba`). Dos vistas leen
 * folios reconciliados como dato de negocio, y un folio de prueba reconciliado las contaminaría:
 *
 *  · `analytics.v_existencia_dictamen` — su CTE `conteos` marca el producto como `apoyo =
 *    'conteo_fisico'` si estuvo en un folio reconciliado. Un ensayo de 2 anaqueles no es un conteo
 *    físico que respalde la existencia.
 *  · `analytics.v_count_clock` — «cuándo se contó por última vez» por (almacén, producto, ritmo), de
 *    donde salen los vencidos del calendario ABC. Un ensayo no pone el reloj en cero.
 *
 * ── Cómo, sin copiar la definición ───────────────────────────────────────────────────────────
 * Cada vista se reescribe desde su definición VIGENTE (`pg_get_viewdef`), agregando
 * `AND NOT <alias>.es_prueba` junto al filtro de reconciliado, con sus opciones (`security_invoker`)
 * conservadas. Así no se arrastra una copia vieja de la vista (regla 2) ni se pisa un cambio
 * posterior. ⛔ Si el ancla no aparece EXACTAMENTE una vez, la migración FALLA en vez de dejar la
 * vista sin filtro en silencio (regla 11). Si la vista no existe en esta base, no hay nada que
 * filtrar y se dice en el log.
 *
 * Idempotente: una vista que ya filtra `es_prueba` no se toca.
 *
 * @param { import("knex").Knex } knex
 */

const VISTAS = [
  {
    nombre: 'analytics.v_existencia_dictamen',
    ancla: /(cc\.reconciled_at IS NOT NULL)/g,
    con: '$1 AND NOT cc.es_prueba',
    sin: /\s+AND NOT cc\.es_prueba/g,
  },
  {
    nombre: 'analytics.v_count_clock',
    // pg_get_viewdef escribe la columna varchar con sus casts: `c.status::text = 'reconciled'::text`.
    ancla: /(c\.status(?:::text)? = 'reconciled'(?:::(?:text|character varying))?)/g,
    con: '$1 AND NOT c.es_prueba',
    sin: /\s+AND NOT c\.es_prueba/g,
  },
];

async function reescribir(knex, nombre, transformar) {
  const { rows } = await knex.raw(
    `SELECT to_regclass(?) IS NOT NULL AS existe`, [nombre]);
  if (!rows[0].existe) {
    console.log(`[ICR.Z.PRUEBA] ${nombre} no existe en esta base: nada que filtrar.`);
    return;
  }
  const { rows: d } = await knex.raw(
    `SELECT pg_get_viewdef(c.oid, true) AS def, c.reloptions AS opciones
       FROM pg_class c WHERE c.oid = ?::regclass`, [nombre]);
  const def = d[0].def.replace(/;\s*$/, '');
  const nuevo = transformar(def);
  if (nuevo === null) return;
  const opciones = Array.isArray(d[0].opciones) && d[0].opciones.length ? ` WITH (${d[0].opciones.join(', ')})` : '';
  await knex.raw(`CREATE OR REPLACE VIEW ${nombre}${opciones} AS ${nuevo}`);
}

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  const { rows: col } = await knex.raw(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'commercial' AND table_name = 'inventory_counts' AND column_name = 'es_prueba'`);
  if (!col.length) throw new Error('Falta commercial.inventory_counts.es_prueba: aplica antes 20261202105205.');
  for (const v of VISTAS) {
    await reescribir(knex, v.nombre, (def) => {
      if (/es_prueba/.test(def)) return null; // ya filtra
      const n = (def.match(v.ancla) || []).length;
      if (n !== 1)
        throw new Error(`${v.nombre}: el filtro de reconciliado aparece ${n} veces (se esperaba 1); no se reescribe a ciegas.`);
      return def.replace(v.ancla, v.con);
    });
  }
};

/** Quita el filtro, dejando cada vista como estaba. */
exports.down = async function down(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '5s'`);
  for (const v of VISTAS) {
    await reescribir(knex, v.nombre, (def) => (/es_prueba/.test(def) ? def.replace(v.sin, '') : null));
  }
};
