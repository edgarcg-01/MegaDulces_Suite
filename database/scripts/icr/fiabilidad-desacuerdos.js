// SOLO LECTURA. Clasifica los desacuerdos entre las dos vueltas por causa: unidad, anaquel, doble captura, factor, cero.
// Uso: node database/scripts/icr/fiabilidad-desacuerdos.js [FOLIO]   (por omision INV-2026-00023). Lee PROD_DB_URL del .env;
// imprime el host (nunca la URL). Ver FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md.
const path = require('path');
const R = path.join(__dirname, '../../..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const FOLIO = process.argv[2] || 'INV-2026-00023';
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const eq = (a, b) => Math.abs(a - b) < 0.0005;
const near = (a, b) => Math.abs(a - b) <= Math.max(0.0005, 0.02 * Math.abs(b));
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : 'n/a');
(async () => {
  console.log('host:', new URL(url).hostname);
  let items, racks, cost;
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY'); await trx.raw("SET LOCAL statement_timeout='60s'");
    const id = (await trx.raw(`SELECT id FROM commercial.inventory_counts WHERE folio = ?`, [FOLIO])).rows[0].id;
    items = (await trx.raw(`SELECT id, expected_qty::float e, count_1::float c1, count_2::float c2, count_1_unit u1, count_2_unit u2, unit_factor::float uf
      FROM commercial.inventory_count_items WHERE count_id=? AND count_1 IS NOT NULL AND count_2 IS NOT NULL`, [id])).rows;
    racks = (await trx.raw(`SELECT item_id, slot, array_agg(DISTINCT aisle_id) r, count(*) FILTER (WHERE capture_kind IS DISTINCT FROM 'undo')::int n
      FROM commercial.inventory_count_scan_log WHERE count_id=? GROUP BY 1,2`, [id])).rows;
  });
  await knex.destroy();
  const R2 = {}; for (const r of racks) R2[r.item_id + r.slot] = r;
  const dis = items.filter((i) => !eq(i.c1, i.c2));
  const cls = {};
  const put = (k, i) => (cls[k] ||= []).push(i);
  for (const i of dis) {
    const a = R2[i.id + 'count_1'], b = R2[i.id + 'count_2'];
    const ra = (a?.r || []).sort().join(), rb = (b?.r || []).sort().join();
    const hi = Math.max(i.c1, i.c2), lo = Math.min(i.c1, i.c2);
    const ratio = lo > 0 ? hi / lo : null;
    if ((i.u1 || '') !== (i.u2 || '')) put('unidad distinta entre vueltas', i);
    else if (ra !== rb) put('lo encontraron en anaqueles distintos', i);
    else if (ratio && Math.abs(ratio - 2) < 0.001) put('exactamente el doble (doble captura)', i);
    else if (ratio && Number.isInteger(+ratio.toFixed(6)) && ratio >= 3) put('multiplo entero >=3 (factor de caja)', i);
    else if (lo === 0) put('una vuelta en cero', i);
    else if (hi - lo <= 1) put('diferencia de 1', i);
    else if ((hi - lo) / hi <= 0.1) put('diferencia <=10%', i);
    else put('otra', i);
  }
  console.log(`desacuerdos ${dis.length} de ${items.length}`);
  for (const [k, v] of Object.entries(cls).sort((a, b) => b[1].length - a[1].length)) {
    const c1b = v.filter((i) => i.e != null && near(i.c1, i.e)).length, c2b = v.filter((i) => i.e != null && near(i.c2, i.e)).length;
    console.log(`${k.padEnd(40)} ${String(v.length).padStart(4)} (${pct(v.length, dis.length)}) | c1~libro ${c1b} | c2~libro ${c2b}`);
  }
  const c1b = dis.filter((i) => i.e != null && near(i.c1, i.e)).length, c2b = dis.filter((i) => i.e != null && near(i.c2, i.e)).length;
  console.log(`\nen desacuerdo: c1 coincide con libro ${c1b} | c2 coincide con libro ${c2b} | ninguna ${dis.length - c1b - c2b}`);
  const agreeAll = items.filter((i) => eq(i.c1, i.c2));
  console.log(`en acuerdo (${agreeAll.length}): tambien ~libro ${agreeAll.filter((i) => near(i.c1, i.e)).length}`);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
