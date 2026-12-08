// La muestra por contador (el segundo conteo): cuanto revisar de cada persona y que tan bien separa al que
// cuenta bien del que hay que recontar completo. Calcula con la hipergeometrica (lotes chicos: sin reemplazo).
// Regla 13 + 13: se sortean 13 de sus renglones; 0 errores aprueba; 1 error -> 13 mas y aprueba si no sale
// otro; 2 o mas -> se recuenta todo lo suyo.
// Uso: node database/scripts/icr/muestra-por-contador.js [FOLIO]
//   Sin folio: solo calculo (no toca ninguna base).
//   Con folio (p. ej. INV-2026-00023): SOLO LECTURA, mide cuantos renglones conto cada persona en la 1.a vuelta.
// Ver FASE_ICR_ANEXO_PLAN_FIABILIDAD_Y_CAMBIOS_2026-12-03.md §3 paso 4.
const path = require('path');
const FOLIO = process.argv[2];

const lnF = [0]; for (let i = 1; i <= 5000; i++) lnF[i] = lnF[i - 1] + Math.log(i);
const C = (n, k) => (k < 0 || k > n ? -Infinity : lnF[n] - lnF[k] - lnF[n - k]);
const hyp = (N, D, n, x) => Math.exp(C(D, x) + C(N - D, n - x) - C(N, n));
const P = (x) => (100 * x).toFixed(0) + '%';
const A = 13, B = 13;
/** Probabilidad de aprobar con la regla 13 + 13 a quien conto N renglones con una tasa de error p. */
const aprueba = (N, p) => {
  if (N <= A + B) return 0; // lotes chicos: se recuentan completos
  const D = Math.round(p * N);
  return hyp(N, D, A, 0) + hyp(N, D, A, 1) * hyp(N - A, Math.max(D - 1, 0), B, 0);
};
/** Renglones que se vuelven a contar de esa persona (muestra si aprueba; todo si no). */
const trabajo = (N, p) => {
  if (N <= A + B) return N;
  const D = Math.round(p * N), p0 = hyp(N, D, A, 0), p1ok = hyp(N, D, A, 1) * hyp(N - A, Math.max(D - 1, 0), B, 0);
  return p0 * A + p1ok * (A + B) + (1 - p0 - p1ok) * N;
};
const TASAS = [0.03, 0.05, 0.10, 0.15, 0.20];

console.log('Regla 13 + 13 — probabilidad de aprobar segun cuantos renglones conto y su error real:');
for (const N of [30, 45, 50, 70, 143]) console.log(`  N=${String(N).padStart(3)}: ` + TASAS.map((p) => `${P(p)}→${P(aprueba(N, p))}`).join('  '));

// Escenario que conto Edgar del sistema anterior (2026-12-03, de memoria, no medido): 60 hojas de 45 renglones;
// 20 sin errores, 20 con 3-6, 10 con mas de 10, 10 con mas de 20. Errores por hoja: puntos representativos.
const grupos = [[20, [0]], [20, [3, 4, 5, 6]], [10, [11, 15, 20]], [10, [21, 25, 30]]];
let w = 0, ap = 0;
for (const [h, Ds] of grupos) for (const D of Ds) { w += (h / Ds.length) * trabajo(45, D / 45); ap += (h / Ds.length) * aprueba(45, D / 45); }
console.log(`\nEscenario de 60 hojas de 45 (recuerdo de Edgar): se recuentan ~${Math.round(w)} de 2,700 (${P(w / 2700)}); hojas aprobadas ~${Math.round(ap)} de 60`);

(async () => {
  if (!FOLIO) return;
  const R = path.join(__dirname, '../../..');
  require(path.join(R, 'node_modules/dotenv')).config({ path: path.join(R, '.env'), quiet: true });
  const url = process.env.PROD_DB_URL;
  const knex = require(path.join(R, 'node_modules/knex'))({ client: 'pg', connection: url, pool: { min: 0, max: 1 } });
  console.log('\nhost:', new URL(url).hostname, '| folio', FOLIO);
  try {
    let L;
    await knex.transaction(async (trx) => {
      await trx.raw('SET TRANSACTION READ ONLY'); await trx.raw("SET LOCAL statement_timeout = '60s'");
      const id = (await trx.raw('SELECT id FROM commercial.inventory_counts WHERE folio = ?', [FOLIO])).rows[0].id;
      L = (await trx.raw(`
        WITH d AS (SELECT item_id, mode() WITHIN GROUP (ORDER BY applied_by) u
                     FROM commercial.inventory_count_scan_log
                    WHERE count_id = ? AND slot = 'count_1' AND capture_kind IS DISTINCT FROM 'undo' GROUP BY 1)
        SELECT count(*)::int n FROM d GROUP BY u ORDER BY 1`, [id])).rows.map((r) => r.n);
    });
    const tot = L.reduce((a, b) => a + b, 0);
    console.log(`contadores ${L.length} | renglones ${tot} | por persona: min ${L[0]} mediana ${L[Math.floor((L.length - 1) / 2)]} max ${L[L.length - 1]} | con 26 o menos (se recuentan completos): ${L.filter((n) => n <= A + B).length}`);
    for (const p of [0.21, 0.10, 0.07, 0.03]) {
      const t = L.reduce((a, N) => a + trabajo(N, p), 0), esc = L.reduce((a, N) => a + (1 - aprueba(N, p)), 0);
      console.log(`  si todos se equivocan en ${P(p)}: se recuenta ${P(t / tot)} del folio; ${esc.toFixed(0)} de ${L.length} personas completas`);
    }
  } finally { await knex.destroy(); }
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
