// SOLO LECTURA. Compara las dos vueltas ciegas de un folio: cuanto coinciden entre si y contra Kepler.
// Uso: node database/scripts/icr/fiabilidad-vueltas.js [FOLIO]   (por omision INV-2026-00023). Lee PROD_DB_URL del .env;
// imprime el host (nunca la URL) y el system_identifier. Ver FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md.
const path = require('path');
const R = path.join(__dirname, '../../..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const FOLIO = process.argv[2] || 'INV-2026-00023';
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : 'n/a');
const eq = (a, b) => Math.abs(a - b) < 0.0005;
(async () => {
  console.log('host:', new URL(url).hostname + ':' + new URL(url).port);
  let items, scans, folio;
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '60s'");
    console.log('sysid:', (await trx.raw('SELECT system_identifier FROM pg_control_system()')).rows[0].system_identifier);
    folio = (await trx.raw(`SELECT id, folio, status, type, current_pass, es_prueba, blind_double_count, ritmo
      FROM commercial.inventory_counts WHERE folio = ?`, [FOLIO])).rows[0];
    console.log(folio);
    items = (await trx.raw(`SELECT id, product_sku, expected_qty::float e, count_1::float c1, count_2::float c2,
        count_3::float c3, final_qty::float f, unit_cost::float cost, counted_by_1 u1, counted_by_2 u2,
        count_1_unit, count_2_unit, status, reason_code
      FROM commercial.inventory_count_items WHERE count_id = ?`, [folio.id])).rows;
    // rack y persona dominantes de cada renglon en cada vuelta (capturas no-undo)
    scans = (await trx.raw(`SELECT item_id, slot, aisle_id, applied_by, count(*)::int n
      FROM commercial.inventory_count_scan_log
      WHERE count_id = ? AND coalesce(capture_kind,'replace') <> 'undo'
      GROUP BY 1,2,3,4`, [folio.id])).rows;
  });
  await knex.destroy();

  const dom = {}; // item|slot -> {aisle, user, racks:Set}
  for (const s of scans) {
    const k = s.item_id + '|' + s.slot;
    const d = (dom[k] ||= { n: 0, aisle: null, user: null, racks: new Set() });
    d.racks.add(s.aisle_id);
    if (s.n > d.n) Object.assign(d, { n: s.n, aisle: s.aisle_id, user: s.applied_by });
  }
  const T = items.length;
  const both = items.filter((i) => i.c1 != null && i.c2 != null);
  const only1 = items.filter((i) => i.c1 != null && i.c2 == null).length;
  const only2 = items.filter((i) => i.c1 == null && i.c2 != null).length;
  const none = items.filter((i) => i.c1 == null && i.c2 == null).length;
  console.log(`\nrenglones ${T} | ambas vueltas ${both.length} | solo 1a ${only1} | solo 2a ${only2} | ninguna ${none}`);
  const agree = both.filter((i) => eq(i.c1, i.c2));
  const within1 = both.filter((i) => Math.abs(i.c1 - i.c2) <= 1);
  const within5 = both.filter((i) => Math.abs(i.c1 - i.c2) <= Math.max(1, 0.05 * Math.max(i.c1, i.c2)));
  console.log(`coinciden exacto ${agree.length} (${pct(agree.length, both.length)}) | dif<=1 ${pct(within1.length, both.length)} | dif<=max(1,5%) ${pct(within5.length, both.length)}`);
  const dis = both.filter((i) => !eq(i.c1, i.c2));
  const vDis = dis.reduce((s, i) => s + (i.cost || 0) * Math.abs(i.c1 - i.c2), 0);
  const withCost = dis.filter((i) => i.cost != null).length;
  console.log(`desacuerdos ${dis.length} | valor |c1-c2| a costo ${vDis.toFixed(0)} (con costo ${withCost}/${dis.length})`);
  // concentracion por valor
  const sorted = dis.map((i) => (i.cost || 0) * Math.abs(i.c1 - i.c2)).sort((a, b) => b - a);
  const top = (p) => sorted.slice(0, Math.ceil(p * sorted.length)).reduce((s, x) => s + x, 0);
  console.log(`top 10% desacuerdos = ${pct(top(0.1), vDis)} del valor | top 20% = ${pct(top(0.2), vDis)}`);
  // verdad aproximada: final_qty
  const fin = dis.filter((i) => i.f != null);
  const fC1 = fin.filter((i) => eq(i.f, i.c1)).length, fC2 = fin.filter((i) => eq(i.f, i.c2)).length;
  console.log(`desacuerdos con final: ${fin.length} | final=c1 ${fC1} | final=c2 ${fC2} | otro ${fin.length - fC1 - fC2}`);
  // senal del libro: c1 contra lo esperado (teorico al corte)
  const near = (a, b) => Math.abs(a - b) <= Math.max(0.0005, 0.02 * Math.abs(b));
  const c1Book = both.filter((i) => i.e != null && near(i.c1, i.e));
  const c1NoBook = both.filter((i) => i.e != null && !near(i.c1, i.e));
  const disIn = (arr) => arr.filter((i) => !eq(i.c1, i.c2)).length;
  console.log(`\nc1 ~ libro (±2%): ${c1Book.length} renglones, desacuerdo ${pct(disIn(c1Book), c1Book.length)}`);
  console.log(`c1 ≠ libro      : ${c1NoBook.length} renglones, desacuerdo ${pct(disIn(c1NoBook), c1NoBook.length)}`);
  // errores de c1 (desacuerdo con final=c2): ¿cuantos tenian c1 ≠ libro?
  const errC1 = dis.filter((i) => i.f != null && eq(i.f, i.c2) && !eq(i.f, i.c1));
  const errC1NoBook = errC1.filter((i) => i.e != null && !near(i.c1, i.e));
  const vErr = (a) => a.reduce((s, i) => s + (i.cost || 0) * Math.abs(i.c1 - i.c2), 0);
  console.log(`errores de c1 (final=c2): ${errC1.length}, valor ${vErr(errC1).toFixed(0)} | con c1≠libro ${errC1NoBook.length} (${pct(errC1NoBook.length, errC1.length)}), valor ${pct(vErr(errC1NoBook), vErr(errC1))}`);
  // por rack y por contador de la 1a vuelta
  const byKey = (fn) => {
    const m = {};
    for (const i of both) { const k = fn(i) ?? '(sin)'; (m[k] ||= { n: 0, d: 0 }); m[k].n++; if (!eq(i.c1, i.c2)) m[k].d++; }
    return Object.entries(m).map(([k, v]) => ({ k, ...v, r: v.d / v.n })).sort((a, b) => b.r - a.r);
  };
  for (const [name, fn] of [['rack 1a', (i) => dom[i.id + '|count_1']?.aisle], ['contador 1a', (i) => dom[i.id + '|count_1']?.user]]) {
    const g = byKey(fn).filter((x) => x.n >= 10);
    const rates = g.map((x) => x.r).sort((a, b) => a - b);
    const q = (p) => (100 * rates[Math.floor(p * (rates.length - 1))]).toFixed(0) + '%';
    const totD = g.reduce((s, x) => s + x.d, 0);
    const worst = g.slice(0, Math.ceil(g.length * 0.2)).reduce((s, x) => s + x.d, 0);
    console.log(`\n${name}: grupos(n>=10) ${g.length} | tasa desacuerdo p10 ${q(0.1)} p50 ${q(0.5)} p90 ${q(0.9)} | peor 20% de grupos = ${pct(worst, totD)} de desacuerdos`);
  }
  // simulacion: muestra de k renglones por rack (1a vuelta); el rack "malo" si su tasa real >= 15%
  const racks = {};
  for (const i of both) { const a = dom[i.id + '|count_1']?.aisle; if (!a) continue; (racks[a] ||= []).push(!eq(i.c1, i.c2)); }
  const rk = Object.values(racks).filter((v) => v.length >= 5);
  const malos = rk.filter((v) => v.filter(Boolean).length / v.length >= 0.15);
  console.log(`\nsimulacion: racks ${rk.length}, renglones ${rk.reduce((s, v) => s + v.length, 0)}, racks malos (>=15% desacuerdo) ${malos.length}`);
  for (const k of [3, 5, 8, 12]) {
    const trials = 300; let det = 0, fp = 0, rec = 0;
    for (let t = 0; t < trials; t++) {
      for (const v of rk) {
        const s = [...v].sort(() => Math.random() - 0.5).slice(0, k);
        rec += s.length;
        const flag = s.some(Boolean);
        const malo = v.filter(Boolean).length / v.length >= 0.15;
        if (flag && malo) det++; if (flag && !malo) fp++;
      }
    }
    const tot = rk.reduce((s, v) => s + v.length, 0);
    console.log(`k=${k}: recuento muestral ${pct(rec / trials, tot)} del folio | racks malos detectados ${pct(det / trials, malos.length)} | racks buenos marcados ${(fp / trials).toFixed(1)} de ${rk.length - malos.length}`);
  }
  // unidades
  const uDiff = both.filter((i) => (i.count_1_unit || '') !== (i.count_2_unit || ''));
  console.log(`\nrenglones con unidad distinta entre vueltas: ${uDiff.length}, de ellos en desacuerdo ${disIn(uDiff)}`);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
