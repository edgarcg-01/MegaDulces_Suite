/* eslint-disable no-console */
/**
 * `[ALC.10.2b]` — Candado de `analytics.erp_customers` llaveada por la clave de Kepler TAL CUAL.
 *
 * La vista vieja rellenaba toda clave numérica a 5 dígitos (`lpad`, que además RECORTA: `000012` →
 * `00001`). Medido en prod el 2026-12-08: 93 llaves juntaban clientes distintos, 351 claves no
 * encontraban su nombre y 60 encontraban el de OTRO cliente (estado de cuenta, cartera, depósitos).
 * Cuatro promesas, cada una con su prueba negativa:
 *
 *  1. **Cada clave es su propia fila, con su propio nombre.** `97` y `00097` son dos clientes;
 *     `976540` no es `97654`.
 *  2. **La venta no se reparte a ciegas.** `sales_code` (el puente a la venta del importer, que SÍ
 *     rellena) sólo se llena si esa cubeta es de UNA clave; si la comparten, NULL.
 *  3. **Las claves «NO USAR» también cuentan en la cubeta**: el importer no las filtra, así que su
 *     venta también se suma ahí.
 *  4. **`one_customer` dice si la clave es UN cliente en todas sus sucursales**: otro nombre u otro RFC
 *     propio en otra base = no. El mismo nombre con otro acento, o un RFC genérico al lado del propio, sí.
 *
 * Todo se lee como `app_runtime`, el rol de la app, no como superusuario.
 *
 * ⛔ Datos SINTÉTICOS (claves `97…` y `ZTA10B-…`), dentro de UNA transacción que termina en ROLLBACK.
 * Escribe, así que pasa por `assertSafeTarget`: con el `.env` apuntando a prod, aborta. Si la base ya
 * trae claves reales en las cubetas de la prueba, se declara NO MEDIDO (no se inventa un rojo).
 */
'use strict';

const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); }
catch { /* en el CI la URL viene del entorno */ }
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-alc10-2b-erp-customers-por-clave', { url: URL });
const { Client } = require('pg');

const MIG = require('../migrations-newdb/20261208144243_alc10_2b_erp_customers_por_clave.js');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); }
  else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); }
};
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

// [sucursal, clave, nombre, rfc] — sin RFC va VACÍO, no nulo: así lo deja Kepler (medido 2026-12-08: 0 de 24,647
// fichas con c10 nulo y 703 con c10 vacío). Con nulo, la regla «gana la fila con RFC» pasaba aunque no mirara nada.
const KDUD = [
  ['01', '97', 'ZTA10B DOS DIGITOS', ''],            // cubeta 00097, compartida con 00097
  ['01', '00097', 'ZTA10B CINCO DIGITOS', ''],
  ['01', '97654', 'ZTA10B CINCO DE LA SEIS', ''],     // cubeta 97654, compartida con 976540 (lpad recorta)
  ['01', '976540', 'ZTA10B SEIS DIGITOS', ''],
  ['01', '976', 'ZTA10B TRES SOLA', ''],              // cubeta 00976, sólo suya → puente 00976
  ['01', '97655', 'ZTA10B SIN RFC', ''],              // en dos bases: gana la fila con RFC
  ['02', '97655', 'ZTA10B CON RFC', 'QQQH990101HH1'],
  ['01', '977', 'ZTA10B TRES CON NO USAR', ''],       // cubeta 00977, compartida con una «NO USAR»
  ['01', '00977', 'NO USAR ZTA10B', ''],
  ['01', 'ZTA10B-ALFA', 'ZTA10B ALFANUMERICA', ''],   // no numérica → puente = ella misma
  ['01', '97656', 'ZTA10B JOSÉ  NÚÑEZ.', 'XAXX010101000'], // el mismo, escrito distinto y con genérico en una base
  ['02', '97656', 'ZTA10B JOSE NUNEZ', 'QQQN990101HH2'],
  ['01', '97657', 'ZTA10B JUAN', ''],                  // dos personas según la sucursal
  ['02', '97657', 'ZTA10B PEDRO', ''],
  ['01', '97658', 'ZTA10B HOMONIMO', 'QQQO990101HH3'], // el mismo nombre, dos RFC propios
  ['02', '97658', 'ZTA10B HOMONIMO', 'QQQP990101HH4'],
  ['01', '97659', 'ZTA10B CON BAJA', ''],              // la otra ficha es «NO USAR»: no cuenta como otra persona
  ['02', '97659', 'NO USAR ZTA10B', ''],
];
const VISIBLES = ['97', '00097', '97654', '976540', '976', '97655', '977', 'ZTA10B-ALFA', '97656', '97657', '97658', '97659'];
const CUBETAS = ['00097', '97654', '00976', '97655', '00977', 'ZTA10B-ALFA', '97656', '97657', '97658', '97659'];
const NOMBRE = {
  97: 'ZTA10B DOS DIGITOS', '00097': 'ZTA10B CINCO DIGITOS', 97654: 'ZTA10B CINCO DE LA SEIS',
  976540: 'ZTA10B SEIS DIGITOS', 976: 'ZTA10B TRES SOLA', 977: 'ZTA10B TRES CON NO USAR',
  'ZTA10B-ALFA': 'ZTA10B ALFANUMERICA',
};

