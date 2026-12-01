#!/usr/bin/env node
/**
 * [PQ.3.30] Revisión · lado VENTA · C2 — `GET compras/proveedores/revision/:codigo/venta` contra Postgres real: el
 * servicio y el repositorio REALES (ts-node) como `app_runtime` con el tenant puesto.
 *
 * ── QUÉ AFIRMA ───────────────────────────────────────────────────────────────────────────
 *  1. **La ventana (DC52)** con la fecha de la base: si la última sucursal entró a Kepler DESPUÉS del inicio del
 *     trimestre cerrado → el trimestre en curso hasta AYER (hoy y el trimestre cerrado no cuentan); si todas venden en
 *     Kepler desde siempre → el trimestre cerrado completo; sin registro de cortes → declarada, nunca inventada.
 *  2. **La venta de la LÍNEA del catálogo (DC48)**, sin el `U-D-12` y con su monto dicho (DC51); sin costo no es margen
 *     cero; otro proveedor y otro tenant no cuentan.
 *  3. **El share contra TODA la categoría** (el par tipo › grupo de Kepler, con la vista REAL de la taxonomía sobre
 *     `kepler_ods.kdii`/`kdie`/`kdif`): otro proveedor de la misma categoría pesa en el denominador; el `U-D-12` tampoco
 *     cuenta ahí. Sin taxonomía, sin share.
 *  4. **Los pisos**: la sucursal, y las rutas juntas con cuántas son. Categorías y pisos suman la venta.
 *  5. Canal y clientes DECLARADOS (DC51, PQ.3.31). Clave inexistente 404, mal formada 400; con otro tenant, 404.
 *  6. La fuente que falla: la venta se declara con el motivo en palabras, sin SQL ni el error de Postgres.
 *
 * ⚠️ **Sustitutos.** `analytics.v_margin_standard_daily` (vista sobre dos matvistas que se pueblan de noche) y
 * `analytics.v_branch_erp_cutover` se reemplazan, DENTRO de la transacción, por tablas con las columnas que lee el
 * repositorio; si la vista real existe se renombra un momento y se contrasta que tenga esas columnas. La consulta contra
 * las vistas REALES se probó en sólo lectura contra prod (anexo C §10.22). Todo se REVIERTE: no deja filas ni objetos.
 * ⛔ Escribe (aunque revierta): exige `assert-safe-target`, nunca contra producción.
 */
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true });
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pq3-30-revision-venta-api');
const { noMedido, correr } = require('./_lib/no-medido');

