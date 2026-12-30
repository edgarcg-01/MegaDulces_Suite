/* eslint-disable no-console */
/**
 * `[PGP.267]` El 1 de enero: Kepler estrena `kdc22701`, `kdc127` y `kdcn27`, y la Suite tiene que sumar enero de 2027 en
 * las tablas de 2027. Ejercido con el escritor del gasto (`KeplerGastoSinkAdapter`: el único que toca las tres) contra un
 * Postgres REAL y con el archivo de permisos REAL (`ops/prod/kepler-grants/pgp267_periodo_nuevo.sql`).
 *
 * Casos: la ingesta espera las cinco familias de 2027 en las réplicas · Kepler no ha abierto el año → apagado (se reintenta, no gasta intentos), nada escrito, y el archivo de permisos
 * falla diciéndolo · el año existe sin permiso → apagado y dice cuál falta · sólo una parte del permiso → dice la otra ·
 * con el archivo aplicado → escrito: la póliza en `kdc22701`, los dos juegos de enero en `kdc127`, el ejercido en `kdcn27`,
 * y ⛔ `kdc22612`, `kdc126` y `kdcn26` idénticos.
 *
 * Lo que NO prueba (se declara): los otros seis escritores en enero (comparten `tablaCuentasDe` y `periodoSinAbrir`, y
 * `check-tabla-del-anio.js` impide que alguno lleve el año fijo); cuándo crea Kepler las tablas del año; y qué hace Kepler
 * con `kdxg` al cambiar de año, porque esa tabla no lleva año en el nombre.
 *
 * ⛔ Crea y BORRA una base y un rol: sólo contra un destino seguro (`assertSafeTarget`). En CI es el Postgres de `pruebas-db`.
 *
 *   node database/tests/test-newdb-kepler-periodo-nuevo.js
 */
'use strict';

require('reflect-metadata');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { Client } = require('pg');

const RAIZ = path.resolve(__dirname, '..', '..');
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const STUB = path.join(os.tmpdir(), `.stub-pgp267-${process.pid}.js`);
const real = (r) => `...require(${JSON.stringify(PC(r))})`;
fs.writeFileSync(STUB, `'use strict';
module.exports = { ${real('kepler/kepler-servidor.ts')}, ${real('kepler/kepler-filas.ts')}, ${real('kepler/kepler-contable.ts')} };
`);
process.on('exit', () => { try { fs.unlinkSync(STUB); } catch { /* ya no está */ } });
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const resolver = Module._resolveFilename;
Module._resolveFilename = function (req, ...rest) {
  if (req === '@megadulces/platform-core') return STUB;
  if (req === '@megadulces/contracts') return path.join(CONTRATOS, 'index.ts');
  if (req.startsWith('@megadulces/contracts/')) {
    const sub = path.join(CONTRATOS, req.slice('@megadulces/contracts/'.length));
    for (const f of [`${sub}.ts`, `${sub}.contract.ts`, path.join(sub, 'index.ts')]) if (fs.existsSync(f)) return f;
  }
  return resolver.call(this, req, ...rest);
};
require('ts-node').register({
  transpileOnly: true, skipProject: true,
  compilerOptions: {
    module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
    experimentalDecorators: true, emitDecoratorMetadata: true,
  },
});
const { KeplerGastoSinkAdapter } = require(path.join(RAIZ, 'libs/finance/src/lib/expense-proofs/comprobacion-kepler/kepler-gasto-sink.adapter.ts'));

const { assertSafeTarget } = require('./_lib/assert-safe-target');
const ADMIN_URL = process.env.DATABASE_URL_NEW;
assertSafeTarget('test-newdb-kepler-periodo-nuevo', { url: ADMIN_URL });

const ESTRUCTURA = require(path.join(RAIZ, 'docs', 'IMPLEMENTACION', 'KEPLER_ESTRUCTURA.json'));
const columnas = (t, solo) => ESTRUCTURA.columns.filter((c) => c.table === t && (!solo || solo.includes(c.name))).sort((a, b) => a.pos - b.pos);
const tipo = (c) => c.type === 'character varying' ? (c.max_len ? `varchar(${c.max_len})` : 'varchar')
  : c.type === 'numeric' ? (c.precision != null ? `numeric(${c.precision},${c.scale ?? 0})` : 'numeric') : c.type;
const ddl = (t, solo) => columnas(t, solo).map((c) => `${c.name} ${tipo(c)}${c.nullable ? '' : ' NOT NULL'}`).join(', ');
const vacio = (c) => /char|text/.test(c.type) ? '' : /timestamp|date/.test(c.type) ? '1800-01-01 00:00:00' : 0;

