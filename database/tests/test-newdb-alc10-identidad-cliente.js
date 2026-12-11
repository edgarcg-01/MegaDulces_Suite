/* eslint-disable no-console */
/**
 * `[ALC.10.1]` — Candado de la identidad del cliente (`analytics.v_customer_identity`).
 *
 * La vista junta, por clave de Kepler, lo que hoy está repartido (las 9 bases de Kepler, la ficha de
 * la Suite, la copia de Wincaja, los domicilios de entrega) y DICE qué no cuadra. Lo que más puede
 * romperse no es una cifra sino tres promesas, y cada una tiene su prueba negativa:
 *
 *  1. **El RFC genérico no se disfraza de propio.** Medido en prod el 2026-12-07: `XAX010101000`
 *     (una X de menos) vivía en 35 fichas y pasaba por RFC propio con la primera regla.
 *  2. **«No lo veo» no se publica como «no existe».** `commercial.customers` y `wincaja.clientes`
 *     tienen RLS FORZADA; la vista es `security_invoker`. Quien la lee sin tenant debe recibir
 *     `suite_codes` NULL (no medido), nunca `{}`, que se leería como «este cliente no está en la Suite».
 *  3. **Un cliente no se cuenta dos veces.** Un `K##-clave` de la Suite cuya clave sí existe en Kepler
 *     cuelga de la fila de Kepler; sólo los que no tienen clave salen como fila propia.
 *
 * ⛔ Datos SINTÉTICOS (claves `ZTA10-…`, RFC `QQQ…`), dentro de UNA transacción que termina en
 * ROLLBACK. Escribe, así que pasa por `assertSafeTarget`: con el `.env` apuntando a prod, aborta.
 *
 * Corre en la base del CI (`dev-bootstrap-empty-db.js`, con los moldes vacíos de `kepler_ods`) y en
 * una base con datos: lo que depende del total de bases se mide contra el total de ESA base.
 */
'use strict';

const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); }
catch { /* en el CI la URL viene del entorno */ }
const URL = process.env.DATABASE_URL_NEW;
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-alc10-identidad-cliente', { url: URL });
const { Client } = require('pg');

const MIG = require('../migrations-newdb/20261207132241_alc10_identidad_del_cliente.js');
const TENANT = process.env.TENANT_ID || '00000000-0000-0000-0000-00000000d01c';

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => {
  if (c) { pass++; console.log('  ✓', m); }
  else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); }
};
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

// ── Los casos ────────────────────────────────────────────────────────────────────────────────
const C = {
  limpio: 'ZTA10-LIMPIO', disputa: 'ZTA10-DISPUTA', comp1: 'ZTA10-COMP1', comp2: 'ZTA10-COMP2',
  diverge: 'ZTA10-DIVERGE', generico: 'ZTA10-GENERICO', malescrito: 'ZTA10-XAX',
  interno: 'ZTA10-INTERNO', invalido: 'ZTA10-INVALIDO',
};
const SUITE = { limpio: `K01-${C.limpio}`, sinClave: 'K01-ZTA10-NOEXISTE', vendedor: 'V-ZTA10-0001' };
const RFC = {
  limpio: 'QQQA990101AA1', disputa1: 'QQQB990101BB1', disputa2: 'QQQC990101CC1',
  compartido: 'QQQD990101DD1', vendedor: 'QQQE990101EE1', diverge: 'QQQF990101FF1', interno: 'QQQG990101GG1',
};
const LLAVES = [...Object.values(C).map((c) => `K:${c}`), ...Object.values(SUITE).map((s) => `S:${s}`)];

// [sucursal, clave, nombre, rfc, c13 (grupo)]
const KDUD = [
  ['01', C.limpio, 'ZTA10 LIMPIO', RFC.limpio, 'G-01'],
  ['02', C.limpio, 'ZTA10 LIMPIO', RFC.limpio, 'G-01'],
  ['01', C.disputa, 'ZTA10 DISPUTA', RFC.disputa1, 'G-01'],
  ['02', C.disputa, 'ZTA10 DISPUTA', RFC.disputa2, 'G-01'],
  ['01', C.comp1, 'ZTA10 COMPARTE UNO', RFC.compartido, 'G-01'],
  ['02', C.comp2, 'ZTA10 COMPARTE DOS', RFC.compartido, 'G-01'],
  ['01', C.diverge, 'ZTA10 DIVERGE B', RFC.diverge, 'G-01'],
  ['02', C.diverge, 'ZTA10 DIVERGE A', RFC.diverge, 'G-01'],
  // El \r es real: `btrim` no lo quita (ALC.6.1). Un genérico con \r sigue siendo genérico.
  ['01', C.generico, 'ZTA10 GENERICO', 'XAXX010101000\r', 'G-01'],
  ['02', C.generico, 'ZTA10 GENERICO', 'XAXX010101000', 'G-01'],
  ['01', C.malescrito, 'ZTA10 GENERICO MAL ESCRITO', 'XAX010101000', 'G-01'],
  ['01', C.interno, 'ZTA10 PUNTO DE VENTA', RFC.interno, 'PV-01'],
  ['01', C.invalido, 'ZTA10 RFC INVALIDO', 'ABC123', 'G-01'],
];
// [sucursal, clave, número de domicilio]: el 1 se repite en las dos bases (es el mismo, replicado).
const KDUDENT = [['01', C.limpio, '1'], ['01', C.limpio, '2'], ['02', C.limpio, '1'], ['01', C.disputa, '']];

