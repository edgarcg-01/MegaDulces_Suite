'use strict';
/**
 * `[CANON.7.14]` — Borra cuatro copias MUERTAS de `analytics` cuyos importers se retiraron en `[CANON.7.12]`
 * (12ac2dbeb): nadie las vuelve a llenar y nadie las lee.
 *
 *   analytics.pos_ticket_sales          ← import-pos-ticket-sales.js (borrado)
 *   analytics.stock_ledger              ← import-kardex.js (borrado)
 *   analytics.pos_cashiers              ← import-pos-cashiers.js (borrado)
 *   analytics.erp_purchase_adjustments  ← import-purchase-adjustments.js (borrado)
 *
 * Autorizado por Edgar el 2026-12-07 («si, hagamoslo»), con respaldo previo.
 *
 * ── Lo medido antes (sólo lectura, prod, 2026-12-07) ────────────────────────────────────────
 *  · Filas: pos_ticket_sales 4,912 · stock_ledger 29,308 · pos_cashiers 1,375 · erp_purchase_adjustments 1,712
 *    (24 MB, 26 MB, 712 kB y 640 kB con índices).
 *  · Ningún lector en el código (sólo comentarios); ninguna vista, matvista ni función las nombra; ninguna llave
 *    foránea apunta a ellas (las suyas salen hacia `commercial.warehouses` y se van con ellas). Ninguna tiene RLS.
 *  · Respaldo de las cuatro, con datos, antes de borrar:
 *    `md:~/respaldos/canon713/traspasos_y_4_muertas_antes_de_borrar_20261207_215451.dump` (pg_dump -Fc; verificado
 *    con pg_restore -l: TABLE y TABLE DATA de las cuatro).
 *
 * Guardas: si de alguna depende una vista o le apunta una llave foránea, o si no es una tabla, no se borra NINGUNA.
 *
 * Idempotente: la que ya no existe se salta.
 *
 * @param { import("knex").Knex } knex
 */

const MUERTAS = ['analytics.pos_ticket_sales', 'analytics.stock_ledger', 'analytics.pos_cashiers', 'analytics.erp_purchase_adjustments'];
const RESPALDO = 'md:~/respaldos/canon713/traspasos_y_4_muertas_antes_de_borrar_20261207_215451.dump';

exports.up = async function up(knex) {
  await knex.raw(`SET LOCAL lock_timeout = '10s'`);
  const vivas = [];
  for (const t of MUERTAS) {
    const k = (await knex.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass(?)`, [t])).rows[0]?.relkind || null;
    if (k === null) continue;
    if (k !== 'r') throw new Error(`[CANON.7.14] ${t} no es una tabla (relkind=${k}): no se borra ninguna.`);
    const deps = (await knex.raw(`
      SELECT DISTINCT r.ev_class::regclass::text AS obj FROM pg_depend d JOIN pg_rewrite r ON r.oid = d.objid
       WHERE d.classid = 'pg_rewrite'::regclass AND d.refobjid = to_regclass(?) AND r.ev_class <> d.refobjid
      UNION
      SELECT conname || ' en ' || conrelid::regclass::text FROM pg_constraint WHERE contype = 'f' AND confrelid = to_regclass(?)`,
    [t, t])).rows;
    if (deps.length) {
      throw new Error(`[CANON.7.14] de ${t} depende ${deps.map((d) => d.obj).join(', ')}: no se borra ninguna.`);
    }
    const n = (await knex.raw(`SELECT count(*)::int AS n FROM ${t}`)).rows[0].n;
    vivas.push({ t, n });
  }
  for (const { t, n } of vivas) {
    await knex.raw(`DROP TABLE ${t}`);
    console.log(`  ✓ [CANON.7.14] borrada ${t} (${n} filas; respaldo en ${RESPALDO})`);
  }
  if (!vivas.length) console.log('  · [CANON.7.14] ninguna de las cuatro existe: nada que borrar');
};

/**
 * No se recrean: eran copias sin quien las llene ni quien las lea. Si hiciera falta una, se restaura del respaldo:
 *   pg_restore -d railway -n analytics -t <tabla> <respaldo>
 */
exports.down = async function down() {
  console.log(`  · [CANON.7.14] down: las cuatro copias no se recrean; si hace falta una, pg_restore -n analytics -t <tabla> de ${RESPALDO}`);
};
