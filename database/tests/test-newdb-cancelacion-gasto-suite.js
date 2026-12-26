/**
 * `[PGP.265]` R1 C2b — **Autorizar la cancelación de una solicitud que ya tiene su gasto X-A-10**: la Suite cancela en
 * Kepler el gasto y la solicitud (una transacción, `KeplerGastoCancelacionAdapter`) y cierra el vale como lo cierra el
 * lazo, con los servicios REALES contra un Postgres real (como `app_runtime`, con RLS) y un Kepler de prueba.
 *
 * Lo que las pruebas unitarias no ven (anexo de cancelación de gasto §5, «El plan de R1»): el reclamo de la petición
 * (`pending_approval` → `approved`) con la petición y el vale tomados, dos que autorizan a la vez, los frenos de la Suite
 * contra las tablas de verdad (el interruptor `cancelacion_gasto` que siembra la migración, D4 en Caja General, el
 * Calendario y los anticipos, el tope del día), lo que Kepler deja (el gasto y la solicitud en C, los acumulados al
 * centavo), el vale cerrado como el lazo, la petición en duda que no se suelta y su reintento, el cierre pendiente y la
 * salida por el ODS (el lazo ya lo vio).
 *
 * El gasto lo escribe el escritor REAL de G.7 en el Kepler de prueba; el vale se siembra con lo que G.7 deja en él (folio,
 * póliza, `written`): la prueba es de la cancelación, no de la escritura. El «en duda» se reproduce con un adaptador cuyo
 * COMMIT sí llega a Kepler y cuya respuesta se pierde.
 *
 * El freno de los anticipos de gasto (`[PGP.186]`): su tabla todavía no está en `main` ni en prod. Si la base la tiene, se
 * prueba por el servicio; si no, contra una tabla de prueba que nace y muere en una transacción (`frenoDeAnticiposSinTabla`).
 *
 * NO MEDIDO (se declara): la forma real de la tabla de anticipos mientras no exista, la pantalla (C3), el guardia de permisos de Nest (lo cubre `cancelacion-solicitud.spec.ts`), la
 * conexión real a `md`, y lo que Kepler además haga al cancelar a mano que R0 no vio.
 *
 * ⛔ Crea vales, peticiones, renglones de Caja General, del Calendario y un anticipo, y una base y dos roles de Kepler:
 * sólo contra un destino seguro (`assertSafeTarget`), y borra al final exactamente lo que creó.
 *
 *   DATABASE_URL_NEW=postgresql://…local… node database/tests/test-newdb-cancelacion-gasto-suite.js
 */
'use strict';

require('reflect-metadata');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { Client } = require('pg');

const RAIZ = path.resolve(__dirname, '..', '..');
const { assertSafeTarget } = require('./_lib/assert-safe-target');
const ADMIN_URL = process.env.DATABASE_URL_NEW;
assertSafeTarget('test-newdb-cancelacion-gasto-suite', { url: ADMIN_URL });
const { noMedido } = require('./_lib/no-medido');
const { columnas, ddl } = require('./_lib/kepler-de-prueba');

// ── Los módulos REALES; de platform-core, doble sólo la infraestructura de Nest ─────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const STUB = path.join(os.tmpdir(), `.stub-pgp265-suite-${process.pid}.js`);
const real = (r) => `...require(${JSON.stringify(PC(r))})`;
fs.writeFileSync(STUB, `'use strict';
module.exports = {
  ${real('kepler/kepler-servidor.ts')},
  ${real('kepler/kepler-filas.ts')},
  ${real('kepler/kepler-contable.ts')},
  ${real('search/smart-search.ts')},
  ${real('date/mx-date.ts')},
  ${real('ability/platform-admin.ts')},
  ${real('provenance/cron-heartbeat.ts')},
  Permission: require(${JSON.stringify(path.join(CONTRATOS, 'index.ts'))}).Permission,
  KNEX_NEW_DB: 'KNEX_NEW_DB',
  TenantKnexService: class TenantKnexService {}, TenantContextService: class TenantContextService {},
  CloudinaryService: class CloudinaryService {}, ObjectStorageService: class ObjectStorageService {},
  LlmExtractorService: class LlmExtractorService {}, RolesGuard: class RolesGuard {},
  CloudinaryModule: class CloudinaryModule {}, AiProductMatcherModule: class AiProductMatcherModule {},
  Public: () => () => undefined, RequirePermissions: () => () => undefined, RequireAnyPermission: () => () => undefined,
  jwtVerifyOptions: () => ({}), requireJwtSecret: () => 'prueba',
};
`);
process.on('exit', () => { try { fs.unlinkSync(STUB); } catch { /* ya no está */ } });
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
const EP = path.join(RAIZ, 'libs', 'finance', 'src', 'lib', 'expense-proofs');
const { ExpenseProofsService } = require(path.join(EP, 'expense-proofs.service.ts'));
const { SolicitudGastoService } = require(path.join(EP, 'solicitud-kepler', 'solicitud-gasto.service.ts'));
const { CancelacionSolicitudService } = require(path.join(EP, 'solicitud-kepler', 'cancelacion-solicitud.service.ts'));
const { KeplerGastoSinkAdapter } = require(path.join(EP, 'comprobacion-kepler', 'kepler-gasto-sink.adapter.ts'));
const { KeplerGastoCancelacionAdapter } = require(path.join(EP, 'comprobacion-kepler', 'kepler-gasto-cancelacion.adapter.ts'));
const { pagosDelGastoEnLaSuite } = require(path.join(EP, 'solicitud-kepler', 'cancelacion-con-gasto.ts'));
const contratos = require(path.join(CONTRATOS, 'index.ts'));
const { keplerPayableId } = require(path.join(CONTRATOS, 'finance', 'kepler-payable-key.contract.ts'));
const { todayMx } = require(PC('date/mx-date.ts'));

