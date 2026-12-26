/**
 * `[PGP.265]` D8 — El gasto X-A-10 que escribe la Suite suma a `kdxg` el cargo del mes **y ese cargo sin IVA**, como Kepler
 * cuando lo captura una persona, y cancelarlo resta justo lo que sumó. Contra un Postgres REAL, con el escritor de G.7, su
 * revisión del ensayo y el adaptador de la cancelación reales (ts-node). Anexo de cancelación de gasto §4 (D8) y §5.
 *
 * Lo esperado sale de lo medido en el ODS (anexo §3, punto 10): `kdxe.c11 − c13` en `c10 + mes`; noviembre es `c21`.
 *
 * Casos: el ensayo del escritor ejerce la suma, no encuentra fallas y no deja nada · escrito: `c57` sube 116 y `c21` sube
 * 100, y lo devuelve en `sinIva` · un acreedor sin fila nace con las dos · cancelar con lo que guardó el vale deja los
 * acumulados AL CENTAVO como antes · un gasto de antes de D8 (sin dato) no resta `c21` · ⛔ el vale y la cuenta por pagar
 * no dicen lo mismo → rechazado sin escribir.
 *
 * ⛔ Crea y BORRA una base y dos roles: sólo contra un destino seguro (`assertSafeTarget`). En CI, el job `pruebas-db`.
 *
 *   node database/tests/test-newdb-gasto-cargo-sin-iva.js
 */
'use strict';

require('reflect-metadata');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { Client } = require('pg');

const RAIZ = path.resolve(__dirname, '..', '..');
const { assertSafeTarget } = require('./_lib/assert-safe-target');
const ADMIN_URL = process.env.DATABASE_URL_NEW;
assertSafeTarget('test-newdb-gasto-cargo-sin-iva', { url: ADMIN_URL });
const { columnas, ddl } = require('./_lib/kepler-de-prueba');

// ── Los módulos REALES de platform-core que usan el escritor y la cancelación (sin Nest) ────────────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const STUB = path.join(os.tmpdir(), `.stub-pgp265d8-${process.pid}.js`);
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
const { Logger } = require('@nestjs/common');
Logger.overrideLogger(process.env.VERBOSE ? ['log', 'warn', 'error'] : false);
const LIB = path.join(RAIZ, 'libs', 'finance', 'src', 'lib', 'expense-proofs', 'comprobacion-kepler');
const { KeplerGastoSinkAdapter } = require(path.join(LIB, 'kepler-gasto-sink.adapter.ts'));
const { KeplerGastoCancelacionAdapter } = require(path.join(LIB, 'kepler-gasto-cancelacion.adapter.ts'));
const { revisarEscrituraGasto } = require(path.join(LIB, 'kepler-gasto-sink.revision.ts'));

const ESTRUCTURA = require(path.join(RAIZ, 'docs', 'IMPLEMENTACION', 'KEPLER_ESTRUCTURA.json'));
const vacio = (c) => /char|text/.test(c.type) ? '' : /timestamp|date/.test(c.type) ? '1800-01-01 00:00:00' : 0;
const numericas = (t) => ESTRUCTURA.columns.filter((c) => c.table === t && /numeric|double|integer|real/.test(c.type)).map((c) => c.name);

const BASE = 'kepler_prueba_pgp265d8';
const ROL_G7 = 'kepler_push_pgp265d8_g7';
const ROL = 'kepler_push_pgp265d8';
const CLAVE = 'pgp265_prueba';
const SUC = '05';
const HOY = '2026-11-13';
const MARCA = 'SUITE SG-0A0A0A0A';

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

