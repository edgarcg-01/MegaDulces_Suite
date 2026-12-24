/* eslint-disable no-console */
/**
 * `[PQ.97]` C2 — «En curso» contra una base REAL: el MISMO `en-curso.repo.ts` y `en-curso.vista.ts` de la API (cargados
 * con ts-node, no una copia del SQL), corriendo como `app_runtime` con el tenant puesto.
 *
 * Las fuentes de venta, existencia, costo y tránsito son vistas sobre el ODS que en una base de pruebas están vacías o
 * sin poblar. Dentro de UNA transacción que se revierte se apartan con RENAME y en su lugar queda una tabla con LAS
 * MISMAS columnas (CREATE TABLE … AS SELECT … WITH NO DATA), con una red y una venta armadas a mano. Antes de
 * apartarlas se comprueba que la vista REAL tiene el GRANT de `app_runtime`.
 *
 * El escenario (fechas relativas a HOY en México, H): temporada del día H−30 al H+5, remate desde H+7, y la misma un año
 * antes. Red: 00 CEDIS (no vende al público), 01 y 02 tiendas. P confirmado, Q propuesto sin decidir.
 *   Año anterior, P (pesos): u14 01=100 02=100 · lo que faltaba 01=50 02=30 · cola 01=30 02=10.
 *     F_resto = (50+30)/(100+100) = 0.4 · F_cola = (30+10)/200 = 0.2. Q vendió 1,000 en cada ventana y NO cuenta
 *     (los factores salen sólo de lo confirmado); otra empresa vendió P con el mismo código de sucursal y TAMPOCO.
 *   Este año, P: 01 vendió 10 pz por $150 y 02, 20 pz por $300 → u14 = 30, precio $15.
 *     Demanda: lo que falta 30 × 0.4 = 12; la cola 30 × 0.2 = 6.
 *     Existencia 01=5 02=2 00=40 · en camino a 02: 1 caja de 3 pz a $30 · costo $8 en todos lados → oferta 50.
 *     Falta 0 · Sobra 50−12 = 38 → $304 · Remate 50−12−6 = 32 → $256.
 *     Movible: saldos 01 = 5−4 = +1, 02 = 5−8 = −3 → min(1, 3) = 1 → $8; el CEDIS cubre los 2 que faltan en 02.
 *     El remate queda todo en el CEDIS: con 0.6, 01 = 5−6 = −1 y 02 = 5−12 = −7; el CEDIS cubre 8 y le sobran 32.
 *   Q: 01 vendió 4 pz por $40 (Kepler, con impuestos) y 02, 6 pz por $60 en Wincaja (SIN impuestos; sus renglones
 *     dicen $60 + $9.60 de IVA → factor 1.16) → u14 = 10, $40 + $69.60 = $109.60, precio $10.96. La otra empresa trae
 *     $60 de impuestos sobre los mismos $60 del mismo producto: si contara, el precio sería $13.48.
 *     Existencia 10 a $5 → «Por decidir» con $50.
 *   S: 01 vendió 2 pz y ningún almacén tiene renglón de existencia → «Por decidir» SIN valor: existencia y valor null,
 *     motivo sin_existencia, renglones por sucursal null (ley 12). Totales: 2 por decidir, $50, 1 sin valor.
 *   Corte: 01 y 02 vendieron hoy (otro producto) → el último día completo es H−1; lo fija 01 (empate, el primero).
 *     El CEDIS vendió por última vez hace 10 días y NO lo detiene; la otra empresa vendió hace 8 en una 05 que esta
 *     empresa no tiene, y TAMPOCO (si contara, el corte sería H−9 y lo fijaría 05).
 *   El costo de P en 01 de la otra empresa es $999, en el mismo almacén y producto: si contara, el costo no sería $8.
 *   D15, lo que falta se cuenta desde hoy: luego 02 deja de vender hoy (su última venta es de hace 2 días) y el corte
 *     baja a H−3, fijado por 02. El año anterior P vendió $40 más en 01 en uno de los días entre ese corte y hoy (el
 *     equivalente de H−2): desde hoy no entra, y F_resto sigue 0.4; desde el corte entraría y saldría (50+30+40)/200
 *     = 0.6. Los 14 días siguen terminando en el corte: P vende 30 igual y su demanda sigue en 12.
 *   La huella cambia al mover una fecha SIN tocar updated_at y al desactivar la temporada.
 *
 * ⛔ Escribe (y revierte): no corre contra producción (`assertSafeTarget`). A mano, con `DATABASE_URL_NEW` apuntando a
 * una base local: node database/tests/test-newdb-pq97-en-curso.js
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq97-en-curso');
const { noMedido, correr } = require('./_lib/no-medido');
const RAIZ = path.resolve(__dirname, '..', '..');

let R;
let V;
try {
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  R = require(path.join(RAIZ, 'libs/commercial/src/lib/temporadas/en-curso.repo.ts'));
  V = require(path.join(RAIZ, 'libs/commercial/src/lib/temporadas/en-curso.vista.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);

const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e9970';
const FUENTES = [
  'analytics.v_sellout_daily', 'wincaja.v_sales_lines', 'analytics.v_erp_stock_on_hand', 'analytics.v_kepler_unit_ladder',
  'analytics.mv_kepler_unit_cost', 'analytics.replenishment_plan', 'catalog.v_product_season_status', 'catalog.v_season_candidates',
];

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};
const cerca = (a, b) => a !== null && a !== undefined && Math.abs(a - b) < 1e-9;

correr(async () => {
  console.log('\n[PQ.97] «En curso» — el repositorio real, como app_runtime, sobre una red armada a mano\n');
  const trx = await knex.transaction();
  try {
    if ((await trx.raw('show transaction_read_only')).rows[0].transaction_read_only === 'on') noMedido('la conexión es de sólo lectura');
    if (!(await trx('identity.tenants').where({ id: TENANT }).first('id'))) noMedido(`no existe el tenant ${TENANT}`);
    if (!(await trx.schema.withSchema('catalog').hasTable('season_dates'))) noMedido('la base no tiene catalog.season_dates (PQ.94)');

    // 0 · La vista REAL tiene el GRANT de la app (lo que sí existe en esta base).
    for (const f of FUENTES) {
      const { rows } = await trx.raw(`SELECT has_table_privilege('app_runtime', to_regclass(?), 'SELECT') AS g`, [f]);
      if (rows[0].g === null) { console.log(`  – ${f}: no existe en esta base (se arma su tabla)`); continue; }
      check(`app_runtime puede leer ${f}`, rows[0].g === true);
    }

    // 1 · Las fuentes, apartadas: una tabla con sus mismas columnas en su lugar.
    for (const f of FUENTES) {
      const [esq, nom] = f.split('.');
      const real = (await trx.raw(`SELECT relkind FROM pg_class WHERE oid = to_regclass(?)`, [f])).rows[0];
      if (real) {
        const tipo = { v: 'VIEW', m: 'MATERIALIZED VIEW', r: 'TABLE' }[real.relkind];
        await trx.raw(`ALTER ${tipo} ${f} RENAME TO ${nom}_pq97_real`);
        await trx.raw(`CREATE TABLE ${f} AS SELECT * FROM ${esq}.${nom}_pq97_real WITH NO DATA`);
      } else if (f === 'analytics.mv_kepler_unit_cost') {
        await trx.raw(`CREATE TABLE ${f} (tenant_id uuid, warehouse_id uuid, product_id uuid, costo_unitario numeric)`);
      } else {
        noMedido(`falta ${f} en esta base`);
      }
      await trx.raw(`GRANT SELECT ON ${f} TO app_runtime`);
    }

    // 2 · La red: los almacenes de la empresa se apartan (cambian de código y quedan borrados) y entra la de la prueba.
    await trx.raw(`UPDATE commercial.warehouses SET code = 'pq97-' || substr(md5(id::text), 1, 8), deleted_at = now()
                    WHERE tenant_id = ? AND deleted_at IS NULL`, [TENANT]);
    const alm = {};
    for (const [code, vende] of [['00', false], ['01', true], ['02', true]]) {
      const [w] = await trx('commercial.warehouses').insert({ tenant_id: TENANT, code, name: `prueba ${code}`, sells_to_public: vende }).returning('id');
      alm[code] = w.id ?? w;
    }

    // 3 · La temporada y su año anterior, relativas a hoy en México.
    const { rows: [d] } = await trx.raw(`
      SELECT to_char(h, 'YYYY-MM-DD') AS h, to_char(h - 1, 'YYYY-MM-DD') AS ayer,
             to_char(h - 30, 'YYYY-MM-DD') AS sf, to_char(h + 5, 'YYYY-MM-DD') AS st, to_char(h + 7, 'YYYY-MM-DD') AS cf,
             to_char((h - 30) - interval '1 year', 'YYYY-MM-DD') AS a_sf, to_char((h + 5) - interval '1 year', 'YYYY-MM-DD') AS a_st,
             to_char((h + 7) - interval '1 year', 'YYYY-MM-DD') AS a_cf, extract(year FROM h)::int AS anio
        FROM (SELECT (now() AT TIME ZONE 'America/Mexico_City')::date AS h) x`);
    const dia = (base, n) => new Date(Date.parse(`${base}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    const [season] = await trx('catalog.seasons').insert({ tenant_id: TENANT, key: 'pq97_prueba', name: 'Prueba En curso', date_rule: 'fija' }).returning('id');
    const seasonId = season.id ?? season;
    const [sdEste] = await trx('catalog.season_dates').insert({ tenant_id: TENANT, season_id: seasonId, year: d.anio, sale_from: d.sf, sale_to: d.st, clearance_from: d.cf }).returning('id');
    await trx('catalog.season_dates').insert({ tenant_id: TENANT, season_id: seasonId, year: d.anio - 1, sale_from: d.a_sf, sale_to: d.a_st, clearance_from: d.a_cf });
    const sdId = sdEste.id ?? sdEste;

    // 4 · Qué productos son de la temporada: P confirmado (vivo hasta el corte), Q y S propuestos.
    const P = 'PQ97-P';
    const Q = 'PQ97-Q';
    const S = 'PQ97-S';
    await trx('catalog.v_product_season_status').insert({ tenant_id: TENANT, season_date_id: sdId, sku: P, state: 'en_venta', sale_to: d.st });
    await trx('catalog.v_season_candidates').insert([P, Q, S].map((sku) => ({ tenant_id: TENANT, season_date_id: sdId, sku })));

    // 5 · La venta (Kepler: ya con impuestos).
    const v = (tenant, wh, fecha, sku, units, monto, source = 'kepler') => ({ tenant_id: tenant, warehouse_code: wh, business_date: fecha, sku, source, units, monto_neto: monto, unit_kind: 'pieza' });
    await trx('analytics.v_sellout_daily').insert([
      v(TENANT, '01', dia(d.a_st, -10), P, 1, 100), v(TENANT, '02', dia(d.a_st, -10), P, 1, 100),
      v(TENANT, '01', dia(d.a_st, -2), P, 1, 50), v(TENANT, '02', dia(d.a_st, -2), P, 1, 30),
      v(TENANT, '01', dia(d.a_st, 10), P, 1, 30), v(TENANT, '02', dia(d.a_st, 10), P, 1, 10),
      v(TENANT, '01', dia(d.a_st, -10), Q, 1, 1000), v(TENANT, '01', dia(d.a_st, -2), Q, 1, 1000), v(TENANT, '01', dia(d.a_st, 10), Q, 1, 1000),
      v(TENANT, '01', dia(d.h, -5), P, 10, 150), v(TENANT, '02', dia(d.h, -3), P, 20, 300),
      v(TENANT, '01', dia(d.h, -4), Q, 4, 40), v(TENANT, '02', dia(d.h, -4), Q, 6, 60, 'wincaja'),
      v(TENANT, '01', dia(d.h, -6), S, 2, 20),
      v(TENANT, '01', d.h, 'PQ97-R', 1, 1), v(TENANT, '02', d.h, 'PQ97-R', 1, 1),
      // El CEDIS vendió por última vez hace 10 días: no detiene el corte.
      v(TENANT, '00', dia(d.h, -10), 'PQ97-R', 1, 1),
      // Otra empresa, el mismo producto y el mismo código de sucursal: no debe sumar nada. Ni su 05 detiene el corte.
      v(OTRO, '01', dia(d.a_st, -10), P, 1, 9000), v(OTRO, '01', dia(d.a_st, -2), P, 1, 9000), v(OTRO, '01', dia(d.h, -5), P, 900, 9000),
      v(OTRO, '05', dia(d.h, -8), 'PQ97-R', 1, 1),
    ]);
    // Los renglones de Wincaja con sus impuestos: los de esta empresa (16 %) y los de la otra (100 %), mismo día y producto.
    await trx('wincaja.v_sales_lines').insert([
      { tenant_id: TENANT, warehouse_code: '02', business_date: dia(d.h, -4), sku: Q, qty: 6, importe: 60, iva: 9.6, ieps: 0 },
      { tenant_id: OTRO, warehouse_code: '02', business_date: dia(d.h, -4), sku: Q, qty: 6, importe: 60, iva: 60, ieps: 0 },
    ]);

    // 6 · Existencia, costo y tránsito.
    const prod = { [P]: '00000000-0000-0000-0000-0000000a9701', [Q]: '00000000-0000-0000-0000-0000000a9702' };
    const st = (tenant, wh, sku, qty) => ({ tenant_id: tenant, warehouse_id: alm[wh] ?? alm['01'], warehouse_code: wh, product_id: prod[sku], sku, qty_stock_units: qty, source: 'kepler_ods' });
    await trx('analytics.v_erp_stock_on_hand').insert([st(TENANT, '01', P, 5), st(TENANT, '02', P, 2), st(TENANT, '00', P, 40), st(TENANT, '01', Q, 10), st(OTRO, '01', P, 7000)]);
    await trx('analytics.mv_kepler_unit_cost').insert([
      ...['00', '01', '02'].map((wh) => ({ tenant_id: TENANT, warehouse_id: alm[wh], product_id: prod[P], costo_unitario: 8 })),
      { tenant_id: TENANT, warehouse_id: alm['01'], product_id: prod[Q], costo_unitario: 5 },
      // Otra empresa con el MISMO almacén y producto: si el cruce no pidiera la empresa, P costaría $999 en 01.
      { tenant_id: OTRO, warehouse_id: alm['01'], product_id: prod[P], costo_unitario: 999 },
    ]);
    await trx('analytics.replenishment_plan').insert({ tenant_id: TENANT, warehouse_id: alm['02'], product_id: prod[P], sku: P, transit_eff_cajas: 1, transit_cajas: 1, display_bf: 3, bf: 3, caja_cost: 30 });

    // Desde aquí, como la API: rol de la app y tenant puesto.
    await trx.raw('SET LOCAL ROLE app_runtime');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

    // 7 · El cálculo.
    const r = await R.leerEnCurso(trx, TENANT, sdId);
    check('la temporada está lista (hay corte y no ha pasado su cola)', r.estado === 'listo', r.estado);
    if (r.estado !== 'listo') throw new Error('sin cálculo: no se puede seguir');
    const e = r.enCurso;
    check(`el corte es ayer (${d.ayer}) y lo fija 01: ni el CEDIS (hace 10 días) ni la 05 de otra empresa (hace 8) lo detienen`, e.corte === d.ayer && r.quienDetiene === '01', [e.corte, r.quienDetiene]);
    check('el CEDIS es sólo 00 (el que no vende al público) y no detiene el corte', e.productos.every((p) => p.luz.sucursales.every((s) => (s.almacen === '00') === (s.tipo === 'cedis'))));
    check('las mismas sucursales son 01 y 02', JSON.stringify([...e.mismas].sort()) === '["01","02"]', e.mismas);
    check('factores 0.4 y 0.2: sólo lo confirmado y sólo esta empresa', cerca(e.factores.resto, 0.4) && cerca(e.factores.cola, 0.2), e.factores);
    const lp = e.productos.find((p) => p.luz.sku === P)?.luz;
    check('P: venta 30 pz, precio $15, demanda 12 y 6', lp && lp.ventaU14 === 30 && cerca(lp.precio, 15) && cerca(lp.demandaResto, 12) && cerca(lp.demandaCola, 6), lp && [lp.ventaU14, lp.precio, lp.demandaResto, lp.demandaCola]);
    check('P: existencia 47 y 3 en camino, costo $8', lp && lp.existencia === 47 && lp.enCamino === 3 && cerca(lp.costo, 8), lp && [lp.existencia, lp.enCamino, lp.costo]);
    check('P: falta 0 · sobra 38 ($304) · remate 32 ($256) · movible 1 ($8)',
      lp && cerca(lp.falta, 0) && cerca(lp.sobra, 38) && cerca(lp.sobraDinero, 304) && cerca(lp.remate, 32) && cerca(lp.remateDinero, 256) && cerca(lp.movible, 1) && cerca(lp.movibleDinero, 8),
      lp && [lp.falta, lp.sobra, lp.sobraDinero, lp.remate, lp.remateDinero, lp.movible, lp.movibleDinero]);
    const suc = (a) => lp?.sucursales.find((s) => s.almacen === a);
    check('reparto: 01 manda 1 a 02; el CEDIS le surte 2 a 02; el remate se queda en el CEDIS (32)',
      cerca(suc('01')?.envia, 1) && cerca(suc('02')?.recibe, 1) && cerca(suc('02')?.delCedis, 2) && cerca(suc('00')?.remate, 32) && cerca(suc('01')?.remate, 0),
      lp?.sucursales);
    const lq = e.productos.find((p) => p.luz.sku === Q)?.luz;
    check('Q queda «por decidir» con $50 de existencia', lq && lq.grupo === 'por_decidir' && cerca(lq.existenciaDinero, 50), lq && [lq.grupo, lq.existenciaDinero]);
    check('Q: Wincaja con sus impuestos y sólo los de esta empresa → 10 pz, precio $10.96', lq && lq.ventaU14 === 10 && cerca(lq.precio, 10.96), lq && [lq.ventaU14, lq.precio]);
    const ls = e.productos.find((p) => p.luz.sku === S)?.luz;
    check('S (vendió, sin ningún renglón de existencia): por decidir, no medido, existencia y valor null, renglones null',
      ls && ls.grupo === 'por_decidir' && ls.medido === false && ls.motivo === 'sin_existencia' && ls.existencia === null && ls.existenciaDinero === null
      && ls.sucursales.length > 0 && ls.sucursales.every((x) => x.existencia === null && x.falta === null && x.sobra === null && x.demandaResto === null),
      ls && [ls.medido, ls.motivo, ls.existencia, ls.existenciaDinero, ls.sucursales]);
    check('totales: 1 confirmado · sobra $304 · remate $256 · movible $8 · falta $0 · por decidir 2 con $50 y 1 sin valor',
      e.totales.confirmados === 1 && cerca(e.totales.sobraDinero, 304) && cerca(e.totales.remateDinero, 256) && cerca(e.totales.movibleDinero, 8)
      && cerca(e.totales.faltaDinero, 0) && e.totales.porDecidir === 2 && cerca(e.totales.porDecidirExistenciaDinero, 50) && e.totales.porDecidirSinValor === 1, e.totales);
    check('PQ97-R (vendió hoy pero no es de la temporada) no aparece', !e.productos.some((p) => p.luz.sku === 'PQ97-R'));

    // 8 · Lo que contesta la API.
    const vista = V.vistaEnCurso(r, { nombres: await R.leerNombres(trx, TENANT, [P, Q]), temporadas: new Map(), calculadoAt: new Date().toISOString(), calculoMs: 1 });
    check('la respuesta trae la cola hasta remate + 59 días y los totales en el contrato',
      vista.cola_hasta === dia(d.cf, 59) && vista.totales?.sobra_dinero === 304 && vista.corte_lo_fija === '01', [vista.cola_hasta, vista.totales?.sobra_dinero]);
    check('un producto que no está en el catálogo de la Suite llega sin nombre (no se inventa)', vista.productos.every((p) => p.nombre === ''));
    check('la respuesta dice null, no 0, en lo no medido de S', vista.productos.some((p) => p.sku === S && p.existencia === null && p.existencia_dinero === null && p.sucursales.every((x) => x.falta === null)) && vista.totales?.por_decidir_sin_valor === 1);

    // 8b · D15: una sucursal atrasa el corte. 02 no vende hoy (su última venta queda de hace 2 días) → corte H−3,
    //      fijado por 02. El año anterior P vendió $40 en 01 en un día del hueco entre ese corte y hoy.
    await trx.raw('RESET ROLE');
    await trx('analytics.v_sellout_daily').where({ tenant_id: TENANT, warehouse_code: '02', business_date: d.h, sku: 'PQ97-R' }).del();
    await trx('analytics.v_sellout_daily').insert([v(TENANT, '02', dia(d.h, -2), 'PQ97-R', 1, 1), v(TENANT, '01', dia(d.a_st, -7), P, 1, 40)]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const r2 = await R.leerEnCurso(trx, TENANT, sdId);
    const e2 = r2.estado === 'listo' ? r2.enCurso : null;
    check(`D15: con 02 atrasada el corte baja a ${dia(d.h, -3)} y lo fija 02`, e2 && e2.corte === dia(d.h, -3) && r2.quienDetiene === '02', [r2.estado, e2?.corte, r2.quienDetiene]);
    check('D15: lo que falta del año anterior se cuenta desde el equivalente de hoy, no desde el día siguiente al corte',
      e2?.ventanas.restoAnterior?.desde === dia(d.a_st, -5), e2?.ventanas.restoAnterior);
    const lp2 = e2?.productos.find((p) => p.luz.sku === P)?.luz;
    check('D15: lo vendido el año anterior en el hueco no entra: F_resto sigue 0.4 (no 0.6) y P sigue con venta 30 y demanda 12',
      e2 && cerca(e2.factores.resto, 0.4) && cerca(e2.factores.cola, 0.2) && lp2?.ventaU14 === 30 && cerca(lp2?.demandaResto, 12),
      e2 && [e2.factores, lp2?.ventaU14, lp2?.demandaResto]);

    // 9 · La huella cambia cuando cambia una fecha o la temporada (lo guardado deja de coincidir), aunque quien escribe
    //     no toque updated_at.
    const h1 = await R.leerHuellaTemporadas(trx, TENANT);
    await trx.raw('RESET ROLE');
    await trx.raw(`UPDATE catalog.season_dates SET sale_to = sale_to + 1 WHERE id = ?`, [sdId]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const h2 = await R.leerHuellaTemporadas(trx, TENANT);
    check('la huella cambia al mover una fecha, sin tocar updated_at', h1 !== h2, [h1, h2]);
    await trx.raw('RESET ROLE');
    await trx.raw(`UPDATE catalog.seasons SET active = NOT coalesce(active, true) WHERE id = ?`, [seasonId]);
    await trx.raw('SET LOCAL ROLE app_runtime');
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    check('la huella cambia al desactivar la temporada', h2 !== (await R.leerHuellaTemporadas(trx, TENANT)), h2);

    // 10 · Otra empresa no ve esta temporada.
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const otro = await R.leerEnCurso(trx, OTRO, sdId);
    check('otra empresa: la temporada no existe para ella', otro.estado === 'no_encontrada', otro.estado);
  } finally {
    // La transacción puede haber terminado ya (un error a medias): deshacerla otra vez no es una falla.
    await trx.rollback().catch(() => undefined);
    await knex.destroy();
  }
  console.log(`\n  ${ok} bien · ${ko} mal\n`);
  if (ko) process.exit(1);
});