// ── La base: cada transacción como la API (app_runtime + tenant), la siembra como administrador ─────
const knex = require('knex')({ client: 'pg', connection: ADMIN_URL, pool: { min: 0, max: 10 } });
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '11111111-2222-3333-4444-555555555555';
const ROL_API = 'app_runtime';
const tk = {
  run(a, b) {
    const fn = typeof a === 'function' ? a : b;
    const tenant = typeof a === 'string' ? a : T;
    return knex.transaction(async (trx) => {
      await trx.raw(`SET LOCAL ROLE ${ROL_API}`);
      await trx.raw(`SET LOCAL app.tenant_id = '${tenant}'`);
      return fn(trx);
    });
  },
  get global() { return knex; },
};
const ctx = { requireTenantId: () => T, getTenantId: () => T, get: () => ({ tenantId: T, username: 'bfirma265' }) };
const almacen = { getDataUri: async () => null, signFiles: async (files) => files };
const lector = { extractExpenseReceipt: async () => { throw new Error('la prueba no lee comprobantes'); } };
const avisos = [];
const notifier = { notify: async (_t, n) => { avisos.push(n); } };

// ── El Kepler de prueba: la misma estructura y siembra que test-newdb-kepler-gasto-cancelacion.js ────
const ESTRUCTURA = require(path.join(RAIZ, 'docs', 'IMPLEMENTACION', 'KEPLER_ESTRUCTURA.json'));
const vacio = (c) => /char|text/.test(c.type) ? '' : /timestamp|date/.test(c.type) ? '1800-01-01 00:00:00' : 0;
const numericas = (t) => ESTRUCTURA.columns.filter((c) => c.table === t && /numeric|double|integer|real/.test(c.type)).map((c) => c.name);
const BASE = 'kepler_prueba_pgp265_suite';
const ROL_G7 = 'kepler_push_pgp265s_g7';
const ROL = 'kepler_push_pgp265s';
const CLAVE = 'pgp265s_prueba';
const SUC = '05';
/** El mes del Kepler de prueba (la póliza `kdc22611`): la cancelación se le da con esta fecha (D3). */
const HOY = '2026-11-13';
/** La marca de la solicitud que escribió la Suite: una por solicitud (el vale la guarda y es única). */
const marcaDe = (solicitud) => `SUITE SG-0B0B0${solicitud.slice(-3)}`;
const TIPO = 'cancelacion_gasto';
const ESPERADO = { total: 116, acreedor: 'GA022', fecha: '2026-11-12' };
const pedidoG7 = (solicitud) => ({
  sucursal: SUC, solicitud, fecha: HOY, capturadoEn: { fecha: HOY, hora: '18:05' }, formaPagoVale: '03', vale: `vale-${solicitud}`, tope_dia: null, esperado: ESPERADO,
});

const DUENA = { username: 'agasto265', full_name: 'Ana Gasto Prueba265' };
const FIRMA = { username: 'bfirma265', full_name: 'Beto Autoriza Prueba265' };
const OTRA = { username: 'cotra265', full_name: 'Carla Autoriza Prueba265' };
/** Lo que manda el diálogo de «Mis gastos» (`motivoDeCancelacion(lo escrito).motivo`). */
const MOTIVO = 'Se capturó dos veces el mismo ticket';