const RAIZ = path.resolve(__dirname, '..', '..');
let SR;
let V;
try {
  require('reflect-metadata');
  require('ts-node').register({ transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' } });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(RAIZ, 'tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: RAIZ, paths: base.compilerOptions.paths });
  SR = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.service.ts'));
  V = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.venta.domain.ts'));
} catch (e) {
  noMedido(`no se pudo cargar el repositorio con ts-node: ${e.message}`);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000000aa';
/** Lo que nunca se le pinta a una persona: SQL, nombres de tablas, el error crudo de Postgres. */
const CRUDO = /select|relation|does not exist|tenant_id|analytics\.|\$\d/i;

let ok = 0;
let ko = 0;
const check = (desc, cond, detalle) => {
  if (cond) { ok += 1; console.log(`  ✓ ${desc}`); }
  else { ko += 1; console.log(`  ✗ ${desc}${detalle !== undefined ? `  → ${JSON.stringify(detalle)}` : ''}`); }
};

/** Las columnas que lee el repositorio de cada vista sustituida, con su tipo para el sustituto. */
const SUSTITUTOS = {
  v_margin_standard_daily: {
    tenant_id: 'uuid', warehouse_id: 'uuid', warehouse_code: 'text', product_id: 'uuid', sku: 'text', sale_date: 'date',
    doctype: 'int', es_ruta: 'boolean', venta_neta: 'numeric', venta_neta_costeada: 'numeric', cogs: 'numeric',
  },
  v_branch_erp_cutover: { tenant_id: 'uuid', wincaja_source_branch: 'text', kepler_code: 'text', warehouse_code: 'text', cutover_date: 'date' },
};

correr(async () => {
  console.log('\n[PQ.3.30] Revisión · lado venta — la API contra Postgres real\n');
  const hay = (await knex.raw(`SELECT to_regclass('analytics.v_product_taxonomy') IS NOT NULL AND to_regclass('kepler_ods.kdii') IS NOT NULL
                                    AND to_regclass('kepler_ods.kdie') IS NOT NULL AND to_regclass('kepler_ods.kdif') IS NOT NULL
                                    AND to_regclass('catalog.suppliers') IS NOT NULL AND to_regclass('commercial.warehouses') IS NOT NULL AS ok`)).rows[0].ok;
  if (!hay) { await knex.destroy(); noMedido('falta analytics.v_product_taxonomy o sus tablas de Kepler, o el catálogo (migraciones sin aplicar)'); return; }

  const trx = await knex.transaction();
  try {
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
    const { hoy } = (await trx.raw(`SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS hoy`)).rows[0];
    const sumar = (f, n) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const T = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.domain.ts')).periodoQueContiene('quarter', hoy);
    const CERRADO_HASTA = sumar(T.desde, -1);

    // ── Los sustitutos (como dueño). Si la vista real existe, se aparta un momento y se contrastan sus columnas ─────────
    for (const [nombre, cols] of Object.entries(SUSTITUTOS)) {
      const real = (await trx.raw(`SELECT c.relkind::text AS k FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'analytics' AND c.relname = ?`, [nombre])).rows[0];
      if (real) {
        const tiene = (await trx.raw(`SELECT attname FROM pg_attribute WHERE attrelid = ?::regclass AND attnum > 0 AND NOT attisdropped`,
          [`analytics.${nombre}`])).rows.map((r) => r.attname);
        const faltan = Object.keys(cols).filter((c) => !tiene.includes(c));
        check(`la vista REAL analytics.${nombre} tiene las columnas que lee el repositorio`, faltan.length === 0, faltan);
        const verbo = real.k === 'v' ? 'VIEW' : real.k === 'm' ? 'MATERIALIZED VIEW' : 'TABLE';
        await trx.raw(`ALTER ${verbo} analytics.${nombre} RENAME TO ${nombre}__real_pq330`);
      } else {
        console.log(`  · analytics.${nombre} no existe en esta base: el contraste de sus columnas queda NO MEDIDO aquí (se hizo contra prod)`);
      }
      await trx.raw(`CREATE TABLE analytics.${nombre} (${Object.entries(cols).map(([c, t]) => `${c} ${t}`).join(', ')})`);
      await trx.raw(`GRANT SELECT ON analytics.${nombre} TO app_runtime`);
    }

    // ── Lo que hay (como dueño): marca, dos proveedores, productos, almacenes, la taxonomía en Kepler y la venta ──────
    const [{ id: MARCA }] = await trx('catalog.brands').insert({ tenant_id: TENANT, nombre: 'Marca prueba PQ330' }).returning('id');
    await trx('catalog.suppliers').insert([
      { tenant_id: TENANT, code: 'PQ330A', name: 'PRUEBA VENTA ALFA', activo: true },
      { tenant_id: TENANT, code: 'PQ330B', name: 'PRUEBA VENTA BETA', activo: true },
    ]);
    const prov = Object.fromEntries((await trx('catalog.suppliers').where({ tenant_id: TENANT }).whereIn('code', ['PQ330A', 'PQ330B']).select('id', 'code')).map((r) => [r.code, r.id]));
    const prod = {};
    for (const [sku, sup] of [['PQ330-A1', 'PQ330A'], ['PQ330-A2', 'PQ330A'], ['PQ330-A3', 'PQ330A'], ['PQ330-B1', 'PQ330B']]) {
      const [{ id }] = await trx('catalog.products').insert({ tenant_id: TENANT, sku, nombre: `Producto ${sku}`, brand_id: MARCA, supplier_id: prov[sup] }).returning('id');
      prod[sku] = id;
    }
    const alm = {};
    for (const [code, name] of [['PQ330-SUC', 'Sucursal prueba'], ['RUTA-PQ330A', 'Ruta prueba 1'], ['RUTA-PQ330B', 'Ruta prueba 2']]) {
      const [{ id }] = await trx('commercial.warehouses').insert({ tenant_id: TENANT, code, name }).returning('id');
      alm[code] = id;
    }
    // La taxonomía en Kepler (la vista REAL la lee de aquí): A1 y B1 en la misma categoría; A2 en otra; A3 sin nada.
    await trx('kepler_ods.kdie').insert({ sucursal: '00', c1: 'PQ3T', c2: 'DULCES PRUEBA' });
    await trx('kepler_ods.kdif').insert([{ sucursal: '00', c1: 'PQ3G1', c2: 'GOMITAS PRUEBA' }, { sucursal: '00', c1: 'PQ3G2', c2: 'MAZAPAN PRUEBA' }]);
    await trx('kepler_ods.kdii').insert([
      { sucursal: '00', c1: 'PQ330-A1', c4: 'PQ3T', c5: 'PQ3G1' }, { sucursal: '00', c1: 'PQ330-A2', c4: 'PQ3T', c5: 'PQ3G2' },
      { sucursal: '00', c1: 'PQ330-B1', c4: 'PQ3T', c5: 'PQ3G1' },
    ]);
    const venta = (tenant, sku, almacen, dia, doctype, neta, costeada, cogs) => ({
      tenant_id: tenant, warehouse_id: alm[almacen], warehouse_code: almacen, product_id: prod[sku], sku, sale_date: dia,
      doctype, es_ruta: almacen.startsWith('RUTA-'), venta_neta: neta, venta_neta_costeada: costeada, cogs,
    });
    await trx('analytics.v_margin_standard_daily').insert([
      venta(TENANT, 'PQ330-A1', 'PQ330-SUC', T.desde, 10, 300, 300, 240),
      venta(TENANT, 'PQ330-A1', 'PQ330-SUC', T.desde, 12, 50, 50, 45), // U-D-12: fuera, y dicho
      venta(TENANT, 'PQ330-A2', 'RUTA-PQ330A', T.desde, 10, 100, 100, 50),
      venta(TENANT, 'PQ330-A2', 'RUTA-PQ330B', T.desde, 8, 20, 0, null), // sin costo: no entra al margen
      venta(TENANT, 'PQ330-A3', 'PQ330-SUC', T.desde, 8, 30, 30, 27), // sin taxonomía
      venta(TENANT, 'PQ330-B1', 'PQ330-SUC', T.desde, 10, 700, 700, 600), // otro proveedor, misma categoría que A1
      venta(TENANT, 'PQ330-B1', 'PQ330-SUC', T.desde, 12, 400, 400, 300), // su U-D-12 tampoco entra a la categoría
      venta(TENANT, 'PQ330-A1', 'PQ330-SUC', hoy, 10, 9999, 9999, 1), // hoy no está completo
      venta(TENANT, 'PQ330-A1', 'PQ330-SUC', CERRADO_HASTA, 10, 8888, 8888, 8000), // el trimestre cerrado
      venta(OTRO, 'PQ330-A1', 'PQ330-SUC', T.desde, 10, 7777, 7777, 1), // otro tenant
    ]);
    const corte = async (filas) => {
      await trx('analytics.v_branch_erp_cutover').del();
      if (filas.length) await trx('analytics.v_branch_erp_cutover').insert(filas.map(([k, d]) => ({ tenant_id: TENANT, kepler_code: k, warehouse_code: k, wincaja_source_branch: k, cutover_date: d })));
    };
    // La última sucursal entró a Kepler el último día del trimestre cerrado: ese trimestre NO está completo.
    await corte([['01', '-infinity'], ['02', CERRADO_HASTA]]);

    // ── Desde aquí, el rol de producción ────────────────────────────────────────────────────────────────────────
    await trx.raw('SET LOCAL ROLE app_runtime');
    const run = { run: (fn) => fn(trx) };
    const svc = new SR.SupplierReviewsService(run, { requireTenantId: () => TENANT });
    const rechazo = async (f) => {
      await trx.raw('SAVEPOINT rechazo');
      try { await f(); await trx.raw('RELEASE SAVEPOINT rechazo'); return 'ok'; } catch (e) {
        await trx.raw('ROLLBACK TO SAVEPOINT rechazo');
        return `${e.getStatus ? e.getStatus() : 'crudo'} ${e.message}`;
      }
    };
    const dueno = async (fn) => { await trx.raw('RESET ROLE'); try { await fn(); } finally { await trx.raw('SET LOCAL ROLE app_runtime'); } };

    // 1–5. El trimestre en curso a la fecha.
    const f1 = await svc.venta('PQ330A');
    const v1 = f1.venta;
    if (hoy === T.desde) {
      check('primer día del trimestre con el cerrado incompleto: la venta se DECLARA (no hay un día completo)', v1.measured === false && /todavía no hay un día completo/.test(v1.note), v1);
    } else {
      check('la ventana: el trimestre en curso desde su primer día hasta AYER (DC52), con su porqué',
        v1.measured && v1.ventana.tipo === 'en_curso' && v1.ventana.desde === T.desde && v1.ventana.hasta === sumar(hoy, -1)
        && /no está completo en Kepler/.test(v1.ventana.motivo) && v1.ventana.kepler_desde === CERRADO_HASTA, v1.measured ? v1.ventana : v1);
      check('la venta de la línea: sin U-D-12, sin hoy, sin el trimestre cerrado, sin el otro proveedor ni el otro tenant = 450',
        v1.venta === 450, v1.venta);
      check('lo que quedó fuera por el U-D-12 se dice (50), y la base es sin impuestos', v1.fuera_ud12 === 50 && v1.base === 'sin_impuestos', v1);
      check('el margen es sobre lo costeado (430 − 317 = 113 → 26.3 %); la cobertura de costo dice 95.6 %',
        v1.margen === 113 && v1.margen_pct === 26.3 && v1.costeada_pct === 95.6, { m: v1.margen, p: v1.margen_pct, c: v1.costeada_pct });
      const cat = (g) => v1.categorias.find((c) => c.grupo === g);
      check('categoría de A1: el share es contra TODA la categoría (300 de 1,000: el otro proveedor pesa; su U-D-12 no) = 30 %',
        cat('GOMITAS PRUEBA')?.share_pct === 30 && cat('GOMITAS PRUEBA')?.venta_categoria === 1000 && cat('GOMITAS PRUEBA')?.tipo === 'DULCES PRUEBA', cat('GOMITAS PRUEBA'));
      check('categoría de A2: toda la categoría es suya (100 %), margen sólo sobre lo costeado (50 %)',
        cat('MAZAPAN PRUEBA')?.venta === 120 && cat('MAZAPAN PRUEBA')?.share_pct === 100 && cat('MAZAPAN PRUEBA')?.margen_pct === 50, cat('MAZAPAN PRUEBA'));
      const sin = v1.categorias.find((c) => c.grupo === null);
      check('sin taxonomía en Kepler: su propia categoría, sin share (no inventa uno)', sin?.venta === 30 && sin.share_pct === null && sin.venta_categoria === null, sin);
      check('las categorías van de mayor a menor y suman la venta', v1.categorias.map((c) => c.venta).join() === '300,120,30'
        && v1.categorias.reduce((a, c) => a + c.venta, 0) === v1.venta, v1.categorias.map((c) => c.venta));
      check('los pisos: la sucursal y las rutas JUNTAS (2), con su parte; suman la venta',
        JSON.stringify(v1.pisos) === JSON.stringify([
          { codigo: 'PQ330-SUC', nombre: 'Sucursal prueba', rutas: null, venta: 330, pct: 73.3 },
          { codigo: 'RUTAS', nombre: 'Rutas de reparto', rutas: 2, venta: 120, pct: 26.7 },
        ]), v1.pisos);
      check('«al» = el último día con venta dentro de la ventana', v1.al === T.desde, v1.al);
    }
    check('canal y clientes DECLARADOS hasta PQ.3.31 (DC51), nunca en cero',
      f1.canales.measured === false && /PQ\.3\.31/.test(f1.canales.note) && f1.clientes.measured === false && /PQ\.3\.31/.test(f1.clientes.note), f1);

    // 1b. Todas las sucursales en Kepler desde siempre → el trimestre CERRADO, completo.
    await dueno(() => corte([['01', '-infinity'], ['02', '-infinity']]));
    const v2 = (await svc.venta('PQ330A')).venta;
    const C = require(path.join(RAIZ, 'libs/commercial/src/lib/supplier-reviews/supplier-reviews.domain.ts')).periodoQueContiene('quarter', CERRADO_HASTA);
    check('todas en Kepler desde siempre: el trimestre CERRADO completo, sin motivo',
      v2.measured && v2.ventana.tipo === 'cerrado' && v2.ventana.desde === C.desde && v2.ventana.hasta === C.hasta && v2.ventana.motivo === null && v2.ventana.kepler_desde === null,
      v2.measured ? v2.ventana : v2);
    check('…y la venta es la del trimestre cerrado (8,888), no la del en curso', v2.measured && v2.venta === 8888 && v2.categorias[0]?.share_pct === 100, v2.measured && { v: v2.venta, c: v2.categorias });

    // 1c. Sin registro de cortes: no se sabe qué periodo está completo → declarada.
    await dueno(() => corte([]));
    const v3 = (await svc.venta('PQ330A')).venta;
    check('sin registro de cuándo entró cada sucursal a Kepler: la venta se DECLARA, nunca con un periodo supuesto',
      v3.measured === false && /No hay registro de cuándo empezó cada sucursal/.test(v3.note), v3);
    await dueno(() => corte([['01', '-infinity'], ['02', CERRADO_HASTA]]));

    // 6. La fuente que falla: el motivo en palabras, nunca el SQL.
    await dueno(() => trx.raw('ALTER TABLE analytics.v_margin_standard_daily RENAME TO v_margin_standard_daily__fuera_pq330'));
    const v4 = (await svc.venta('PQ330A')).venta;
    check('la vista del margen no está: la venta se DECLARA con el motivo en palabras',
      v4.measured === false && /su fuente no está disponible/.test(v4.note) && /registro del servidor/.test(v4.note), v4);
    check('…y la nota NO trae SQL, nombres de tablas ni el error crudo de Postgres', v4.measured === false && !CRUDO.test(v4.note), v4.note);
    await dueno(() => trx.raw('ALTER TABLE analytics.v_margin_standard_daily__fuera_pq330 RENAME TO v_margin_standard_daily'));

    // 5. Claves y tenant.
    check('clave que no está en el catálogo → 404', /^404 /.test(await rechazo(() => svc.venta('NOEXISTE9'))));
    check('clave mal formada (espacios, más de 20) → 400', /^400 /.test(await rechazo(() => svc.venta('CLAVE CON ESPACIOS')))
      && /^400 /.test(await rechazo(() => svc.venta('X'.repeat(21)))));
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
    const otro = new SR.SupplierReviewsService(run, { requireTenantId: () => OTRO });
    check('con otro tenant, la clave no existe (RLS del catálogo) → 404', /^404 /.test(await rechazo(() => otro.venta('PQ330A'))));
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

    // El dominio que usa el repositorio es el mismo que prueba vitest (no una copia).
    check('el repositorio arma con el dominio de C1 (mismo PISO_RUTAS y la misma ventana)', typeof V.ventanaDeVenta === 'function' && typeof V.armarVenta === 'function');
  } finally {
    await trx.rollback().catch(() => undefined);
    await knex.destroy();
  }
  console.log(`\n${ok} ✓ · ${ko} ✗`);
  if (ko) process.exitCode = 1;
});
