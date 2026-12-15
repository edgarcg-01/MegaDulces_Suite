/* eslint-disable no-console */
/**
 * `[ALC.10.2g]` — Candado de Cliente 360: la ficha de la Suite encuentra la venta del ERP por su clave.
 *
 * La ficha es 'K' + sucursal + '-' + clave (`K01-976`) y `analytics.customer_product_sales` guarda la venta
 * por la clave rellenada a 5 dígitos (`00976`). El cálculo cruzaba por el código entero: medido en prod el
 * 2026-12-08, **0 de 1,476 fichas K** encontraban su venta, y 440 clientes que compran se veían «nuevos».
 * Ahora cruza por el puente de `analytics.erp_customers` (`[ALC.10.2b]`). Lo que el candado defiende:
 *
 *  1. **La ficha encuentra su venta** aunque la clave tenga menos de 5 dígitos.
 *  2. **La venta de una cubeta compartida no se le da a nadie**: `97` y `00097` caen juntas en `00097`
 *     y la venta no dice de cuál es.
 *  3. **La venta de una clave con dos fichas no se le da a ninguna**: la venta no dice sucursal, y dársela
 *     a las dos la cuenta dos veces.
 *  4. **La venta de una clave que es dos personas según la sucursal no se le da a la ficha de una**: la
 *     clave es una sola ficha en la Suite, pero en Kepler es Juan en una base y Pedro en otra.
 *  5. El cálculo de UN cliente (el que pide la pantalla cuando el perfil está viejo) da lo mismo que el
 *     del tenant entero.
 *
 * Corre el SQL del PRODUCTO (`customer-360-upsert.sql.ts`, transpilado aquí) contra Postgres real: ese
 * SQL ESCRIBE en `commercial.customer_360` (ley 6), y se corre como `app_runtime`, el rol de la app. Necesita la vista de `[ALC.10.2b]` instalada.
 *
 * ⛔ Datos SINTÉTICOS (fichas y claves `ZTA10G`/`976…`), dentro de UNA transacción que termina en
 * ROLLBACK. Escribe, así que pasa por `assertSafeTarget`: con el `.env` apuntando a prod, aborta.
 */
'use strict';

const path = require('path');
const fs = require('fs');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); }
catch { /* en el CI la URL viene del entorno */ }
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-alc10-2g-customer-360-venta-erp', { url: URL });
const { Client } = require('pg');