let ok = 0;
let fail = 0;
const check = (cond, label, detalle) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detalle === undefined ? '' : ` → ${JSON.stringify(detalle)}`}`); }
};
const http = async (p) => {
  try { const r = await p; return { st: 200, r }; } catch (e) {
    return { st: typeof e.getStatus === 'function' ? e.getStatus() : 'cayó', msg: String(e.message || e) };
  }
};
function urlCon(base, usuario, clave) {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${base}`;
  if (usuario) { u.username = usuario; u.password = clave; }
  return u.toString();
}
async function insertar(k, tablaMd, tablaEstructura, valores, solo) {
  const cols = columnas(tablaEstructura, solo);
  const fila = Object.fromEntries(cols.map((c) => [c.name, valores[c.name] ?? vacio(c)]));
  await k.query(`INSERT INTO md.${tablaMd} (${cols.map((c) => c.name).join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map((c) => fila[c.name]));
}

class Escritor extends KeplerGastoSinkAdapter {
  constructor(env) { super(); this._env = env; }
  get env() { return this._env; }
}
/** El adaptador real, con su `env` y la cuenta de cuántas veces se le habló. */
class Cancelador extends KeplerGastoCancelacionAdapter {
  constructor(env) { super(); this._env = env; this.llamadas = 0; }
  get env() { return this._env; }
  async cancelar(e) { this.llamadas += 1; return super.cancelar(e); }
}
/** ⛔ El COMMIT sí llega a Kepler y la respuesta se pierde: «en duda». */
class SinRespuesta extends Cancelador {
  async confirmar(c, w) { w.commitEnviado = true; await c.query('COMMIT'); throw new Error('Connection terminated unexpectedly'); }
}
/** Kepler confirma y, antes de que la Suite cierre, el vale cambia (otro folio): el cierre en la Suite falla. */
class CambiaElVale extends Cancelador {
  constructor(env, valeId) { super(env); this.valeId = valeId; }
  async confirmar(c, w) { await super.confirmar(c, w); await knex('finance.expense_proofs').where({ id: this.valeId }).update({ kepler_expense_folio: '0000999' }); }
}
/** El servicio real; sólo la fecha que se le da a Kepler es la del mes del Kepler de prueba. */
class Servicio extends CancelacionSolicitudService {
  fechaParaKepler() { return { hoy: HOY, hora: '19:00' }; }
}

const ANTICIPOS = 'commercial.supplier_expense_advance_requests';

/**
 * El freno de los anticipos cuando la base no tiene su tabla (`[PGP.186]` no ha llegado). La lectura REAL de D4, como
 * `app_runtime`: primero sin tabla (no hay anticipos y no se cae) y luego con una de prueba, que sólo lleva las columnas
 * que la lectura usa. Todo va en una transacción que se deshace: la base queda sin la tabla, como estaba.
 */
async function frenoDeAnticiposSinTabla(folio) {
  const deshacer = new Error('deshacer');
  await knex.transaction(async (trx) => {
    const comoLaApp = async (fn) => {
      await trx.raw(`SET LOCAL ROLE ${ROL_API}`);
      await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
      const x = await fn();
      await trx.raw('RESET ROLE');
      return x;
    };
    const pagos = () => comoLaApp(() => pagosDelGastoEnLaSuite(trx, T, SUC, folio));
    const sin = await pagos();
    check(sin.length === 0, 'D4: sin la tabla de anticipos (PGP.186 no ha llegado) la lectura no se cae y no inventa pagos', sin);
    await trx.raw(`CREATE TABLE ${ANTICIPOS} (tenant_id uuid NOT NULL, status text NOT NULL, kepler_sucursal text NOT NULL,
      kepler_doc_tipo int NOT NULL, kepler_doc_sub int NOT NULL, kepler_folio text NOT NULL)`);
    await trx.raw(`GRANT SELECT ON ${ANTICIPOS} TO ${ROL_API}`);
    const fila = { tenant_id: T, status: 'requested', kepler_sucursal: SUC, kepler_doc_tipo: 10, kepler_doc_sub: 1, kepler_folio: folio };
    await trx(ANTICIPOS).insert([
      { ...fila, status: 'cancelled' }, { ...fila, kepler_folio: '0099999' }, { ...fila, kepler_sucursal: '06' }, { ...fila, tenant_id: OTRO_TENANT },
    ]);
    const ajenos = await pagos();
    check(ajenos.length === 0, 'D4: un anticipo cancelado, de otro gasto, de otra sucursal o de otro tenant no frena', ajenos);
    await trx(ANTICIPOS).insert(fila);
    const con = await pagos();
    check(con.length === 1 && /^1 anticipo\(s\) pedido\(s\)$/.test(con[0]), 'D4: con un anticipo pedido contra el gasto, frena', con);
    throw deshacer;
  }).catch((e) => { if (e !== deshacer) throw e; });
  check(!(await hayTablaDeAnticipos()), 'la tabla de prueba de los anticipos no quedó en la base');
}
const hayTablaDeAnticipos = async () => (await knex.raw('SELECT to_regclass(?) IS NOT NULL AS ok', [ANTICIPOS])).rows[0].ok;

async function main() {
  console.log('[PGP.265] R1 C2b autorizar con el gasto vivo: la Suite cancela el gasto y la solicitud en Kepler y cierra el vale (servicios reales, como app_runtime)');
  if (!(await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [ROL_API])).rows.length) noMedido(`no existe el rol ${ROL_API} en esta base`);
  if (!(await knex.schema.withSchema('finance').hasTable('proposed_actions'))) noMedido('falta finance.proposed_actions en esta base');
  const sw0 = await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).first();
  if (!sw0) noMedido('falta la migración 20261223170937_pgp265_interruptor_cancelacion_gasto (no hay interruptor cancelacion_gasto de la 05)');

  const hoy = todayMx();
  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  for (const r of [ROL, ROL_G7]) await admin.query(`DROP ROLE IF EXISTS ${r}`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  for (const r of [ROL, ROL_G7]) await admin.query(`CREATE ROLE ${r} LOGIN PASSWORD '${CLAVE}'`);
  const k = new Client({ connectionString: urlCon(BASE) });
  await k.connect();

  const ids = [];
  const adaptadores = [];
  const creado = { caja: [], lote: null, proveedor: null, anticipo: [] };
  const nuevo = (a) => { adaptadores.push(a); return a; };
  try {
    // ── El md de prueba y su siembra (la de la prueba de C2a) ─────────────────────────────────────
    await k.query('CREATE SCHEMA md');
    await k.query(`CREATE TABLE md.kdm1 (${ddl('kdm1')}, CONSTRAINT pk_kdm1 PRIMARY KEY (c1, c2, c3, c4, c5, c6))`);
    await k.query(`CREATE TABLE md.kdm6 (${ddl('kdm6')}, CONSTRAINT pk_kdm6 PRIMARY KEY (c1, c2, c3, c4, c5, c6, c7))`);
    await k.query(`CREATE TABLE md.sqliov (${ddl('sqliov')}, PRIMARY KEY (c1, c2, c3))`);
    for (const t of ['kdxe', 'kdxf', 'kdc22611', 'kdc126', 'kdcn26', 'kdxg']) await k.query(`CREATE TABLE md.${t} (${ddl(t)})`);
    const MM = ['c1', 'c2', 'c3', 'c4', 'c18', 'c20', 'c21', 'c22'];
    await k.query(`CREATE TABLE md.kdmm (${ddl('kdmm', MM)})`);
    await k.query(`CREATE TABLE md.kdc3 (${ddl('kdc3', ['c1', 'c2', 'c3', 'c4', 'c5'])})`);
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
    const SOLICITUDES = ['0000120', '0000121', '0000122', '0000123', '0000124', '0000125'];
    for (const folio of SOLICITUDES) {
      await insertar(k, 'kdm1', 'kdm1', {
        ...comun, c4: 15, c6: folio, c9: '2026-11-12', c11: 'F-1198', c14: 16, c15: 0, c16: 116, c42: 116, c17: '0', c18: '2026-11-12',
        c24: 'GASTO DE PRUEBA', c25: 'AMPARA TICKET 1198 DEL 12/11/2026', c26: marcaDe(folio), c31: 'Sol', c32: 'ACREEDOR DE PRUEBA SA DE CV',
        c43: 'A', c48: 'ANA', c63: 'XA1501-', c67: '01ANA', c68: '2026-11-12', c69: '11:00', c41: '1800-01-01', c90: '',
      });
      await insertar(k, 'kdm6', 'kdm6', { c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: folio, c10: 'C', c7: 1, c8: '602-008', c9: 'MANTENIMIENTO VEHICULAR', c11: 100, c12: '240', c13: '2-15-26-02', c16: '1-02-32-15' });
    }
    for (const r of [ROL, ROL_G7]) await k.query(`GRANT USAGE ON SCHEMA md TO ${r}`);
    await k.query(fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp123_comprobacion_gasto.sql'), 'utf8').replace(/kepler_push\b/g, ROL_G7));
    await k.query(`GRANT SELECT, INSERT ON md.kdc22611 TO ${ROL_G7}`);
    await k.query(fs.readFileSync(path.join(RAIZ, 'ops/prod/kepler-grants/pgp265_cancelar_gasto.sql'), 'utf8')
      .replace(/kepler_push\b/g, ROL).replace(/now\(\)/g, `timestamptz '${HOY} 12:00-06'`));

    const env = { KEPLER_GASTO_CANCELACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL, CLAVE) };
    const g7 = nuevo(new Escritor({ KEPLER_GASTO_COMPROBACION: 'encendida', [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL_G7, CLAVE) }));
    const escribir = async (sol) => {
      const r = await g7.entregar(pedidoG7(sol));
      if (r.estado !== 'escrito') throw new Error(`G.7 no escribió el gasto de ${sol}: ${JSON.stringify(r)}`);
      return { folio: r.folio, solicitud: sol, tablaPoliza: r.tablaPoliza, poliza: r.poliza, sinIva: r.sinIva };
    };
    const doc = async (tipo, folio) => (await k.query(`SELECT btrim(c43) c43, c16::text c16, btrim(c67) c67 FROM md.kdm1 WHERE c1 = $1 AND c4 = $2 AND btrim(c6) = $3`, [SUC, tipo, folio])).rows[0];
    const acumulados = async () => {
      const filas = async (t, llave) => Object.fromEntries((await k.query(`SELECT ${llave} AS llave, row_to_json(x) AS f FROM md.${t} x`)).rows
        .map((r) => [r.llave, Object.fromEntries(numericas(t).filter((c) => Number(r.f[c])).map((c) => [c, Math.round(Number(r.f[c]) * 100)]))])
        .filter(([, v]) => Object.keys(v).length).sort(([a], [b]) => a.localeCompare(b)));
      return JSON.stringify({ kdc126: await filas('kdc126', 'btrim(c1)'), kdcn26: await filas('kdcn26', `btrim(c1) || '|' || btrim(c2) || '|' || btrim(c3) || '|' || btrim(c4)`), kdxg: await filas('kdxg', `btrim(c2) || '|' || btrim(c3)`) });
    };
    /** Todo lo que la cancelación puede tocar en Kepler: si no cambió, no se escribió nada. */
    const foto = async () => JSON.stringify({
      d: (await k.query(`SELECT c4, btrim(c6) f, btrim(c43) e, c16::text t, c42::text s FROM md.kdm1 ORDER BY c4, c6`)).rows,
      r: (await k.query(`SELECT c4, btrim(c6) f, c7 FROM md.kdm6 ORDER BY 1, 2, 3`)).rows,
      e: (await k.query(`SELECT btrim(c6) f, c11::text, c17::text, c20::text FROM md.kdxe ORDER BY 1`)).rows,
      p: (await k.query(`SELECT c1, c10, btrim(c6) c6, c5::text FROM md.kdc22611 ORDER BY 1, 2`)).rows,
      a: await acumulados(),
    });

    // ── Los servicios ─────────────────────────────────────────────────────────────────────────────
    const alcance = { async current() { return { dims: { warehouse: { mode: 'all', values: [], resolvable: true } } }; } };
    const svc = new SolicitudGastoService(tk, ctx, knex, alcance, undefined, undefined, lector, almacen);
    const proofs = new ExpenseProofsService(tk, ctx, {}, almacen, lector, undefined, undefined, undefined, svc);
    const servicio = (gastos) => new Servicio(tk, ctx, proofs, svc, notifier, gastos);
    const ad = nuevo(new Cancelador(env));
    const can = servicio(ad);

    /** El vale como lo deja G.7: validada, la solicitud y el gasto escritos, con folio y póliza. */
    const sembrarVale = async (g) => {
      const [v] = await knex('finance.expense_proofs').insert({
        tenant_id: T, solicitante: DUENA.full_name, proveedor: 'ACREEDOR DE PRUEBA SA DE CV', origen: 'solicitud', creditor_code: 'GA022',
        requested_on: hoy, status: 'validada', created_by: DUENA.full_name, aprobado_por: FIRMA.full_name, validated_by: FIRMA.full_name,
        sucursal: SUC, importe: 116, folio_solicitud: g.solicitud, kepler_request_status: 'written', kepler_request_mark: marcaDe(g.solicitud),
        kepler_expense_folio: g.folio, kepler_expense_policy: `${g.tablaPoliza}/D/${g.poliza}`, kepler_expense_status: 'written', kepler_expense_date: HOY,
        kepler_expense_net_amount: g.sinIva,
      }).returning(['id']);
      ids.push(String(v.id));
      return String(v.id);
    };
    const caso = async (sol) => {
      const antes = await acumulados();
      const g = await escribir(sol);
      const vale = await sembrarVale(g);
      const p = await can.pedir(vale, MOTIVO, DUENA);
      return { g, vale, cid: p.id, pedida: p, antes };
    };
    const valeDe = (id) => knex('finance.expense_proofs').where({ id }).first('status', 'motivo_rechazo', 'validated_by', 'kepler_request_status',
      'kepler_expense_status', 'kepler_expense_folio', 'kepler_expense_policy', 'kepler_expense_date', 'kepler_expense_note', 'kepler_expense_net_amount');
    const peticion = (cid) => knex('finance.proposed_actions').where({ id: cid }).first('estado', 'decided_by', 'resultado', 'payload');
    const autorizar = (s, cid, quien) => http(s.decidir(cid, true, null, quien));
    const interruptor = (encendida, tope) => knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO })
      .update({ encendida, tope_dia: tope, updated_at: knex.fn.now() });
    const filaDeLista = async (cid) => {
      const l = await can.lista();
      for (const [grupo, filas] of Object.entries(l)) if (Array.isArray(filas)) { const f = filas.find((x) => x.id === cid); if (f) return { grupo, f }; }
      return null;
    };
    const cerradoComoElLazo = (v, autoriza) => v.status === 'rechazada' && v.validated_by === autoriza
      && String(v.motivo_rechazo).startsWith(`${contratos.CANCELADA_EN_KEPLER_DESDE_LA_SUITE}: ${MOTIVO}`)
      && v.kepler_request_status === 'cancelled' && v.kepler_expense_status === 'cancelled'
      && v.kepler_expense_folio === null && v.kepler_expense_policy === null && v.kepler_expense_date === null
      && v.kepler_expense_net_amount === null;

    // ── 1 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 1. La petición: quien escribió el gasto pide cancelarla');
    const A = await caso('0000120');
    check(A.pedida.estado === 'pedida' && A.pedida.camino === 'autorizacion', 'con el gasto vivo se pide (espera autorización)', A.pedida);
    const l1 = await filaDeLista(A.cid);
    check(l1?.grupo === 'por_autorizar' && l1.f.plan.accion === 'gasto_vivo' && l1.f.estado === 'pending_approval', 'Aprobación la lista por autorizar, con el gasto vivo', l1);
    check(l1?.f.gasto_desde_la_suite === false, 'con el interruptor de la 05 apagado (como lo siembra la migración), la lista dice que la Suite no puede cancelar el gasto', l1?.f);

    // ── 2 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 2. Lo que frena antes de reclamar: se dice, la petición sigue pendiente y Kepler no se toca');
    const kepler1 = await foto();
    const pendiente = async (cid, re) => { const p = await peticion(cid); return p.estado === 'pending_approval' && p.decided_by === null && !p.payload.intento && !p.payload.gasto && re.test(String(p.resultado)); };
    let r = await autorizar(servicio(undefined), A.cid, FIRMA);
    check(r.st === 409 && r.msg.startsWith(`Ya tiene su gasto X-A-10 ${A.g.folio}`) && /no está disponible en este servidor/.test(r.msg), 'sin el adaptador → 409 con qué hacer (cancélalo en Kepler) y el porqué', r);
    check(await pendiente(A.cid, /^Último intento: Ya tiene su gasto X-A-10/), 'la petición sigue pendiente con el último intento');
    const apagado = nuevo(new Cancelador({ ...env, KEPLER_GASTO_CANCELACION: 'apagada' }));
    r = await autorizar(servicio(apagado), A.cid, FIRMA);
    check(r.st === 409 && /KEPLER_GASTO_CANCELACION/.test(r.msg) && apagado.llamadas === 0, 'con la bandera del servidor apagada → 409, sin hablar con Kepler', r);
    const sinUrl = nuevo(new Cancelador({ KEPLER_GASTO_CANCELACION: 'encendida' }));
    r = await autorizar(servicio(sinUrl), A.cid, FIRMA);
    check(r.st === 409 && /KEPLER_PUSH_URL_05/.test(r.msg) && sinUrl.llamadas === 0, 'sin la conexión de la sucursal → 409, sin hablar con Kepler', r);
    r = await autorizar(can, A.cid, FIRMA);
    check(r.st === 409 && /apagado en la sucursal 05/.test(r.msg) && ad.llamadas === 0, 'con el interruptor cancelacion_gasto de la 05 apagado → 409', r);
    await interruptor(true, 50);
    check((await filaDeLista(A.cid))?.f.gasto_desde_la_suite === true, 'encendido, la lista dice que la Suite sí puede cancelar el gasto');
    r = await autorizar(can, A.cid, DUENA);
    check(r.st === 403 && (await peticion(A.cid)).estado === 'pending_approval', 'D2: la dueña del vale no autoriza la suya (403) y nada cambia', r);

    // D4 en la Suite, contra las tablas de verdad.
    const [caja] = await knex('finance.cash_ledger').insert({
      tenant_id: T, folio: `PGP265-${Date.now()}`, tipo: 'gasto', fecha: hoy, sucursal: SUC, kepler_cuenta: '602-008', kepler_concepto: 'PRUEBA',
      glosa: 'Pago de prueba PGP265', monto: 116, created_by: crypto.randomUUID(), origen_tipo: 'gasto', origen_ref: `${SUC}|XA1001|${A.g.folio}`,
    }).returning(['id']);
    creado.caja.push(caja.id);
    r = await autorizar(can, A.cid, FIRMA);
    check(r.st === 409 && /1 movimiento\(s\) en Caja General/.test(r.msg) && ad.llamadas === 0, 'D4: pagado en Caja General → 409, sin hablar con Kepler', r);
    await knex('finance.cash_ledger').where({ id: caja.id }).del();
    const LOTE = '2099-12-30';
    if (await knex('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: LOTE }).first('id')) noMedido(`ya hay un lote del Calendario el ${LOTE} en esta base`);
    const [lote] = await knex('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: LOTE }).returning(['id']);
    creado.lote = lote.id;
    const [asig] = await knex('finance.payment_allocations').insert({ tenant_id: T, lot_id: lote.id, classification: 'gasto', status: 'pending' }).returning(['id']);
    await knex('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: asig.id, obligation_source: 'kepler_payable', obligation_id: keplerPayableId(SUC, 10, 1, A.g.folio), applied_amount: 116 });
    r = await autorizar(can, A.cid, FIRMA);
    check(r.st === 409 && /1 renglón\(es\) en el Calendario de pagos/.test(r.msg) && ad.llamadas === 0, 'D4: apartado en el Calendario (la llave kepler_payable del gasto) → 409', r);
    await knex('finance.payment_allocations').where({ id: asig.id }).update({ status: 'cancelled' });
    const conAnticipos = await hayTablaDeAnticipos();
    if (conAnticipos) {
      const [prov] = await knex('catalog.suppliers').insert({ tenant_id: T, code: `PGP265${process.pid}`, name: 'PROVEEDOR DE PRUEBA PGP265' }).returning(['id']);
      creado.proveedor = prov.id;
      const [ant] = await knex(ANTICIPOS).insert({
        tenant_id: T, supplier_id: prov.id, kepler_sucursal: SUC, kepler_doc_tipo: 10, kepler_doc_sub: 1, kepler_folio: A.g.folio, amount: 116,
        desired_date: hoy, reason: 'Anticipo de prueba PGP265', created_by: FIRMA.full_name, status: 'requested',
      }).returning(['id']);
      creado.anticipo.push(ant.id);
      r = await autorizar(can, A.cid, FIRMA);
      check(r.st === 409 && /1 anticipo\(s\) pedido\(s\)/.test(r.msg) && ad.llamadas === 0, 'D4: con un anticipo pedido contra el gasto → 409', r);
      await knex(ANTICIPOS).where({ id: ant.id }).del();
    } else await frenoDeAnticiposSinTabla(A.g.folio);
    check(await pendiente(A.cid, conAnticipos ? /Último intento: .*anticipo/ : /Último intento: .*Calendario/), 'tras cada freno la petición sigue pendiente, con el último');
    check(await foto() === kepler1, 'y Kepler no cambió en ningún freno');

    // ── 3 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 3. Autorizar: el gasto y la solicitud cancelados en Kepler, el vale cerrado como el lazo');
    const avisos3 = avisos.length;
    r = await autorizar(can, A.cid, FIRMA);
    check(r.st === 200 && r.r.estado === 'executed' && r.r.resultado === `Cancelados en Kepler el gasto X-A-10 ${A.g.folio} y su solicitud ${A.g.solicitud}`,
      'autorizar → executed: «Cancelados en Kepler el gasto X-A-10 … y su solicitud …» (un pago del Calendario cancelado no frena)', r);
    check((await doc(10, A.g.folio)).c43 === 'C' && (await doc(15, A.g.solicitud)).c43 === 'C', 'Kepler: el gasto y la solicitud en C');
    check(await acumulados() === A.antes, 'Kepler: los acumulados vuelven al centavo a como estaban antes de G.7');
    const vA = await valeDe(A.vale);
    check(cerradoComoElLazo(vA, FIRMA.full_name) && /lo autorizó Beto/.test(vA.kepler_expense_note) && /kdc22611\/D\//.test(vA.kepler_expense_note),
      'el vale: rechazada con «Cancelada en Kepler desde la Suite: …», el gasto cancelled sin folio, póliza ni fecha (como el lazo) y la nota con la póliza', vA);
    const pA = await peticion(A.cid);
    check(pA.estado === 'executed' && pA.decided_by === FIRMA.full_name && pA.payload.gasto?.folio === A.g.folio
      && pA.payload.intento?.estado === 'hecho' && pA.payload.intento?.kepler === 'cancelado' && pA.payload.intento?.autoriza === FIRMA.full_name,
    'la petición: executed, con el gasto y el intento hecho (lo que hizo Kepler y quién lo autorizó)', pA);
    check(Number(pA.payload.intento?.original?.gasto?.total) === 116 && pA.payload.intento.original.renglones.length === 1 && pA.payload.intento.original.solicitud?.renglones?.length === 1,
      'la petición guarda la foto de Kepler de antes (los renglones que Kepler borra)', pA.payload.intento?.original?.gasto);
    check(avisos.slice(avisos3).filter((n) => n.para_usuario === DUENA.full_name && /Se canceló/.test(n.title)).length === 1, 'avisa UNA vez a quien la pidió');
    const l3 = await filaDeLista(A.cid);
    check(l3?.grupo === 'decididas' && l3.f.estado === 'executed', 'Aprobación: pasa a «Ya decididas»', l3);
    r = await autorizar(can, A.cid, OTRA);
    check(r.st === 409 && /ya se decidió/.test(r.msg) && ad.llamadas === 1, 'autorizarla otra vez → 409, sin volver a Kepler', r);

    // ── 4 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 4. El tope del día de la sucursal');
    const B = await caso('0000121');
    await interruptor(true, 1);
    const kepler4 = await foto();
    r = await autorizar(can, B.cid, FIRMA);
    check(r.st === 409 && /ya canceló 1 gasto\(s\) hoy desde la Suite \(tope 1\)/.test(r.msg), 'con tope 1 y uno ya cancelado hoy → 409', r);
    check((await peticion(B.cid)).estado === 'pending_approval' && await foto() === kepler4, 'sigue pendiente y Kepler no cambió');
    await interruptor(true, 50);

    // ── 5 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 5. Dos que autorizan a la vez: una cancela, la otra recibe 409');
    const llamadas5 = ad.llamadas;
    const avisos5 = avisos.length;
    const dos = await Promise.all([autorizar(can, B.cid, FIRMA), autorizar(can, B.cid, OTRA)]);
    check(dos.map((x) => x.st).sort().join(',') === '200,409', 'una 200 y una 409', dos);
    check(/Ya se está cancelando|ya se decidió/.test(dos.find((x) => x.st === 409)?.msg ?? ''), 'la 409 dice que ya se está cancelando', dos);
    check(ad.llamadas - llamadas5 === 1 && (await doc(10, B.g.folio)).c43 === 'C', 'Kepler se llamó UNA vez y el gasto quedó cancelado');
    check(avisos.slice(avisos5).filter((n) => n.para_usuario === DUENA.full_name).length === 1, 'un solo aviso');

    // ── 6 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 6. Kepler dice que no (un pago aplicado en Kepler): vuelve a «por decidir» y nada queda escrito');
    const C = await caso('0000122');
    await insertar(k, 'kdxf', 'kdxf', { c1: SUC, c2: 'GA022', c3: `${HOY} 00:00:00`, c7: 10, c8: 1, c9: C.g.folio, c11: 16 });
    const kepler6 = await foto();
    r = await autorizar(can, C.cid, FIRMA);
    check(r.st === 409 && r.msg.startsWith(`Ya tiene su gasto X-A-10 ${C.g.folio}`) && /pago\(s\) aplicado\(s\)/.test(r.msg), '409 con lo que dijo Kepler', r);
    check(await pendiente(C.cid, /pago\(s\) aplicado\(s\)/), 'la petición vuelve a «por decidir», sin el intento ni el gasto guardado');
    const vC = await valeDe(C.vale);
    check(vC.status === 'validada' && vC.kepler_expense_status === 'written' && vC.kepler_expense_folio === C.g.folio && await foto() === kepler6, 'el vale y Kepler como estaban', vC);
    // Otro intento en curso (otra pestaña, otro proceso): el doble clic no repite.
    const enCurso = (desde) => knex('finance.proposed_actions').where({ id: C.cid }).update({
      estado: 'approved', payload: knex.raw(`payload || ?::jsonb`, [JSON.stringify({ intento: { id: 'otro-proceso', autoriza: OTRA.full_name, desde, estado: 'en_curso' } })]),
    });
    await enCurso(new Date().toISOString());
    r = await autorizar(can, C.cid, FIRMA);
    check(r.st === 409 && /Ya se está cancelando: la autorizó Carla/.test(r.msg), 'con otro intento en curso de hace un momento → 409 (dice quién)', r);
    r = await http(can.decidir(C.cid, false, 'ya no', FIRMA));
    check(r.st === 409 && /ya se autorizó/.test(r.msg), 'y «No autorizar» tampoco la toca mientras está autorizada', r);
    await enCurso(new Date(Date.now() - 11 * 60_000).toISOString());
    r = await autorizar(can, C.cid, FIRMA);
    check(r.st === 409 && /pago\(s\) aplicado\(s\)/.test(r.msg) && await pendiente(C.cid, /pago\(s\) aplicado\(s\)/),
      'un intento de hace 11 min se retoma; Kepler leyó el gasto vivo y dijo que no → vuelve a «por decidir»', r);
    await k.query('DELETE FROM md.kdxf');
    r = await autorizar(can, C.cid, FIRMA);
    check(r.st === 200 && cerradoComoElLazo(await valeDe(C.vale), FIRMA.full_name), 'sin el pago, autorizar la cancela', r);

    // ── 7 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 7. ⛔ En duda: el COMMIT llegó y la respuesta no; la petición se queda autorizada y el reintento no repite');
    const D = await caso('0000123');
    r = await autorizar(servicio(nuevo(new SinRespuesta(env))), D.cid, FIRMA);
    check(r.st === 409 && /no se sabe si quedó/.test(r.msg), '409: no se sabe si quedó', r);
    let pD = await peticion(D.cid);
    check(pD.estado === 'approved' && pD.decided_by === FIRMA.full_name && pD.payload.intento?.estado === 'en_duda' && pD.payload.gasto?.folio === D.g.folio
      && Number(pD.payload.intento?.original?.gasto?.total) === 116, 'la petición: approved, en duda, con el gasto y la foto de antes', pD);
    check((await doc(10, D.g.folio)).c43 === 'C', 'en Kepler sí quedó (el gasto en C)');
    const vD0 = await valeDe(D.vale);
    check(vD0.status === 'validada' && vD0.kepler_expense_status === 'written' && vD0.kepler_expense_folio === D.g.folio, 'el vale no se tocó', vD0);
    const l7 = await filaDeLista(D.cid);
    check(l7?.grupo === 'por_autorizar' && l7.f.estado === 'approved' && l7.f.intento?.estado === 'en_duda' && l7.f.intento?.autorizo === FIRMA.full_name,
      'Aprobación la sigue mostrando por autorizar: autorizada, en duda, quién la autorizó', l7?.f);
    const mg = (await proofs.conCancelacion([{ id: D.vale }], DUENA))[0]?.cancelacion;
    check(mg && mg.pedida && !mg.cancelada && !mg.camino, 'Mis gastos: sigue pedida (sin botón para pedirla otra vez)', mg);
    r = await http(can.decidir(D.cid, false, 'mejor no', OTRA));
    check(r.st === 409 && /ya se autorizó/.test(r.msg) && (await peticion(D.cid)).estado === 'approved', '«No autorizar» → 409; sigue autorizada', r);
    r = await http(can.pedir(D.vale, MOTIVO, DUENA));
    check(r.st === 409, 'la dueña no la puede pedir otra vez', r);
    r = await http(can.cancelarDesdeAprobacion(D.vale, MOTIVO, OTRA));
    check(r.st === 409 && /termínala en «Solicitudes · cancelaciones»/.test(r.msg), 'cancelarla desde el vale en Aprobación (DS76) → 409, se termina en la petición', r);
    const kepler7 = await foto();
    const sinConexion = nuevo(new Cancelador({ ...env, [`KEPLER_PUSH_URL_${SUC}`]: urlCon(BASE, ROL, 'clave-que-no-es') }));
    r = await autorizar(servicio(sinConexion), D.cid, OTRA);
    pD = await peticion(D.cid);
    check(r.st === 409 && /sigue autorizada y en duda/.test(r.msg) && pD.estado === 'approved' && pD.payload.intento?.estado === 'en_duda'
      && Number(pD.payload.intento?.original?.gasto?.total) === 116, 'reintento sin conexión → 409; sigue autorizada y en duda, con la foto', { r, intento: pD.payload.intento && { ...pD.payload.intento, original: !!pD.payload.intento.original } });
    check(await foto() === kepler7, 'y Kepler no cambió');
    const avisos7 = avisos.length;
    r = await autorizar(can, D.cid, OTRA);
    pD = await peticion(D.cid);
    check(r.st === 200 && /ya estaban cancelados en Kepler/.test(r.r.resultado), 'reintento con conexión → lee Kepler (ya_estaba) y cierra', r);
    check(pD.estado === 'executed' && pD.payload.intento?.autoriza === FIRMA.full_name && pD.payload.intento?.reintento_por === OTRA.full_name
      && Number(pD.payload.intento?.original?.gasto?.total) === 116, 'la decisión sigue siendo de quien la autorizó; queda quién la retomó y la foto de antes', pD.payload.intento && { ...pD.payload.intento, original: !!pD.payload.intento.original });
    check(cerradoComoElLazo(await valeDe(D.vale), FIRMA.full_name) && await foto() === kepler7, 'el vale cerrado como el lazo; Kepler no se tocó otra vez');
    check(avisos.slice(avisos7).filter((n) => n.para_usuario === DUENA.full_name).length === 1, 'y se avisa al cerrar');

    // ── 8 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 8. Kepler quedó y el cierre en la Suite falló: queda «falta el cierre» y el reintento cierra con lo que hizo Kepler');
    const E = await caso('0000124');
    r = await autorizar(servicio(nuevo(new CambiaElVale(env, E.vale))), E.cid, FIRMA);
    check(r.st === 409 && /Kepler quedó cancelado.*falta cerrarlo en la Suite/.test(r.msg) && /el vale cambió mientras tanto/.test(r.msg), '409: Kepler quedó y falta la Suite (el vale cambió)', r);
    let pE = await peticion(E.cid);
    check(pE.estado === 'approved' && pE.payload.intento?.estado === 'cierre_pendiente' && pE.payload.intento?.kepler === 'cancelado' && !!pE.payload.intento?.original,
      'la petición: autorizada, con el cierre pendiente, lo que hizo Kepler y su foto', pE.payload.intento && { ...pE.payload.intento, original: !!pE.payload.intento.original });
    check((await filaDeLista(E.cid))?.f.intento?.estado === 'cierre_pendiente', 'Aprobación la muestra con el cierre pendiente');
    await knex('finance.expense_proofs').where({ id: E.vale }).update({ kepler_expense_folio: E.g.folio });
    r = await autorizar(can, E.cid, FIRMA);
    pE = await peticion(E.cid);
    check(r.st === 200 && r.r.resultado === `Cancelados en Kepler el gasto X-A-10 ${E.g.folio} y su solicitud ${E.g.solicitud}`, 'el reintento cierra con lo que hizo el intento anterior (no «ya estaban»)', r);
    check(pE.payload.intento?.kepler === 'cancelado' && !!pE.payload.intento?.original && cerradoComoElLazo(await valeDe(E.vale), FIRMA.full_name), 'con su foto, y el vale cerrado');

    // ── 9 ────────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 9. La salida de una petición en duda por el ODS: el lazo ya vio los dos cancelados y el interruptor se apagó');
    const F = await caso('0000125');
    r = await autorizar(servicio(nuevo(new SinRespuesta(env))), F.cid, FIRMA);
    check(r.st === 409 && (await peticion(F.cid)).payload.intento?.estado === 'en_duda', 'en duda', r);
    // Lo que hace el lazo de G.5 al ver en el ODS el gasto y la solicitud en C.
    await knex('finance.expense_proofs').where({ id: F.vale }).update({
      kepler_expense_status: 'cancelled', kepler_expense_folio: null, kepler_expense_policy: null, kepler_expense_date: null, kepler_expense_net_amount: null, kepler_request_status: 'cancelled',
    });
    await interruptor(false, 50);
    const espia = nuevo(new Cancelador(env));
    r = await autorizar(servicio(espia), F.cid, FIRMA);
    check(r.st === 200 && espia.llamadas === 0 && /ya estaban cancelados/.test(r.r.resultado), 'autorizarla cierra sin hablar con Kepler, aunque el interruptor esté apagado', { r, llamadas: espia.llamadas });
    const vF = await valeDe(F.vale);
    check(vF.status === 'rechazada' && vF.kepler_expense_status === 'cancelled' && (await peticion(F.cid)).estado === 'executed', 'el vale rechazado y la petición executed', vF);

    // ── 10 ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— 10. RLS: las peticiones y su foto son del tenant');
    const cuenta = async (t) => Number((await tk.run(t, (trx) => trx('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD })
      .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids]).count({ n: '*' })))[0].n);
    const deOtro = await cuenta(OTRO_TENANT);
    const delMio = await cuenta(T);
    check(deOtro === 0 && delMio === ids.length, `como app_runtime, otro tenant ve 0 y el suyo ${delMio}`, { deOtro, delMio });
  } finally {
    const err = (q) => Promise.resolve(q).catch((e) => console.log(`  ! limpieza: ${e.message}`));
    if (ids.length) {
      await err(knex('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD }).whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids]).del());
      await err(knex('finance.expense_proofs').whereIn('id', ids).del());
    }
    if (creado.caja.length) await err(knex('finance.cash_ledger').whereIn('id', creado.caja).del());
    if (creado.lote) await err(knex('finance.payment_calendar_lots').where({ id: creado.lote }).del());
    if (creado.anticipo.length) await err(knex(ANTICIPOS).whereIn('id', creado.anticipo).del());
    if (creado.proveedor) await err(knex('catalog.suppliers').where({ id: creado.proveedor }).del());
    if (sw0) await err(knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).update({ encendida: sw0.encendida, tope_dia: sw0.tope_dia, nota: sw0.nota, updated_at: sw0.updated_at }));
    for (const a of adaptadores) await a.onModuleDestroy().catch(() => undefined);
    await k.end().catch(() => undefined);
    // `pool.end()` contesta antes de que sus conexiones cierren. Si el DROP … FORCE corta una, ese error no lo atiende nadie y
    // tumba la prueba ya terminada (visto en el CI el 2026-12-23). Se espera a que se vayan, hasta 5 s.
    for (let i = 0; i < 50; i++) {
      const vivas = Number((await admin.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname = $1', [BASE])).rows[0].n);
      if (!vivas) break;
      if (i === 49) console.log(`  ! quedan ${vivas} conexiones abiertas en ${BASE} tras 5 s`);
      await new Promise((s) => setTimeout(s, 100));
    }
    await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`).catch((e) => console.log(`  ! no se pudo borrar ${BASE}: ${e.message}`));
    for (const r of [ROL, ROL_G7]) await admin.query(`DROP ROLE IF EXISTS ${r}`).catch((e) => console.log(`  ! no se pudo borrar ${r}: ${e.message}`));
    await admin.end().catch(() => undefined);
    const quedan = Number((await knex('finance.expense_proofs').whereIn('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).count({ n: '*' }))[0].n);
    const quedanReg = Number((await knex('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD })
      .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids.length ? ids : ['x']]).count({ n: '*' }))[0].n);
    const sw = sw0 ? await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).first('encendida', 'tope_dia') : null;
    check(quedan === 0 && quedanReg === 0 && (!sw0 || (sw.encendida === sw0.encendida && sw.tope_dia === sw0.tope_dia)),
      `limpieza: los ${ids.length} vales, sus peticiones y lo sembrado se borraron; el interruptor como estaba`, { quedan, quedanReg, sw });
  }
}

main()
  .then(async () => {
    await knex.destroy();
    console.log(`\n  ${ok} ✓ · ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  })
  .catch(async (e) => {
    console.error('  ✗ la prueba se cayó:', e?.stack || e);
    await knex.destroy().catch(() => undefined);
    process.exit(1);
  });
