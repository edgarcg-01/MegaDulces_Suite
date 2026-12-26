/**
 * `[PGP.265]` R1 C2 — La Suite cancela en Kepler el gasto X-A-10 que escribió (G.7), y después su solicitud, en UNA
 * transacción (`KeplerGastoCancelacionAdapter`), ejercido contra un Postgres REAL.
 *
 * Carga los `.ts` reales vía ts-node: el escritor de G.7 escribe el gasto de verdad y el adaptador lo cancela. Arma una
 * base de prueba con un `md` de los MISMOS tipos que Kepler (`KEPLER_ESTRUCTURA.json`) y DOS roles: G.7 escribe con su
 * archivo de permisos (`pgp123_comprobacion_gasto.sql`) y la cancelación corre con un rol que tiene EXACTAMENTE
 * `ops/prod/kepler-grants/pgp265_cancelar_gasto.sql` (se ejecuta el archivo real, con el reloj en noviembre de 2026 para
 * que su bloque por mes dé la póliza de la prueba) y nada más.
 *
 * Casos (anexo de cancelación de gasto §5, «El plan de R1»): el rol de la cancelación no puede más de lo que el archivo
 * dice · el ensayo (foto + revisión real + ROLLBACK) da cero fallas y no deja nada · cancelado: lo que Kepler deja al
 * cancelar a mano (R0: el gasto en C con total y saldo en 0, sus renglones borrados, la cuenta por pagar en 0, la póliza
 * en BAJA y en ceros, la solicitud cancelada sin renglones, el contador quieto) y los acumulados (kdc126, kdcn26, kdxg)
 * vuelven AL CENTAVO a como estaban antes de G.7 · otra vez → ya_estaba · el gasto cancelado a mano y la solicitud
 * revivida → sólo la solicitud · la sucursal rehízo el gasto → no se toca · con un pago (abono, aplicación en kdxf o en
 * la Suite), de otro mes, D2, póliza que no es, gasto de una persona → rechazado sin escribir · ⛔ alguien cambia Kepler
 * a la vez → rechazado reintentable, nada escrito, y el reintento cancela · ⛔ sin permiso → apagado y dice cuál.
 *
 * Lo que NO prueba (se declara): las llaves primarias reales (no están medidas), lo que Kepler además haga al cancelar
 * a mano que R0 no vio, y el estado «en duda» (un COMMIT cuya respuesta se pierde no se reproduce en una prueba; lo cubre
 * que volver a llamar lea Kepler: casos [3] y [4]).
 *
 * ⛔ Crea y BORRA una base y dos roles: sólo contra un destino seguro (`assertSafeTarget`). En CI es el Postgres del job
 * `pruebas-db`.
 *
 *   node database/tests/test-newdb-kepler-gasto-cancelacion.js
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
assertSafeTarget('test-newdb-kepler-gasto-cancelacion', { url: ADMIN_URL });
const { columnas, ddl } = require('./_lib/kepler-de-prueba');

// ── Los módulos REALES de platform-core que usan el escritor y la cancelación (sin Nest) ────────────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const STUB = path.join(os.tmpdir(), `.stub-pgp265-${process.pid}.js`);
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
const { fotoDeAcumulados, revisarCancelacionGasto } = require(path.join(LIB, 'kepler-gasto-cancelacion.revision.ts'));

const ESTRUCTURA = require(path.join(RAIZ, 'docs', 'IMPLEMENTACION', 'KEPLER_ESTRUCTURA.json'));
const vacio = (c) => /char|text/.test(c.type) ? '' : /timestamp|date/.test(c.type) ? '1800-01-01 00:00:00' : 0;
const numericas = (t) => ESTRUCTURA.columns.filter((c) => c.table === t && /numeric|double|integer|real/.test(c.type)).map((c) => c.name);

const BASE = 'kepler_prueba_pgp265';
const ROL_G7 = 'kepler_push_pgp265_g7';
const ROL = 'kepler_push_pgp265';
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
/** El adaptador real con la foto antes de escribir y, en vez de confirmar, la revisión + ROLLBACK. */
class CanceladorEnsayo extends Cancelador {
  async antesDeEscribir(c, w) { this.foto = await fotoDeAcumulados(c, w); }
  async confirmar(c, w) { this.revision = await revisarCancelacionGasto(c, w, this.foto); await c.query('ROLLBACK'); }
}

