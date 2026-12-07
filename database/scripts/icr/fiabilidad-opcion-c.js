// SOLO LECTURA. Simula la opcion C (recuento dirigido por el libro + muestra + escalamiento) sobre un folio con dos vueltas.
// Uso: node database/scripts/icr/fiabilidad-opcion-c.js [FOLIO]   (por omision INV-2026-00023). Lee PROD_DB_URL del .env;
// imprime el host (nunca la URL). Ver FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md §7.
const path = require('path');
const R = path.join(__dirname, '../../..');
require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
const url = process.env.PROD_DB_URL;
const FOLIO = process.argv[2] || 'INV-2026-00023';
const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
const eq = (a, b) => Math.abs(a - b) < 0.0005;
const near = (a, b) => Math.abs(a - b) <= Math.max(1, 0.02 * Math.abs(b)) + 1e-9; // ±2% o 1 pieza
const wilson = (x, n, z = 1.96) => { if (!n) return [0, 0]; const p = x / n, d = 1 + z * z / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - m) / d, (c + m) / d]; };
const P = (x) => (100 * x).toFixed(1) + '%';
(async () => {
  console.log('host:', new URL(url).hostname);
  let items, scans;
  await knex.transaction(async (trx) => {
    await trx.raw('SET TRANSACTION READ ONLY'); await trx.raw("SET LOCAL statement_timeout='60s'");
    const id = (await trx.raw(`SELECT id FROM commercial.inventory_counts WHERE folio = ?`, [FOLIO])).rows[0].id;
    items = (await trx.raw(`SELECT id, expected_qty::float e, count_1::float c1, count_2::float c2, count_1_unit u1, count_2_unit u2
      FROM commercial.inventory_count_items WHERE count_id=?`, [id])).rows;
    scans = (await trx.raw(`SELECT item_id, slot, array_agg(DISTINCT aisle_id) r, mode() WITHIN GROUP (ORDER BY applied_by) u
      FROM commercial.inventory_count_scan_log WHERE count_id=? AND capture_kind IS DISTINCT FROM 'undo' GROUP BY 1,2`, [id])).rows;
  });
  await knex.destroy();
  const S = {}; for (const s of scans) S[s.item_id + s.slot] = s;
  const T = items.length;
  // clasificacion tras la 1a vuelta
  const busq = items.filter((i) => i.c1 == null && (i.e ?? 0) > 0);
  const nada = items.filter((i) => i.c1 == null && !((i.e ?? 0) > 0));
  const contados = items.filter((i) => i.c1 != null);
  const sobr = contados.filter((i) => (i.e ?? 0) <= 0 && i.c1 > 0);
  const acept = contados.filter((i) => (i.e ?? 0) > 0 && near(i.c1, i.e) || ((i.e ?? 0) <= 0 && i.c1 === 0));
  const recu = contados.filter((i) => !acept.includes(i) && !sobr.includes(i));
  console.log(`renglones ${T}: contados 1a ${contados.length} | aceptados (~libro) ${acept.length} | recuento dirigido ${recu.length} | sobrantes por verificar ${sobr.length} | busqueda (libro>0, no encontrado) ${busq.length} | sin libro ni conteo ${nada.length}`);
  console.log(`trabajo 2a pasada: recontar ${recu.length + sobr.length} (${P((recu.length + sobr.length) / T)}) + buscar ${busq.length} (${P(busq.length / T)})  vs  2a vuelta completa: ${T}`);
  // error oculto en aceptados (proxy: c2 distinto), total y sin defectos de sistema
  const acc2 = acept.filter((i) => i.c2 != null);
  const defecto = (i) => {
    const a = (S[i.id + 'count_1']?.r || []).sort().join(), b = (S[i.id + 'count_2']?.r || []).sort().join();
    const hi = Math.max(i.c1, i.c2), lo = Math.min(i.c1, i.c2);
    return (i.u1 || '') !== (i.u2 || '') || a !== b || (lo > 0 && Math.abs(hi / lo - 2) < 1e-3);
  };
  const dAcc = acc2.filter((i) => !eq(i.c1, i.c2));
  const dAccPuro = dAcc.filter((i) => !defecto(i));
  const [l1, h1] = wilson(acc2.length - dAcc.length, acc2.length), [l2, h2] = wilson(acc2.length - dAccPuro.length, acc2.length);
  console.log(`\naceptados con 2a vuelta ${acc2.length}: discrepan ${dAcc.length} -> acuerdo ${P(1 - dAcc.length / acc2.length)} [${P(l1)}-${P(h1)}]`);
  console.log(`  quitando ubicacion/unidad/doble: discrepan ${dAccPuro.length} -> acuerdo ${P(1 - dAccPuro.length / acc2.length)} [${P(l2)}-${P(h2)}]`);
  // recuento dirigido: que tan seguido el recuento (c2) contradice al c1
  const rec2 = recu.filter((i) => i.c2 != null);
  console.log(`recuento dirigido con 2a: ${rec2.length}, c2 confirma c1 ${rec2.filter((i) => eq(i.c1, i.c2)).length} (${P(rec2.filter((i) => eq(i.c1, i.c2)).length / rec2.length)}) | c2 ~ libro ${rec2.filter((i) => near(i.c2, i.e)).length}`);
  // escalamiento por persona: muestra de 20 aceptados, escala si >=2 errores (proxy c2), 300 corridas
  const porP = {}; for (const i of acc2) { const u = S[i.id + 'count_1']?.u || '?'; (porP[u] ||= []).push(i); }
  for (const [nom, errf] of [['hoy', (i) => !eq(i.c1, i.c2)], ['sin defectos', (i) => !eq(i.c1, i.c2) && !defecto(i)]]) {
    const runs = 300; let esc = 0, muestra = 0; const personas = Object.values(porP).filter((v) => v.length >= 5);
    for (let r = 0; r < runs; r++) for (const v of personas) { const s = [...v].sort(() => Math.random() - 0.5).slice(0, 20); muestra += s.length; if (s.filter(errf).length >= 2) esc++; }
    const tasas = personas.map((v) => v.filter(errf).length / v.length).sort((a, b) => a - b);
    console.log(`\n[${nom}] personas ${personas.length} | error proxy por persona p50 ${P(tasas[Math.floor(tasas.length / 2)])} p90 ${P(tasas[Math.floor(tasas.length * 0.9)])} | escalan (>=2 de 20) ${(esc / runs).toFixed(1)} | muestra total ${Math.round(muestra / runs)} renglones (${P(muestra / runs / T)})`);
  }
  // Wilson: muestra necesaria para limite inferior >= 92% con 95% observado
  for (const n of [50, 100, 200, 300, 400]) { const [l, h] = wilson(Math.round(0.95 * n), n); console.log(`n=${n}: 95% observado -> IC [${P(l)}-${P(h)}]`); }
  for (const n of [20]) for (const x of [0, 1, 2, 3]) { const [l] = wilson(n - x, n); console.log(`persona n=20 con ${x} errores: limite inferior ${P(l)}`); }

  // --- Requisitos (anexo §13) ---
  // H3: cuantos aciertos de 300 hacen falta para que el limite inferior llegue a la meta
  const kMin = (n, meta) => { let k = n; while (k > 0 && wilson(k - 1, n)[0] >= meta) k--; return k; };
  for (const meta of [0.92, 0.90]) console.log(`\nmeta LI>=${P(meta)} con 300: hacen falta ${kMin(300, meta)} aciertos (${P(kMin(300, meta) / 300)} observado)`);
  // H4: poder de la regla por persona (10; 0 errores aprueba; 1 -> 10 mas; 2+ en total escala)
  for (const e of [0.05, 0.10, 0.20]) { const q = 1 - e; const pasa = q ** 10 + 10 * e * q ** 9 * q ** 10; console.log(`persona con ${P(e)} de error: pasa sin escalar ${P(pasa)}`); }
  // H1: exactitud del inventario que se firma = lo verificado + lo aceptado sin revisar, estimado con la muestra de 300
  const univ = T - nada.length, resto = acept.length - 300;
  for (const [lab, p] of [['como se conto', (acc2.length - dAcc.length) / acc2.length], ['con el paso 0', (acc2.length - dAccPuro.length) / acc2.length]]) {
    const [lo] = wilson(Math.round(p * 300), 300);
    console.log(`${lab}: 1er conteo ${P(p)} | exactitud del inventario (universo ${univ}) ${P(1 - (1 - p) * resto / univ)}, limite inferior ${P(1 - (1 - lo) * resto / univ)}`);
  }
  // H5: completitud -- lo que la 1a no capturo y la 2a si encontro
  const miss = items.filter((i) => i.c1 == null && i.c2 > 0);
  const missCero = miss.filter((i) => !((i.e ?? 0) > 0));
  console.log(`\ncompletitud: la 1a no capturo y la 2a encontro ${miss.length} | los atrapa Buscar ${miss.length - missCero.length} | caerian en "pasa a cero solo" ${missCero.length} (${missCero.reduce((s, i) => s + i.c2, 0)} unidades)`);
})().catch(async (e) => { console.error('ERR', e.message); await knex.destroy(); process.exit(1); });