const T = '00000000-0000-0000-0000-00000000d01c';   // analytics.erp_customers lleva este tenant fijo

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); }
  else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); }
};
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let customer360UpsertSql;
try {
  const ts = require('typescript');
  const src = fs.readFileSync(path.join(__dirname, '../../libs/commercial/src/lib/commercial-intelligence/customer-360-upsert.sql.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'module', 'require', js)(mod.exports, mod, require);
  customer360UpsertSql = mod.exports.customer360UpsertSql;
} catch (e) {
  console.log('  ✗ no se pudo cargar el módulo del producto:', e.message);
  process.exit(1);
}

/** knex escribe `?`; pg pide `$1, $2…`. */
const aPg = (sql) => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };

// Kepler: [sucursal, clave, nombre]
const KDUD = [
  ['01', '97611', 'ZTA10G CINCO DIGITOS'],     // cubeta 97611, sólo suya
  ['01', '976', 'ZTA10G TRES DIGITOS'],        // cubeta 00976, sólo suya (la ficha no la encontraba)
  ['01', '97', 'ZTA10G DOS DIGITOS'],          // cubeta 00097, compartida con 00097
  ['01', '00097', 'ZTA10G CINCO CON CEROS'],
  ['01', '97613', 'ZTA10G EN DOS SUCURSALES'], // la misma clave en dos fichas de la Suite
  ['02', '97613', 'ZTA10G EN DOS SUCURSALES'],
  ['01', '97614', 'ZTA10G JUAN'],              // la misma clave, dos personas; en la Suite sólo está la de la 01
  ['02', '97614', 'ZTA10G PEDRO'],
];
// La venta del importer, por cubeta: [erp_code, revenue_90d, días desde la última compra]
const VENTA = [['97611', 1000, 10], ['00976', 300, 20], ['00097', 500, 5], ['97613', 700, 3], ['97614', 900, 4]];
// Fichas de la Suite: [code, lo esperado]
const FICHAS = [
  ['K01-97611', { monto: 1000, etapa: 'active' }, 'unica_5', 'clave de 5 dígitos → encuentra su venta'],
  ['K01-976', { monto: 300, etapa: 'active' }, 'unica_3', 'clave de 3 dígitos → la encuentra por el puente (00976)'],
  ['K01-97', { monto: 0, etapa: 'new' }, 'compartida', 'cubeta compartida con 00097 → NO se le da la venta'],
  ['K01-97613', { monto: 0, etapa: 'new' }, 'dos_fichas', 'misma clave en dos fichas → NO se le da a ninguna (1)'],
  ['K02-97613', { monto: 0, etapa: 'new' }, 'dos_fichas', 'misma clave en dos fichas → NO se le da a ninguna (2)'],
  ['K01-97614', { monto: 0, etapa: 'new' }, 'dos_personas', 'misma clave, otra persona en otra sucursal → NO se le da la venta de las dos'],
];
const CUBETAS = ['97611', '00976', '00097', '97613', '97614'];
let rolApp = false;

async function correr(db, sql, ids) {
  await db.query('SAVEPOINT sp_calc');
  try {
    if (rolApp) await db.query('SET LOCAL ROLE app_runtime');
    await db.query(aPg(sql));
    const r = (await db.query(`SELECT c.code, s.monetary_90d::float AS monto, s.lifecycle_stage AS etapa
                                 FROM commercial.customer_360 s JOIN commercial.customers c ON c.id = s.customer_id
                                WHERE s.customer_id = ANY($1)`, [ids])).rows;
    return Object.fromEntries(r.map((x) => [x.code, x]));
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT sp_calc');
  }
}

function comprobar(r) {
  const porId = {};
  for (const [code, esp, id] of FICHAS) {
    const x = r[code];
    const bien = !!x && Math.abs(x.monto - esp.monto) < 0.005 && x.etapa === esp.etapa;
    porId[id] = (porId[id] === undefined ? true : porId[id]) && bien;
  }
  return porId;
}

(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-alc10-2g' });
  try { await db.connect(); }
  catch (e) { console.log(`  ·  NO MEDIDO — no se pudo conectar: ${e.message}`); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;

  const [v] = await q(`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'analytics'
                         AND table_name = 'erp_customers' AND column_name = 'one_customer') AS hay,
                              EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`);
  rolApp = v.rol;
  if (!rolApp) noMedido('no existe el rol app_runtime en esta base: se corre como superusuario');
  if (!v.hay) { noMedido('analytics.erp_customers sin sales_code/one_customer: falta la migración de [ALC.10.2b]'); await db.end(); process.exit(2); }
  const [t] = await q('SELECT count(*)::int n FROM public.tenants WHERE id = $1', [T]);
  if (!t.n) { noMedido('esta base no tiene el tenant de Mega Dulces'); await db.end(); process.exit(2); }
  const ajenas = await q(`SELECT DISTINCT btrim(c2::text) c FROM kepler_ods.kdud
                           WHERE (CASE WHEN btrim(c2::text) ~ '^[0-9]+$' THEN lpad(btrim(c2::text), 5, '0') ELSE btrim(c2::text) END) = ANY($1)`, [CUBETAS]);
  const fichasAjenas = await q(`SELECT code FROM commercial.customers WHERE substring(code from 5) = ANY($1) AND code ~ '^K[0-9]{2}-'`,
    [['97611', '976', '97', '00097', '97613', '97614']]);
  if (ajenas.length || fichasAjenas.length) {
    noMedido(`esta base ya trae claves o fichas en las cubetas de la prueba (${ajenas.length} + ${fichasAjenas.length})`);
    await db.end(); process.exit(2);
  }

  await db.query('BEGIN');
  try {
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [T]);
    for (const [suc, clave, nombre] of KDUD) {
      await db.query('INSERT INTO kepler_ods.kdud (sucursal, c2, c3, c10) VALUES ($1, $2, $3, $4)', [suc, clave, nombre, '']);
    }
    // La venta pide un producto real (FK). Se usa uno del tenant si hay; si no, uno sintético con su marca.
    let [p] = await q('SELECT id FROM catalog.products WHERE tenant_id = $1 LIMIT 1', [T]);
    if (!p) {
      const [b] = await q(`INSERT INTO catalog.brands (tenant_id, nombre) VALUES ($1, 'ZTA10G MARCA') RETURNING id`, [T]);
      [p] = await q(`INSERT INTO catalog.products (tenant_id, brand_id, nombre) VALUES ($1, $2, 'ZTA10G PRODUCTO') RETURNING id`, [T, b.id]);
    }
    for (const [code, rev, dias] of VENTA) {
      await db.query(`INSERT INTO analytics.customer_product_sales
                        (tenant_id, erp_code, product_id, units_90d, revenue_90d, units_180d, revenue_180d, last_purchase_date, computed_at)
                      VALUES ($1, $2, $3, 1, $4, 1, $4, current_date - $5::int, now())`, [T, code, p.id, rev, dias]);
    }
    const ids = [];
    for (const [code] of FICHAS) {
      const [c] = await q('INSERT INTO commercial.customers (tenant_id, code, name) VALUES ($1, $2, $3) RETURNING id', [T, code, `ZTA10G ${code}`]);
      ids.push(c.id);
    }

    console.log('\n[1] El cálculo del tenant entero, con el SQL del producto');
    const todo = await correr(db, customer360UpsertSql(false), ids);
    const r1 = comprobar(todo);
    for (const [code, esp, id, msg] of FICHAS) {
      const x = todo[code];
      ok(!!x && Math.abs(x.monto - esp.monto) < 0.005 && x.etapa === esp.etapa,
        `${msg} — ${code}: ${x ? `$${x.monto} · ${x.etapa}` : 'sin fila'}`, esp);
    }

    console.log('\n[2] El cálculo de UN cliente (perfil viejo) da lo mismo');
    for (const [i, [code, esp]] of FICHAS.entries()) {
      await db.query('SAVEPOINT sp_uno');
      try {
        if (rolApp) await db.query('SET LOCAL ROLE app_runtime');
        await db.query(aPg(customer360UpsertSql(true)), [ids[i], ids[i]]);
        const [x] = await q(`SELECT monetary_90d::float AS monto, lifecycle_stage AS etapa FROM commercial.customer_360 WHERE customer_id = $1`, [ids[i]]);
        ok(!!x && Math.abs(x.monto - esp.monto) < 0.005 && x.etapa === esp.etapa, `${code} sola: ${x ? `$${x.monto} · ${x.etapa}` : 'sin fila'}`);
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT sp_uno');
      }
    }

    console.log('\n[3] Prueba negativa: cada mutante pone rojo SU candado');
    const base = customer360UpsertSql(false);
    const MUTANTES = [
      { id: 'unica_5', que: 'el cruce viejo: la venta por el código entero de la ficha (K01-…)',
        de: 'AND cps.erp_code = ec.sales_code',
        a: 'AND cps.erp_code = (SELECT c0.code FROM commercial.customers c0 WHERE c0.id = f.customer_id)' },
      { id: 'unica_3', que: 'la venta por la clave tal cual, sin el puente (976 ≠ 00976)',
        de: 'AND cps.erp_code = ec.sales_code', a: 'AND cps.erp_code = f.clave' },
      { id: 'compartida', que: 'el puente sin mirar si la cubeta es compartida',
        de: 'AND ec.sales_code IS NOT NULL', a: '' , extra: { de: 'AND cps.erp_code = ec.sales_code',
          a: "AND cps.erp_code = CASE WHEN f.clave ~ '^[0-9]+$' THEN lpad(f.clave, 5, '0') ELSE f.clave END" } },
      { id: 'dos_fichas', que: 'darle la venta a cada ficha de la misma clave',
        de: 'WHERE f.fichas = 1', a: 'WHERE true' },
      { id: 'dos_personas', que: 'no mirar si la clave es dos personas según la sucursal',
        de: 'AND ec.one_customer', a: '' },
    ];
    for (const m of MUTANTES) {
      let sql = base;
      for (const [de, a] of [[m.de, m.a], ...(m.extra ? [[m.extra.de, m.extra.a]] : [])]) {
        if (sql.split(de).length !== 2) { sql = null; break; }
        sql = sql.split(de).join(a);
      }
      if (!sql) { ok(false, `el mutante «${m.que}» no encontró su texto: el SQL cambió y la negativa ya no muerde`); continue; }
      const r = comprobar(await correr(db, sql, ids));
      ok(r[m.id] === false, `mutante «${m.que}» → el candado «${m.id}» se pone ROJO`);
    }
    ok(Object.values(r1).every(Boolean), 'control: con el SQL del producto, los seis casos en verde');
  } finally {
    await db.query('ROLLBACK');
  }

  const [queda] = await q(`SELECT (SELECT count(*) FROM kepler_ods.kdud WHERE c3 LIKE 'ZTA10G%')
                                + (SELECT count(*) FROM commercial.customers WHERE name LIKE 'ZTA10G%') AS n`);
  ok(Number(queda.n) === 0, 'ROLLBACK real: no quedó ningún dato de la prueba');
  await db.end();

  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