/**
 * Las comprobaciones, como funciones de las filas, para poder correrlas también contra los mutantes.
 * Cada una lleva un id: la prueba negativa dice cuál DEBE ponerse roja con cada mutante.
 */
function comprobar(filas, total) {
  const f = Object.fromEntries(filas.map((r) => [r.identity_key, r]));
  const k = (c) => f[`K:${c}`] || {};
  const s = (c) => f[`S:${c}`] || {};
  const igualArr = (a, b) => Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
  const L = k(C.limpio);
  return [
    ['unica', LLAVES.every((x) => filas.filter((r) => r.identity_key === x).length === (x === `S:${SUITE.limpio}` ? 0 : 1)),
      'cada caso sale UNA vez (y el K01 de una clave que sí existe no sale como fila suelta)'],
    ['limpio', L.identity_status === 'clean' && L.branch_count === 2 && igualArr(L.branches, ['01', '02'])
      && L.rfc === RFC.limpio && L.rfc_kind === 'own' && L.own_rfc_count === 1,
      'la clave sana: clean, en 2 bases, con su RFC propio'],
    ['todas', L.in_all_branches === (total === 2) && k(C.comp1).in_all_branches === false,
      `in_all_branches se mide contra las ${total} bases de ESTA base de datos`],
    ['entrega', L.delivery_addresses === 2 && k(C.disputa).delivery_addresses === 0,
      'domicilios de entrega: el 1 replicado en dos bases cuenta una vez, y uno sin número no cuenta'],
    ['suite', igualArr(L.suite_codes, [SUITE.limpio]) && L.suite_has_location === true,
      'la ficha de la Suite cuelga de su clave, con su ubicación'],
    ['wincaja', L.wincaja_rfc_matches === 1 && L.wincaja_as_of != null,
      'Wincaja se liga por RFC normalizado (minúsculas y espacios) y dice de cuándo es la copia'],
    ['disputa', k(C.disputa).identity_status === 'disputed_key' && k(C.disputa).own_rfc_count === 2,
      'una clave con dos RFC propios según la base: disputed_key'],
    ['compartido', k(C.comp1).identity_status === 'shared_rfc' && k(C.comp1).rfc_shared_codes === 1
      && k(C.comp2).identity_status === 'shared_rfc',
      'dos claves con el mismo RFC: shared_rfc, en las dos'],
    ['diverge', k(C.diverge).identity_status === 'divergent' && /Nombre/.test(k(C.diverge).divergent_labels || '')
      && k(C.diverge).name_variants === 2 && k(C.diverge).name === 'ZTA10 DIVERGE A',
      'nombre distinto según la base: divergent, dice qué casilla, y el nombre se elige igual siempre (empate → alfabético)'],
    ['generico', k(C.generico).rfc_kind === 'generic' && k(C.generico).rfc === null
      && k(C.generico).own_rfc_count === 0 && k(C.generico).identity_status === 'clean',
      'XAXX con \\r sigue siendo genérico: no hay RFC de la clave y no se inventa'],
    ['malescrito', k(C.malescrito).rfc_kind === 'generic' && k(C.malescrito).rfc === null,
      'XAX010101000 (una X de menos, medido en 35 fichas) es genérico, no propio'],
    ['interno', k(C.interno).identity_status === 'internal' && k(C.interno).is_internal === true,
      'el punto de venta (PV-01) sale como cuenta interna'],
    ['invalido', k(C.invalido).rfc_kind === 'invalid' && k(C.invalido).rfc === null,
      'un RFC con forma imposible se dice inválido'],
    ['vendedor', s(SUITE.vendedor).origin === 'suite_vendor_app' && s(SUITE.vendedor).identity_status === 'no_kepler_code'
      && s(SUITE.vendedor).rfc === RFC.vendedor && s(SUITE.vendedor).wincaja_rfc_matches === 1
      && s(SUITE.vendedor).suite_has_location === false,
      'el cliente de la app del vendedor sale como fila propia, sin clave de Kepler'],
    ['sinclave', s(SUITE.sinClave).origin === 'suite_kepler_code_missing',
      'un K##-clave cuya clave no existe en Kepler se dice: suite_kepler_code_missing'],
  ];
}