/** Una fila completa de `tabla` (la estructura de Kepler): todo vacío salvo lo que se le pase. */
async function insertar(k, tablaMd, tablaEstructura, valores, solo) {
  const cols = columnas(tablaEstructura, solo);
  const fila = Object.fromEntries(cols.map((c) => [c.name, valores[c.name] ?? vacio(c)]));
  await k.query(`INSERT INTO md.${tablaMd} (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map((c) => fila[c.name]));
}

class Escritor extends KeplerGastoSinkAdapter {
  constructor(env) { super(); this._env = env; }
  get env() { return this._env; }
}
class Cancelador extends KeplerGastoCancelacionAdapter {
  constructor(env) { super(); this._env = env; }
  get env() { return this._env; }
}
/** El escritor real y, en vez de confirmar, la revisión de su ensayo + ROLLBACK. */
class EscritorEnsayo extends Escritor {
  async confirmar(c, w) { this.revision = await revisarEscrituraGasto(c, w); await c.query('ROLLBACK'); }
}

/** Lo que aprobó G.5 para las solicitudes que siembra esta prueba (`solicitud()`: 116, GA022, 12-nov). */
const ESPERADO = { total: 116, acreedor: 'GA022', fecha: '2026-11-12' };
const pedidoG7 = (solicitud) => ({
  sucursal: SUC, solicitud, fecha: HOY, capturadoEn: { fecha: HOY, hora: '18:05' }, formaPagoVale: '03', vale: `vale-${solicitud}`, tope_dia: null, esperado: ESPERADO,
});
/** Lo que el servicio le entrega al adaptador: el vale (lo que G.7 guardó en él), quién autoriza y cuándo. */
const cancelacion = (vale, extra = {}) => ({
  sucursal: SUC, vale: { marca: MARCA, dueno: 'ana', ...vale }, autoriza: 'beto', hoy: HOY, hora: '19:00', pagosEnLaSuite: [], sinIva: null, ...extra,
});

async function main() {
  console.log('[PGP.265] D8 el gasto suma su cargo sin IVA al acreedor, y cancelarlo resta justo eso');
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  for (const r of [ROL, ROL_G7]) await admin.query(`DROP ROLE IF EXISTS ${r}`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  for (const r of [ROL, ROL_G7]) await admin.query(`CREATE ROLE ${r} LOGIN PASSWORD '${CLAVE}'`);
  const k = new Client({ connectionString: urlCon(BASE) });
  await k.connect();
  const adaptadores = [];
  const nuevo = (Clase, env) => { const a = new Clase(env); adaptadores.push(a); return a; };
  try {
    // ── El md de prueba, con los tipos de Kepler ───────────────────────────────────────────────────────────────────
    await k.query('CREATE SCHEMA md');
    await k.query(`CREATE TABLE md.kdm1 (${ddl('kdm1')}, CONSTRAINT pk_kdm1 PRIMARY KEY (c1, c2, c3, c4, c5, c6))`);
    await k.query(`CREATE TABLE md.kdm6 (${ddl('kdm6')}, CONSTRAINT pk_kdm6 PRIMARY KEY (c1, c2, c3, c4, c5, c6, c7))`);
    await k.query(`CREATE TABLE md.sqliov (${ddl('sqliov')}, PRIMARY KEY (c1, c2, c3))`);
    for (const t of ['kdxe', 'kdxf', 'kdc22611', 'kdc126', 'kdcn26', 'kdxg']) await k.query(`CREATE TABLE md.${t} (${ddl(t)})`);
    const MM = ['c1', 'c2', 'c3', 'c4', 'c18', 'c20', 'c21', 'c22'];
    await k.query(`CREATE TABLE md.kdmm (${ddl('kdmm', MM)})`);
    await k.query(`CREATE TABLE md.kdc3 (${ddl('kdc3', ['c1', 'c2', 'c3', 'c4', 'c5'])})`);
    check(columnas('kdxf').length === 11 && columnas('kdxe').length === 31 && columnas('kdc22611').length === 50 && columnas('kdxg').length === 58,
      'md con kdxf (11), kdxe (31), la póliza (50) y kdxg (58) columnas, con los tipos de Kepler');

    // La misma siembra que la prueba de G.7: plantilla, departamentos, contador, cuentas, acreedor y pólizas ajenas.
    await insertar(k, 'kdmm', 'kdmm', { c1: 'X', c2: 'A', c3: 10, c4: 1, c18: 'D', c20: '201', c21: '122-001', c22: '122-003' }, MM);
    for (const d of ['1-02-32-15', '1-02', '1']) await k.query(`INSERT INTO md.kdc3 VALUES ($1, 'DEPTO', '', '', '')`, [d]);
    await k.query(`INSERT INTO md.sqliov VALUES ('KFXA1001.05', 0, 0, '51'), ('KFXA1501.05', 0, 0, '140')`);
    for (const cuenta of ['201', '122-001', '122', '602-008', '602']) await insertar(k, 'kdc126', 'kdc126', { c1: cuenta, c2: `CUENTA ${cuenta}` });
    await insertar(k, 'kdxg', 'kdxg', { c1: 'PESOS', c2: SUC, c3: 'GA022', c4: '2026-11-01', c6: '2026-11-01', c7: '2026-11-01' });
    await k.query(`INSERT INTO md.kdcn26 VALUES ('240', '1-02-32-15', '2-15-26-02', '2611', '', 0, 50, 0)`);
    for (const [n, tipoP] of [[1, 'D'], [2, 'D'], [3, 'D'], [9, 'E']]) {
      await insertar(k, 'kdc22611', 'kdc22611', { c1: n, c2: '2026-11-02', c3: '601-001', c4: 'C', c5: 1, c8: tipoP, c9: 1, c10: 1, c14: SUC, c15: 'X', c16: 'D', c17: 26, c18: 1, c19: '0000900', c31: '1800-01-01' });
    }
    const comun = { c1: SUC, c2: 'X', c3: 'A', c5: 1, c7: 'PESOS', c40: 1, c10: 'GA022', c30: 'FINANZAS' };
    const solicitud = async (folio, acreedor = 'GA022') => {
      await insertar(k, 'kdm1', 'kdm1', {
        ...comun, c10: acreedor, c4: 15, c6: folio, c9: '2026-11-12', c11: 'F-1198', c14: 16, c15: 0, c16: 116, c42: 116, c17: '0', c18: '2026-11-12',
        c24: 'GASTO DE PRUEBA', c25: 'AMPARA TICKET 1198 DEL 12/11/2026', c26: MARCA, c31: 'Sol', c32: 'ACREEDOR DE PRUEBA SA DE CV',
        c43: 'A', c48: 'ANA', c63: 'XA1501-', c67: '01ANA', c68: '2026-11-12', c69: '11:00', c41: '1800-01-01', c90: '',
      });
      await insertar(k, 'kdm6', 'kdm6', { c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: folio, c10: 'C', c7: 1, c8: '602-008', c9: 'MANTENIMIENTO VEHICULAR', c11: 100, c12: '240', c13: '2-15-26-02', c16: '1-02-32-15' });
    };
    for (const f of ['0000120', '0000121', '0000122']) await solicitud(f);
    await solicitud('0000123', 'GA099');

    // ── Los roles: G.7 con su archivo; la cancelación con EXACTAMENTE el suyo ─────────────────────────────────────
    for (const r of [ROL, ROL_G7]) await k.query(`GRANT USAGE ON SCHEMA md TO ${r}`);
    await k.query(fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql'), 'utf8').replace(/kepler_push\b/g, ROL_G7));
    await k.query(`GRANT SELECT, INSERT ON md.kdc22611 TO ${ROL_G7}`);
    const archivo = fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp265_cancelar_gasto.sql'), 'utf8');
    // El bloque del archivo da la póliza del mes en curso y del siguiente por el reloj; la prueba vive en noviembre de 2026.
    await k.query(archivo.replace(/kepler_push\b/g, ROL).replace(/now\(\)/g, `timestamptz '${HOY} 12:00-06'`));

    const envG7 = { KEPLER_GASTO_COMPROBACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL_G7, CLAVE) };
    const env = { KEPLER_GASTO_CANCELACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL, CLAVE) };
    const g7 = nuevo(Escritor, envG7);
    const ad = nuevo(Cancelador, env);
    const escribir = async (sol) => {
      const r = await g7.entregar(pedidoG7(sol));
      if (r.estado !== 'escrito') throw new Error(`G.7 no escribió el gasto de ${sol}: ${JSON.stringify(r)}`);
      return { folio: r.folio, solicitud: sol, tablaPoliza: r.tablaPoliza, poliza: r.poliza, sinIva: r.sinIva };
    };

    /** Los acumulados, sólo lo distinto de cero: lo que G.7 suma y la cancelación tiene que restar al centavo. */
    const acumulados = async () => {
      const filas = async (t, llave) => Object.fromEntries((await k.query(`SELECT ${llave} AS llave, row_to_json(x) AS f FROM md.${t} x`)).rows
        .map((r) => [r.llave, Object.fromEntries(numericas(t).filter((c) => Number(r.f[c])).map((c) => [c, Math.round(Number(r.f[c]) * 100)]))])
        .filter(([, v]) => Object.keys(v).length).sort(([a], [b]) => a.localeCompare(b)));
      return JSON.stringify({
        kdc126: await filas('kdc126', 'btrim(c1)'),
        kdcn26: await filas('kdcn26', `btrim(c1) || '|' || btrim(c2) || '|' || btrim(c3) || '|' || btrim(c4)`),
        kdxg: await filas('kdxg', `btrim(c2) || '|' || btrim(c3)`),
      });
    };

    /** `c57` (cargo de noviembre) y `c21` (ese cargo sin IVA) del acreedor. `null` = no tiene fila. */
    const kdxg = async (acreedor = 'GA022') => {
      const x = (await k.query(`SELECT c57::float8 c57, c21::float8 c21 FROM md.kdxg WHERE btrim(c2) = $1 AND btrim(c3) = $2`, [SUC, acreedor])).rows;
      return x.length === 1 ? x[0] : null;
    };
    const es = (x, c57, c21) => x !== null && x.c57 === c57 && x.c21 === c21;

    console.log('\n[1] El ensayo del escritor ejerce la suma y no deja nada');
    const antes = await acumulados();
    const ens = nuevo(EscritorEnsayo, envG7);
    await ens.entregar(pedidoG7('0000120'));
    check(ens.revision && ens.revision.fallas.length === 0, 'la revisión no encuentra fallas', ens.revision?.fallas);
    const v = ens.revision?.revisado?.kdxg;
    check(v?.columnas?.join() === 'c57,c21' && v.subio.cargo === 11600 && v.subio.sinIva === 10000, 'ejerció c57 (116) y c21 (100, sin el IVA de 16)', v);
    check(await acumulados() === antes, 'tras el ensayo, los acumulados como estaban');

    console.log('\n[2] Escrito: sube las dos columnas y lo devuelve para el vale');
    const A = await escribir('0000120');
    check(es(await kdxg(), 116, 100), 'kdxg: c57 = 116 y c21 = 100', await kdxg());
    check(A.sinIva === 100, 'el resultado trae sinIva = 100', A);
    const B = await escribir('0000121');
    check(es(await kdxg(), 232, 200), 'otro gasto del mismo acreedor se suma: 232 y 200', await kdxg());

    console.log('\n[3] ⛔ El vale no dice lo mismo que la cuenta por pagar: no se cancela');
    const antes3 = await acumulados();
    let r = await ad.cancelar(cancelacion(B, { sinIva: 116 }));
    check(r.estado === 'rechazado' && !r.reintentable && /sin IVA/.test(r.motivo) && await acumulados() === antes3, 'rechazado y nada escrito', r);

    console.log('\n[4] Cancelar resta justo lo que el gasto sumó');
    r = await ad.cancelar(cancelacion(B, { sinIva: B.sinIva }));
    check(r.estado === 'cancelado' && es(await kdxg(), 116, 100), 'el segundo: queda lo del primero (116 y 100)', { r: r.estado, x: await kdxg() });
    r = await ad.cancelar(cancelacion(A, { sinIva: A.sinIva }));
    check(r.estado === 'cancelado' && await acumulados() === antes, '⭐ el primero: kdc126, kdcn26 y kdxg AL CENTAVO como antes de escribir', { r: r.estado, x: await kdxg() });

    console.log('\n[5] Un gasto de antes de D8 (no sumó c21, el vale no guarda nada): c21 no se toca');
    const C = await escribir('0000122');
    await k.query(`UPDATE md.kdxg SET c21 = 0 WHERE btrim(c3) = 'GA022'`);
    r = await ad.cancelar(cancelacion(C, { sinIva: null }));
    check(r.estado === 'cancelado' && es(await kdxg(), 0, 0), 'c57 baja y c21 se queda en 0, no en negativo', { r: r.estado, x: await kdxg() });

    console.log('\n[6] El acreedor sin movimientos: su fila nace con las dos');
    check(await kdxg('GA099') === null, 'GA099 no tiene fila en kdxg');
    r = await g7.entregar({ ...pedidoG7('0000123'), esperado: { ...ESPERADO, acreedor: 'GA099' } });
    check(r.estado === 'escrito' && es(await kdxg('GA099'), 116, 100), 'nace con c57 = 116 y c21 = 100', { r, x: await kdxg('GA099') });
  } finally {
    for (const a of adaptadores) await a.onModuleDestroy().catch(() => undefined);
    await k.end().catch(() => undefined);
    await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`).catch((e) => console.log(`  ! no se pudo borrar ${BASE}: ${e.message}`));
    for (const r of [ROL, ROL_G7]) await admin.query(`DROP ROLE IF EXISTS ${r}`).catch((e) => console.log(`  ! no se pudo borrar ${r}: ${e.message}`));
    await admin.end().catch(() => undefined);
  }
  console.log(`\n  ${ok} ✓ · ${fail} ✗`);
  if (fail) process.exitCode = 1;
}

main().catch((e) => { console.error('ERROR', e); process.exitCode = 1; });
