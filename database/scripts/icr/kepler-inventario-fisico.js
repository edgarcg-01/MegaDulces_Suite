// SOLO LECTURA. Un inventario fisico de Kepler, de punta a punta: las hojas (pre-captura N-A-44), el acta
// (N-A-45 = suma de las hojas), los ajustes (N-A-30 sobrante, N-D-30 faltante) y un testigo independiente
// del conteo: lo vendido DESPUES (kdij). Si salio mas de lo contado antes de cualquier entrada, la
// mercancia existia y se conto de menos. Es un PISO: no ve lo contado de mas ni lo que no se vendio.
// Uso: node database/scripts/icr/kepler-inventario-fisico.js [SUCURSAL] [FECHA]   (por omision 01 2026-09-11, PH)
// Lee PROD_DB_URL del .env; imprime el host (nunca la URL). Ver FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md §2.
const path = require('path');
const R = path.join(__dirname, '../../..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const SUC = process.argv[2] || '01';
const FECHA = process.argv[3] || '2026-09-11';
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const P = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : 'n/a');
const near = (d, t) => Math.abs(d) <= Math.max(1, 0.02 * Math.abs(t)) + 1e-9; // ±2 % o 1 pieza (D-F2)
const SIN = `btrim(l.c8) NOT IN ('00001','00002','00022')`;

