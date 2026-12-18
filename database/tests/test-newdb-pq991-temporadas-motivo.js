/* eslint-disable no-console */
/**
 * `[PQ.99.1]` La venta de cada producto de la temporada y el motivo por el que no entra a la propuesta.
 *
 * El testigo NO es el código que se prueba (ley 16): es la definición de `v_season_candidates` tal como
 * la dejó PQ.94, aplicada desde SU archivo de migración. Sobre la MISMA venta, la vista vieja y la nueva
 * deben dar los mismos renglones, en los dos sentidos (EXCEPT ALL), y cada producto que quedó fuera debe
 * decir el motivo que corresponde a la primera condición del filtro que no cumplió.
 *
 * Cómo: dentro de UNA transacción que se revierte, `analytics.mv_sellout_monthly` se renombra y en su
 * lugar se crea una tabla con las mismas columnas y una venta armada a mano con los bordes del filtro
 * (4,999.999 · exactamente 5,000 · concentración 0.599999 y exactamente 0.6 · año que suma cero · nombre
 * NULL · caída justo en el 25 % · venta sólo fuera de la ventana · mes siguiente sin cerrar). Las vistas
 * se re-crean para que lean esa tabla: primero la de PQ.94 (testigo), luego la de PQ.99.1.
 *
 * ⛔ Escribe DDL (y revierte): no corre contra producción (`assertSafeTarget`). A mano, con
 * `DATABASE_URL_NEW` apuntando a una base local:
 *   node database/tests/test-newdb-pq991-temporadas-motivo.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq991-temporadas-motivo');
const { noMedido, correr } = require('./_lib/no-medido');
const knex = require('knex')(require('../knexfile-newdb.js').development);
const pq94 = require('../migrations-newdb/20261110010537_pq94_temporadas_calendario_y_productos.js');
const pq991 = require('../migrations-newdb/20261217231259_pq991_temporadas_venta_y_motivo.js');
const sellos = require('../migrations-newdb/20261208082520_ops_wal1_sello_de_refresco_fuera_de_las_filas.js');

// El MISMO repositorio de la API y el MISMO sello de platform-core, no una copia del SQL (regla 13).
const RAIZ = path.resolve(__dirname, '..', '..');
let R = null;
let M = null;
let errTs = null;
try {
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  R = require(path.join(RAIZ, 'libs/commercial/src/lib/temporadas/temporadas.repo.ts'));
  M = require(path.join(RAIZ, 'libs/platform-core/src/lib/provenance/materialized.ts'));
} catch (e) {
  errTs = e.message;
}

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '11111111-2222-3333-4444-555555555555';
const USUARIO = '00000000-0000-0000-0000-0000000000aa';

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};
/** Corre `fn` en un SAVEPOINT; devuelve el código de error (o null) y deja la transacción usable. */
async function codigoDe(trx, fn) {
  await trx.raw('SAVEPOINT sp_pq991');
  try { await fn(); await trx.raw('RELEASE SAVEPOINT sp_pq991'); return null; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT sp_pq991'); return e.code || e.message; }
}

/**
 * La venta de prueba. Temporada con nombre «navid»; la del año A (2025, nov–dic) ya cerró su mes siguiente
 * (ene-2026); la del año B (2099) no. Cada producto: [clave, nombre, {año-mes: venta}, motivo esperado].
 */
const A = [
  ['N1', 'CHOCO NAVIDAD', { '2025-11': 3000, '2025-12': 3000, '2025-05': 2000 }, null],
  ['C1', 'GOMITA FRESA', { '2025-11': 5000, '2025-12': 5000 }, null], // se desplomó: 0 < 0.25 × 10,000 / 2
  ['SV', 'PALETA SIN VENTANA', { '2025-05': 9000 }, 'sin_venta'],
  ['SP', 'PALETA SOLO DESPUES', { '2026-01': 9000 }, 'sin_venta'],
  ['B1', 'NAVIDAD BORDE', { '2025-11': 4999.999 }, 'venta_baja'], // se ve 5,000.00 y no entra, como hoy
  ['B2', 'NAVIDAD EXACTO', { '2025-11': 5000 }, null],
  ['NG', 'NAVIDAD NEGATIVO', { '2025-11': -100 }, 'venta_baja'],
  ['SB', 'NAVIDAD SIN BASE', { '2025-11': 6000, '2025-05': -6000 }, 'sin_base'],
  ['TA', 'NAVIDAD TODO EL ANIO', { '2025-11': 6000, '2025-03': 14000 }, 'todo_el_anio'],
  ['CB', 'NAVIDAD CONC BORDE', { '2025-11': 6000, '2025-03': 4000 }, null], // exactamente 0.6
  ['CJ', 'NAVIDAD CONC JUSTO', { '2025-11': 5999.99, '2025-03': 4000.01 }, 'todo_el_anio'], // 0.599999: se ve 0.6000
  ['SS', 'PALETA SIN SENAL', { '2025-11': 6000, '2026-01': 6000 }, 'sin_senal'],
  ['NN', null, { '2025-11': 6000, '2026-01': 6000 }, 'sin_senal'], // nombre NULL y sin caída
  ['NC', null, { '2025-11': 6000 }, null], // nombre NULL pero se desplomó
  ['CL', 'PALETA CAIDA LIMITE', { '2025-11': 8000, '2026-01': 1000 }, 'sin_senal'], // 1,000 no es < 1,000
];
const B = [
  ['F1', 'PALETA FUTURA', { '2099-11': 6000 }, 'sin_senal'], // su mes siguiente no ha cerrado
  ['F2', 'NAVIDAD FUTURA', { '2099-11': 6000 }, null],
];
const sku = (k) => `PQ991-${k}`;
const productId = (i) => `00000000-0000-0000-0991-${String(i + 1).padStart(12, '0')}`;

correr(async () => {
  console.log('\n[PQ.99.1] Temporadas: la venta de cada producto y por qué no entra a la propuesta\n');
  const trx = await knex.transaction();
  try {
    if ((await trx.raw('show transaction_read_only')).rows[0].transaction_read_only === 'on') noMedido('la conexión es de sólo lectura');
    if (!(await trx('identity.tenants').where({ id: TENANT }).first('id'))) noMedido(`no existe el tenant ${TENANT}`);
    const C = () => trx.withSchema('catalog');
    await trx.raw(`SET LOCAL lock_timeout = '10s'`);

    // ── 0 · La venta de prueba en lugar de la real, y el TESTIGO: la vista de PQ.94 desde su archivo ──────
    await trx.raw(`ALTER MATERIALIZED VIEW analytics.mv_sellout_monthly RENAME TO mv_sellout_monthly_pq991_real`);
    await trx.raw(`CREATE TABLE analytics.mv_sellout_monthly AS SELECT * FROM analytics.mv_sellout_monthly_pq991_real WITH NO DATA`);
    await trx.raw(`GRANT SELECT ON analytics.mv_sellout_monthly TO app_runtime`);
    const filas = [];
    [...A, ...B].forEach(([k, nombre, meses], i) => {
      for (const [ym, monto] of Object.entries(meses)) {
        filas.push({ tenant_id: TENANT, year_month: ym, product_id: productId(i), sku: sku(k), nombre, monto_neto: monto });
      }
    });
    await trx('analytics.mv_sellout_monthly').insert(filas);

    await pq94.up(trx); // crea (o re-crea) v_season_candidates con la definición de PQ.94, leyendo la tabla de prueba
    const [temp] = await C().table('seasons').insert({ tenant_id: TENANT, key: 'pq991_prueba', name: 'Prueba PQ.99.1', date_rule: 'fija', name_hint: '(navid)' }).returning('id');
    const [fa] = await C().table('season_dates').insert({ tenant_id: TENANT, season_id: temp.id, year: 2025, sale_from: '2025-11-01', sale_to: '2025-12-31' }).returning('id');
    const [fb] = await C().table('season_dates').insert({ tenant_id: TENANT, season_id: temp.id, year: 2099, sale_from: '2099-11-01', sale_to: '2099-12-31' }).returning('id');
    await C().table('season_products').insert([
      { tenant_id: TENANT, season_id: temp.id, sku: sku('N1'), decision: 'confirmada', recurrence: 'anual', replenishment: 'compra_unica', origin: 'manual', decided_by: USUARIO },
      { tenant_id: TENANT, season_id: temp.id, sku: sku('SS'), decision: 'descartada', reason: 'prueba', origin: 'propuesta_del_sistema', decided_by: USUARIO },
    ]);

    const firma = async () => (await trx.raw(`
      SELECT string_agg(attname || ':' || format_type(atttypid, atttypmod), ', ' ORDER BY attnum) AS f
        FROM pg_attribute WHERE attrelid = 'catalog.v_season_candidates'::regclass AND attnum > 0 AND NOT attisdropped`)).rows[0].f;
    const definicion = async () => (await trx.raw(`SELECT pg_get_viewdef('catalog.v_season_candidates'::regclass) AS d`)).rows[0].d;
    const firmaVieja = await firma();
    const defVieja = await definicion();
    await trx.raw(`CREATE TEMP TABLE pq991_viejo ON COMMIT DROP AS SELECT * FROM catalog.v_season_candidates`);
    const nViejo = Number((await trx.raw(`SELECT count(*) AS n FROM pq991_viejo`)).rows[0].n);
    const nViejoPrueba = Number((await trx.raw(`SELECT count(*) AS n FROM pq991_viejo WHERE season_date_id IN (?, ?)`, [fa.id, fb.id])).rows[0].n);
    const esperadosEnPropuesta = [...A, ...B].filter((p) => p[3] === null).length;
    check(`el testigo (PQ.94) propone ${esperadosEnPropuesta} de los ${A.length + B.length} productos de prueba`, nViejoPrueba === esperadosEnPropuesta, nViejoPrueba);

    const igualAlTestigo = async () => {
      const r = (await trx.raw(`
        SELECT (SELECT count(*) FROM (SELECT * FROM catalog.v_season_candidates EXCEPT ALL SELECT * FROM pq991_viejo) x) AS sobra,
               (SELECT count(*) FROM (SELECT * FROM pq991_viejo EXCEPT ALL SELECT * FROM catalog.v_season_candidates) x) AS falta`)).rows[0];
      return { sobra: Number(r.sobra), falta: Number(r.falta) };
    };

    // ── 1 · La migración nueva ───────────────────────────────────────────────────────────────────────────
    const errUp = await codigoDe(trx, () => pq991.up(trx));
    check('up() corre', errUp === null, errUp);
    if (errUp !== null) throw new Error(`up() falló: ${errUp}`);

    // ── 2 · La propuesta no cambia: mismos renglones, mismas columnas ───────────────────────────────────
    const d1 = await igualAlTestigo();
    check(`⭐ v_season_candidates da EXACTAMENTE los renglones de PQ.94 (${nViejo}, en los dos sentidos)`, d1.sobra === 0 && d1.falta === 0, d1);
    check('mismas columnas, mismo orden y mismos tipos', (await firma()) === firmaVieja);

    // ── 3 · La venta de cada producto, con su motivo ─────────────────────────────────────────────────────
    const ventas = await C().table('v_season_product_sales').whereIn('season_date_id', [fa.id, fb.id])
      .select('season_date_id', 'sku', 'motivo', 'sales_window', 'concentration', 'decision');
    const de = (sd, k) => ventas.filter((v) => v.season_date_id === sd && v.sku === sku(k));
    check(`cada producto con venta en el año sale UNA vez (${A.length} del año A)`, A.every(([k]) => de(fa.id, k).length === 1) && ventas.filter((v) => v.season_date_id === fa.id).length === A.length,
      ventas.filter((v) => v.season_date_id === fa.id).length);
    for (const [k, , , esperado] of A) {
      const v = de(fa.id, k)[0];
      check(`año A · ${k}: motivo ${esperado ?? 'NULL (entra)'}`, v && v.motivo === esperado, v);
    }
    for (const [k, , , esperado] of B) {
      const v = de(fb.id, k)[0];
      check(`año B (mes siguiente sin cerrar) · ${k}: motivo ${esperado ?? 'NULL (entra)'}`, v && v.motivo === esperado, v);
    }
    check('4,999.999 se ve 5,000.00 y aun así no entra (se compara sin redondear)', String(de(fa.id, 'B1')[0]?.sales_window) === '5000.00' && de(fa.id, 'B1')[0]?.motivo === 'venta_baja', de(fa.id, 'B1')[0]);
    check('0.599999 se ve 0.6000 y aun así no entra', String(de(fa.id, 'CJ')[0]?.concentration) === '0.6000' && de(fa.id, 'CJ')[0]?.motivo === 'todo_el_anio', de(fa.id, 'CJ')[0]);
    check('la decisión viaja con la venta (confirmada y descartada)', de(fa.id, 'N1')[0]?.decision === 'confirmada' && de(fa.id, 'SS')[0]?.decision === 'descartada');
    const sinMotivo = Number((await trx.raw(`SELECT count(*) AS n FROM catalog.v_season_product_sales WHERE motivo IS NULL`)).rows[0].n);
    check('lo que no tiene motivo es exactamente la propuesta', sinMotivo === nViejo, { sinMotivo, nViejo });

    // ── 4 · El filtro por temporada-año llega a season_dates en las dos vistas (una sola se calcula) ───────
    for (const vista of ['v_season_candidates', 'v_season_product_sales']) {
      const plan = (await trx.raw(`EXPLAIN SELECT * FROM catalog.${vista} WHERE season_date_id = ?`, [fa.id])).rows.map((r) => r['QUERY PLAN']).join('\n');
      check(`${vista}: el plan filtra la temporada-año antes de sumar la venta`, /on season_dates/.test(plan) && plan.includes(`(id = '${fa.id}'::uuid)`), plan.slice(0, 400));
    }

    // ── 5 · Con el rol de la app: lee las dos vistas; sin el GRANT de la nueva, la vieja deja de leerse ───
    const comoApp = async (tenant) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
      const c = Number((await C().table('v_season_candidates').where({ season_date_id: fa.id }).count('* as n'))[0].n);
      const v = Number((await C().table('v_season_product_sales').where({ season_date_id: fa.id }).count('* as n'))[0].n);
      await trx.raw('RESET ROLE');
      return { c, v };
    };
    let app = null;
    const errApp = await codigoDe(trx, async () => { app = await comoApp(TENANT); });
    const propuestosA = A.filter((p) => p[3] === null).length;
    check(`app_runtime lee la propuesta (${propuestosA}) y la venta (${A.length}) del año A`, errApp === null && app?.c === propuestosA && app?.v === A.length, { errApp, app });
    let ajeno = null;
    const errAjeno = await codigoDe(trx, async () => { ajeno = await comoApp(OTRO_TENANT); });
    check('con otro tenant no ve nada (security_invoker + RLS)', errAjeno === null && ajeno?.c === 0 && ajeno?.v === 0, { errAjeno, ajeno });
    const sinGrant = await codigoDe(trx, async () => {
      await trx.raw('REVOKE SELECT ON catalog.v_season_product_sales FROM app_runtime');
      await comoApp(TENANT);
    });
    check('prueba negativa: sin el GRANT de la vista nueva, app_runtime ya no lee la propuesta → 42501', sinGrant === '42501', sinGrant);

    // ── 6 · El repositorio REAL de la API (ts-node), como app_runtime: venta, motivo, unión y sello ─────────
    if (!R || !M) {
      console.log(`  ⓘ NO MEDIDO — no se pudo cargar el repositorio con ts-node (${errTs}): la API se probó sólo por la vista`);
    } else {
      await trx('catalog.season_products').insert({ tenant_id: TENANT, season_id: temp.id, sku: sku('SV'), decision: 'confirmada', recurrence: 'anual', replenishment: 'hasta_corte', origin: 'propuesta_del_sistema', decided_by: USUARIO });
      // Una base atrasada puede no traer la tabla de sellos: se crea con SU migración, dentro de esta transacción.
      if (!(await trx.raw(`SELECT to_regclass('analytics.mv_refresh_stamps') AS r`)).rows[0].r) await sellos.up(trx);
      await trx.raw(`INSERT INTO analytics.mv_refresh_stamps (tenant_id, mv_name, refreshed_at, duration_ms)
                     VALUES (?, 'analytics.mv_sellout_monthly', '2026-12-17T12:24:00Z', 1)
                     ON CONFLICT (tenant_id, mv_name) DO UPDATE SET refreshed_at = EXCLUDED.refreshed_at`, [TENANT]);
      let calc = null;
      let unido = null;
      let sello = null;
      let selloNoMedido = 'sin correr';
      const errRepo = await codigoDe(trx, async () => {
        await trx.raw('SET LOCAL ROLE app_runtime');
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        calc = await R.calcularVentas(trx, TENANT, fa.id);
        const cab = await R.leerCabecera(trx, TENANT, fa.id);
        sello = await M.selloDeRefresco(trx, 'analytics.mv_sellout_monthly');
        selloNoMedido = await M.selloDeRefresco(trx, 'analytics.no_existe_pq991');
        unido = await R.unirDecisiones(trx, TENANT, cab, calc, '2026-12-17T00:00:00.000Z', sello);
        await trx.raw('RESET ROLE');
      });
      check('calcularVentas y la unión corren como app_runtime', errRepo === null, errRepo);
      if (errRepo === null) {
        const propuestosOrden = A.filter((p) => p[3] === null).map(([k]) => sku(k));
        const ventas = calc.filas.map((x) => x.venta_temporada);
        check('la propuesta es lo que no tiene motivo, de más a menos venta', calc.filas.length === propuestosOrden.length
          && propuestosOrden.every((s) => calc.filas.some((x) => x.sku === s)) && ventas.every((v, i) => i === 0 || ventas[i - 1] >= v), calc.filas.map((x) => [x.sku, x.venta_temporada]));
        const conVenta = A.filter((p) => p[3] !== null && p[3] !== 'sin_venta');
        check(`lo que vendió y no entra trae su motivo (${conVenta.length}); lo que no vendió no se trae`,
          calc.fuera.size === conVenta.length && conVenta.every(([k, , , m]) => calc.fuera.get(sku(k))?.motivo === m) && !calc.fuera.has(sku('SV')), [...calc.fuera.entries()]);
        check('sin base: la concentración sale null, no 0', calc.fuera.get(sku('SB'))?.concentracion === null, calc.fuera.get(sku('SB')));
        const f = (k) => unido.fuera_de_propuesta.find((x) => x.sku === sku(k));
        check('lo descartado fuera de la propuesta trae su venta y su motivo', f('SS')?.motivo === 'sin_senal' && f('SS')?.venta_temporada === 6000 && f('SS')?.concentracion === 1, f('SS'));
        check('lo confirmado que no vendió en la ventana: venta 0 y «sin_venta» (medido), no null', f('SV')?.motivo === 'sin_venta' && f('SV')?.venta_temporada === 0 && f('SV')?.concentracion === null, f('SV'));
        check('lo confirmado de la propuesta va en candidatos, no fuera', unido.candidatos.find((c) => c.sku === sku('N1'))?.decision === 'confirmada' && !f('N1'));
        check('⭐ el resumen sigue contando SÓLO la propuesta', JSON.stringify(unido.resumen) === JSON.stringify({ propuestos: propuestosOrden.length, confirmados: 1, descartados: 0, por_decidir: propuestosOrden.length - 1 }), unido.resumen);
        check('la decisión de fuera dice cuándo se tomó', typeof f('SS')?.decidido_at === 'string', f('SS'));
        check('el sello de la venta sale en ISO UTC y viaja a la pantalla', sello === '2026-12-17T12:24:00.000Z' && unido.venta_al === sello, { sello, venta_al: unido.venta_al });
        check('sin sello, null (no medido), nunca una fecha inventada', selloNoMedido === null, selloNoMedido);
        const sinMedir = R.ventaDeFuera({}, sku('SS'));
        check('sin la vista nueva (API antes que la migración), la venta de fuera sale null, no 0', sinMedir && sinMedir.venta_temporada === null && sinMedir.motivo === null, sinMedir);
      }
    }

    // ── 7 · up() otra vez no rompe; down() deja PQ.94 tal cual ───────────────────────────────────────────
    check('up() es idempotente', (await codigoDe(trx, () => pq991.up(trx))) === null);
    const errDown = await codigoDe(trx, () => pq991.down(trx));
    check('down() corre', errDown === null, errDown);
    check('down() quita la vista nueva', (await trx.raw(`SELECT to_regclass('catalog.v_season_product_sales') AS r`)).rows[0].r === null);
    check('⭐ down() deja la definición de PQ.94 letra por letra', (await definicion()) === defVieja);
    const d2 = await igualAlTestigo();
    check('y sus renglones', d2.sobra === 0 && d2.falta === 0, d2);
    let appDown = null;
    const errAppDown = await codigoDe(trx, async () => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
      appDown = Number((await C().table('v_season_candidates').where({ season_date_id: fa.id }).count('* as n'))[0].n);
      await trx.raw('RESET ROLE');
    });
    check('después del down, app_runtime sigue leyendo la propuesta', errAppDown === null && appDown === propuestosA, { errAppDown, appDown });
  } finally {
    await trx.rollback().catch(() => undefined);
    await knex.destroy();
  }
  console.log(`\n  ${ok} ✓ · ${ko} ✗\n`);
  process.exit(ko > 0 ? 1 : 0);
});