const BASE = 'kepler_prueba_pgp267';
const ROL = 'kepler_push_pgp267';
const CLAVE = 'pgp267_prueba';
const SUC = '05';
const HOY = '2027-01-05';

let ok = 0;
let fail = 0;
const check = (cond, label, extra) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${extra !== undefined ? ` → ${JSON.stringify(extra)}` : ''}`); }
};
function urlCon(base, usuario, clave) {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${base}`;
  if (usuario) { u.username = usuario; u.password = clave; }
  return u.toString();
}
async function insertar(k, tablaMd, tablaEstructura, valores, solo) {
  const cols = columnas(tablaEstructura, solo);
  await k.query(`INSERT INTO md.${tablaMd} (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`,
    cols.map((c) => valores[c.name] ?? vacio(c)));
}
class Adaptador extends KeplerGastoSinkAdapter {
  constructor(env) { super(); this._env = env; }
  get env() { return this._env; }
}

const ARCHIVO = fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp267_periodo_nuevo.sql'), 'utf8').replace(/kepler_push\b/g, ROL);
/** El archivo real con el reloj en un día dado: el año sale de `now()` y la prueba no puede depender de cuándo corre. */
const enFecha = (sql, dia) => sql.replace(/\bnow\(\)/g, `timestamptz '${dia} 12:00-06'`);
const VERIFICAR = ARCHIVO.match(/^--\s*verificar:\s*(.+)$/m)[1];