(async () => {
  console.log('host:', new URL(url).hostname, '| sucursal', SUC, '| fecha', FECHA);
  let ajustes, cab, ren, mov;
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY');
    await trx.raw("SET LOCAL statement_timeout = '120s'");
    const J = `JOIN kepler_ods.kdm2 l ON l.sucursal=m.sucursal AND l.c1=m.c1 AND l.c2=m.c2 AND l.c3=m.c3 AND l.c4=m.c4 AND l.c5=m.c5 AND l.c6=m.c6`;
    ajustes = (await trx.raw(`
      SELECT DISTINCT ON (l.c3, l.c4, l.c5, l.c6, l.c7) m.c3 nat, m.c4::int td, btrim(l.c8) sku, l.c9::float qty, btrim(l.c11) uni
        FROM kepler_ods.kdm1 m ${J}
       WHERE m.sucursal=? AND m.c1=? AND m.c2='N' AND m.c43='N' AND m.c9::date=?
         AND ((m.c3='A' AND m.c4 IN (30,45)) OR (m.c3='D' AND m.c4=30)) AND ${SIN}`, [SUC, SUC, FECHA])).rows;
    cab = (await trx.raw(`
      SELECT c6 folio, c43 st, btrim(coalesce(c11,'')) ref, btrim(coalesce(c24,'')) quien, c69 hora
        FROM kepler_ods.kdm1 WHERE sucursal=? AND c1=? AND c2='N' AND c3='A' AND c4=44 AND c9::date=? ORDER BY c6`,
    [SUC, SUC, FECHA])).rows;
    ren = (await trx.raw(`
      SELECT DISTINCT ON (l.c6, l.c7) l.c6 folio, btrim(l.c8) sku, l.c9::float qty
        FROM kepler_ods.kdm1 m ${J}
       WHERE m.sucursal=? AND m.c1=? AND m.c2='N' AND m.c3='A' AND m.c4=44 AND m.c9::date=? AND m.c43 <> 'C' AND ${SIN}`,
    [SUC, SUC, FECHA])).rows;
    mov = (await trx.raw(`
      SELECT btrim(c3) sku, c10::date dia, sum(c11) FILTER (WHERE c30='E')::float e, sum(c11) FILTER (WHERE c30='S')::float s
        FROM kepler_ods.kdij
       WHERE sucursal=? AND c1=? AND c10 >= ?::date + 1 AND NOT (c4='N' AND c6 IN (30,44,45))
       GROUP BY 1,2`, [SUC, SUC, FECHA])).rows; // desde el DIA SIGUIENTE: el dia del conteo trae ventas de antes de contar
  });
  await knex.destroy();

  // --- El acta y sus ajustes ---
  const acta = new Map(ajustes.filter((r) => r.td === 45).map((r) => [r.sku, r.qty]));
  const dif = new Map();
  for (const r of ajustes.filter((r) => r.td === 30)) dif.set(r.sku, (dif.get(r.sku) || 0) + (r.nat === 'A' ? r.qty : -r.qty));
  const N = acta.size;
  const conDif = [...acta.keys()].filter((s) => Math.abs(dif.get(s) || 0) > 1e-9).length;
  const acepta = [...acta].filter(([s, q]) => near(dif.get(s) || 0, q - (dif.get(s) || 0))).length;
  console.log(`\n[acta] productos ${N} | con ajuste ${conDif} (${P(conDif, N)}) -> coinciden exacto con Kepler ${P(N - conDif, N)}`);
  console.log(`[acta] el filtro de Kepler (±2 % o 1 pieza) aceptaria ${acepta} (${P(acepta, N)})`);
  const uni = {}; for (const r of ajustes.filter((r) => r.td === 45)) uni[r.uni] = (uni[r.uni] || 0) + 1;
  console.log('[acta] unidades:', JSON.stringify(uni));

  // --- Las hojas (pre-captura) ---
  const vivas = cab.filter((c) => c.st !== 'C');
  const suma = new Map(); for (const r of ren) suma.set(r.sku, (suma.get(r.sku) || 0) + r.qty);
  const igual = [...acta].filter(([s, q]) => Math.abs((suma.get(s) ?? NaN) - q) < 1e-6).length;
  console.log(`\n[hojas] ${cab.length} (canceladas ${cab.length - vivas.length}) | renglones ${ren.length} | acta = suma de las hojas en ${igual} de ${N}`);
  const hojasDe = new Map(); for (const r of ren) (hojasDe.get(r.sku) || hojasDe.set(r.sku, new Set()).get(r.sku)).add(r.folio);
  const multi = [...hojasDe.values()].filter((v) => v.size > 1).length;
  console.log(`[hojas] productos en mas de una hoja: ${multi} de ${hojasDe.size} (${P(multi, hojasDe.size)}) -> su diferencia no se puede atribuir a una hoja`);
  console.log(`[hojas] nombres distintos escritos: ${new Set(vivas.map((c) => c.quien)).size} | hojas sin nombre: ${vivas.filter((c) => !c.quien).length}`);
  // misma ubicacion en varias hojas: ¿se la repartieron o la contaron dos veces?
  const porRef = {}; for (const c of vivas) { const k = c.ref.toUpperCase(); if (/^[A-Z]\d\d$/.test(k)) (porRef[k] ||= []).push(c.folio); }
  const porFolio = {}; for (const r of ren) (porFolio[r.folio] ||= new Set()).add(r.sku);
  let refs2 = 0, prod2 = 0, rep2 = 0;
  for (const fs of Object.values(porRef)) {
    if (fs.length < 2) continue; refs2++;
    const cnt = new Map(); for (const f of fs) for (const s of porFolio[f] || []) cnt.set(s, (cnt.get(s) || 0) + 1);
    prod2 += cnt.size; rep2 += [...cnt.values()].filter((n) => n > 1).length;
  }
  console.log(`[hojas] ubicaciones con 2+ hojas: ${refs2} | productos repetidos entre hojas de la MISMA ubicacion: ${rep2} de ${prod2} (${P(rep2, prod2)}) -> bajo = se la repartieron, no hubo doble conteo`);

  // --- Testigo posterior: se vendio mas de lo contado antes de cualquier entrada ---
  const M = {}; for (const m of mov) (M[m.sku] ||= []).push(m);
  const hasta = mov.reduce((a, m) => (m.dia > a ? m.dia : a), new Date(0));
  const bajo = new Set();
  for (const [s, q] of acta) {
    let bal = q;
    for (const m of (M[s] || []).sort((a, b) => a.dia - b.dia)) {
      if ((m.e || 0) > 0) break; // las entradas del dia cuentan antes que las salidas: favorece al conteo
      bal -= m.s || 0;
      if (bal < -Math.max(1, 0.02 * q)) { bajo.add(s); break; }
    }
  }
  const ig = [...acta.keys()].filter((s) => Math.abs(dif.get(s) || 0) < 1e-9);
  const aj = [...acta.keys()].filter((s) => Math.abs(dif.get(s) || 0) >= 1e-9);
  console.log(`\n[testigo] kardex hasta ${hasta.toISOString().slice(0, 10)} | contados de MENOS con prueba: ${bajo.size} de ${N} (${P(bajo.size, N)}) -- es un piso`);
  console.log(`[testigo] entre los que coincidieron con Kepler ${P(ig.filter((s) => bajo.has(s)).length, ig.length)} | entre los ajustados ${P(aj.filter((s) => bajo.has(s)).length, aj.length)}`);

  // --- Por hoja, por zona ---
  const H = vivas.map((c) => {
    const rs = ren.filter((r) => r.folio === c.folio);
    const solo = rs.filter((r) => hojasDe.get(r.sku).size === 1);
    return { ref: c.ref.toUpperCase(), n: rs.length, solo: solo.length, bajoSolo: solo.filter((r) => bajo.has(r.sku)).length, bajo: rs.filter((r) => bajo.has(r.sku)).length };
  });
  const cubeta = (x) => (x === 0 ? '0' : x <= 2 ? '1-2' : x <= 5 ? '3-5' : x <= 10 ? '6-10' : '>10');
  const D = {}; for (const h of H) D[cubeta(h.bajo)] = (D[cubeta(h.bajo)] || 0) + 1;
  console.log(`\n[por hoja] hojas segun productos contados de menos: ${JSON.stringify(D)}`);
  const tasas = H.filter((h) => h.solo >= 10).map((h) => h.bajoSolo / h.solo).sort((a, b) => a - b);
  const q = (p) => P(tasas[Math.floor(p * (tasas.length - 1))], 1);
  console.log(`[por hoja] tasa en productos propios (hojas con 10+): ${tasas.length} hojas | p10 ${q(0.1)} mediana ${q(0.5)} p90 ${q(0.9)} max ${q(1)}`);
  const Z = {};
  for (const h of H) {
    const z = /^B\d\d$/.test(h.ref) ? 'bodega' : /^T\d\d$/.test(h.ref) ? 'tienda ' + h.ref : 'especial';
    const x = (Z[z] ||= { solo: 0, b: 0 }); x.solo += h.solo; x.b += h.bajoSolo;
  }
  for (const [z, x] of Object.entries(Z).sort()) console.log(`[por zona] ${z.padEnd(11)} contados de menos ${P(x.b, x.solo)} (${x.solo} productos propios)`);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