/** Lo que aprobó G.5 para las solicitudes que siembra esta prueba (`solicitud()`: 116, GA022, 12-nov). */
const ESPERADO = { total: 116, acreedor: 'GA022', fecha: '2026-11-12' };
const pedidoG7 = (solicitud) => ({
  sucursal: SUC, solicitud, fecha: HOY, capturadoEn: { fecha: HOY, hora: '18:05' }, formaPagoVale: '03', vale: `vale-${solicitud}`, tope_dia: null, esperado: ESPERADO,
});
/** Lo que el servicio le entrega al adaptador: el vale (lo que G.7 guardó en él, con su cargo sin IVA: D8), quién autoriza y cuándo. */
const cancelacion = (vale, extra = {}) => ({
  sucursal: SUC, vale: { marca: MARCA, dueno: 'ana', ...vale }, autoriza: 'beto', hoy: HOY, hora: '19:00', pagosEnLaSuite: [], sinIva: vale.sinIva ?? null, ...extra,
});

async function main() {
  console.log('[PGP.265] R1 C2 la Suite cancela en Kepler el gasto X-A-10 que escribió, y su solicitud, en una transacción');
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
    // Un gasto capturado por una persona: la Suite no lo cancela.
    const comun = { c1: SUC, c2: 'X', c3: 'A', c5: 1, c7: 'PESOS', c40: 1, c10: 'GA022', c30: 'FINANZAS' };
    await insertar(k, 'kdm1', 'kdm1', { ...comun, c4: 10, c6: '0000050', c9: '2026-11-03', c16: 10, c42: 10, c31: 'Gas', c36: 'A', c37: 15, c38: 1, c39: '0000099', c43: 'N', c63: 'XA1001-', c67: '01ANA', c68: '2026-11-03', c69: '10:00', c41: '2000-01-01', c17: '0' });
    const solicitud = async (folio) => {
      await insertar(k, 'kdm1', 'kdm1', {
        ...comun, c4: 15, c6: folio, c9: '2026-11-12', c11: 'F-1198', c14: 16, c15: 0, c16: 116, c42: 116, c17: '0', c18: '2026-11-12',
        c24: 'GASTO DE PRUEBA', c25: 'AMPARA TICKET 1198 DEL 12/11/2026', c26: MARCA, c31: 'Sol', c32: 'ACREEDOR DE PRUEBA SA DE CV',
        c43: 'A', c48: 'ANA', c63: 'XA1501-', c67: '01ANA', c68: '2026-11-12', c69: '11:00', c41: '1800-01-01', c90: '',
      });
      await insertar(k, 'kdm6', 'kdm6', { c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: folio, c10: 'C', c7: 1, c8: '602-008', c9: 'MANTENIMIENTO VEHICULAR', c11: 100, c12: '240', c13: '2-15-26-02', c16: '1-02-32-15' });
    };
    for (const f of ['0000120', '0000121', '0000122', '0000123', '0000124']) await solicitud(f);

    // ── Los roles: G.7 con su archivo; la cancelación con EXACTAMENTE el suyo ─────────────────────────────────────
    for (const r of [ROL, ROL_G7]) await k.query(`GRANT USAGE ON SCHEMA md TO ${r}`);
    await k.query(fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql'), 'utf8').replace(/kepler_push\b/g, ROL_G7));
    await k.query(`GRANT SELECT, INSERT ON md.kdc22611 TO ${ROL_G7}`);
    const archivo = fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp265_cancelar_gasto.sql'), 'utf8');
    const relojes = (archivo.match(/now\(\)/g) || []).length;
    // El bloque del archivo da la póliza del mes en curso y del siguiente por el reloj; la prueba vive en noviembre de 2026.
    await k.query(archivo.replace(/kepler_push\b/g, ROL).replace(/now\(\)/g, `timestamptz '${HOY} 12:00-06'`));
    check(relojes === 2, 'el archivo pgp265 toma el mes de la póliza del reloj en dos lugares (el mes y el siguiente)', relojes);
    const puede = async (sql) => (await k.query(`SELECT ${sql} AS ok`)).rows[0].ok;
    check(await puede(`has_column_privilege('${ROL}', 'md.kdxe', 'c11', 'UPDATE') AND has_column_privilege('${ROL}', 'md.kdxe', 'c17', 'UPDATE') AND has_column_privilege('${ROL}', 'md.kdc22611', 'c6', 'UPDATE')`),
      'el archivo da lo nuevo: el cargo de kdxe (c11, c17) y la póliza del mes (kdc22611) por el bloque por mes');
    check(!(await puede(`has_table_privilege('${ROL}', 'md.kdm1', 'INSERT') OR has_column_privilege('${ROL}', 'md.kdm1', 'c13', 'UPDATE')
        OR has_column_privilege('${ROL}', 'md.kdxe', 'c13', 'UPDATE') OR has_table_privilege('${ROL}', 'md.kdxe', 'INSERT')
        OR has_column_privilege('${ROL}', 'md.kdc22611', 'c3', 'UPDATE') OR has_table_privilege('${ROL}', 'md.kdc22611', 'INSERT')
        OR has_column_privilege('${ROL}', 'md.sqliov', 'c4', 'UPDATE') OR has_table_privilege('${ROL}', 'md.kdxf', 'INSERT')`)),
    '⛔ y nada más: ni insertar documentos ni pólizas, ni el IVA del cargo, ni las cuentas de la póliza, ni el contador');

    const envG7 = { KEPLER_GASTO_COMPROBACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL_G7, CLAVE) };
    const env = { KEPLER_GASTO_CANCELACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL, CLAVE) };
    const g7 = nuevo(Escritor, envG7);
    const ad = nuevo(Cancelador, env);
    const escribir = async (sol) => {
      const r = await g7.entregar(pedidoG7(sol));
      if (r.estado !== 'escrito') throw new Error(`G.7 no escribió el gasto de ${sol}: ${JSON.stringify(r)}`);
      return { folio: r.folio, solicitud: sol, tablaPoliza: r.tablaPoliza, poliza: r.poliza, sinIva: r.sinIva };
    };

    const contador = async () => (await k.query(`SELECT btrim(c4) c4 FROM md.sqliov WHERE c1 = 'KFXA1001.05'`)).rows[0].c4;
    const doc = async (tipo, folio) => (await k.query(
      `SELECT btrim(c43) c43, c14::text c14, c16::text c16, c42::text c42, btrim(c67) c67, to_char(c68, 'YYYY-MM-DD') c68, btrim(c69) c69
         FROM md.kdm1 WHERE c1 = $1 AND c4 = $2 AND btrim(c6) = $3`, [SUC, tipo, folio])).rows[0];
    const renglones = async (tipo, folio) => Number((await k.query(`SELECT count(*)::int n FROM md.kdm6 WHERE c1 = $1 AND c4 = $2 AND btrim(c6) = $3`, [SUC, tipo, folio])).rows[0].n);
    const cargo = async (folio) => (await k.query(`SELECT c11::text c11, c13::text c13, c17::text c17, c20::text c20 FROM md.kdxe WHERE btrim(c1) = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, folio])).rows;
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
    /** Todo lo que la cancelación puede tocar: si no cambió, no se escribió nada. */
    const foto = async () => JSON.stringify({
      d: (await k.query(`SELECT c4, btrim(c6) f, btrim(c43) e, c16::text t, c42::text s, btrim(c67) q FROM md.kdm1 ORDER BY c4, c6`)).rows,
      r: (await k.query(`SELECT c4, btrim(c6) f, c7 FROM md.kdm6 ORDER BY 1, 2, 3`)).rows,
      e: (await k.query(`SELECT btrim(c6) f, c11::text, c17::text, c20::text FROM md.kdxe ORDER BY 1`)).rows,
      p: (await k.query(`SELECT c1, c10, btrim(c6) c6, c5::text, c9::text, btrim(c19) c19 FROM md.kdc22611 ORDER BY 1, 2`)).rows,
      a: await acumulados(), c: await contador(),
    });

    console.log('\n[1] El ensayo: la foto, las sentencias reales, la revisión en el lugar del COMMIT y ROLLBACK');
    const antesDeG7 = await acumulados();
    const A = await escribir('0000120');
    check(A.folio === '0000051' && A.poliza === 4 && A.tablaPoliza === 'kdc22611', 'G.7 escribió el gasto 0000051 con la póliza D 4 de kdc22611', A);
    check(await acumulados() !== antesDeG7, 'G.7 sumó a los acumulados (kdc126, kdcn26, kdxg)');
    const antes1 = await foto();
    const ens = nuevo(CanceladorEnsayo, env);
    let r = await ens.cancelar(cancelacion(A));
    check(ens.revision && ens.revision.fallas.length === 0, 'la revisión no encuentra fallas', ens.revision?.fallas ?? r);
    check(ens.revision && Object.values(ens.revision.revisado.permisos).every(Boolean) && Object.keys(ens.revision.revisado.permisos).length === 12,
      'los 12 permisos que usa la cancelación están en el archivo', ens.revision?.revisado?.permisos);
    check(ens.revision && ens.revision.revisado.sentencias >= 9 && ens.revision.revisado.cuentas === 5, 'corrió las sentencias del plan, con las 5 cuentas que G.7 movió', ens.revision?.revisado);
    check(await foto() === antes1, 'tras el ROLLBACK no quedó nada: el gasto, la solicitud, la póliza, el cargo y los acumulados como estaban');

    console.log('\n[2] Cancelado: lo que Kepler deja al cancelar a mano (R0), y los acumulados al centavo');
    r = await ad.cancelar(cancelacion(A));
    check(r.estado === 'cancelado' && r.folio === '0000051' && r.solicitud === '0000120', 'cancelado: el gasto 0000051 y su solicitud 0000120', r);
    check(r.original && Number(r.original.gasto.total) === 116 && r.original.renglones.length === 1 && r.original.poliza.renglones.length === 3 && r.original.solicitud.renglones.length === 1,
      'devuelve la foto de lo que borró (para la bitácora): el gasto, su renglón, la póliza y la solicitud', r.original && { g: r.original.gasto, p: r.original.poliza?.renglones?.length });
    const g = await doc(10, A.folio);
    check(g.c43 === 'C' && Number(g.c16) === 0 && Number(g.c42) === 0 && Number(g.c14) === 16, '1 · el gasto en C con total y saldo en 0; el IVA no se toca', g);
    check(g.c67 === 'SUITE' && g.c68 === HOY && g.c69 === '19:00', '1 · quién y cuándo lo canceló', g);
    check(await renglones(10, A.folio) === 0, '2 · sus renglones, borrados');
    const e = await cargo(A.folio);
    check(e.length === 1 && Number(e[0].c11) === 0 && Number(e[0].c17) === 0 && Number(e[0].c20) === 0 && Number(e[0].c13) === 16, '3 · la cuenta por pagar se queda, en 0 (el IVA del cargo no se toca)', e);
    const p = (await k.query(`SELECT c10::int c10, btrim(c6) c6, c5::text c5, c9::text c9, btrim(c19) c19, btrim(c3) c3 FROM md.kdc22611 WHERE c1 = 4 ORDER BY c10`)).rows;
    check(p.length === 3 && p.every((x) => x.c6 === 'BAJA - XA10001-0000051' && Number(x.c5) === 0 && Number(x.c9) === 0 && x.c19 === ''),
      '4 · la póliza D 4 no se borra: sus 3 renglones en BAJA, en ceros y sin documento', p);
    check(p.map((x) => x.c3).join(',') === '201,122-001,602-008', '4 · las cuentas de la póliza no se tocan', p.map((x) => x.c3));
    const s = await doc(15, A.solicitud);
    check(s.c43 === 'C' && Number(s.c14) === 0 && Number(s.c16) === 0 && Number(s.c42) === 0 && s.c67 === 'SUITE', '8-9 · la solicitud cancelada como la cancela Kepler (la F3)', s);
    check(await renglones(15, A.solicitud) === 0, '9 · los renglones de la solicitud, borrados');
    check(await contador() === '52', 'el contador KFXA1001.05 no se mueve (52, el que dejó G.7)');
    check(await acumulados() === antesDeG7, '5-7 · ⭐ kdc126, kdcn26 y kdxg vuelven AL CENTAVO a como estaban antes de G.7', { antes: antesDeG7, despues: await acumulados() });

    console.log('\n[3] Otra vez la misma petición (el COMMIT no contestó): lee Kepler y no repite');
    const antes3 = await foto();
    r = await ad.cancelar(cancelacion(A));
    check(r.estado === 'ya_estaba' && r.folio === '0000051', 'ya_estaba', r);
    check(await foto() === antes3, 'nada cambió');

    console.log('\n[4] El gasto lo cancelaron a mano en Kepler y la solicitud revivió (GOTCHAS §94.2): sólo la solicitud');
    const B = await escribir('0000121');
    const aMano = async (x) => {
      await k.query(`UPDATE md.kdm1 SET c43 = 'C', c16 = 0, c42 = 0, c67 = '01ANA', c68 = '${HOY}', c69 = '18:30' WHERE c1 = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, x.folio]);
      await k.query(`DELETE FROM md.kdm6 WHERE c1 = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, x.folio]);
      await k.query(`UPDATE md.kdxe SET c11 = 0, c17 = 0, c20 = 0 WHERE btrim(c1) = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, x.folio]);
      await k.query(`UPDATE md.kdm1 SET c43 = 'A', c42 = c16 WHERE c1 = $1 AND c4 = 15 AND btrim(c6) = $2`, [SUC, x.solicitud]);
    };
    await aMano(B);
    const antes4 = await foto();
    r = await ad.cancelar(cancelacion(B, { autoriza: 'ana' }));
    check(r.estado === 'rechazado' && !r.reintentable && /propio gasto/.test(r.motivo), '⛔ D2: el dueño no autoriza la suya, tampoco en este camino', r);
    check(await foto() === antes4, 'y no escribió nada');
    r = await ad.cancelar(cancelacion(B));
    check(r.estado === 'solo_solicitud' && r.solicitud === '0000121', 'solo_solicitud: el gasto ya estaba cancelado; se canceló su solicitud', r);
    const s4 = await doc(15, B.solicitud);
    check(s4.c43 === 'C' && Number(s4.c42) === 0 && s4.c67 === 'SUITE' && await renglones(15, B.solicitud) === 0, 'la solicitud cancelada (F3) y sin renglones', s4);
    check((await doc(10, B.folio)).c67 === '01ANA', 'el gasto no se toca: sigue diciendo quién lo canceló en Kepler');
    r = await ad.cancelar(cancelacion(B));
    check(r.estado === 'ya_estaba', 'y otra vez → ya_estaba', r);

    console.log('\n[5] El gasto se canceló a mano y la sucursal lo rehízo: la petición vieja no toca el nuevo');
    const C = await escribir('0000122');
    await aMano(C);
    await insertar(k, 'kdm1', 'kdm1', { ...comun, c4: 10, c6: '0000070', c9: HOY, c16: 116, c42: 116, c31: 'Gas', c36: 'A', c37: 15, c38: 1, c39: C.solicitud, c43: 'N', c63: 'XA1001-', c67: '01ANA', c68: HOY, c69: '18:40', c41: '2000-01-01', c17: '0' });
    await k.query(`UPDATE md.kdm1 SET c43 = 'F', c42 = 0 WHERE c1 = $1 AND c4 = 15 AND btrim(c6) = $2`, [SUC, C.solicitud]);
    const antes5 = await foto();
    r = await ad.cancelar(cancelacion(C));
    check(r.estado === 'rechazado' && !r.reintentable && /0000070/.test(r.motivo) && /rehízo/.test(r.motivo), 'rechazado: la solicitud tiene otro gasto vivo (0000070)', r);
    check(await foto() === antes5, 'nada escrito');

    console.log('\n[6] Lo que no se cancela desde la Suite: rechazado sin escribir');
    const D = await escribir('0000123');
    const antes6 = await foto();
    await k.query(`UPDATE md.kdxe SET c20 = 100 WHERE btrim(c1) = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, D.folio]);
    r = await ad.cancelar(cancelacion(D));
    check(r.estado === 'rechazado' && !r.reintentable && /no está entera/.test(r.motivo), 'con un abono en la cuenta por pagar (c20 < total)', r);
    await k.query(`UPDATE md.kdxe SET c20 = 116 WHERE btrim(c1) = $1 AND c4 = 10 AND btrim(c6) = $2`, [SUC, D.folio]);
    await insertar(k, 'kdxf', 'kdxf', { c1: SUC, c2: 'GA022', c3: `${HOY} 00:00:00`, c7: 10, c8: 1, c9: D.folio, c11: 16 });
    r = await ad.cancelar(cancelacion(D));
    check(r.estado === 'rechazado' && /pago\(s\) aplicado\(s\)/.test(r.motivo), 'con una aplicación en kdxf', r);
    await k.query(`DELETE FROM md.kdxf`);
    r = await ad.cancelar(cancelacion(D, { pagosEnLaSuite: ['Caja General: salida 0001'] }));
    check(r.estado === 'rechazado' && /pago en la Suite/.test(r.motivo), 'D4: con un pago en la Suite (Caja General, Calendario, anticipo)', r);
    r = await ad.cancelar(cancelacion(D, { autoriza: 'ana' }));
    check(r.estado === 'rechazado' && /propio gasto/.test(r.motivo), 'D2: el dueño del vale no autoriza la suya', r);
    r = await ad.cancelar(cancelacion(D, { hoy: '2026-12-01' }));
    check(r.estado === 'rechazado' && /mes en curso/.test(r.motivo), 'D3: un gasto de otro mes', r);
    r = await ad.cancelar(cancelacion({ ...D, poliza: 99 }));
    check(r.estado === 'rechazado' && /póliza D 99/.test(r.motivo), 'la póliza que guarda el vale no es la del gasto', r);
    r = await ad.cancelar(cancelacion({ ...D, tablaPoliza: 'kdc22610' }));
    check(r.estado === 'rechazado' && /kdc22610/.test(r.motivo), 'la tabla de pólizas no existe', r);
    r = await ad.cancelar(cancelacion({ folio: '0000050', solicitud: '0000099', tablaPoliza: 'kdc22611', poliza: 1 }));
    check(r.estado === 'rechazado' && /no lo capturó la Suite/.test(r.motivo), 'el gasto de una persona (c67 ≠ SUITE)', r);
    r = await ad.cancelar(cancelacion({ ...D, folio: '51' }));
    check(r.estado === 'rechazado' && !r.reintentable, 'un folio mal formado, sin conectarse', r);
    check(await foto() === antes6, 'ninguno escribió nada');

    console.log('\n[7] ⛔ Alguien cambia Kepler mientras la Suite cancela: nada escrito, y el reintento cancela');
    class Carrera extends Cancelador {
      async antesDeEscribir() {
        await insertar(k, 'kdm6', 'kdm6', { c1: SUC, c2: 'X', c3: 'A', c4: 10, c5: 1, c6: D.folio, c7: 2, c10: 'C', c8: '602-008', c9: 'OTRO', c11: 1 });
      }
    }
    const antes7 = await foto();
    r = await nuevo(Carrera, env).cancelar(cancelacion(D));
    check(r.estado === 'rechazado' && r.reintentable && /renglones del gasto tocó 2 filas en lugar de 1/.test(r.motivo), 'rechazado (reintentable): un renglón apareció a la vez', r);
    check((await doc(10, D.folio)).c43 === 'N' && (await doc(15, D.solicitud)).c43 === 'F' && Number((await cargo(D.folio))[0].c20) === 116, 'el ROLLBACK deshizo lo ya corrido: el gasto vivo, la solicitud aplicada, el cargo entero');
    await k.query(`DELETE FROM md.kdm6 WHERE c4 = 10 AND btrim(c6) = $1 AND c7 = 2`, [D.folio]);
    check(await foto() === antes7, 'sin el renglón ajeno, todo como antes');
    r = await ad.cancelar(cancelacion(D));
    check(r.estado === 'cancelado', 'el reintento cancela', r);

    console.log('\n[8] ⛔ Sin permiso o con el interruptor apagado: apagado, sin tomar una fila');
    const E = await escribir('0000124');
    const antes8 = await foto();
    await k.query(`REVOKE UPDATE (c17) ON md.kdxe FROM ${ROL}`);
    r = await ad.cancelar(cancelacion(E));
    check(r.estado === 'apagado' && /UPDATE \(c11, c17, c20\) md\.kdxe/.test(r.motivo) && /pgp265_cancelar_gasto\.sql/.test(r.motivo), 'apagado: dice qué permiso falta y qué archivo lo da', r);
    await k.query(`GRANT UPDATE (c17) ON md.kdxe TO ${ROL}`);
    await k.query(`REVOKE UPDATE (c19) ON md.kdc22611 FROM ${ROL}`);
    r = await ad.cancelar(cancelacion(E));
    check(r.estado === 'apagado' && /UPDATE \(c5, c6, c9, c19\) md\.kdc22611/.test(r.motivo), 'apagado: sin la póliza del mes', r);
    await k.query(`GRANT UPDATE (c19) ON md.kdc22611 TO ${ROL}`);
    r = await nuevo(Cancelador, { ...env, KEPLER_GASTO_CANCELACION: 'apagada' }).cancelar(cancelacion(E));
    check(r.estado === 'apagado' && /KEPLER_GASTO_CANCELACION/.test(r.motivo), 'con el interruptor apagado → apagado', r);
    check(await foto() === antes8, 'ninguno escribió nada');
    r = await ad.cancelar(cancelacion(E));
    check(r.estado === 'cancelado', 'con el permiso de vuelta → cancelado', r);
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