async function main() {
  console.log('[PGP.267] El año nuevo de Kepler: enero de 2027 se suma en las tablas de 2027, o no se escribe');
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await admin.query(`DROP ROLE IF EXISTS ${ROL}`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  await admin.query(`CREATE ROLE ${ROL} LOGIN PASSWORD '${CLAVE}'`);
  const k = new Client({ connectionString: urlCon(BASE) });
  await k.connect();
  let ad = null;
  try {
    console.log('\n[0] La ingesta crea en las réplicas TODO lo que Kepler estrena en enero (si falta una, la réplica se detiene)');
    process.env.ODS_SOURCE_BASE = process.env.ODS_SOURCE_BASE || 'postgres://nadie@127.0.0.1:1/x'; // el módulo la exige al cargar; aquí no se conecta
    const { nombresEsperados } = require(path.join(RAIZ, 'database/importers/kepler/ensure-monthly-tables.js'));
    const espera = nombresEsperados(new Date(2026, 11, 30)).map((x) => x.nombre);
    const faltan = ['kdc22701', 'kdc127', 'kdcn27', 'kdmx_27', 'orglogtbl_27'].filter((t) => !espera.includes(t));
    check(faltan.length === 0, 'el 30 de diciembre ya espera las cinco familias de 2027', faltan);

    // ── Kepler como está el 31 de diciembre: sólo las tablas de 2026 ─────────────────────────────────────────────
    await k.query('CREATE SCHEMA md');
    await k.query(`CREATE TABLE md.kdm1 (${ddl('kdm1')}, CONSTRAINT pk_kdm1 PRIMARY KEY (c1, c2, c3, c4, c5, c6))`);
    await k.query(`CREATE TABLE md.kdm6 (${ddl('kdm6')}, CONSTRAINT pk_kdm6 PRIMARY KEY (c1, c2, c3, c4, c5, c6, c7))`);
    await k.query(`CREATE TABLE md.sqliov (${ddl('sqliov')}, PRIMARY KEY (c1, c2, c3))`);
    for (const [t, e] of [['kdxe', 'kdxe'], ['kdc22612', 'kdc22611'], ['kdc126', 'kdc126'], ['kdcn26', 'kdcn26'], ['kdxg', 'kdxg']]) await k.query(`CREATE TABLE md.${t} (${ddl(e)})`);
    const MM = ['c1', 'c2', 'c3', 'c4', 'c18', 'c20', 'c21', 'c22'];
    await k.query(`CREATE TABLE md.kdmm (${ddl('kdmm', MM)})`);
    await k.query(`CREATE TABLE md.kdc3 (${ddl('kdc3', ['c1', 'c2', 'c3', 'c4', 'c5'])})`);
    await insertar(k, 'kdmm', 'kdmm', { c1: 'X', c2: 'A', c3: 10, c4: 1, c18: 'D', c20: '201', c21: '122-001', c22: '122-003' }, MM);
    for (const d of ['1-02-32-15', '1-02', '1']) await k.query(`INSERT INTO md.kdc3 VALUES ($1, 'DEPTO', '', '', '')`, [d]);
    await k.query(`INSERT INTO md.sqliov VALUES ('KFXA1001.05', 0, 0, '51'), ('KFXA1501.05', 0, 0, '140')`);
    const CUENTAS = ['201', '122-001', '122', '602-008', '602'];
    // Las columnas de ENERO de `kdc126` ya traen el enero de 2026: ahí es donde el código anterior sumaba el de 2027.
    for (const c of CUENTAS) await insertar(k, 'kdc126', 'kdc126', { c1: c, c2: `CUENTA ${c}`, c27: 1000, c51: 1000, c63: 500, c75: 500 });
    await k.query(`INSERT INTO md.kdcn26 VALUES ('240', '1-02-32-15', '2-15-26-02', '2601', '', 0, 50, 0)`);
    await insertar(k, 'kdc22612', 'kdc22611', { c1: 8, c2: '2026-12-02', c3: '601-001', c4: 'C', c5: 1, c8: 'D', c9: 1, c10: 1, c14: SUC, c15: 'X', c16: 'D', c17: 26, c18: 1, c19: '0000900', c31: '1800-01-01' });
    await insertar(k, 'kdxg', 'kdxg', { c1: 'PESOS', c2: SUC, c3: 'GA022', c4: '2026-12-01', c6: '2026-12-01', c7: '2026-12-01' });
    await insertar(k, 'kdm1', 'kdm1', {
      c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0000120', c7: 'PESOS', c9: '2027-01-04', c10: 'GA022', c11: 'F-1198', c14: 16, c15: 0, c16: 116, c17: '0',
      c18: '2027-01-04', c24: 'GASTO DE PRUEBA', c25: 'AMPARA TICKET', c26: 'SUITE SG-0A0A0A0A', c30: 'FINANZAS', c31: 'Sol', c32: 'ACREEDOR DE PRUEBA', c40: 1, c41: '1800-01-01',
      c42: 116, c43: 'A', c48: 'ANA', c63: 'XA1501-', c67: '01ANA', c68: '2027-01-04', c69: '11:00', c90: '',
    });
    await insertar(k, 'kdm6', 'kdm6', { c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0000120', c7: 1, c8: '602-008', c9: 'MANTENIMIENTO', c10: 'C', c11: 100, c12: '240', c13: '2-15-26-02', c16: '1-02-32-15' });

    // El rol con lo que ya tenía en 2026: el archivo real del gasto.
    await k.query(`GRANT USAGE ON SCHEMA md TO ${ROL}`);
    await k.query(fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql'), 'utf8').replace(/kepler_push\b/g, ROL));
    await k.query(`GRANT SELECT, INSERT ON md.kdc22612 TO ${ROL}`);

    ad = new Adaptador({ KEPLER_GASTO_COMPROBACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL, CLAVE) });
    const entregar = () => ad.entregar({
      sucursal: SUC, solicitud: '0000120', fecha: HOY, capturadoEn: { fecha: HOY, hora: '09:05' }, formaPagoVale: '03', vale: 'vale-0000120', tope_dia: null,
      esperado: { total: 116, acreedor: 'GA022', fecha: '2027-01-04' },
    });
    const filas = async (t) => JSON.stringify((await k.query(`SELECT * FROM md.${t} ORDER BY 1, 2, 3, 4`)).rows);
    const foto2026 = async () => JSON.stringify([await filas('kdc22612'), await filas('kdc126'), await filas('kdcn26')]);
    const fotoDocs = async () => JSON.stringify([await filas('kdm1'), await filas('kdm6'), await filas('kdxe'), await filas('sqliov'), await filas('kdxg')]);
    const verificado = async () => Object.values((await k.query(enFecha(VERIFICAR, '2027-01-04'))).rows[0])[0];
    const docs = await fotoDocs();
    const viejas = await foto2026();

    console.log('\n[1] ⛔ Kepler todavía no abre 2027');
    let r = await entregar();
    check(r.estado === 'apagado' && /todavía no abre el periodo/.test(r.motivo) && /kdc22701/.test(r.motivo) && /kdc127/.test(r.motivo) && /kdcn27/.test(r.motivo),
      'apagado (se reintenta solo), y nombra las tres tablas que faltan', r);
    check(await fotoDocs() === docs && await foto2026() === viejas, 'nada escrito');
    let error = '';
    await k.query(enFecha(ARCHIVO, '2026-12-31')).catch((e) => { error = e.message; });
    check(/todavía no abre el año/.test(error) && /kdc127/.test(error), 'el archivo de permisos falla diciendo qué falta, no contesta que ya quedó', error);
    check(await verificado() === false, 'y su comprobación da falso');

    console.log('\n[2] ⛔ Kepler abrió el año, pero kepler_push nace sin permisos');
    for (const [n, v] of [['kdc22701', 'kdc22612'], ['kdc127', 'kdc126'], ['kdcn27', 'kdcn26']]) await k.query(`CREATE TABLE md.${n} (LIKE md.${v} INCLUDING ALL)`);
    for (const c of CUENTAS) await insertar(k, 'kdc127', 'kdc126', { c1: c, c2: `CUENTA ${c}` });
    r = await entregar();
    check(r.estado === 'apagado' && /no tiene permiso/.test(r.motivo) && /INSERT kdc22701/.test(r.motivo) && /UPDATE kdc127/.test(r.motivo) && /UPDATE kdcn27/.test(r.motivo),
      'apagado, y nombra los permisos que faltan', r);
    await k.query(`GRANT SELECT, INSERT ON md.kdc22701 TO ${ROL}; GRANT SELECT ON md.kdc127 TO ${ROL}; GRANT SELECT, INSERT, UPDATE ON md.kdcn27 TO ${ROL}`);
    r = await entregar();
    check(r.estado === 'apagado' && /falta UPDATE kdc127$/.test(r.motivo), 'con una parte del permiso, dice sólo la que falta (SELECT no basta)', r);
    check(await fotoDocs() === docs && await foto2026() === viejas, 'nada escrito');
    await k.query(`REVOKE ALL ON md.kdc22701, md.kdc127, md.kdcn27 FROM ${ROL}`);

    console.log('\n[3] El archivo de permisos real');
    await k.query(enFecha(ARCHIVO, '2027-01-04'));
    check(await verificado() === true, 'aplicado y comprobado');
    await k.query(enFecha(ARCHIVO, '2027-01-04'));
    check(await verificado() === true, 'correrlo dos veces no daña');
    const da = (await k.query(
      `SELECT table_name t, string_agg(privilege_type, ',' ORDER BY privilege_type) p FROM information_schema.role_table_grants
        WHERE grantee = $1 AND table_name IN ('kdc22701', 'kdc127', 'kdcn27') GROUP BY 1 ORDER BY 1`, [ROL])).rows.map((x) => `${x.t}:${x.p}`).join(' ');
    check(da === 'kdc127:SELECT,UPDATE kdc22701:INSERT,SELECT kdcn27:INSERT,SELECT,UPDATE', 'da exactamente lo que tenía en 2026, ni borrar ni de más', da);

    console.log('\n[4] ⭐ El gasto de enero de 2027');
    r = await entregar();
    check(r.estado === 'escrito' && r.tablaPoliza === 'kdc22701' && r.poliza === 1 && r.total === 116, 'escrito, con la póliza D 1 de kdc22701', r);
    const c = Object.fromEntries((await k.query('SELECT btrim(c1) c, c27::float8 a, c51::float8 b, c63::float8 x, c75::float8 y FROM md.kdc127')).rows.map((f) => [f.c, [f.a, f.b, f.x, f.y].join('/')]));
    check(c['201'] === '0/0/116/116' && c['122-001'] === '16/16/0/0' && c['122'] === '16/16/0/0' && c['602-008'] === '100/100/0/0' && c['602'] === '100/100/0/0',
      'kdc127: enero sube en los dos juegos, en la cuenta y en su mayor', c);
    const n = (await k.query(`SELECT c7::float8 v, btrim(c4) p FROM md.kdcn27 WHERE btrim(c1) = '240' AND btrim(c2) = '1-02-32-15' AND btrim(c3) = '2-15-26-02'`)).rows;
    check(n.length === 1 && n[0].v === 100 && n[0].p === '2701', 'kdcn27: nace la celda del periodo 2701', n);
    check(await foto2026() === viejas, '⛔ kdc22612, kdc126 y kdcn26 quedaron idénticos: enero de 2027 no tocó 2026');
  } finally {
    if (ad) await ad.onModuleDestroy().catch(() => undefined);
    await k.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`).catch((e) => console.log(`  ! no se pudo borrar ${BASE}: ${e.message}`));
    await admin.query(`DROP ROLE IF EXISTS ${ROL}`).catch((e) => console.log(`  ! no se pudo borrar ${ROL}: ${e.message}`));
    await admin.end().catch(() => undefined);
  }
  console.log(`\n  ${ok} ✓ · ${fail} ✗`);
  if (fail) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', e); process.exitCode = 1; });