function comprobar(filas) {
  const f = (c) => filas.filter((r) => r.erp_code === c);
  const una = (c) => f(c)[0] || {};
  return [
    ['unica', VISIBLES.every((c) => f(c).length === 1) && f('00977').length === 0,
      'cada clave sale UNA vez, tal cual (97 y 00097 son dos filas; 976540 no se recorta), y la «NO USAR» no sale'],
    ['nombre', Object.entries(NOMBRE).every(([c, n]) => una(String(c)).name === n),
      'cada clave trae SU nombre, no el de la que comparte cubeta'],
    ['regla_nombre', una('97655').name === 'ZTA10B CON RFC' && una('97655').rfc === 'QQQH990101HH1',
      'la regla del nombre no cambió: la fila con RFC primero'],
    ['puente_unico', una('976').sales_code === '00976' && una('97655').sales_code === '97655'
      && una('ZTA10B-ALFA').sales_code === 'ZTA10B-ALFA',
      'cubeta de una sola clave → puente: 976 → 00976, 97655 → 97655, la alfanumérica → ella misma'],
    ['puente_compartido', ['97', '00097', '97654', '976540'].every((c) => f(c).length === 1 && una(c).sales_code === null),
      'cubeta compartida (00097, y 97654 por el recorte) → sin puente (NULL): esa venta es de varios'],
    ['no_usar_cuenta', f('977').length === 1 && una('977').sales_code === null,
      'una «NO USAR» en la misma cubeta también la vuelve compartida (el importer no la filtra)'],
    ['otro_nombre', una('97657').one_customer === false && una('97657').sales_code === '97657',
      'la clave con dos nombres según la sucursal NO es un solo cliente (aunque su cubeta sea sólo suya)'],
    ['otro_rfc', una('97658').one_customer === false, 'el mismo nombre con dos RFC propios NO es un solo cliente'],
    ['mismo_escrito', una('97656').one_customer === true,
      'el mismo nombre con otro acento, espacios o punto, y un RFC genérico al lado del propio, SÍ es uno'],
    ['baja_no_cuenta', una('97659').one_customer === true && una('976').one_customer === true,
      'una ficha «NO USAR» en otra sucursal no lo vuelve dos, y la que vive en una sola es una'],
  ];
}

/** Lee con el rol de la app si existe (el de la base de pruebas es superusuario y no prueba permisos). */
let rolApp = false;
const leer = async (db, sql) => {
  await db.query('SAVEPOINT sp_rol');
  try {
    if (rolApp) await db.query('SET LOCAL ROLE app_runtime');
    return (await db.query(`SELECT * FROM (${sql}) v WHERE erp_code = ANY($1)`, [[...VISIBLES, '00977']])).rows;
  } finally {
    await db.query('ROLLBACK TO SAVEPOINT sp_rol');
  }
};