/** Lo que ve quien pregunta SIN tenant: lo no visible sale NULL, nunca vacío ni cero. */
function comprobarSinTenant(filas) {
  const L = filas.find((r) => r.identity_key === `K:${C.limpio}`) || {};
  return [
    ['nulos', L.identity_key && L.suite_codes === null && L.suite_has_location === null
      && L.wincaja_as_of === null && L.wincaja_rfc_matches === null,
      'sin tenant: suite_codes, suite_has_location y Wincaja salen NULL (no medido), no {} ni false ni 0'],
    ['nulos_todas', filas.length > 0 && filas.every((r) => r.suite_codes === null),
      'sin tenant: NINGUNA fila publica una lista de la Suite'],
  ];
}

const leer = async (db, sql) => (await db.query(`SELECT * FROM (${sql}) v WHERE identity_key = ANY($1)`, [LLAVES])).rows;

(async () => {
  const db = new Client({ connectionString: URL, application_name: 'test-alc10-identidad' });
  try { await db.connect(); }
  catch (e) { console.log(`  ·  NO MEDIDO — no se pudo conectar: ${e.message}`); process.exit(2); }
  const q = async (s, p) => (await db.query(s, p)).rows;

  console.log('\n[1] La forma');
  const [v] = await q(`SELECT c.reloptions::text o FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                        WHERE n.nspname = 'analytics' AND c.relname = 'v_customer_identity'`);
  if (!v) {
    const faltan = (await q(`SELECT x FROM unnest($1::text[]) x WHERE to_regclass(x) IS NULL`, [MIG.DEPENDE_DE || []])).map((r) => r.x);
    console.log(`  ·  NO MEDIDO — la vista no existe en esta base${faltan.length ? ` (faltan ${faltan.join(', ')})` : ''}`);
    await db.end(); process.exit(2);
  }
  ok(/security_invoker=(true|on)/.test(v.o || ''), 'la vista es security_invoker (ADR-057): respeta el RLS de quien pregunta');
  const [g] = await q(`SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') r,
                              has_table_privilege('app_runtime', 'analytics.v_customer_identity', 'SELECT') p`).catch(() => [{}]);
  if (g && g.r) ok(g.p === true, 'app_runtime la puede leer');
  else noMedido('no existe el rol app_runtime en esta base');
  const [u] = await q('SELECT count(*)::int n, count(DISTINCT identity_key)::int d FROM analytics.v_customer_identity');
  ok(u.n === u.d, `identity_key es única en toda la vista (${u.n} filas)`);

  let total = 0;
  await db.query('BEGIN');
  try {
    await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
    for (const [suc, clave, nombre, rfc, grupo] of KDUD) {
      await db.query(`INSERT INTO kepler_ods.kdud (sucursal, c2, c3, c10, c13) VALUES ($1, $2, $3, $4, $5)`,
        [suc, clave, nombre, rfc, grupo]);
    }
    for (const [suc, clave, num] of KDUDENT) {
      await db.query(`INSERT INTO kepler_ods.kdudent (sucursal, c1, c2, c3) VALUES ($1, $2, $3, 'DOMICILIO DE PRUEBA')`,
        [suc, clave, num]);
    }
    await db.query(`INSERT INTO commercial.customers (tenant_id, code, name, rfc, latitude, longitude) VALUES
      ($1, $2, 'ZTA10 LIMPIO', NULL, 20.35, -102.03), ($1, $3, 'ZTA10 SIN CLAVE', NULL, NULL, NULL),
      ($1, $4, 'ZTA10 DE LA APP', $5, NULL, NULL)`, [TENANT, SUITE.limpio, SUITE.sinClave, SUITE.vendedor, RFC.vendedor]);
    await db.query(`INSERT INTO wincaja.clientes (tenant_id, source_branch, source_dataset, imported_at, cliente, rfc) VALUES
      ($1, 'ZT', 'prueba', now(), 'ZTA10-W1', $2), ($1, 'ZT', 'prueba', now(), 'ZTA10-W2', $3)`,
      [TENANT, ` ${RFC.limpio.toLowerCase()} `, RFC.vendedor]);
    [{ total }] = await q(`SELECT count(DISTINCT fuente_sucursal)::int total FROM analytics.v_customer_master`);

    console.log(`\n[2] Cada caso sale con su estado (contra ${total} bases)`);
    const filas = (await q(`SELECT * FROM analytics.v_customer_identity WHERE identity_key = ANY($1)`, [LLAVES]));
    for (const [, cond, msg] of comprobar(filas, total)) ok(cond, msg);

    console.log('\n[3] ⛔ Lo que no se ve se declara: app_runtime, con y sin tenant');
    let invoker = true;
    await db.query('SAVEPOINT sp_rol');
    try {
      await db.query('SET LOCAL ROLE app_runtime');
      await db.query(`SELECT set_config('app.tenant_id', '', true)`);
      const sin = await q(`SELECT * FROM analytics.v_customer_identity WHERE identity_key = ANY($1)`, [LLAVES]);
      for (const [, cond, msg] of comprobarSinTenant(sin)) ok(cond, msg);
      ok(!sin.some((r) => r.origin !== 'kepler'),
        'sin tenant no aparecen filas sólo-Suite: la señal de que falta la Suite es suite_codes NULL en TODAS');
      await db.query(`SELECT set_config('app.tenant_id', $1, true)`, [TENANT]);
      const con = await q(`SELECT * FROM analytics.v_customer_identity WHERE identity_key = ANY($1)`, [LLAVES]);
      const L = con.find((r) => r.identity_key === `K:${C.limpio}`) || {};
      ok(Array.isArray(L.suite_codes) && L.suite_codes[0] === SUITE.limpio && con.some((r) => r.identity_key === `S:${SUITE.vendedor}`),
        'con tenant, app_runtime ve la ficha de la Suite y al cliente de la app');
      await db.query('RESET ROLE');
      await db.query('RELEASE SAVEPOINT sp_rol');
    } catch (e) {
      invoker = false;
      await db.query('ROLLBACK TO SAVEPOINT sp_rol');
      noMedido(`app_runtime no pudo leer la vista en esta base (${e.code || ''} ${e.message})`);
    }

    console.log('\n[4] Prueba negativa: cada mutante pone rojo SU candado');
    const MUTANTES = [
      { id: 'malescrito', que: 'la regla vieja del genérico (^X[AE]XX)', de: `'^X[AE]X'`, a: `'^X[AE]XX'` },
      { id: 'unica', que: 'sin excluir el K## que sí tiene clave (doble conteo)', de: 'AND NOT (c.code', a: 'AND true OR NOT (c.code' },
      { id: 'nulos', que: 'sin la guarda de visibilidad (suite_codes = {} sin tenant)', sinTenant: true,
        de: `CASE WHEN v.suite_visible THEN coalesce(s.codes, '{}'::text[]) END`, a: `coalesce(s.codes, '{}'::text[])` },
    ];
    for (const m of MUTANTES) {
      const sql = MIG.SQL.split(m.de).join(m.a);
      if (sql === MIG.SQL) { ok(false, `el mutante «${m.que}» no cambió nada: el texto de la vista cambió y la negativa ya no muerde`); continue; }
      if (m.sinTenant && !invoker) { noMedido(`mutante «${m.que}»: app_runtime no lee la vista aquí`); continue; }
      await db.query('SAVEPOINT sp_mut');
      try {
        let resultado;
        if (m.sinTenant) {
          await db.query('SET LOCAL ROLE app_runtime');
          await db.query(`SELECT set_config('app.tenant_id', '', true)`);
          resultado = comprobarSinTenant(await leer(db, sql));
          await db.query('RESET ROLE');
        } else {
          resultado = comprobar(await leer(db, sql), total);
        }
        const c = resultado.find(([id]) => id === m.id);
        ok(c && c[1] === false, `mutante «${m.que}» → el candado «${m.id}» se pone ROJO`);
      } finally {
        await db.query('ROLLBACK TO SAVEPOINT sp_mut');
      }
    }
  } finally {
    await db.query('ROLLBACK');
  }

  const [queda] = await q(`SELECT (SELECT count(*) FROM kepler_ods.kdud WHERE c2 LIKE 'ZTA10-%')
                                + (SELECT count(*) FROM commercial.customers WHERE code LIKE '%ZTA10-%')::int AS n`);
  ok(Number(queda.n) === 0, 'ROLLBACK real: no quedó ningún dato de la prueba');
  await db.end();

  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.stack || e.message); process.exit(1); });