(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-alc10-2b' });
  try { await db.connect(); }
  catch (e) { console.log(`  ·  NO MEDIDO — no se pudo conectar: ${e.message}`); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;

  console.log('\n[1] La forma: el contrato de 6 columnas no se movió');
  const cols = (await q(`SELECT column_name c FROM information_schema.columns
                          WHERE table_schema = 'analytics' AND table_name = 'erp_customers' ORDER BY ordinal_position`)).map((r) => r.c);
  if (!cols.length) { console.log('  ·  NO MEDIDO — la vista no existe en esta base'); await db.end(); process.exit(2); }
  ok(cols.join(',') === 'tenant_id,erp_code,name,rfc,city,computed_at,sales_code,one_customer',
    'las 6 columnas de antes en su orden, y las nuevas AL FINAL', cols);
  const [g] = await q(`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') r,
                              has_table_privilege('app_runtime', 'analytics.erp_customers', 'SELECT') p`).catch(() => [{}]);
  rolApp = !!(g && g.r);
  if (rolApp) ok(g.p === true, 'app_runtime la puede leer (y con ese rol se lee todo lo de abajo)');
  else noMedido('no existe el rol app_runtime en esta base');

  // Las cubetas de la prueba deben estar libres: si una clave real cae ahí, cambia lo esperado.
  const ajenas = await q(`SELECT DISTINCT btrim(c2::text) c FROM kepler_ods.kdud
                           WHERE (CASE WHEN btrim(c2::text) ~ '^[0-9]+$' THEN lpad(btrim(c2::text), 5, '0') ELSE btrim(c2::text) END) = ANY($1)`, [CUBETAS]);
  if (ajenas.length) {
    noMedido(`esta base ya trae ${ajenas.length} clave(s) en las cubetas de la prueba; lo esperado no aplica`);
    await db.end(); process.exit(2);
  }

  await db.query('BEGIN');
  try {
    for (const [suc, clave, nombre, rfc] of KDUD) {
      await db.query(`INSERT INTO kepler_ods.kdud (sucursal, c2, c3, c10) VALUES ($1, $2, $3, $4)`, [suc, clave, nombre, rfc]);
    }

    console.log('\n[2] Cada caso, en la vista instalada');
    for (const [, cond, msg] of comprobar(await leer(db, 'SELECT * FROM analytics.erp_customers'))) ok(cond, msg);

    console.log('\n[3] Prueba negativa: cada mutante pone rojo SU candado');
    const MUTANTES = [
      { id: 'unica', que: 'la vista vieja (relleno a 5 dígitos)', sql: `SELECT v.*, NULL::text AS sales_code, NULL::boolean AS one_customer FROM (${MIG.SQL_ANTERIOR}) v` },
      { id: 'puente_compartido', que: 'el puente sin mirar si la cubeta es compartida',
        de: 'CASE WHEN cb.claves = 1 THEN cb.cub END AS sales_code', a: 'cb.cub AS sales_code' },
      { id: 'regla_nombre', que: 'gana la fila con RFC mirando sólo si es nulo (Kepler nunca lo deja nulo)',
        de: "(NULLIF(btrim(k.c10::text), '') IS NOT NULL) DESC", a: '(k.c10 IS NOT NULL) DESC' },
      { id: 'no_usar_cuenta', que: 'la cubeta sin contar las «NO USAR»',
        de: `WHERE btrim(coalesce(c2::text, '')) <> '') t`, a: `WHERE btrim(coalesce(c2::text, '')) <> '' AND c3 NOT ILIKE 'NO USAR%') t` },
      { id: 'otro_nombre', que: 'un solo cliente sin mirar el nombre', de: `count(DISTINCT ${MIG.NOMBRE_CMP('c3')}) <= 1 AND `, a: '' },
      { id: 'otro_rfc', que: 'un solo cliente sin mirar el RFC', de: ` AND count(DISTINCT ${MIG.RFC_PROPIO('c10')}) <= 1`, a: '' },
      { id: 'mismo_escrito', que: 'comparar el nombre tal cual está escrito', de: MIG.NOMBRE_CMP('c3'), a: 'c3' },
      { id: 'baja_no_cuenta', que: 'contar la ficha «NO USAR» como otra persona',
        de: `      FROM k
     GROUP BY clave`, a: `      FROM (SELECT btrim(c2::text) AS clave, c3, c10 FROM kepler_ods.kdud) k
     GROUP BY clave` },
    ];
    for (const m of MUTANTES) {
      const sql = m.sql || MIG.SQL.split(m.de).join(m.a);
      if (!m.sql && sql === MIG.SQL) { ok(false, `el mutante «${m.que}» no cambió nada: el texto de la vista cambió y la negativa ya no muerde`); continue; }
      await db.query('SAVEPOINT sp_mut');
      try {
        const c = comprobar(await leer(db, sql)).find(([id]) => id === m.id);
        ok(c && c[1] === false, `mutante «${m.que}» → el candado «${m.id}» se pone ROJO`);
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT sp_mut');
      }
    }
  } finally {
    await db.query('ROLLBACK');
  }

  const [queda] = await q(`SELECT count(*)::int n FROM kepler_ods.kdud WHERE c3 LIKE '%ZTA10B%'`);
  ok(queda.n === 0, 'ROLLBACK real: no quedó ningún dato de la prueba');
  await db.end();

  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
