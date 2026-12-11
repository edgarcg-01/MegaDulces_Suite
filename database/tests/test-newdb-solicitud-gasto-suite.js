/* eslint-disable no-console */
/**
 * `[PGP.122]` La solicitud de gasto de PUNTA A PUNTA, con los servicios REALES contra un Postgres real:
 * la pantalla pide → otra persona firma → la Suite la escribe en Kepler → el cron cierra el lazo con el ODS.
 *
 * Lo que la prueba del escritor (`test-newdb-kepler-solicitud-gasto.js`) no ve, porque ahí el escritor se
 * llama solo: el PAYLOAD DE LA PANTALLA (`finanzas-pedir-gasto.component.ts`, `enviar()`), la validación
 * contra el catálogo del ODS, la firma REAL (`ExpenseProofsService.approve`, con la guarda de «tu propio
 * vale»), el reclamo atómico, la bitácora, el interruptor por sucursal, la espera entre reintentos, el
 * huérfano que quedó en `writing`, dos reintentos a la vez, el tope diario y el lazo `written → seen_in_ods`.
 *
 * Carga los `.ts` REALES vía ts-node: `SolicitudGastoService`, `ExpenseProofsService`, el escritor y los
 * contratos completos. De `platform-core` sólo se dobla la infraestructura de Nest (tenant, almacén de
 * archivos, lector, guardias); lo que decide (servidor de Kepler, folio, texto, fechas, buscador, latido)
 * es el real. Cada transacción corre como `app_runtime` con `app.tenant_id` puesto: RLS y GRANT como la API.
 * Kepler es una base desechable con los tipos de Kepler (`_lib/kepler-de-prueba.js`).
 *
 * NO MEDIDO (se declara): la llave primaria real de `kdm6`; un COMMIT de Kepler cuya RESPUESTA se pierde (aquí
 * se reproduce el caso vecino: el proceso muere después del commit y el vale queda huérfano en `writing`); el
 * lector de comprobantes (sin llave, la firma no pide aviso); la conexión real a `md` (eso es el ensayo,
 * `ops/prod/ensayo-solicitud-gasto/`, y sólo corre desde md).
 *
 * ⛔ Siembra el ODS de la sucursal 05, crea vales, una base y un rol: sólo contra un destino seguro
 * (`assertSafeTarget`), y borra al final exactamente lo que creó (las filas del ODS, por su `ctid`).
 *
 *   DATABASE_URL_NEW=postgresql://…local… node database/tests/test-newdb-solicitud-gasto-suite.js
 */
'use strict';

require('reflect-metadata');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const RAIZ = path.resolve(__dirname, '..', '..');
const { assertSafeTarget } = require('./_lib/assert-safe-target');
const ADMIN_URL = process.env.DATABASE_URL_NEW;
assertSafeTarget('test-newdb-solicitud-gasto-suite', { url: ADMIN_URL });
const { noMedido } = require('./_lib/no-medido');
const { crearKeplerDePrueba, insertarKdm1 } = require('./_lib/kepler-de-prueba');

// ── Los módulos REALES; de platform-core, doble sólo la infraestructura de Nest ─────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const STUB = path.join(os.tmpdir(), `.stub-pgp122-suite-${process.pid}.js`);
const real = (r) => `...require(${JSON.stringify(PC(r))})`;
fs.writeFileSync(STUB, `'use strict';
module.exports = {
  ${real('kepler/kepler-servidor.ts')},
  // [MCP.40.2] kepler-filas se mudó a platform-core el 2026-12-05: sin él, el escritor de Kepler no carga (clonarFila).
  ${real('kepler/kepler-filas.ts')},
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
Logger.overrideLogger(process.env.VERBOSE ? ['log', 'warn', 'error'] : ['error']);
const EP = path.join(RAIZ, 'libs', 'finance', 'src', 'lib', 'expense-proofs');
const { ExpenseProofsService } = require(path.join(EP, 'expense-proofs.service.ts'));
const { SolicitudGastoService } = require(path.join(EP, 'solicitud-kepler', 'solicitud-gasto.service.ts'));
const { KeplerSolicitudGastoSinkAdapter } = require(path.join(EP, 'solicitud-kepler', 'kepler-solicitud-gasto-sink.adapter.ts'));
const { AutorizacionKeplerLecturaService } = require(path.join(EP, 'autorizacion-kepler', 'autorizacion-kepler-lectura.service.ts'));
const { todayMx } = require(PC('date/mx-date.ts'));
const { anoDelProyecto } = require(path.join(CONTRATOS, 'finance', 'solicitud-gasto.contract.ts'));

// ── La base: cada transacción como la API (app_runtime + tenant), la siembra como administrador ─────
const knex = require('knex')({ client: 'pg', connection: ADMIN_URL, pool: { min: 0, max: 8 } });
const T = '00000000-0000-0000-0000-00000000d01c';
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
// get(): quién actúa (la bitácora de cancelaciones de [PGP.122.6] guarda el usuario de la petición).
const ctx = { requireTenantId: () => T, getTenantId: () => T, get: () => ({ tenantId: T, username: 'firmante_prueba' }) };
// `signFiles`: Aprobación (`delDia`) firma las urls de los archivos; aquí no hay almacén, se devuelven tal cual.
const almacen = { getDataUri: async () => null, signFiles: async (files) => files };
const lector = { extractExpenseReceipt: async () => { throw new Error('la prueba no lee comprobantes'); } };

const SUC = '05';
const BASE = 'kepler_prueba_pgp122_suite';
const ROL = 'kepler_push_pgp122_suite';
const CLAVE = 'pgp122_suite_prueba';
const PLANTILLA = '0000079';
const TIPO = 'solicitud_gasto';
const JOB = 'gastos_solicitud_kepler';
// Códigos PROPIOS de la prueba, que no existen en ningún Kepler: la base local puede traer el catálogo real.
const ACR = 'GZPRU1';
const C_GASTO = 'Z40';
const C_SUA = 'Z47';
const C_CAMBIO = 'Z99';
// [PGP.122.17] Activo fijo (DS47): un concepto cuya subcuenta tiene grupo en kdtact y otro cuya subcuenta no (DS54).
// Subcuentas que no existen en ningún Kepler, para no chocar con el catálogo real que pueda traer la base local.
const C_ACTIVO = 'Z15';
const C_ACTIVO_SIN_GRUPO = 'Z16';
const SUB_ACTIVO = '150-097';
const SUB_SIN_GRUPO = '150-098';
/** Lo que no se pudo medir se declara AL FINAL: `noMedido` sale del proceso y a media suite se saltaría la limpieza. */
let sinMedir = null;
const DEPTO = '9-99-99-99';
const PIDE = { nombre: 'Ana Prueba Solicitante', usuario: 'aprueba' };
const FIRMA = { username: 'firmante_prueba', full_name: 'Firmante De Prueba' };
/** Lo que devuelve `POST /finance/expenses/proofs/upload` y la pantalla manda tal cual. */
const ARCHIVO = { role: 'comprobante_1', url: 'https://archivos.prueba.invalid/pgp122/ticket-1198.jpg', public_id: 'expense-proofs/pgp122-prueba-ticket', kind: 'image', live: false };

let ok = 0;
let fail = 0;
const check = (cond, label, detalle) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detalle === undefined ? '' : ` → ${JSON.stringify(detalle)}`}`); }
};
const diasDesde = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

async function main() {
  console.log('[PGP.122] la solicitud de gasto de punta a punta: pedir → firmar → Kepler → ODS (servicios reales, como app_runtime)');
  if (!(await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [ROL_API])).rows.length) {
    noMedido(`no existe el rol ${ROL_API} en esta base: sin él no se prueba RLS ni GRANT como en la API`);
  }
  if (!(await knex.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_request_status'))) {
    noMedido('falta la migración de [PGP.122] (20261115003547) en esta base');
  }
  if (!(await knex.schema.withSchema('finance').hasTable('cfdi_norm_authorizations'))) {
    noMedido('falta la migración de [PGP.224] (20261126215436) en esta base: sin ella no hay decisiones de la norma fiscal');
  }

  const hoy = todayMx();
  const ayer = diasDesde(hoy, -1);
  const PROYECTO = `9-99-${hoy.slice(2, 4)}-12`; // el armador exige el proyecto del año de la solicitud ([PGP.122.24]: mes 01–12, o no es de un año)
  const PROYECTO_SIG = `9-99-${String(Number(hoy.slice(2, 4)) + 1).padStart(2, '0')}-12`; // [PGP.122.24] el del año siguiente
  const PROYECTO_ANT = `9-99-${String(Number(hoy.slice(2, 4)) - 1).padStart(2, '0')}-12`; // [PGP.122.24] el del año pasado
  const kep = await crearKeplerDePrueba(ADMIN_URL, { base: BASE, rol: ROL, clave: CLAVE, sucursal: SUC, plantilla: PLANTILLA, siguiente: '990001', proyecto: PROYECTO });
  const k = kep.k;
  await k.query('TRUNCATE md.kdxd, md.kdco, md.kdcp, md.kdc3');
  await k.query(`INSERT INTO md.kdxd (c1, c2, c3, c10) VALUES ($1, $2, 'ACREEDOR DE PRUEBA PGP122 SA DE CV', 'XAXX010101000')`, [SUC, ACR]);
  // En Kepler, el concepto C_CAMBIO ya no tiene cuenta (el ODS todavía cree que sí: ver la siembra del ODS).
  await k.query(`INSERT INTO md.kdco (c1, c2, c3) VALUES ($1, 'MANTENIMIENTO VEHICULAR.', '602-008'), ($2, 'SUA', '601-015'), ($3, 'CONCEPTO QUE CAMBIO EN KEPLER', ''),
    ($4, 'PC DE PRUEBA ACTIVO.', $5), ($6, 'ACTIVO SIN GRUPO DE PRUEBA', $7)`, [C_GASTO, C_SUA, C_CAMBIO, C_ACTIVO, SUB_ACTIVO, C_ACTIVO_SIN_GRUPO, SUB_SIN_GRUPO]);
  await k.query(`INSERT INTO md.kdcp (c1, c2, c3, c4, c5) VALUES ($1, 'PRESUPUESTO DE PRUEBA', $2, '', 'A')`, [PROYECTO, SUC]);
  await k.query(`INSERT INTO md.kdc3 (c1, c2, c3, c4, c5) VALUES ($1, 'DEPTO PRUEBA', '', '', '')`, [DEPTO]);
  const ENV = ['KEPLER_GASTO_SOLICITUD', `KEPLER_PUSH_URL_${SUC}`, `KEPLER_SOLGASTO_TEMPLATE_FOLIO_${SUC}`, 'ANTHROPIC_API_KEY'];
  const env0 = Object.fromEntries(ENV.map((n) => [n, process.env[n]]));
  process.env.KEPLER_GASTO_SOLICITUD = 'encendida';
  process.env[`KEPLER_PUSH_URL_${SUC}`] = kep.url;
  process.env[`KEPLER_SOLGASTO_TEMPLATE_FOLIO_${SUC}`] = PLANTILLA;
  delete process.env.ANTHROPIC_API_KEY;

  const sink = new KeplerSolicitudGastoSinkAdapter();
  // S.17 (DS27): el alcance de quien pide, como lo contesta ScopeService (área `finanzas`). Cada caso lo cambia.
  const alcance = {
    dim: { mode: 'all', values: [], resolvable: true },
    async current(area) { if (area !== 'finanzas') throw new Error(`el alcance se pregunta en el área finanzas, no en «${area}»`); return { dims: { warehouse: this.dim } }; },
  };
  const svc = new SolicitudGastoService(tk, ctx, knex, alcance, sink, undefined, lector, almacen);
  const proofs = new ExpenseProofsService(tk, ctx, {}, almacen, lector, undefined, undefined, undefined, svc);

  const ids = [];
  const sembradas = { kdxd: [], kdco: [], kdcp: [], kdc3: [], kdm1: [], kdm6: [], kdtact: [] };
  const cfdisSembrados = [];
  const decisionesSembradas = [];
  const sembrar = async (tabla, filas) => {
    for (const f of filas) {
      const cols = Object.keys(f);
      const r = await knex.raw(`INSERT INTO kepler_ods.${tabla} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING ctid::text AS ctid`, cols.map((c) => f[c]));
      sembradas[tabla].push(r.rows[0].ctid);
    }
  };
  const sw0 = await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).first();
  const latido0 = await knex('analytics.cron_runs').where({ tenant_id: T, job_key: JOB }).first();
  const interruptor = (encendida, tope_dia = 100) => knex('commercial.kepler_push_switch')
    .where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).update({ encendida, tope_dia, updated_at: knex.fn.now() });

  const pantalla = (extra = {}) => ({
    sucursal: SUC, acreedor: ACR,
    renglones: [{ concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 100 }],
    iva: 16,
    comprobante: { tipo: 'ticket', folio: '1198', fecha: ayer, uuid: null },
    forma_pago: 'efectivo', forma_pago_detalle: null,
    files: [ARCHIVO], comentario: null,
    periodo_del: null, periodo_al: null, unidad: null,
    necesita_para: null, motivo_fecha: null,
    fuentes: { acreedor: 'habito', renglon_1: 'habito', folio: 'ticket', fecha: 'ticket' },
    // [PGP.122.13] La pantalla manda lo que propuso el lector (`lecturaParaGuardar`), para medir cuánto se corrige.
    lectura: { fecha: ayer, fecha_impresa: `${ayer.slice(8, 10)}/${ayer.slice(5, 7)}/${ayer.slice(2, 4)}`, total: 116, folio: '1198' },
    ...extra,
  });
  const pedir = async (extra) => { const c = await svc.crear(pantalla(extra), PIDE); ids.push(c.id); return c; };
  const firmar = (id) => proofs.approve(id, FIRMA.full_name, undefined, FIRMA);
  const vale = (id) => knex('finance.expense_proofs').where({ id }).first('*',
    knex.raw(`to_char(requested_on, 'YYYY-MM-DD') AS req`), knex.raw(`to_char(document_date, 'YYYY-MM-DD') AS doc`));
  const enKepler = async (marca) => (await k.query(`SELECT btrim(c6) AS c6 FROM md.kdm1 WHERE btrim(c26) = $1`, [marca])).rows;
  const contador = async () => (await k.query(`SELECT btrim(c4) AS c4 FROM md.sqliov WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1501.${SUC}`])).rows[0]?.c4;
  const intentos = (id) => knex('finance.expense_request_kepler_attempts').where({ proof_id: id }).orderBy('created_at')
    .select('trigger', 'result', 'folio', 'retryable', 'note', 'plan_hash');

  try {
    check(!!sw0, 'la migración sembró el interruptor solicitud_gasto de la sucursal 05 (commercial.kepler_push_switch)');
    if (!sw0) return;
    await sembrar('kdxd', [
      { sucursal: SUC, c1: SUC, c2: ACR, c3: 'ACREEDOR DE PRUEBA PGP122 SA DE CV', c10: 'XAXX010101000' },
      { sucursal: SUC, c1: SUC, c2: 'GN001', c3: 'NOMINA DE PRUEBA PGP122', c10: '' },
      { sucursal: SUC, c1: SUC, c2: 'GB010', c3: 'COMISIONES DE PRUEBA PGP122', c10: '' },
    ]);
    await sembrar('kdco', [
      { sucursal: SUC, c1: C_GASTO, c2: 'MANTENIMIENTO VEHICULAR.', c3: '602-008' },
      { sucursal: SUC, c1: C_SUA, c2: 'SUA', c3: '601-015' },
      // El ODS cree que el 999 tiene cuenta; el Kepler de la sucursal ya no (su catálogo cambió después de la réplica).
      { sucursal: SUC, c1: C_CAMBIO, c2: 'CONCEPTO QUE CAMBIO EN KEPLER', c3: '602-099' },
      { sucursal: SUC, c1: C_ACTIVO, c2: 'PC DE PRUEBA ACTIVO.', c3: SUB_ACTIVO },
      { sucursal: SUC, c1: C_ACTIVO_SIN_GRUPO, c2: 'ACTIVO SIN GRUPO DE PRUEBA', c3: SUB_SIN_GRUPO },
    ]);
    // [PGP.122.17] kdtact como en prod (medido 2026-11-22): c3 la mayor, c4 la subcuenta, c5 la tasa anual. En los 9 servidores
    // la 150-002 trae además una fila SIN grupo (c1 vacío, tasa 0): se siembra igual, para que no gane a la buena.
    await sembrar('kdtact', [
      { sucursal: SUC, c1: '', c2: '', c3: '150', c4: SUB_ACTIVO, c5: 0 },
      { sucursal: SUC, c1: 'ZPR', c2: 'GRUPO DE PRUEBA PGP122', c3: '150', c4: SUB_ACTIVO, c5: 30 },
    ]);
    await sembrar('kdcp', [{ sucursal: SUC, c1: PROYECTO, c2: 'PRESUPUESTO DE PRUEBA' }]);
    // [PGP.122.24] Uno del año siguiente: en diciembre, sin él, la alarma del cambio de año pone el latido en rojo (S9 la prueba).
    await sembrar('kdcp', [{ sucursal: SUC, c1: PROYECTO_SIG, c2: 'PRESUPUESTO DE PRUEBA DEL AÑO SIGUIENTE' }]);
    let ctidSig = sembradas.kdcp[sembradas.kdcp.length - 1];
    await sembrar('kdc3', [{ sucursal: SUC, c1: DEPTO, c2: 'DEPTO PRUEBA' }]);

    // ── A ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— A. Lo que la pantalla lee del ODS: catálogo, acreedores y si la puerta está abierta');
    await interruptor(true);
    const cat = await svc.catalogo(SUC);
    const c240 = cat.conceptos.find((c) => c.codigo === C_GASTO);
    const c047 = cat.conceptos.find((c) => c.codigo === C_SUA);
    check(c240?.cuenta === '602-008' && !c240.fuera_de_alcance, 'catálogo: el concepto de gasto trae su cuenta (602-008) y entra', c240);
    check(!!c047?.fuera_de_alcance, 'catálogo: el del SUA (601-015), para quien no es de Contabilidad, viene deshabilitado con su motivo ([PGP.122.19], DS60)', c047);
    // [PGP.122.17] El activo fijo ya entra (DS47) con su grupo de Kepler; la subcuenta sin grupo lo dice (DS54).
    const cAct = cat.conceptos.find((c) => c.codigo === C_ACTIVO);
    const cSinG = cat.conceptos.find((c) => c.codigo === C_ACTIVO_SIN_GRUPO);
    check(cAct?.cuenta === SUB_ACTIVO && !cAct.fuera_de_alcance
      && JSON.stringify(cAct.activo) === JSON.stringify({ grupo: 'ZPR', nombre: 'GRUPO DE PRUEBA PGP122', tasa: 30, vida_meses: 40 }),
      '[PGP.122.17] catálogo: el concepto de activo (150) entra con su grupo de kdtact y su vida fiscal (30 % al año = 40 meses); la fila sin grupo no gana', cAct);
    check(!!cSinG && !cSinG.fuera_de_alcance && JSON.stringify(cSinG.activo) === JSON.stringify({ grupo: null, nombre: null, tasa: null, vida_meses: null }),
      '[PGP.122.17] catálogo: la subcuenta sin grupo en kdtact entra y lo dice (DS54), sin inventar una tasa', cSinG);
    check(!!c240 && c240.activo === undefined, '[PGP.122.17] catálogo: el concepto de gasto no trae datos de activo', c240?.activo);
    check(cat.proyectos.some((p) => p.codigo === PROYECTO) && cat.departamentos.some((d) => d.codigo === DEPTO), 'catálogo: el proyecto y el departamento de la sucursal');
    const acr = await svc.buscarAcreedores(SUC, 'acreedor prueba');
    check(acr.length === 1 && acr[0].clave === ACR && acr[0].rfc === 'XAXX010101000', 'acreedores: «acreedor prueba» encuentra al acreedor de prueba con su RFC', acr);
    const claves = (await svc.buscarAcreedores(SUC, 'pgp122')).map((a) => a.clave);
    /*
     * `[PGP.122.22]` La nómina (GN001) SÍ se ofrece desde el 2026-12-04 (Edgar: «que puedan subir las
     * nóminas»); las comisiones bancarias (GB…) siguen fuera. Y `[PGP.122.21]`: lo que queda fuera YA
     * NO desaparece — sale marcado con su motivo, porque un filtro no puede explicar lo que se llevó.
     */
    check(claves.includes(ACR) && claves.includes('GN001'), 'acreedores: la nómina (GN001) se ofrece', claves);
    const gb = (await svc.buscarAcreedores(SUC, 'GB010')).find((a) => a.clave === 'GB010');
    check(!!gb && !!gb.fuera_de_alcance && /estado de cuenta/i.test(gb.fuera_de_alcance),
      'acreedores: una comisión bancaria sale VISIBLE y con su motivo, no desaparece', gb);
    // Una solicitud anterior al mismo acreedor, ya en Kepler (ODS): de ahí sale «como la última vez».
    const hace10 = diasDesde(hoy, -10);
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989999', c9: hace10, c10: ACR, c16: 58, c43: 'A', c48: 'ANA', c67: '01ANA', c68: hace10, c69: '09:30' }]);
    await sembrar('kdm6', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989999', c7: 1, c12: C_GASTO, c13: PROYECTO, c16: DEPTO }]);
    const pre = await svc.precarga(SUC, ACR.toLowerCase());
    check(pre.acreedor?.clave === ACR && pre.acreedor.usos === 1 && pre.conceptos[0]?.codigo === C_GASTO && pre.conceptos[0]?.cuenta === '602-008'
      && pre.ultimo?.proyecto === PROYECTO && pre.ultimo?.departamento === DEPTO && pre.forma_pago === null,
      '«como la última vez»: el concepto, proyecto y departamento de su solicitud anterior (aún sin forma de pago)', pre);
    const dupK = await svc.duplicados(SUC, ACR, 58, hace10);
    check(dupK.length === 1 && dupK[0].donde === 'kepler' && dupK[0].folio === '0989999', 'duplicados: avisa de la que Kepler ya tiene (mismo acreedor, importe y día)', dupK);
    const abierta = await svc.disponibilidad(SUC);
    check(abierta.disponible && abierta.motivos.length === 0, 'disponibilidad: bandera, URL, plantilla e interruptor → abierta', abierta);
    await interruptor(false);
    const cerrada = await svc.disponibilidad(SUC);
    check(!cerrada.disponible && cerrada.motivos.some((m) => /interruptor/.test(m)), 'disponibilidad: con el interruptor apagado → cerrada, y dice por qué', cerrada);
    check(!(await svc.abiertas()).sucursales.includes(SUC), '«abiertas» (la que decide si hay pestaña) no la ofrece apagada');
    await interruptor(true);
    check((await svc.abiertas()).sucursales.includes(SUC), '… y la ofrece encendida');

    // ── B ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— B. Pedir con el payload de la pantalla');
    const c1 = await pedir();
    check(c1.status === 'recibida' && c1.kepler_request_status === 'pending' && c1.total === 116, 'crear → por firmar, pendiente de Kepler, total $116.00 (100 + IVA 16)', c1);
    const v1 = await vale(c1.id);
    check(v1.origen === 'solicitud' && v1.folio_solicitud === null && v1.creditor_code === ACR && Number(v1.vat_amount) === 16,
      'el vale nace sin folio, origen solicitud, acreedor de prueba, IVA 16', { origen: v1.origen, folio: v1.folio_solicitud, acreedor: v1.creditor_code, iva: v1.vat_amount });
    check(v1.req === hoy && v1.doc === ayer && v1.document_type === 'ticket' && v1.document_folio === '1198',
      'las dos fechas (DS15): solicitud = hoy, documento = ayer; ticket 1198', { req: v1.req, doc: v1.doc, tipo: v1.document_type, folio: v1.document_folio });
    check(v1.kepler_request_mark === `SUITE SG-${c1.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, 'la marca para Kepler (c26): SUITE SG- y los 8 primeros del id, en mayúsculas como todo texto de Kepler', v1.kepler_request_mark);
    const meta = typeof v1.capture_meta === 'string' ? JSON.parse(v1.capture_meta) : v1.capture_meta;
    check(meta?.solicita_usuario === 'aprueba' && v1.created_by === PIDE.nombre && v1.proveedor === 'ACREEDOR DE PRUEBA PGP122 SA DE CV',
      'quién pide (su usuario para c48, su nombre en el vale) y el proveedor del catálogo', { meta, created_by: v1.created_by, proveedor: v1.proveedor });
    const leidoEsperado = { fecha: ayer, fecha_impresa: `${ayer.slice(8, 10)}/${ayer.slice(5, 7)}/${ayer.slice(2, 4)}`, total: 116, folio: '1198' };
    // jsonb reordena las llaves: se compara llave por llave, no el texto.
    const mismasLlaves = (a, b) => !!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(b).every((x) => a[x] === b[x]);
    check(mismasLlaves(meta?.lectura, leidoEsperado),
      '[PGP.122.13] lo que propuso el lector queda en capture_meta.lectura (para medir cuánto se corrige la fecha)', meta?.lectura);
    // [PGP.122.12] Antes de firmar (sin folio), Aprobación ya recibe su departamento: el del renglón, con el nombre de
    // kdc3 y el importe del vale. Antes salía «aún no está en Kepler» (observación de usuario, 01/0000223, 2026-11-21).
    const enAprobacion = (await proofs.delDia(hoy)).filas.find((x) => x.id === c1.id);
    check(JSON.stringify(enAprobacion?.departamentos) === JSON.stringify([{ clave: DEPTO, nombre: 'DEPTO PRUEBA', importe: 116 }]),
      '[PGP.122.12] sin folio, Aprobación recibe el departamento del renglón (el que la Suite escribe en kdm6 al firmar)', enAprobacion?.departamentos);
    const l1 = await knex('finance.expense_proof_lines').where({ proof_id: c1.id }).orderBy('line_no');
    check(l1.length === 1 && l1[0].concept_code === C_GASTO && l1[0].account === '602-008' && l1[0].concept_name === 'MANTENIMIENTO VEHICULAR.'
      && Number(l1[0].amount) === 100 && l1[0].prefill_source === 'habito', 'el renglón: concepto, cuenta y nombre del catálogo, importe y de dónde salió (hábito)', l1);
    const enVista = await tk.run((trx) => trx('finance.v_expense_proofs').where({ id: c1.id }).first('status'));
    check(enVista?.status === 'recibida', 'Aprobación la ve en finance.v_expense_proofs (como app_runtime, con RLS)', enVista);
    check(c1.duplicados.length === 0, 'al pedirla no había otra igual: crear no avisa de nada', c1.duplicados);
    const pre2 = await svc.precarga(SUC, ACR);
    check(pre2.forma_pago === 'efectivo', 'con un vale ya pedido a ese acreedor, «como la última vez» propone su forma de pago', pre2.forma_pago);
    const dupS = await svc.duplicados(SUC, ACR, 116, hoy);
    const dupSin = await svc.duplicados(SUC, ACR, 116, hoy, c1.id);
    check(dupS.some((d) => d.donde === 'suite' && d.id === c1.id) && !dupSin.some((d) => d.id === c1.id),
      'duplicados: avisa de la que se acaba de pedir en la Suite, y no se cuenta a sí misma', { dupS, dupSin });

    // ── C ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— C. Lo que no se puede pedir: 400 y nada escrito');
    const cuantas = async () => Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud' }).count({ n: '*' }))[0].n);
    const antes = await cuantas();
    const no = async (extra, re, label) => {
      let st = 200;
      let msg = '';
      try { const c = await svc.crear(pantalla(extra), PIDE); ids.push(c.id); } catch (e) {
        st = typeof e.getStatus === 'function' ? e.getStatus() : e.message;
        msg = String(e?.response?.message ?? e?.message ?? e);
      }
      check(st === 400 && re.test(msg), label, { st, msg });
    };
    // `[PGP.122.22]` La nómina ya NO rebota: entra como cualquier acreedor de gasto. La negativa del
    // alcance la sostiene ahora una comisión bancaria, que sigue fuera.
    await no({ acreedor: 'GB010' }, /comisiones bancarias|estado de cuenta/i, 'una comisión bancaria (GB…) → 400: la arma el estado de cuenta');
    await no({ renglones: [{ concepto: C_SUA, proyecto: PROYECTO, departamento: DEPTO, importe: 100 }] }, /Contabilidad/, 'el concepto del SUA (601-015) sin la clave de Contabilidad → 400 ([PGP.122.19], DS60)');
    await no({ renglones: [{ concepto: C_GASTO, proyecto: '8-88-88-88', departamento: DEPTO, importe: 100 }] }, /proyecto 8-88-88-88 no está en el catálogo/, 'un proyecto que la sucursal no tiene → 400');
    await no({ files: [] }, /evidencia|comprobante|foto|archivo/i, 'sin archivo y sin factura del SAT → 400: falta la evidencia');
    await no({ acreedor: 'GZ404' }, /no tiene al acreedor GZ404/, 'un acreedor que la sucursal no tiene en Kepler → 400');
    check(await cuantas() === antes, 'ninguno de los rechazados dejó vale', { antes, despues: await cuantas() });

    // ── D ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— D. Firmar: la firma de la Suite ESCRIBE la solicitud en Kepler, ya autorizada (DS2)');
    let st = 200;
    try { await proofs.approve(c1.id, PIDE.nombre, undefined, { username: PIDE.usuario, full_name: PIDE.nombre }); } catch (e) { st = typeof e.getStatus === 'function' ? e.getStatus() : e.message; }
    check(st === 403, 'quien la pidió no se la firma (403)', st);
    check((await vale(c1.id)).status === 'recibida' && (await enKepler(v1.kepler_request_mark)).length === 0, '… y nada cambió: sigue por firmar y Kepler no la tiene');
    const r1 = await firmar(c1.id);
    const folio1 = r1?.solicitud_kepler?.folio;
    check(r1.status === 'validada' && r1.solicitud_kepler?.status === 'written' && folio1 === '0990001',
      'otra persona firma → validada y escrita en Kepler con el folio del contador (0990001)', r1);
    const filas1 = (await k.query(`SELECT btrim(c6) c6, btrim(c43) c43, to_char(c9, 'YYYY-MM-DD') c9, c16::float8 c16, c14::float8 c14, c42::float8 c42,
        btrim(c10) c10, btrim(c48) c48, btrim(c67) c67, btrim(c25) c25, btrim(c11) c11, btrim(c30) c30
      FROM md.kdm1 WHERE btrim(c26) = $1`, [v1.kepler_request_mark])).rows;
    check(filas1.length === 1, 'Kepler: UNA fila con la marca del vale', filas1.length);
    const f1 = filas1[0] || {};
    check(f1.c43 === 'A' && f1.c30 === 'FINANZAS' && f1.c42 === 116, 'Kepler: nace autorizada (c43 A, autoriza FINANZAS, c42 = total)', f1);
    check(f1.c9 === hoy && f1.c25 === `AMPARA TICKET 1198 DEL ${dmy(ayer)}` && f1.c11 === '1198', 'Kepler: c9 = fecha de solicitud y c25 = «AMPARA TICKET 1198 DEL …» (DS15)', f1);
    check(f1.c16 === 116 && f1.c14 === 16 && f1.c10 === ACR && f1.c48 === 'APRUEBA' && f1.c67 === 'SUITE',
      'Kepler: total, IVA, acreedor, quién solicita (su usuario) y capturista SUITE', f1);
    const ren1 = (await k.query(`SELECT btrim(c12) c12, btrim(c13) c13, btrim(c16) c16 FROM md.kdm6 WHERE c1 = $1 AND btrim(c6) = $2`, [SUC, folio1])).rows;
    check(ren1.length === 1 && ren1[0].c12 === C_GASTO && ren1[0].c13 === PROYECTO && ren1[0].c16 === DEPTO, 'Kepler: el renglón (kdm6) con concepto, proyecto y departamento', ren1);
    check(await contador() === '990002', 'el contador sqliov avanzó a 990002', await contador());
    const v1b = await vale(c1.id);
    check(v1b.folio_solicitud === folio1 && v1b.kepler_request_status === 'written' && v1b.kepler_authorization_status === 'escrito' && Number(v1b.kepler_request_attempts) === 1,
      'el vale: el folio de Kepler, written, autorizado en Kepler, 1 intento', { folio: v1b.folio_solicitud, st: v1b.kepler_request_status, aut: v1b.kepler_authorization_status, n: v1b.kepler_request_attempts });
    const b1 = await intentos(c1.id);
    check(b1.length === 1 && b1[0].trigger === 'firma' && b1[0].result === 'escrito' && b1[0].folio === folio1 && /^[0-9a-f]{64}$/.test(b1[0].plan_hash || ''),
      'la bitácora: un renglón (firma → escrito, con el plan y su huella)', b1);
    const otra = await svc.escribirAlFirmar(c1.id, FIRMA.full_name);
    const re1 = await svc.reintentar(c1.id, FIRMA.full_name);
    check(otra?.status === 'written' && re1?.status === 'written' && (await enKepler(v1.kepler_request_mark)).length === 1 && (await intentos(c1.id)).length === 1,
      'firmar o reintentar otra vez no escribe una segunda ni cuenta otro intento');

    // ── E ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— E. El cron cierra el lazo con el ODS');
    const m0 = await svc.ciclo();
    check(m0.vistos_en_ods === 0 && (await vale(c1.id)).kepler_request_status === 'written', 'sin la réplica, el cron no la da por vista', m0);
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: folio1, c9: hoy, c10: ACR, c16: 116, c26: v1.kepler_request_mark, c43: 'A', c48: 'APRUEBA', c67: 'SUITE', c68: hoy, c69: '10:00' }]);
    const m1 = await svc.ciclo();
    check(m1.vistos_en_ods === 1 && (await vale(c1.id)).kepler_request_status === 'seen_in_ods', 'cuando la réplica llega (analytics.expense_requests), el cron la marca seen_in_ods', m1);
    const latido = await knex('analytics.cron_runs').where({ tenant_id: T, job_key: JOB }).first('status', 'note', 'error');
    // Escritas hace > 30 min y no vistas, AJENAS a la prueba (p. ej. una prueba visual en esta base): con ellas la alarma
    // DEBE sonar; sin ellas, el latido queda en verde. La prueba es correcta en una base limpia y en una usada.
    const ajenas = Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud', kepler_request_status: 'written' })
      .whereNotIn('id', ids).whereRaw(`kepler_request_at < now() - interval '30 minutes'`).count({ n: '*' }))[0].n);
    // [PGP.122.24] Lo mismo con las firmadas que la Suite no pudo escribir (rechazadas o atoradas), ajenas a la prueba.
    const frenadasAjenas = Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud' })
      .whereIn('status', ['aprobada', 'validada', 'revision']).whereNull('folio_solicitud').whereIn('kepler_request_status', ['rejected_by_kepler', 'stuck'])
      .whereNotIn('id', ids).count({ n: '*' }))[0].n);
    check(ajenas || frenadasAjenas
      ? latido?.status === 'error' && (ajenas ? /no aparecen en el ODS/ : /no pudo escribir en Kepler/).test(latido.error || '')
      : latido?.status === 'ok' && /vistas en el ODS/.test(latido.note || ''),
    ajenas || frenadasAjenas ? `el latido sale en ROJO: ${ajenas} escrita(s) sin ver en el ODS y ${frenadasAjenas} firmada(s) sin escribir, ajenas a la prueba`
      : 'el latido del cron queda en verde en analytics.cron_runs (lo ve db-health)', latido);

    // ── F ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— F. Firmada con el interruptor apagado: espera, y el cron la escribe al encender');
    // DS17: se PIDE por transferencia y todavía no hay referencia del banco (llega al pagar).
    const c2 = await pedir({ renglones: [{ concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 250.5 }], iva: 40.08, forma_pago: 'transferencia', forma_pago_detalle: null });
    await interruptor(false);
    const r2 = await firmar(c2.id);
    const v2 = await vale(c2.id);
    check(v2.forma_pago === 'transferencia' && v2.forma_pago_detalle === null, 'DS17: pedida por transferencia SIN referencia (llega al pagar): se acepta y se guarda «sin dato», no vacío', { forma: v2.forma_pago, detalle: v2.forma_pago_detalle });
    check(r2.status === 'validada' && r2.solicitud_kepler?.status === 'pending' && /interruptor/.test(r2.solicitud_kepler?.nota || ''),
      'la firma se guarda; Kepler espera y dice por qué (el interruptor)', r2.solicitud_kepler);
    check((await enKepler(v2.kepler_request_mark)).length === 0 && Number(v2.kepler_request_attempts) === 0, '… sin tocar Kepler y sin gastar intentos');
    const b2 = await intentos(c2.id);
    check(b2.length === 1 && b2[0].result === 'apagado' && b2[0].trigger === 'firma', 'la bitácora dice que no se intentó (apagado)', b2);
    const mApagada = await svc.ciclo();
    check(mApagada.intentados === 0 && Number((await vale(c2.id)).kepler_request_attempts) === 0, 'con la sucursal apagada el cron ni la toma (no ocupa el cupo de las demás ni gasta intentos)', mApagada);
    await interruptor(true);
    const m2 = await svc.ciclo();
    const v2b = await vale(c2.id);
    check(m2.intentados >= 1 && v2b.kepler_request_status === 'written' && v2b.folio_solicitud === '0990002',
      'al encender, el cron la escribe con el folio siguiente (0990002)', { m2, st: v2b.kepler_request_status, folio: v2b.folio_solicitud });
    check((await intentos(c2.id)).some((x) => x.trigger === 'cron' && x.result === 'escrito'), 'la bitácora: cron → escrito');
    const forma2 = (await k.query(`SELECT btrim(c90) AS c90 FROM md.kdm1 WHERE btrim(c26) = $1`, [v2.kepler_request_mark])).rows[0]?.c90;
    check(forma2 === '03', 'DS17: en Kepler va la forma (c90 = 03, transferencia); la referencia la pone el pago', forma2);

    // ── G ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— G. Kepler no responde: espera 5 min y el cron la escribe cuando vuelve');
    // Sin usuario ni clave en el texto (gitleaks): el puerto cerrado contesta antes de autenticar.
    process.env[`KEPLER_PUSH_URL_${SUC}`] = 'postgresql://127.0.0.1:1/kepler_apagado';
    const c3 = await pedir();
    const r3 = await firmar(c3.id);
    let v3 = await vale(c3.id);
    const espera = (await knex.raw(`SELECT round(extract(epoch FROM kepler_request_next_at - now()) / 60)::int AS min FROM finance.expense_proofs WHERE id = ?`, [c3.id])).rows[0].min;
    check(r3.solicitud_kepler?.status === 'retry' && Number(v3.kepler_request_attempts) === 1 && espera === 5 && /no responde/.test(v3.kepler_request_note || ''),
      'Kepler caído → retry, 1 intento, vuelve a intentar en 5 min y dice por qué', { st: r3.solicitud_kepler?.status, n: v3.kepler_request_attempts, espera, nota: v3.kepler_request_note });
    await svc.ciclo();
    v3 = await vale(c3.id);
    check(v3.kepler_request_status === 'retry' && Number(v3.kepler_request_attempts) === 1, 'el cron respeta la espera: no lo intenta antes', { st: v3.kepler_request_status, n: v3.kepler_request_attempts });
    process.env[`KEPLER_PUSH_URL_${SUC}`] = kep.url;
    await knex('finance.expense_proofs').where({ id: c3.id }).update({ kepler_request_next_at: knex.raw(`now() - interval '1 minute'`) });
    await svc.ciclo();
    v3 = await vale(c3.id);
    check(v3.kepler_request_status === 'written' && v3.folio_solicitud === '0990003' && Number(v3.kepler_request_attempts) === 2,
      'vencida la espera y de vuelta Kepler, el cron la escribe (0990003, 2 intentos)', { st: v3.kepler_request_status, folio: v3.folio_solicitud, n: v3.kepler_request_attempts });

    // ── H ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— H. Kepler rechaza (su catálogo ya no es el del ODS): rejected_by_kepler, sin reintento automático');
    const antesH = await contador();
    const c4 = await pedir({ renglones: [{ concepto: C_CAMBIO, proyecto: PROYECTO, departamento: DEPTO, importe: 80 }], iva: 0 });
    const r4 = await firmar(c4.id);
    let v4 = await vale(c4.id);
    check(r4.solicitud_kepler?.status === 'rejected_by_kepler' && /concepto Z99/.test(v4.kepler_request_note || ''),
      'rejected_by_kepler, y la nota dice qué concepto', { st: r4.solicitud_kepler?.status, nota: v4.kepler_request_note });
    check((await enKepler(v4.kepler_request_mark)).length === 0 && (await contador()) === antesH, '… sin escribir nada ni mover el contador');
    await svc.ciclo();
    v4 = await vale(c4.id);
    check(v4.kepler_request_status === 'rejected_by_kepler' && Number(v4.kepler_request_attempts) === 1, 'el cron no lo reintenta solo: lo reintenta una persona (COMPROBAR)');

    // ── J ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— J. El proceso muere DESPUÉS del commit de Kepler: el cron pregunta por la marca y no duplica');
    console.log('    (el error que sigue es el esperado: lo escribe escribirAlFirmar al morir)');
    const anotarReal = svc.anotar;
    let morir = true;
    svc.anotar = async function (...a) {
      if (morir) { morir = false; throw new Error('el proceso murió después del COMMIT de Kepler'); }
      return anotarReal.apply(this, a);
    };
    const c5 = await pedir();
    const r5 = await firmar(c5.id);
    delete svc.anotar;
    let v5 = await vale(c5.id);
    const k5 = await enKepler(v5.kepler_request_mark);
    check(r5.status === 'validada' && !r5.solicitud_kepler && v5.kepler_request_status === 'writing' && v5.folio_solicitud === null && k5.length === 1,
      'la firma quedó; Kepler SÍ la tiene; el vale quedó en writing, sin folio', { r5, st: v5.kepler_request_status, kepler: k5 });
    await svc.ciclo();
    check((await vale(c5.id)).kepler_request_status === 'writing', 'el cron no toca un writing reciente (podría seguir vivo)');
    await knex('finance.expense_proofs').where({ id: c5.id }).update({ kepler_request_at: knex.raw(`now() - interval '11 minutes'`) });
    const m5 = await svc.ciclo();
    v5 = await vale(c5.id);
    check(m5.huerfanos === 1 && v5.kepler_request_status === 'written' && v5.folio_solicitud === k5[0]?.c6 && /ya la tenía/.test(v5.kepler_request_note || ''),
      'a los 10 min es huérfano: el cron pregunta por la marca y adopta el folio de Kepler', { m5, st: v5.kepler_request_status, folio: v5.folio_solicitud, nota: v5.kepler_request_note });
    check((await enKepler(v5.kepler_request_mark)).length === 1, '… sin escribir una segunda');

    // ── K ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— K. Dos reintentos a la vez: una sola escritura (el reclamo es atómico)');
    const c6 = await pedir();
    await interruptor(false);
    await firmar(c6.id);
    await interruptor(true);
    await Promise.all([svc.reintentar(c6.id, 'Uno'), svc.reintentar(c6.id, 'Otro')]);
    const v6 = await vale(c6.id);
    const escritos6 = (await intentos(c6.id)).filter((x) => x.result === 'escrito');
    check((await enKepler(v6.kepler_request_mark)).length === 1 && escritos6.length === 1 && v6.kepler_request_status === 'written',
      'Kepler la tiene UNA vez y la bitácora dice un solo «escrito»', { kepler: (await enKepler(v6.kepler_request_mark)).length, escritos: escritos6.length, st: v6.kepler_request_status });

    // ── I ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— I. Tope diario del interruptor: se reintenta mañana a las 7, sin gastar intentos');
    const hechasHoy = Number((await k.query(`SELECT count(*)::int AS n FROM md.kdm1 WHERE btrim(c67) = 'SUITE' AND c68::date = $1::date`, [hoy])).rows[0].n);
    await interruptor(true, hechasHoy);
    const c7 = await pedir();
    const r7 = await firmar(c7.id);
    const v7 = await vale(c7.id);
    const cuando = (await knex.raw(`SELECT to_char(kepler_request_next_at AT TIME ZONE 'America/Mexico_City', 'YYYY-MM-DD HH24:MI') AS t FROM finance.expense_proofs WHERE id = ?`, [c7.id])).rows[0].t;
    check(r7.solicitud_kepler?.status === 'retry' && Number(v7.kepler_request_attempts) === 0 && cuando === `${diasDesde(hoy, 1)} 07:00` && /Tope diario/.test(v7.kepler_request_note || ''),
      `tope de ${hechasHoy} alcanzado → retry mañana 07:00, 0 intentos`, { st: r7.solicitud_kepler?.status, n: v7.kepler_request_attempts, cuando, nota: v7.kepler_request_note });
    check((await enKepler(v7.kepler_request_mark)).length === 0, '… y Kepler no la tiene');

    // ── L ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— L. Lo que encontró la revisión independiente del PR');
    await interruptor(true); // tope 100: la I lo dejó al límite
    const estatusDe = async (fn) => { try { await fn(); return 200; } catch (e) { return typeof e.getStatus === 'function' ? e.getStatus() : (e.code || e.message); } };
    // a) la puerta: con la sucursal cerrada no se pide (409), la misma regla que la pestaña
    await interruptor(false);
    check(await estatusDe(() => svc.crear(pantalla(), PIDE)) === 409, 'puerta cerrada → 409 al pedir, también por API');
    await interruptor(true);
    // b) una fecha imposible es un 400 con su motivo, no un 500
    check(await estatusDe(() => svc.crear(pantalla({ comprobante: { tipo: 'ticket', folio: '1', fecha: '2026-02-30', uuid: null } }), PIDE)) === 400, 'fecha imposible (2026-02-30) → 400');
    // c) idempotencia: la misma solicitud otra vez (la respuesta se perdió) devuelve la misma
    const idCli = '7a1c0de0-0000-4000-8000-0000000c0de1';
    const p1 = await svc.crear(pantalla({ id_cliente: idCli }), PIDE); ids.push(p1.id);
    const p2 = await svc.crear(pantalla({ id_cliente: idCli }), PIDE);
    const conEseId = Number((await knex('finance.expense_proofs').where({ id: idCli }).count({ n: '*' }))[0].n);
    check(p1.id === idCli && p2.id === idCli && conEseId === 1, 'mandarla dos veces con el mismo id → la misma solicitud, una sola', { p1: p1.id, p2: p2.id, conEseId });
    // d) la factura del SAT: verificada, única, y respalda la firma sin foto
    const UUID_OK = '6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6a7b';
    await knex.raw(`INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, tipo_comprobante, emisor_rfc, subtotal, total_trasladados, total, estatus_sat, fecha, serie, folio)
      VALUES (?, ?, 'recibidas', 'I', 'XAXX010101000', 100, 16, 116, 'vigente', ?::timestamptz, 'F', '393')`, [T, UUID_OK, `${ayer}T12:00:00-06:00`]);
    cfdisSembrados.push(UUID_OK);
    const conSat = { comprobante: { tipo: 'cfdi', folio: 'F-393', fecha: ayer, uuid: UUID_OK }, files: [] };
    const cS = await pedir(conSat);
    check((await vale(cS.id)).cfdi_uuid === UUID_OK, 'con la factura del SAT verificada no hace falta foto: se guarda su UUID');
    await no(conSat, /ya respalda otro vale/, 'la misma factura del SAT no respalda dos vales');
    await no({ comprobante: { tipo: 'cfdi', folio: 'X', fecha: ayer, uuid: '00000000-0000-4000-8000-000000000000' }, files: [] }, /no está entre las recibidas/, '⛔ un UUID inventado → 400: no está entre las facturas recibidas del SAT');
    await no({ ...conSat, renglones: [{ concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 500 }], iva: 80 }, /es por \$116/, '⛔ la factura es por otro total → 400');
    // d2) [PGP.226] la norma fiscal del CFDI: una S01 sin decisión no respalda el gasto (400, nada escrito); decidida
    //     «se usa», la misma sí. Guardada en MAYÚSCULAS, como las recibidas de prod; la pantalla manda minúsculas.
    const UUID_S01 = '6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6a7c';
    await knex.raw(`INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, tipo_comprobante, emisor_rfc, receptor_uso_cfdi, receptor_regimen, subtotal, total_trasladados, total, estatus_sat, fecha, serie, folio)
      VALUES (?, ?, 'recibidas', 'I', 'XAXX010101000', 'S01', '612', 100, 16, 116, 'vigente', ?::timestamptz, 'F', '394')`, [T, UUID_S01.toUpperCase(), `${ayer}T12:00:00-06:00`]);
    cfdisSembrados.push(UUID_S01.toUpperCase());
    decisionesSembradas.push(UUID_S01);
    const conS01 = { comprobante: { tipo: 'cfdi', folio: 'F-394', fecha: ayer, uuid: UUID_S01 }, files: [] };
    const valesAntesS01 = Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud' }).count({ n: '*' }))[0].n);
    await no(conS01, /La factura 6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6a7c no sirve para el gasto: Uso S01 \(sin efectos fiscales\): necesita la autorización de Administración o Contabilidad \(se decide en Finanzas › Facturas fuera de norma\)/,
      '⛔ [PGP.226] una S01 sin decisión → 400: dice por qué y dónde se decide');
    check(Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud' }).count({ n: '*' }))[0].n) === valesAntesS01, '… y no se escribió ningún vale');
    await knex('finance.cfdi_norm_authorizations').insert({ tenant_id: T, cfdi_uuid: UUID_S01, norm_rule: 'sin_efectos_fiscales', decision: 'se_usa',
      reason: 'decisión de prueba de la solicitud', created_by: 'conta.prueba', updated_by: 'conta.prueba' });
    const cS01 = await pedir(conS01);
    check((await vale(cS01.id)).cfdi_uuid === UUID_S01, '⭐ [PGP.226] decidida «se usa» (Administración o Contabilidad), la misma S01 ya respalda el gasto');
    const rS = await firmar(cS.id);
    check(rS.status === 'validada' && rS.solicitud_kepler?.status === 'written', 'la factura del SAT respalda la firma (sin foto) y se escribe en Kepler', rS);
    // e) rechazar: antes de escribirse queda cancelled (no se escribe); ya escrita → 409 (se cancela en Kepler, DS8)
    const cR = await pedir();
    await interruptor(false); await firmar(cR.id); await interruptor(true);
    await proofs.reject(cR.id, FIRMA.full_name, 'ya no se necesita', FIRMA);
    const vR = await vale(cR.id);
    check(vR.status === 'rechazada' && vR.kepler_request_status === 'cancelled', 'rechazarla antes de escribirse la deja cancelled', { st: vR.status, k: vR.kepler_request_status });
    await svc.ciclo();
    check((await enKepler(vR.kepler_request_mark)).length === 0 && (await vale(cR.id)).kepler_request_status === 'cancelled', '… y el cron ya no la escribe');
    check(await estatusDe(() => proofs.reject(c1.id, FIRMA.full_name, 'no', FIRMA)) === 409, 'rechazar una YA escrita en Kepler → 409: se cancela allá primero (DS8)');
    // f) firmada que pasa a «revision» (subió su factura) se escribe igual: la escritura cuelga de la firma
    const cV = await pedir();
    await interruptor(false); await firmar(cV.id);
    await knex('finance.expense_proofs').where({ id: cV.id }).update({ status: 'revision' });
    await interruptor(true);
    await svc.ciclo();
    check((await vale(cV.id)).kepler_request_status === 'written', 'en «revision» (ya firmada) se escribe igual');
    // g) «Capturas sin folio» no la ofrece y «Ligar» la rechaza
    const cL = await pedir();
    const sinF = await proofs.sinFolio({ limit: 500 });
    check(!sinF.rows.some((r) => r.id === cL.id), '«Capturas sin folio» no ofrece una solicitud nacida en la Suite');
    check(await estatusDe(() => proofs.match(cL.id, '0000123')) === 409, '«Ligar» una solicitud de la Suite → 409: su folio lo pone Kepler');
    // h) la pastilla de Aprobación (la lectura de PGP.79) trae cómo va su escritura
    const pk = await new AutorizacionKeplerLecturaService(tk, ctx).porVales([cL.id, c1.id]);
    check(pk[cL.id]?.nace_en_la_suite?.status === 'pending' && pk[c1.id]?.nace_en_la_suite?.status === 'seen_in_ods', 'la lectura de Aprobación trae el estado de la escritura de cada solicitud de la Suite', pk);
    // i) lo que se escribe, para quien firma
    const det = await svc.detalle(cL.id);
    check(det.renglones.length === 1 && det.renglones[0].cuenta === '602-008' && det.total === 116 && det.iva === 16, 'el detalle para quien firma: renglón con su cuenta, IVA y total', det);
    // j) en duda sin poder preguntar: no se reintenta a ciegas y el latido sale en ROJO
    await interruptor(false); await firmar(cL.id); await interruptor(true);
    await knex('finance.expense_proofs').where({ id: cL.id }).update({ kepler_request_status: 'in_doubt', kepler_request_next_at: null });
    process.env[`KEPLER_PUSH_URL_${SUC}`] = 'postgresql://127.0.0.1:1/kepler_apagado';
    const mDuda = await svc.ciclo();
    const lat2 = await knex('analytics.cron_runs').where({ tenant_id: T, job_key: JOB }).first('status', 'error');
    check(mDuda.en_duda === 1 && lat2?.status === 'error' && /EN DUDA/.test(lat2.error || '') && (await vale(cL.id)).kepler_request_status === 'in_doubt',
      'en duda sin poder preguntar: no se reintenta y el latido sale en rojo', { mDuda, lat2 });
    process.env[`KEPLER_PUSH_URL_${SUC}`] = kep.url;
    await knex('finance.expense_proofs').where({ id: cL.id }).update({ kepler_request_next_at: knex.raw(`now() - interval '1 minute'`) });
    await svc.ciclo();
    check((await vale(cL.id)).kepler_request_status === 'written', 'de vuelta Kepler: pregunta por la marca (no está) y la escribe');

    // ── M ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— M. S.17: la base sale de los almacenes de quien pide; el plazo y la información de pago');
    await interruptor(true);
    // a) la base (DS27): una → esa; otra que no es suya → 403 al pedir Y al leer; sin almacén en su ficha → ninguna
    alcance.dim = { mode: 'own', values: [SUC], resolvable: true };
    const ab1 = await svc.abiertas();
    check(ab1.sucursales.length === 1 && ab1.sucursales[0] === SUC && ab1.alcance === 'una', 'con un solo almacén: «abiertas» da sólo el suyo, y dice «una»', ab1);
    const cBase = await pedir();
    check(cBase.status === 'recibida', 'con un solo almacén, pedir en el suyo pasa');
    alcance.dim = { mode: 'listed', values: ['03', '07'], resolvable: true };
    check(await estatusDe(() => svc.crear(pantalla(), PIDE)) === 403, '⛔ pedir en una base que no es de sus almacenes → 403 (por API también)');
    check(await estatusDe(() => svc.catalogo(SUC)) === 403 && await estatusDe(() => svc.precarga(SUC, ACR)) === 403 && await estatusDe(() => svc.disponibilidad(SUC)) === 403,
      '⛔ … y leer el catálogo, el hábito o la puerta de esa base → 403');
    const ab2 = await svc.abiertas();
    check(!ab2.sucursales.includes(SUC) && ab2.alcance === 'varias', 'con varios almacenes: «abiertas» no ofrece una base ajena', ab2);
    alcance.dim = { mode: 'own', values: [], resolvable: false };
    const ab3 = await svc.abiertas();
    let msg = '';
    try { await svc.crear(pantalla(), PIDE); } catch (e) { msg = String(e.message); }
    check(ab3.sucursales.length === 0 && ab3.alcance === 'sin_almacen' && /Sistemas/.test(msg), '⛔ sin almacén en su ficha: ninguna base (nunca las nueve) y el 403 dice que lo arregla Sistemas', { ab3, msg });
    alcance.dim = { mode: 'all', values: [], resolvable: true };
    const ab4 = await svc.abiertas();
    check(ab4.sucursales.includes(SUC) && ab4.alcance === 'todas', 'con todas: la base abierta se ofrece', ab4);

    // b) el plazo (DS30): de los días de crédito de Kepler; si no tiene, de su última solicitud; viaja como fecha de pago
    const ACR_D = 'GZPRU2';
    const ACR_H = 'GZPRU3';
    await sembrar('kdxd', [
      { sucursal: SUC, c1: SUC, c2: ACR_D, c3: 'ACREEDOR A CREDITO PGP122', c10: 'XAXX010101000', c11: 'pagos@acreedor-prueba.com.mx', c16: 15 },
      { sucursal: SUC, c1: SUC, c2: ACR_H, c3: 'ACREEDOR DE HABITO PGP122', c10: 'XAXX010101000', c11: 'no es un correo' },
    ]);
    const hace20 = diasDesde(hoy, -20);
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989998', c9: hace20, c18: diasDesde(hace20, 7), c10: ACR_H, c16: 70, c43: 'A', c48: 'ANA', c67: '01ANA', c68: hace20, c69: '10:00' }]);
    const preD = await svc.precarga(SUC, ACR_D);
    check(preD.plazo?.dias === 15 && preD.plazo.fuente === 'catalogo', 'plazo: los 15 días de crédito del catálogo de Kepler (kdxd.c16)', preD.plazo);
    check(preD.pago?.correo === 'pagos@acreedor-prueba.com.mx' && preD.pago.fuente_correo === 'catalogo' && preD.pago.cuenta === null,
      'información de pago: el correo del catálogo de Kepler (kdxd.c11); la cuenta, ninguna (no está en ningún catálogo)', preD.pago);
    const preH = await svc.precarga(SUC, ACR_H);
    check(preH.plazo?.dias === 7 && preH.plazo.fuente === 'habito', 'plazo: sin días en Kepler, el de su última solicitud (fecha de pago − fecha = 7)', preH.plazo);
    check(preH.pago === null, '⛔ un «correo» de Kepler que no tiene forma de correo no se propone', preH.pago);
    const enQuince = diasDesde(hoy, 15);
    const cPlazo = await pedir({ necesita_para: enQuince });
    check((await vale(cPlazo.id)).needed_by != null && (await svc.detalle(cPlazo.id)).necesita_para === enQuince, 'la fecha de pago del plazo se guarda y quien firma la ve', enQuince);

    // c) la información de pago (DS31): se valida su forma, se guarda limpia y la ve quien firma; la siguiente la propone
    const CLABE = '012180001234567899';
    const cPago = await pedir({ pago: { cuenta: '0121 8000 1234 5678 99', banco: ' BBVA ', correo: ' pagos@acreedor-prueba.com.mx ' } });
    const vPago = await vale(cPago.id);
    check(vPago.payee_account === CLABE && vPago.payee_bank === 'BBVA' && vPago.payee_email === 'pagos@acreedor-prueba.com.mx',
      'la CLABE se guarda sólo con dígitos, y el banco y el correo sin espacios', { a: vPago.payee_account, b: vPago.payee_bank, c: vPago.payee_email });
    const dPago = await svc.detalle(cPago.id);
    check(dPago.pago?.cuenta === CLABE && dPago.pago?.correo === 'pagos@acreedor-prueba.com.mx', 'quien firma ve a dónde se paga y a quién se manda el comprobante', dPago.pago);
    const preP = await svc.precarga(SUC, ACR);
    check(preP.pago?.cuenta === CLABE && preP.pago.fuente_cuenta === 'habito' && preP.pago.fuente_correo === 'habito', 'la siguiente solicitud al mismo acreedor la propone «como la última vez»', preP.pago);
    const cVacio = await pedir({ pago: { cuenta: ' ', banco: '', correo: '' } });
    const vVacio = await vale(cVacio.id);
    check(vVacio.payee_account === null && vVacio.payee_bank === null && vVacio.payee_email === null, 'una información de pago vacía no guarda nada (ni cadenas vacías)');
    await no({ pago: { cuenta: '012180001234567890' } }, /dígito de control/, '⛔ una CLABE con el dígito de control mal → 400');
    await no({ pago: { correo: 'pagos@acreedor' } }, /no es un correo/, '⛔ un correo sin dominio → 400');
    await no({ pago: { cuenta: '12345' } }, /dígitos/, '⛔ una cuenta de 5 dígitos → 400');

    // ── N ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— N. R1 (anexo S §16): el lazo DESPUÉS de escribir — cancelada en Kepler, huérfanas y el contador');
    alcance.dim = { mode: 'all', values: [], resolvable: true };
    await interruptor(true);
    const latidoError = async () => (await knex('analytics.cron_runs').where({ tenant_id: T, job_key: JOB }).first('status', 'error')) || {};
    // a) cancelada en Kepler → el vale lo sabe, la alarma suena mientras siga firmado, y rechazarlo la apaga
    const cN = await pedir();
    const rN = await firmar(cN.id);
    const vN = await vale(cN.id);
    check(rN.solicitud_kepler?.status === 'written' && !!vN.folio_solicitud, 'una solicitud firmada y escrita en Kepler, con su folio', rN.solicitud_kepler);
    const mN0 = await svc.ciclo();
    check((await vale(cN.id)).kepler_request_status === 'written' && mN0.canceladas_en_kepler === 0, 'mientras el ODS no la ve cancelada, nada cambia', mN0);
    // Kepler, al cancelar, pone c43 = C, c16 = c42 = 0 y REESCRIBE c67 con el usuario que cancela (ya no dice SUITE)
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: vN.folio_solicitud, c9: hoy, c10: ACR, c16: 0, c26: vN.kepler_request_mark, c43: 'C', c48: 'APRUEBA', c67: '05FINANZAS', c68: hoy, c69: '11:00' }]);
    const mN1 = await svc.ciclo();
    const vN1 = await vale(cN.id);
    check(mN1.canceladas_en_kepler === 1 && vN1.kepler_request_status === 'cancelled' && /Se canceló en Kepler/.test(vN1.kepler_request_note || '') && vN1.status === 'validada',
      'el cron ve la C: el vale queda «cancelled» con su nota y SIGUE firmado (no se rechaza solo: pudo pagarse ya)', { m: mN1.canceladas_en_kepler, st: vN1.kepler_request_status, nota: vN1.kepler_request_note, status: vN1.status });
    const latN1 = await latidoError();
    check(mN1.canceladas_firmadas >= 1 && latN1.status === 'error' && /CANCELADAS en Kepler/.test(latN1.error || ''), 'la alarma suena: latido en ROJO mientras el vale siga firmado', { m: mN1.canceladas_firmadas, latN1 });
    const mN2 = await svc.ciclo();
    check(mN2.canceladas_en_kepler === 0 && mN2.canceladas_firmadas === mN1.canceladas_firmadas, 'la siguiente pasada no la vuelve a contar como nueva, pero la alarma sigue', mN2);
    await proofs.reject(cN.id, FIRMA.full_name, 'se canceló en Kepler', FIRMA);
    const vN3 = await vale(cN.id);
    check(vN3.status === 'rechazada' && vN3.kepler_request_status === 'cancelled' && /Se canceló en Kepler/.test(vN3.kepler_request_note || ''),
      'rechazarla en la Suite ya se puede (no 409) y no le reescribe la nota a «antes de escribirse»', { status: vN3.status, nota: vN3.kepler_request_note });
    const mN3 = await svc.ciclo();
    check(mN3.canceladas_firmadas === mN1.canceladas_firmadas - 1, 'rechazada, deja de sonar por ella', { antes: mN1.canceladas_firmadas, ahora: mN3.canceladas_firmadas });
    // b) huérfana: una X-A-15 con la marca de la Suite que ningún vale reclama; PGP.79 (c67 SUITE, sin marca) no cuenta
    const sinVale0 = mN3.sin_vale_en_kepler;
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989990', c9: hoy, c10: ACR, c16: 50, c26: '', c43: 'A', c48: 'ANA', c67: 'SUITE', c68: hoy, c69: '09:00' }]);
    const mN4 = await svc.ciclo();
    check(mN4.sin_vale_en_kepler === sinVale0, 'una autorizada por PGP.79 (c67 = SUITE, sin la marca SG) NO es huérfana', { antes: sinVale0, ahora: mN4.sin_vale_en_kepler });
    const MARCA_H = 'SUITE SG-0F0F0F0F';
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989991', c9: hoy, c10: ACR, c16: 50, c26: MARCA_H, c43: 'C', c48: 'ANA', c67: '05FINANZAS', c68: hoy, c69: '09:30' }]);
    const mN5 = await svc.ciclo();
    const latN5 = await latidoError();
    check(mN5.sin_vale_en_kepler === sinVale0 + 1 && latN5.status === 'error' && (latN5.error || '').includes(MARCA_H),
      'una con la marca SG y sin vale (aunque Kepler ya le reescribió c67 al cancelarla) → latido en ROJO con su marca', { antes: sinVale0, ahora: mN5.sin_vale_en_kepler, latN5 });
    // c) el contador: atrasado (c4 ≤ último folio) → ROJO; de vuelta → no suena
    const c4Antes = await contador();
    const maxK = Number((await k.query(`SELECT max(c6::int)::int AS m FROM md.kdm1 WHERE c1 = $1 AND c2 = 'X' AND c3 = 'A' AND c4 = 15 AND c5 = 1 AND c6 ~ '^[0-9]+$'`, [SUC])).rows[0].m);
    const mN6 = await svc.ciclo();
    check(!mN6.contadores_atrasados.includes(SUC), `con el contador sano (c4 ${c4Antes}, último ${maxK}) no suena`, mN6.contadores_atrasados);
    try {
      await k.query(`UPDATE md.sqliov SET c4 = $2 WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1501.${SUC}`, String(maxK)]);
      const mN7 = await svc.ciclo();
      const latN7 = await latidoError();
      check(mN7.contadores_atrasados.includes(SUC) && /ATRASADO/.test(latN7.error || ''), `contador atrasado (c4 = ${maxK} = último folio) → latido en ROJO`, { m: mN7.contadores_atrasados, latN7 });
    } finally {
      await k.query(`UPDATE md.sqliov SET c4 = $2 WHERE c1 = $1 AND c2 = 0 AND c3 = 0`, [`KFXA1501.${SUC}`, c4Antes]);
    }
    check(await contador() === c4Antes, 'el contador del Kepler de prueba quedó como estaba', await contador());

    // d) R14: el concepto que aquí va a OTRO rubro que en CEDIS (el 074 a caja en 01/06/07/08) no se pide; el mismo
    //    código con otro nombre es otro concepto (el 246) y sí entra
    const C_RUBRO = '9R4'; const C_HOMONIMO = '9R5';
    await sembrar('kdco', [
      { sucursal: SUC, c1: C_RUBRO, c2: 'CAPITAN DE PRUEBA R14.', c3: '102' },
      { sucursal: '00', c1: C_RUBRO, c2: 'CAPITAN DE PRUEBA R14.', c3: '606-014' },
      { sucursal: SUC, c1: C_HOMONIMO, c2: 'DEGUSTACION PRUEBA R14', c3: '606-006' },
      { sucursal: '00', c1: C_HOMONIMO, c2: 'TRASPASO PRUEBA R14', c3: '515-002' },
    ]);
    await k.query(`INSERT INTO md.kdco (c1, c2, c3) VALUES ($1, 'CAPITAN DE PRUEBA R14.', '102'), ($2, 'DEGUSTACION PRUEBA R14', '606-006')`, [C_RUBRO, C_HOMONIMO]);
    const catR = await svc.catalogo(SUC);
    const cR14 = catR.conceptos.find((x) => x.codigo === C_RUBRO);
    const cHom = catR.conceptos.find((x) => x.codigo === C_HOMONIMO);
    check(/102/.test(cR14?.distinto_de_cedis || '') && /606-014/.test(cR14?.distinto_de_cedis || '') && /Contabilidad/.test(cR14?.distinto_de_cedis || ''),
      'R14: el catálogo marca el concepto que aquí va a caja (102) y en CEDIS a gasto (606-014), con las dos cuentas y quién lo corrige', cR14);
    check(cHom && !cHom.distinto_de_cedis, 'R14: el mismo código con OTRO nombre en CEDIS es otro concepto: no se marca', cHom);
    await no({ renglones: [{ concepto: C_RUBRO, proyecto: PROYECTO, departamento: DEPTO, importe: 100 }] }, /CEDIS/, '⛔ R14: pedir con el concepto que va a otro rubro que en CEDIS → 400');
    const cHomOk = await pedir({ renglones: [{ concepto: C_HOMONIMO, proyecto: PROYECTO, departamento: DEPTO, importe: 100 }] });
    check(!!cHomOk.id, 'R14: con el homónimo (otro concepto) sí se pide', cHomOk.id);
    await k.query(`DELETE FROM md.kdco WHERE c1 = ANY($1::text[])`, [[C_RUBRO, C_HOMONIMO]]);

    // ── O · [PGP.122.6] «Cancela sol gasto» desde la Suite: la que se capturó en Kepler ─────────────────────────
    console.log('\n— O. [PGP.122.6] Cancela sol gasto: la capturada en Kepler (interruptor, tope, bitácora y su vale)');
    if (!(await knex.schema.withSchema('commercial').hasColumn('purchase_order_cancellations', 'solicitud_folio'))) {
      noMedido('falta la migración 20261119113518 (PGP.122.6) en esta base: el bloque O no se mide');
    } else {
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      const est = async (fn) => { try { await fn(); return 200; } catch (e) { return typeof e.getStatus === 'function' ? e.getStatus() : (e.code || e.message); } };
      const TIPO_C = 'cancela_solicitud_gasto';
      const FO = '0989500';
      const FO2 = '0989501';
      const MOTIVO = 'Prueba PGP.122.6: se pidió dos veces';
      // Lo que kepler_push ya tiene en los 9 servidores (PQ.110): UPDATE de las columnas que toca cancelar.
      await k.query(`GRANT UPDATE (c14, c16, c42, c43, c67, c68, c69) ON md.kdm1 TO ${ROL}`);
      // [PGP.122.8] Y el borrado de sus renglones, como prod (ops/prod/kepler-grants/pgp1228_cancelar_solicitud_kdm6.sql).
      // Faltaba desde el 2026-11-20: la sección daba «permission denied for table kdm6» y el job informativo no lo gritó.
      await k.query(`GRANT DELETE ON md.kdm6 TO ${ROL}`);
      const comunK ={ c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c7: 'PESOS', c9: hoy, c10: ACR, c17: '0', c31: 'Sol', c40: 1, c63: 'XA1501-', c67: '05ANA', c68: hoy, c69: '09:00' };
      await insertarKdm1(k, { ...comunK, c6: FO, c16: 300, c42: 300, c43: 'A', c24: 'CAPTURADA EN KEPLER' });
      await insertarKdm1(k, { ...comunK, c6: FO2, c16: 80, c42: 80, c43: 'N', c24: 'OTRA CAPTURADA EN KEPLER' });
      const enK = async (folio) => (await k.query(`SELECT btrim(c43) c43, c16::text c16, c42::text c42, btrim(c67) c67 FROM md.kdm1 WHERE c1 = $1 AND c4 = 15 AND btrim(c6) = $2`, [SUC, folio])).rows[0];
      // El vale de la Suite que comprueba esa solicitud (capturado sobre el folio de Kepler, no nacido en la Suite).
      const [vo] = await knex('finance.expense_proofs').insert({
        tenant_id: T, solicitante: 'prueba pgp1226', proveedor: 'prueba pgp1226', sucursal: SUC, folio_solicitud: FO, importe: 300,
        status: 'validada', files: JSON.stringify([ARCHIVO]), clasificacion: 'fiscal', forma_pago: 'transferencia', created_by: 'captura_prueba',
      }).returning('id');
      const voId = vo.id ?? vo;
      ids.push(voId);
      const swC0 = await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO_C }).first();
      check(!!swC0 && swC0.encendida === false && Number(swC0.tope_dia) === 1, 'la migración sembró el interruptor cancela_solicitud_gasto de la 05 APAGADO, con tope 1', swC0);
      const swC = (encendida, tope_dia = 1) => knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO_C }).update({ encendida, tope_dia, updated_at: knex.fn.now() });
      const bitacora = () => knex('commercial.purchase_order_cancellations').where({ tenant_id: T, sucursal: SUC, document_type: 'solicitud_gasto' }).whereIn('solicitud_folio', [FO, FO2]);
      try {
        await swC(false);
        check(!(await svc.cancelacionDisponible()).sucursales.includes(SUC), 'apagado: la 05 no se ofrece para cancelar');
        check(await est(() => svc.cancelarSolicitudKepler(SUC, FO, MOTIVO, FIRMA.full_name)) === 503 && (await enK(FO)).c43 === 'A', '⛔ apagado → 503 y Kepler intacto');
        await swC(true, 1);
        check((await svc.cancelacionDisponible()).sucursales.includes(SUC), 'encendido: la 05 se ofrece');
        check(await est(() => svc.cancelarSolicitudKepler(SUC, FO, 'corto', FIRMA.full_name)) === 400, '⛔ motivo de menos de 10 caracteres → 400');
        check(await est(() => svc.cancelarSolicitudKepler(SUC, 'abc', MOTIVO, FIRMA.full_name)) === 400, '⛔ folio que no es número → 400');
        // El payload de la pantalla: sucursal, el folio como se ve (sin ceros) y el motivo.
        const r = await svc.cancelarSolicitudKepler(SUC, '989500', MOTIVO, FIRMA.full_name);
        const kFO = await enK(FO);
        check(r.estado === 'cancelada' && r.folio === FO && r.vales_cerrados === 1, 'cancelada, con el folio completo y su vale cerrado', r);
        check(kFO.c43 === 'C' && kFO.c16 === '0.00' && kFO.c42 === '0.00' && kFO.c67 === 'SUITE', 'en Kepler: C, total y saldo en 0, cancela SUITE', kFO);
        const vO = await knex('finance.expense_proofs').where({ id: voId }).first('status', 'motivo_rechazo', 'revision_nota');
        check(vO.status === 'rechazada' && vO.motivo_rechazo.includes(MOTIVO) && vO.revision_nota.includes(FIRMA.full_name), 'el vale ligado quedó rechazado con el motivo y quién', vO);
        const b = await bitacora().where({ solicitud_folio: FO }).first();
        const orig = typeof b?.kepler_original === 'string' ? JSON.parse(b.kepler_original) : b?.kepler_original;
        check(b && b.estado === 'cancelada' && b.motivo === MOTIVO && b.proof_id === voId && b.created_by_username === 'firmante_prueba' && orig?.estado === 'A' && orig?.total === '300.00' && orig?.capturista === '05ANA',
          'la bitácora: cancelada, motivo, su vale, quién, y la foto de Kepler de antes (A, $300, 05ANA)', b);
        check(await est(() => svc.cancelarSolicitudKepler(SUC, FO, MOTIVO, FIRMA.full_name)) === 409, '⛔ otra vez la misma → 409 (ya se canceló desde la Suite)');
        check(await est(() => svc.cancelarSolicitudKepler(SUC, FO2, MOTIVO, FIRMA.full_name)) === 503 && (await enK(FO2)).c43 === 'N', '⛔ tope 1 por día: la segunda → 503 y Kepler intacto');
        await swC(true, 5);
        // ⛔ Kepler no la deja (con gasto vivo): queda en la bitácora como rechazada, con su motivo; nada se escribe.
        await insertarKdm1(k, { ...comunK, c4: 10, c6: '0989700', c16: 80, c43: 'A', c37: 15, c38: 1, c39: FO2 });
        const r2 = await svc.cancelarSolicitudKepler(SUC, FO2, MOTIVO, FIRMA.full_name);
        const b2 = await bitacora().where({ solicitud_folio: FO2 }).first();
        check(r2.estado === 'rechazada' && /0989700/.test(r2.rechazo || '') && (await enK(FO2)).c43 === 'N' && b2?.estado === 'rechazada' && /0989700/.test(b2?.rechazo || ''),
          'con gasto vivo: rechazada, dice cuál, Kepler intacto y la bitácora guarda el intento', { r2, b2: b2 && { estado: b2.estado, rechazo: b2.rechazo } });
        await k.query(`DELETE FROM md.kdm1 WHERE c1 = $1 AND c4 = 10 AND c6 = '0989700'`, [SUC]);
      } finally {
        await knex('commercial.purchase_order_cancellations').where({ tenant_id: T, sucursal: SUC, document_type: 'solicitud_gasto' }).whereIn('solicitud_folio', [FO, FO2]).del()
          .catch((e) => console.log(`  ! limpieza O: ${e.message}`));
        if (swC0) await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO_C })
          .update({ encendida: swC0.encendida, tope_dia: swC0.tope_dia, nota: swC0.nota, updated_at: swC0.updated_at }).catch((e) => console.log(`  ! limpieza O: ${e.message}`));
      }
    }

    // ── P · [PGP.122.17] La compra de un activo: su propio formulario (anexo S §20) ──────────────────────────────
    console.log('\n— P. [PGP.122.17] La compra de un activo: qué es, cuántos y dónde; con $5,000 o menos por unidad es gasto');
    if (!(await knex.schema.withSchema('finance').hasColumn('expense_proof_lines', 'asset_description'))) {
      sinMedir = 'falta la migración 20261122002332 (PGP.122.17) en esta base: el bloque P no se mide';
      console.log(`  ⓘ ${sinMedir}`);
    } else {
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      await interruptor(true, 100);
      const lineas = (id) => knex('finance.expense_proof_lines').where({ proof_id: id }).orderBy('line_no')
        .select('concept_code', 'account', knex.raw('amount::float8 AS amount'), 'asset_description', 'asset_quantity', 'asset_location');
      const ACT = (activo, importe = 9000) => ({ concepto: C_ACTIVO, proyecto: PROYECTO, departamento: DEPTO, importe, ...(activo === undefined ? {} : { activo }) });
      const GASTO = { concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 100 };
      const ticket = (folio) => ({ comprobante: { tipo: 'ticket', folio, fecha: ayer, uuid: null }, lectura: null });

      // El payload de la pantalla (`enviar()`): el renglón de gasto sin `activo`; el de activo con lo capturado, tal cual.
      const cA = await pedir({
        renglones: [GASTO, ACT({ tipo: 'bien', descripcion: '  PC verificador de precio, marca X, modelo Y  ', cantidad: 1, lugar: 'Piso de venta' })],
        iva: 1456, ...ticket('1717'),
      });
      check(cA.status === 'recibida' && cA.total === 10556, 'con un renglón de activo se pide: por firmar, total $10,556 (9,100 + IVA 1,456)', cA);
      const lA = await lineas(cA.id);
      check(lA.length === 2 && lA[0].concept_code === C_GASTO && lA[0].asset_description === null && lA[0].asset_quantity === null && lA[0].asset_location === null,
        'el renglón de gasto no guarda nada de activo', lA[0]);
      check(lA[1]?.concept_code === C_ACTIVO && lA[1].account === SUB_ACTIVO && lA[1].amount === 9000
        && lA[1].asset_description === 'PC verificador de precio, marca X, modelo Y' && lA[1].asset_quantity === 1 && lA[1].asset_location === 'Piso de venta',
        'el renglón de activo: cuenta 150, qué es (sin espacios de más), cuántos y dónde', lA[1]);
      // Lo que lee quien firma (`GET …/:id/detalle`, Aprobación): el activo del renglón, y nada en el de gasto.
      const dA = await svc.detalle(cA.id);
      check(dA.renglones[0]?.activo === null
        && JSON.stringify(dA.renglones[1]?.activo) === JSON.stringify({ descripcion: 'PC verificador de precio, marca X, modelo Y', cantidad: 1, lugar: 'Piso de venta' }),
        'el detalle para quien firma trae el activo del renglón (y null en el de gasto)', dA.renglones);

      // DS55: tres sillas son tres activos; un renglón con cuántos = 3, y la regla de los $5,000 es por unidad.
      const c3 = await pedir({ renglones: [ACT({ tipo: 'bien', descripcion: 'Silla ejecutiva, marca X', cantidad: 3, lugar: '  ' }, 18000)], iva: 2880, ...ticket('1718') });
      const l3 = await lineas(c3.id);
      check(l3.length === 1 && l3[0].asset_quantity === 3 && l3[0].asset_location === null && l3[0].amount === 18000,
        'DS55: tres sillas de $6,000 = un renglón con cuántos 3 (un lugar en blanco se guarda como nada)', l3);

      // Un renglón de GASTO que trae datos de activo (una pantalla vieja, otro cliente) no los guarda: decide la cuenta.
      const cG = await pedir({ renglones: [{ ...GASTO, activo: { tipo: 'bien', descripcion: 'NO SE GUARDA', cantidad: 1, lugar: 'X' } }], ...ticket('1719') });
      const lG = await lineas(cG.id);
      check(lG.length === 1 && lG[0].asset_description === null && lG[0].asset_quantity === null && lG[0].asset_location === null,
        'un renglón de gasto con datos de activo no los guarda: lo decide la cuenta del concepto, no lo que mande el cliente', lG);

      // ⛔ Lo que no se puede pedir: 400 con su motivo, y nada escrito.
      const antesP = await cuantas();
      await no({ renglones: [ACT(undefined)] }, /renglón 1, di si compras un bien nuevo o es una reparación/, '⛔ activo sin decir si es un bien nuevo → 400');
      await no({ renglones: [ACT({ tipo: 'gasto', descripcion: '', cantidad: 1 })] }, /reparación, refacción o consumible es gasto, no activo: elige un concepto de gasto/,
        '⛔ «reparación, refacción o consumible» con un concepto de activo → 400: es gasto');
      await no({ renglones: [ACT({ tipo: 'bien', descripcion: '   ', cantidad: 1 })] }, /falta qué es el bien/, '⛔ sin decir qué es el bien → 400');
      await no({ renglones: [ACT({ tipo: 'bien', descripcion: 'x'.repeat(201), cantidad: 1 })] }, /no cabe \(200 caracteres\)/, '⛔ qué es, de más de 200 caracteres → 400');
      await no({ renglones: [ACT({ tipo: 'bien', descripcion: 'PC', cantidad: 1.5 })] }, /número entero de 1 a 999/, '⛔ cuántos no entero → 400');
      await no({ renglones: [ACT({ tipo: 'bien', descripcion: 'PC', cantidad: 2 })] }, /por \$4,500\.00 cada uno es gasto, no activo/, '⛔ DS53: $9,000 entre 2 = $4,500 por unidad → 400, es gasto');
      await no({ renglones: [ACT({ tipo: 'bien', descripcion: 'PC', cantidad: 1 }, 5000)] }, /por \$5,000\.00 cada uno es gasto/, '⛔ DS53: justo $5,000 todavía es gasto (es activo si PASA de $5,000) → 400');
      await no({ renglones: [GASTO, ACT({ tipo: 'bien', descripcion: 'PC', cantidad: 2 })] }, /renglón 2, por \$4,500\.00/, '⛔ el motivo nombra el renglón que es (el 2)');
      check(await cuantas() === antesP, 'ninguno de los rechazados dejó vale', { antes: antesP, despues: await cuantas() });

      // Firmar la escribe en Kepler como cualquier solicitud: el renglón de activo con su concepto y su cuenta. La alta en el
      // catálogo de activos de Kepler (kdt1) es DS49: la Suite todavía no la escribe.
      const rA = await firmar(cA.id);
      const folioA = rA?.solicitud_kepler?.folio;
      check(rA?.status === 'validada' && rA?.solicitud_kepler?.status === 'written' && !!folioA, 'otra persona la firma → escrita en Kepler', rA?.solicitud_kepler);
      const renA = (await k.query(`SELECT btrim(c12) c12, btrim(c8) c8 FROM md.kdm6 WHERE c1 = $1 AND btrim(c6) = $2`, [SUC, folioA || ''])).rows;
      check(renA.length === 2 && renA.some((x) => x.c12 === C_ACTIVO && x.c8 === SUB_ACTIVO) && renA.some((x) => x.c12 === C_GASTO),
        'Kepler: los dos renglones en kdm6; el de activo con su concepto y su cuenta 150 (c8, de kdco)', renA);
    }

    // ── Q · [PGP.122.19] Los impuestos y el SUA, sólo para Contabilidad (anexo S §22) ────────────────────────
    console.log('\n— Q. [PGP.122.19] Impuestos: sólo Contabilidad, el documento de la autoridad, «PERIODO» en Kepler y el reparto');
    if (!(await knex.schema.withSchema('finance').hasColumn('expense_proofs', 'payee_reference'))) {
      sinMedir = (sinMedir ? sinMedir + '; ' : '') + 'falta la migración 20261202092718 (PGP.122.19) en esta base: el bloque Q no se mide';
      console.log(`  ⓘ ${sinMedir}`);
    } else {
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      await interruptor(true, 100);
      const CONTA = { ...PIDE, puede_impuestos: true };
      const limite = diasDesde(hoy, 5);
      const IMP = (extra = {}) => pantalla({
        renglones: [{ concepto: C_SUA, proyecto: PROYECTO, departamento: DEPTO, importe: 37042.36 }, { concepto: C_SUA, proyecto: PROYECTO, departamento: DEPTO, importe: 24694.90 }],
        iva: 0, forma_pago: 'transferencia', forma_pago_detalle: null, lectura: null,
        comprobante: { tipo: 'formato_pago', periodo: '2026-10', folio: 'D08-PRUEBA', fecha: null, uuid: null },
        impuesto: { periodo: '2026-10', referencia: 'D0DPBSPH-4CC1-2-DE6R-6621-0030B0E', fecha_limite: limite, folio: 'D08-PRUEBA' },
        ...extra,
      });
      const pedirComo = async (quien, extra) => { const c = await svc.crear(IMP(extra), quien); ids.push(c.id); return c; };
      const noComo = async (quien, extra, re, label) => {
        let st = 200; let msg = '';
        try { const c = await svc.crear(IMP(extra), quien); ids.push(c.id); } catch (e) { st = typeof e.getStatus === 'function' ? e.getStatus() : e.message; msg = String(e?.response?.message ?? e?.message ?? e); }
        check(st === 400 && re.test(msg), label, { st, msg });
      };

      // El catálogo: con la clave el concepto del SUA se ofrece; sin ella, deshabilitado con su motivo (DS60).
      const conClave = (await svc.catalogo(SUC, true)).conceptos.find((c) => c.codigo === C_SUA);
      const sinClave = (await svc.catalogo(SUC, false)).conceptos.find((c) => c.codigo === C_SUA);
      check(conClave && !conClave.fuera_de_alcance && /Contabilidad/.test(sinClave?.fuera_de_alcance || ''),
        'catálogo: el SUA se ofrece a Contabilidad y se ve deshabilitado («los pide Contabilidad») para los demás', { conClave, sinClave });

      // ⛔ Sin la clave, el payload completo de un impuesto → 400 y nada escrito.
      const antesQ = await cuantas();
      await noComo(PIDE, {}, /los pide Contabilidad/, '⛔ sin la clave de Contabilidad, pedir un impuesto → 400 (DS60)');

      // Con la clave: lo que se guarda.
      const cQ = await pedirComo(CONTA, {});
      check(cQ.status === 'recibida' && cQ.total === 61737.26, 'Contabilidad pide el SUA: por firmar, total $61,737.26 sin IVA', cQ);
      // Prueba visual: la respuesta decía `retroactiva: true` mientras el vale guardaba `is_retroactive = false`.
      check(cQ.retroactiva === false, 'la respuesta dice lo mismo que se guardó: un formato de pago NO es un gasto ya hecho (retroactiva false)', { retroactiva: cQ.retroactiva });
      const vQ = await knex('finance.expense_proofs').where({ id: cQ.id }).first('document_type', 'document_folio', 'payee_reference', 'is_retroactive',
        knex.raw(`to_char(needed_by, 'YYYY-MM-DD') AS fecha_pago`), knex.raw('vat_amount::float8 AS iva'), 'document_date', 'capture_meta', 'provisional', 'evidencia_por');
      const metaQ = typeof vQ.capture_meta === 'string' ? JSON.parse(vQ.capture_meta) : vQ.capture_meta;
      check(vQ.document_type === 'formato_pago' && vQ.document_folio === 'D08-PRUEBA' && vQ.payee_reference === 'D0DPBSPH-4CC1-2-DE6R-6621-0030B0E' && vQ.iva === 0,
        'se guarda el documento de la autoridad, su folio, la línea de captura (payee_reference) y IVA 0', vQ);
      check(vQ.fecha_pago === limite && vQ.document_date === null && vQ.is_retroactive === false && metaQ?.impuesto?.periodo === '2026-10',
        'la fecha de pago es la fecha límite; sin fecha del papel no es retroactiva; el periodo queda en capture_meta.impuesto', { fecha_pago: vQ.fecha_pago, document_date: vQ.document_date, retro: vQ.is_retroactive, imp: metaQ?.impuesto });
      // El archivo de prueba llega con rol de comprobante: aun así el formato NO comprueba el pago (lo comprueba el recibo del banco).
      check(vQ.provisional === true && vQ.evidencia_por === null, 'el formato de la autoridad no comprueba el pago: el vale nace provisional y sin evidencia', { provisional: vQ.provisional, evidencia_por: vQ.evidencia_por });
      const dQ = await svc.detalle(cQ.id);
      check(dQ.impuesto?.periodo === '2026-10' && dQ.impuesto?.referencia === 'D0DPBSPH-4CC1-2-DE6R-6621-0030B0E' && dQ.impuesto?.fecha_limite === limite && dQ.impuesto?.folio === 'D08-PRUEBA',
        'quien firma ve lo del impuesto en el detalle: periodo, línea de captura, fecha límite y folio', dQ.impuesto);

      // ⛔ Con la clave, lo que no se puede pedir: 400 con su motivo, y nada escrito.
      const antesQ2 = await cuantas();
      await noComo(CONTA, { impuesto: { periodo: '2026-10', referencia: 'X1', fecha_limite: ayer, folio: null } }, /venció/, '⛔ la línea de captura vencida → 400: pide una nueva');
      await noComo(CONTA, { iva: 16 }, /no lleva IVA/, '⛔ un impuesto con IVA → 400');
      await noComo(CONTA, { renglones: [{ concepto: C_SUA, proyecto: PROYECTO, departamento: DEPTO, importe: 100 }, { concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 50 }] },
        /sólo lleva renglones de impuestos/, '⛔ mezclar un impuesto con un gasto → 400');
      await noComo(CONTA, { comprobante: { tipo: 'ticket', folio: '1', fecha: ayer, uuid: null } }, /documento de un impuesto/, '⛔ un impuesto con ticket → 400: va el documento de la autoridad');
      await noComo(CONTA, { impuesto: { periodo: '2026-10', referencia: '', fecha_limite: limite } }, /línea de captura/, '⛔ sin línea de captura → 400');
      check(await cuantas() === antesQ2 && antesQ2 === antesQ + 1, 'ninguno de los rechazados dejó vale (sólo el de Contabilidad)', { antesQ, antesQ2, ahora: await cuantas() });

      // Firmar lo escribe en Kepler con «PERIODO: MM-AAAA · folio» en c25 (DS63) y el folio en c11.
      const rQ = await firmar(cQ.id);
      const folioQ = rQ?.solicitud_kepler?.folio;
      check(rQ?.solicitud_kepler?.status === 'written' && !!folioQ, 'otra persona la firma → escrita en Kepler', rQ?.solicitud_kepler);
      const kQ = (await k.query(`SELECT btrim(c25) c25, btrim(c11) c11, c14::float8 c14, c16::float8 c16 FROM md.kdm1 WHERE c1 = $1 AND c4 = 15 AND btrim(c6) = $2`, [SUC, folioQ || ''])).rows[0] || {};
      check(kQ.c25 === 'PERIODO: 10-2026 · D08-PRUEBA' && kQ.c11 === 'D08-PRUEBA' && kQ.c14 === 0 && kQ.c16 === 61737.26,
        'Kepler: c25 «PERIODO: 10-2026 · D08-PRUEBA», c11 el folio, IVA 0 y el total', kQ);

      // DS66: el reparto de la última solicitud de ese registro en el ODS (de donde sale la ponderación propuesta).
      await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989800', c9: hoy, c10: ACR, c11: 'SUA-D08-10', c16: 1000, c43: 'F', c68: hoy, c69: '08:00' }]);
      await sembrar('kdm6', [
        { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989800', c7: 1, c11: 600, c12: C_SUA, c13: PROYECTO, c16: DEPTO },
        { sucursal: SUC, c1: SUC, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989800', c7: 2, c11: 400, c12: C_SUA, c13: PROYECTO, c16: DEPTO },
      ]);
      const pre = await svc.precarga(SUC, ACR, true, 'D08');
      check(pre.reparto?.length === 2 && pre.reparto[0].importe === 600 && pre.reparto[1].importe === 400 && pre.reparto[0].concepto === C_SUA,
        'precarga: el reparto de la última solicitud del registro D08 (600 / 400), para proponer la ponderación', pre.reparto);
      // Prueba visual: la pantalla decía «la última a esta autoridad» aunque viniera de una más vieja del mismo registro.
      check(pre.reparto_origen?.folio === '0989800' && pre.reparto_origen?.por_registro === true && pre.reparto_origen?.fecha === hoy,
        'precarga: dice de qué solicitud salió el reparto (folio 0989800, de hoy) y que fue POR EL REGISTRO', pre.reparto_origen);
      const preOtro = await svc.precarga(SUC, ACR, true, 'ZQX99');
      check(preOtro.reparto?.length === 2 && preOtro.reparto_origen?.folio === '0989800' && preOtro.reparto_origen?.por_registro === false,
        'precarga con un registro sin historia: la última a esa autoridad, y dice que NO fue por el registro', preOtro.reparto_origen);
      const preSin = await svc.precarga(SUC, ACR, false, null);
      check(/Contabilidad/.test(preSin.conceptos.find((c) => c.codigo === C_SUA)?.fuera_de_alcance || 'sin el SUA entre sus conceptos'),
        'precarga sin la clave: el SUA entre sus conceptos viene con «los pide Contabilidad»', preSin.conceptos);

      // La migración que reparte la clave (regla 20), con su up() real: al rol contabilidad, y el down la quita.
      const MIG = require(path.join(RAIZ, 'database/migrations-newdb/20261202092719_pgp122_19_reparte_impuestos_a_contabilidad.js'));
      const rol = await knex('identity.role_permissions').where({ tenant_id: T, role_name: 'contabilidad' }).whereNull('deleted_at').first('id', 'permissions');
      let creadoRol = null;
      try {
        if (!rol) creadoRol = (await knex('identity.role_permissions').insert({ tenant_id: T, role_name: 'contabilidad', permissions: JSON.stringify({}) }).returning('id'))[0];
        const clave = async () => (await knex('identity.role_permissions').where({ tenant_id: T, role_name: 'contabilidad' }).whereNull('deleted_at').first(knex.raw(`permissions->>'FINANCE_EXPENSES_IMPUESTOS' AS v`)))?.v;
        await knex.transaction((trx) => MIG.up(trx));
        const tras = await clave();
        await knex.transaction((trx) => MIG.down(trx));
        const quitada = await clave();
        await knex.transaction((trx) => MIG.up(trx));
        check(tras === 'true' && quitada == null && (await clave()) === 'true', 'la migración reparte FINANCE_EXPENSES_IMPUESTOS al rol contabilidad; el down la quita y el up la regresa', { tras, quitada });
      } finally {
        if (creadoRol) await knex('identity.role_permissions').where({ id: creadoRol.id ?? creadoRol }).del().catch((e) => console.log(`  ! limpieza Q: ${e.message}`));
        else if (rol) await knex('identity.role_permissions').where({ id: rol.id }).update({ permissions: typeof rol.permissions === 'string' ? rol.permissions : JSON.stringify(rol.permissions) }).catch((e) => console.log(`  ! limpieza Q: ${e.message}`));
      }
    }

    // ── R · [PGP.122.20] El recibo de un impuesto ya pagado y el aviso de la autoridad (anexo S §22.8) ─────────
    // El caso de prod (2026-12-02): el impuesto sobre nómina de Morelia ya estaba pedido (X-A-15) y gastado (X-A-10) en la
    // 08; Contabilidad subió en la 00 la factura que el Estado emitió DESPUÉS de cobrar y la pantalla dijo «Listo para firma»
    // con el concepto del refrendo. Aquí: la solicitud vive en la 06 y se pide en la 05.
    console.log('\n— R. [PGP.122.20] El recibo de un impuesto ya pagado no se pide; el aviso de la autoridad cruza las bases');
    {
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      await interruptor(true, 100);
      const AUT = 'GZPRU9';
      const OTRA = '06';
      // Un importe que no existe en el ODS: la base local puede traer una copia del real (con 16,349.37 casaba la 08/0000416).
      const ISN_TOTAL = 91357.13;
      const hace30 = diasDesde(hoy, -30);
      const hace26 = diasDesde(hoy, -26);
      const hace20 = diasDesde(hoy, -20);
      const hace10R = diasDesde(hoy, -10);
      await sembrar('kdxd', [
        { sucursal: SUC, c1: SUC, c2: AUT, c3: 'SECRETARIA DE FINANZAS DE PRUEBA PGP122', c10: '' },
        { sucursal: OTRA, c1: OTRA, c2: AUT, c3: 'SECRETARIA DE FINANZAS DE PRUEBA PGP122', c10: '' },
        { sucursal: OTRA, c1: OTRA, c2: ACR, c3: 'ACREEDOR DE PRUEBA PGP122 SA DE CV', c10: 'XAXX010101000' },
      ]);
      // La solicitud del impuesto en la OTRA base, con su gasto ligado como en Kepler (c36 'A', c37 15, c39 = su folio).
      await sembrar('kdm1', [
        { sucursal: OTRA, c1: OTRA, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989611', c9: hace30, c10: AUT, c16: ISN_TOTAL, c25: 'PERIODO: 10-2026', c43: 'A', c48: 'CONTA', c67: '06CON', c68: hace30, c69: '10:00' },
        { sucursal: OTRA, c1: OTRA, c2: 'X', c3: 'A', c4: 10, c5: 1, c6: '0989612', c9: hace26, c10: AUT, c16: ISN_TOTAL, c25: 'PERIODO: 10-2026', c36: 'A', c37: 15, c39: '0989611', c43: 'A', c48: 'CONTA', c67: '06CON', c68: hace26, c69: '10:00' },
        // Un acreedor que NO es de la autoridad, con el mismo importe en la otra base: hace 20 días y hoy (renta fija, cargo por tienda).
        { sucursal: OTRA, c1: OTRA, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989613', c9: hace20, c10: ACR, c16: 777.37, c43: 'A', c48: 'ANA', c67: '06ANA', c68: hace20, c69: '10:00' },
        { sucursal: OTRA, c1: OTRA, c2: 'X', c3: 'A', c4: 15, c5: 1, c6: '0989614', c9: hoy, c10: ACR, c16: 777.37, c43: 'A', c48: 'ANA', c67: '06ANA', c68: hoy, c69: '10:00' },
      ]);

      // R1 · DS68: el aviso de la autoridad mira 60 días y las 9 bases, y trae el periodo y el gasto.
      const dupA = await svc.duplicados(SUC, AUT, ISN_TOTAL, hoy);
      const dA = dupA.find((d) => d.sucursal === OTRA && d.folio === '0989611');
      check(dupA.length === 1 && dA?.donde === 'kepler' && dA.fecha === hace30 && dA.nota === 'PERIODO: 10-2026' && dA.gasto?.folio === '0989612' && dA.gasto?.fecha === hace26,
        '⭐ duplicados de la autoridad: la solicitud de hace 30 días en la otra base, con su periodo y su gasto X-A-10 (DS68)', dupA);
      const dupN = await svc.duplicados(SUC, ACR, 777.37, hoy);
      check(dupN.length === 0, '⛔ un acreedor que no es de la autoridad: ni la otra base el mismo día ni 20 días atrás (rentas y cargos por tienda: DS68)', dupN);
      check((await svc.duplicados(SUC, AUT, ISN_TOTAL + 7, hoy)).length === 0, '⛔ placebo: el mismo acreedor de la autoridad con $7 de más no avisa');

      // Las facturas del SAT: el recibo del impuesto sobre nómina, el refrendo del mismo gobierno y las cuotas del IMSS.
      const xml = (desc, total, clave = '93161700') => `<?xml version="1.0" encoding="UTF-8"?><cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Total="${total}">`
        + `<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="${clave}" Cantidad="1" ClaveUnidad="E48" Descripcion="${desc}" ValorUnitario="${total}" Importe="${total}"/></cfdi:Conceptos></cfdi:Comprobante>`;
      const UUID_ISN = '6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6b01';
      const UUID_REF = '6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6b02';
      const UUID_IMSS = '6f9a1b2c-3d4e-4f50-8a1b-2c3d4e5f6b03';
      const cfdiR = (uuid, rfc, nombre, total, desc, clave) => knex.raw(`INSERT INTO fiscal.cfdis (tenant_id, uuid, rol, tipo_comprobante, emisor_rfc, emisor_nombre, subtotal, total_trasladados, total, estatus_sat, fecha, serie, folio, metodo_pago, xml)
        VALUES (?, ?, 'recibidas', 'I', ?, ?, ?, 0, ?, 'vigente', ?::timestamptz, 'R', ?, 'PUE', ?)`, [T, uuid, rfc, nombre, total, total, `${hace10R}T12:00:00-06:00`, uuid.slice(-3), xml(desc, total, clave)]);
      await cfdiR(UUID_ISN, 'GEP850101AA1', 'GOBIERNO DEL ESTADO DE PRUEBA', ISN_TOTAL, ' IMPUESTO SOBRE EROGA. POR REMUNERACION A L TRAB. ');
      await cfdiR(UUID_REF, 'GEP850101AA1', 'GOBIERNO DEL ESTADO DE PRUEBA', 4200.37, ' REFRENDO ANUAL DE CALCOMANIA (AÑO 2026)');
      await cfdiR(UUID_IMSS, 'IMS421231AA1', 'INSTITUTO MEXICANO DEL SEGURO SOCIAL', 65573.37, 'Cuotas IMSS ', '85101701');
      cfdisSembrados.push(UUID_ISN, UUID_REF, UUID_IMSS);

      // R2 · DS69: la lectura del comprobante dice que es el recibo de un impuesto y nombra su solicitud.
      let leida = null;
      const svcLee = new SolicitudGastoService(tk, ctx, knex, alcance, sink, undefined,
        { extractExpenseReceipt: async () => leida }, { getDataUri: async () => 'data:application/pdf;base64,JVBERi0=', signFiles: async (f) => f });
      const leer = (rfc, total) => {
        leida = { legible: true, rfc, total, subtotal: total, iva: 0, fecha: hace10R, fecha_impresa: dmy(hace10R), folio: null, comercio: null };
        return svcLee.leerComprobante(SUC, { public_id: 'expense-proofs/pgp12220-prueba', kind: 'pdf' });
      };
      const lISN = await leer('GEP850101AA1', ISN_TOTAL);
      const yI = lISN.ya_pedido?.find((d) => d.sucursal === OTRA && d.folio === '0989611');
      check(lISN.cfdi?.uuid === UUID_ISN && lISN.recibo?.tipo === 'isn' && lISN.ya_pedido?.length === 1 && yI?.gasto?.folio === '0989612'
        && !('xml' in lISN.cfdi) && !('emisor_nombre' in lISN.cfdi),
        '⭐ leer el recibo del ISN: dice que es un impuesto ya pagado y nombra su solicitud (06, con su gasto); la factura no viaja con su XML', { recibo: lISN.recibo, ya: lISN.ya_pedido, cfdi: lISN.cfdi });
      const lREF = await leer('GEP850101AA1', 4200.37);
      check(lREF.cfdi?.uuid === UUID_REF && lREF.recibo === undefined && lREF.ya_pedido === undefined,
        '⛔ el refrendo del mismo gobierno (misma clave SAT 93161700) no es un recibo de impuesto: se lee como factura de gasto', { recibo: lREF.recibo, ya: lREF.ya_pedido });
      const lIMSS = await leer('IMS421231AA1', 65573.37);
      check(lIMSS.recibo?.tipo === 'imss' && Array.isArray(lIMSS.ya_pedido) && lIMSS.ya_pedido.length === 0,
        'el recibo del IMSS sin solicitud por su importe: es impuesto y se buscó (lista vacía, no «no se pudo»)', { recibo: lIMSS.recibo, ya: lIMSS.ya_pedido });

      // R2b · La bandeja del SAT no pasa por el lector: la pantalla pregunta por el UUID (revisión del PR). La misma regla.
      const bISN = await svc.reciboDeFactura(SUC, UUID_ISN);
      check(bISN.recibo?.tipo === 'isn' && bISN.ya_pedido?.length === 1 && bISN.ya_pedido[0].sucursal === OTRA && bISN.ya_pedido[0].folio === '0989611',
        '⭐ la factura de la bandeja (por su UUID): el recibo del ISN con su solicitud, la misma regla que crear', bISN);
      const bREF = await svc.reciboDeFactura(SUC, UUID_REF.toUpperCase());
      check(bREF.recibo === null && bREF.ya_pedido === null, '⛔ el refrendo por su UUID no es recibo (y el UUID en mayúsculas se encuentra igual)', bREF);
      const bNo = await svc.reciboDeFactura(SUC, '00000000-0000-4000-8000-0000000000ff');
      check(bNo.recibo === null && bNo.ya_pedido === null, 'un UUID que no está entre las recibidas: nada que frenar', bNo);
      check(await estatusDe(() => svc.reciboDeFactura(SUC, 'no-es-un-uuid')) === 400, '⛔ un UUID inválido → 400');

      // R3 · DS69 en el servidor: pedir con el recibo → 400 y nada escrito; el refrendo sí se pide.
      const conRecibo = (uuid, total) => ({
        acreedor: AUT, comprobante: { tipo: 'cfdi', folio: 'R-001', fecha: hace10R, uuid }, files: [], iva: 0,
        renglones: [{ concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: total }],
        lectura: null, fuentes: { acreedor: 'persona', renglon_1: 'habito' },
      });
      const valesAntesR = await cuantas();
      await no(conRecibo(UUID_ISN, ISN_TOTAL), /recibo del impuesto sobre nómina, ya pagado: no se pide otra vez\. Su solicitud: X-A-15 06\/0989611 del \d{2}\/\d{2}\/\d{4} \(PERIODO: 10-2026\), \$91,357\.13 con impuestos; gasto X-A-10 06\/0989612/,
        '⛔ pedir con el recibo del ISN y un concepto de gasto (el caso de prod) → 400 que nombra la solicitud y su gasto');
      await no(conRecibo(UUID_IMSS, 65573.37), /recibo de las cuotas del IMSS \(el SUA\), ya pagado.*No se encontró su solicitud.*el SUA se pide por base/,
        '⛔ pedir con el recibo del IMSS (sin solicitud por su importe) → 400, y dice por qué el SUA casi nunca casa por importe');
      check((await cuantas()) === valesAntesR, '… y no se escribió ningún vale');
      const cRef = await pedir(conRecibo(UUID_REF, 4200.37));
      check(cRef.status === 'recibida' && (await vale(cRef.id)).cfdi_uuid === UUID_REF,
        '⭐ el refrendo del mismo gobierno sí se pide como gasto (el freno no alcanza a lo que no es impuesto)', cRef);
      check(cRef.duplicados.length === 0, '… y como es un acreedor de la autoridad, el aviso miró 60 días en las 9 bases y no hay otro refrendo igual', cRef.duplicados);
    }

    // ── S · [PGP.122.24] El presupuesto de otro año (2026-12-08) ─────────────────────────────────────────────
    // El caso de prod: dos vales de la 00 ($16,136.50) se firmaron con proyectos de diciembre de 2025. La Suite frenó su
    // X-A-15 al firmar (bien), y ninguna pantalla dejaba corregirlo: «Reintentar en Kepler» volvía a caer en lo mismo.
    console.log('\n— S. [PGP.122.24] El proyecto de otro año: el formulario lo frena; quien autoriza lo corrige y la Suite reintenta');
    {
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      await interruptor(true, 100);
      await sembrar('kdcp', [{ sucursal: SUC, c1: PROYECTO_ANT, c2: 'PRESUPUESTO DE PRUEBA DEL AÑO PASADO' }]);
      const FIRMADAS = ['aprobada', 'validada', 'revision'];
      const lineaDe = (id) => knex('finance.expense_proof_lines').where({ proof_id: id, line_no: 1 }).first('id', 'project_code', 'updated_by');

      // S1 · al pedir: el catálogo lo marca con su motivo y crear lo frena con los dos años
      const catS = await svc.catalogo(SUC);
      const pAnt = catS.proyectos.find((p) => p.codigo === PROYECTO_ANT);
      const pSig = catS.proyectos.find((p) => p.codigo === PROYECTO_SIG);
      const pHoy = catS.proyectos.find((p) => p.codigo === PROYECTO);
      check(/^Es el presupuesto de \d{4}: elige uno de \d{4}$/.test(pAnt?.de_otro_ano || '') && /^Es el presupuesto de \d{4}/.test(pSig?.de_otro_ano || '') && !!pHoy && !pHoy.de_otro_ano,
        'S1. el catálogo ofrece los del año pasado y el siguiente MARCADOS con su motivo; el del año, no', { pAnt, pSig, pHoy });
      await no({ renglones: [{ concepto: C_GASTO, proyecto: PROYECTO_ANT, departamento: DEPTO, importe: 100 }] },
        new RegExp(`proyecto ${PROYECTO_ANT} es de \\d{4} y la solicitud de \\d{4}: elige el presupuesto de \\d{4}`),
        '⛔ S1. pedir con el proyecto del año pasado → 400 que dice los dos años y qué elegir');

      // S2 · el caso de prod: un vale de ANTES de la regla (se le pone el proyecto viejo en su renglón, como quedaron los 2)
      const cS = await pedir();
      await knex('finance.expense_proof_lines').where({ id: (await lineaDe(cS.id)).id }).update({ project_code: PROYECTO_ANT });
      const antesS = await contador();
      const rS = await firmar(cS.id);
      let vS = await vale(cS.id);
      check(rS.solicitud_kepler?.status === 'rejected_by_kepler' && (vS.kepler_request_note || '').includes(`proyecto ${PROYECTO_ANT} es de`)
        && !vS.folio_solicitud && (await enKepler(vS.kepler_request_mark)).length === 0 && (await contador()) === antesS,
      'S2. firmado con el proyecto del año pasado: la Suite no lo escribe (rejected_by_kepler), la nota dice por qué y Kepler no se toca',
      { st: rS.solicitud_kepler?.status, nota: vS.kepler_request_note });

      // S3 · lo que ve Aprobación: el renglón marcado y la propuesta medida en Kepler (A sembró una X-A-15 de hace 10 días
      //      con ese departamento y PROYECTO)
      const r1 = (await svc.detalle(cS.id)).renglones[0];
      check(r1?.proyecto === PROYECTO_ANT && /es de \d{4} y la solicitud de \d{4}/.test(r1.proyecto_de_otro_ano || '')
        && r1.proyecto_sugerido?.codigo === PROYECTO && r1.proyecto_sugerido.nombre === 'PRESUPUESTO DE PRUEBA'
        && r1.proyecto_sugerido.usos >= 1 && r1.proyecto_sugerido.de >= r1.proyecto_sugerido.usos,
      'S3. el detalle marca el renglón y propone el presupuesto del año que ese departamento usa en Kepler, con cuántas veces', r1);

      // S4 · los candados: cada uno → 400/404/409 y nada cambia
      const corregir = (cambios, id = cS.id) => svc.corregirProyecto(id, { cambios }, FIRMA.full_name);
      const casosS = [
        [() => corregir([{ renglon: 1, proyecto: PROYECTO_ANT }]), 400, 'al mismo proyecto que ya trae'],
        [() => corregir([{ renglon: 1, proyecto: '8-88-88-88' }]), 400, 'a un proyecto que la sucursal no tiene'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO_SIG }]), 400, 'al presupuesto del año SIGUIENTE (la regla es la misma que al pedir)'],
        [() => corregir([{ renglon: 2, proyecto: PROYECTO }]), 400, 'a un renglón que no existe'],
        [() => corregir([{ renglon: 1, proyecto: "9-99'--" }]), 400, 'con comillas en el proyecto'],
        [() => corregir([]), 400, 'sin cambios'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO }, { renglon: 1, proyecto: PROYECTO }]), 400, 'el mismo renglón dos veces'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO }], 'no-es-un-uuid'), 400, 'un id que no es vale'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO }], '00000000-0000-4000-8000-0000000000aa'), 404, 'un vale que no existe'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO }], c1.id), 409, 'un vale que Kepler YA tiene (con folio): se cambia en Kepler'],
        [() => corregir([{ renglon: 1, proyecto: PROYECTO }], cN.id), 409, 'un vale rechazado'],
      ];
      for (const [fn, esperado, nombre] of casosS) check(await estatusDe(fn) === esperado, `⛔ S4. ${nombre} → ${esperado}`);
      vS = await vale(cS.id);
      check((await lineaDe(cS.id)).project_code === PROYECTO_ANT && vS.kepler_request_status === 'rejected_by_kepler' && !vS.folio_solicitud,
        'S4. … y ninguno cambió el renglón ni el estado del vale');

      // S5 · la corrección con el payload de la pantalla: cambia el proyecto, deja huella y, firmado, reintenta en el acto
      const fix = await corregir([{ renglon: 1, proyecto: PROYECTO }]);
      vS = await vale(cS.id);
      const lS = await lineaDe(cS.id);
      check(JSON.stringify(fix.cambios) === JSON.stringify([{ renglon: 1, antes: PROYECTO_ANT, despues: PROYECTO }]) && lS.project_code === PROYECTO && lS.updated_by === FIRMA.full_name,
        'S5. el renglón queda con el presupuesto del año y dice quién lo cambió', { cambios: fix.cambios, linea: lS });
      const metaS = typeof vS.capture_meta === 'string' ? JSON.parse(vS.capture_meta) : vS.capture_meta;
      const huella = (metaS?.correcciones || [])[metaS?.correcciones?.length - 1];
      check(metaS?.correcciones?.length === 1 && huella?.renglon === 1 && huella.campo === 'proyecto' && huella.antes === PROYECTO_ANT && huella.despues === PROYECTO
        && huella.por === FIRMA.full_name && !Number.isNaN(Date.parse(huella.en)) && metaS.solicita_usuario === 'aprueba',
      'S5. la huella en capture_meta.correcciones (renglón, antes, después, quién y cuándo) sin borrar lo que ya traía', metaS);
      check(fix.kepler?.status === 'written' && !!vS.folio_solicitud && vS.kepler_request_status === 'written' && (await enKepler(vS.kepler_request_mark)).length === 1,
        '⭐ S5. ya firmado: se reintenta en el acto y Kepler la recibe con su folio', { kepler: fix.kepler, folio: vS.folio_solicitud });
      const c13 = (await k.query(`SELECT btrim(l.c13) AS c13 FROM md.kdm6 l JOIN md.kdm1 h ON h.c1 = l.c1 AND h.c2 = l.c2 AND h.c3 = l.c3 AND h.c4 = l.c4 AND h.c5 = l.c5 AND h.c6 = l.c6
        WHERE btrim(h.c26) = $1`, [vS.kepler_request_mark])).rows.map((x) => x.c13);
      check(JSON.stringify(c13) === JSON.stringify([PROYECTO]), 'S5. en Kepler, el renglón (kdm6.c13) lleva el proyecto corregido', c13);
      const bS = await intentos(cS.id);
      check(bS.length === 2 && bS[0].result !== 'escrito' && bS[1].trigger === 'reintento' && bS[1].result === 'escrito',
        'S5. la bitácora: el intento de la firma (frenado) y el reintento (escrito)', bS);
      check(await estatusDe(() => corregir([{ renglon: 1, proyecto: PROYECTO_ANT }])) === 409, '⛔ S5. ya escrita, corregirla otra vez → 409');

      // S5b · lo que ofrece «Corregir proyecto» (B1 y B2 de la revisión independiente): quien autoriza no tiene por qué
      //       tener el alcance de quien PIDE en esa base, y la marca es contra la fecha DE LA SOLICITUD, no contra hoy.
      alcance.dim = { mode: 'listed', values: ['03', '07'], resolvable: true };
      const pc = await svc.proyectosParaCorregir(cS.id);
      check(await estatusDe(() => svc.catalogo(SUC)) === 403 && pc.sucursal === SUC && !!pc.proyectos.find((p) => p.codigo === PROYECTO && !p.de_otro_ano)
        && /^Es el presupuesto de \d{4}: elige uno de \d{4}$/.test(pc.proyectos.find((p) => p.codigo === PROYECTO_ANT)?.de_otro_ano || '') && pc.departamentos.some((d) => d.codigo === DEPTO),
      '⭐ S5b. sin el alcance de quien pide (el catálogo de «Pedir» da 403), los proyectos de ESA solicitud sí llegan, marcados', { sucursal: pc.sucursal, n: pc.proyectos.length });
      alcance.dim = { mode: 'all', values: [], resolvable: true };
      const anoS = (await knex.raw(`SELECT extract(year FROM requested_on)::int AS a FROM finance.expense_proofs WHERE id = ?`, [cS.id])).rows[0].a;
      const cE = await pedir();
      await knex('finance.expense_proofs').where({ id: cE.id }).update({ requested_on: `${anoS - 1}-12-30` });
      const pcE = await svc.proyectosParaCorregir(cE.id);
      check(pcE.fecha_solicitud === `${anoS - 1}-12-30` && !pcE.proyectos.find((p) => p.codigo === PROYECTO_ANT)?.de_otro_ano
        && pcE.proyectos.find((p) => p.codigo === PROYECTO)?.de_otro_ano === `Es el presupuesto de ${anoS}: elige uno de ${anoS - 1}`,
      '⛔ S5b. una solicitud de diciembre corregida en enero: se ofrece lo de SU año y se deshabilita lo de hoy (antes era al revés)', pcE.proyectos.filter((p) => [PROYECTO, PROYECTO_ANT].includes(p.codigo)));
      check(await estatusDe(() => svc.proyectosParaCorregir('00000000-0000-4000-8000-0000000000aa')) === 404 && await estatusDe(() => svc.proyectosParaCorregir('x')) === 400,
        '⛔ S5b. un vale que no existe → 404; un id que no es vale → 400');

      // S5c · I1: corregida con el interruptor APAGADO, vuelve a «retry» (el ciclo la retoma al encender) y no a
      //       rejected_by_kepler, que la sacaba del ciclo y volvía a ofrecer «Corregir proyecto» sin nada que corregir.
      const cA = await pedir();
      await knex('finance.expense_proof_lines').where({ id: (await lineaDe(cA.id)).id }).update({ project_code: PROYECTO_ANT });
      await firmar(cA.id);
      check((await vale(cA.id)).kepler_request_status === 'rejected_by_kepler', 'S5c. (preparación) firmada con el del año pasado → rejected_by_kepler');
      await interruptor(false);
      const fixA = await corregir([{ renglon: 1, proyecto: PROYECTO }], cA.id);
      let vA = await vale(cA.id);
      check(fixA.kepler?.status === 'retry' && vA.kepler_request_status === 'retry' && /interruptor/.test(vA.kepler_request_note || '') && !vA.folio_solicitud,
        '⭐ S5c. con el interruptor apagado: corregida, queda «retry» con la nota del interruptor (no «rechazada»)', { kepler: fixA.kepler, st: vA.kepler_request_status });
      await interruptor(true, 100);
      await svc.ciclo();
      vA = await vale(cA.id);
      check(vA.kepler_request_status === 'written' && !!vA.folio_solicitud, '⭐ S5c. al encender, el ciclo la escribe sola con el proyecto corregido', { st: vA.kepler_request_status, folio: vA.folio_solicitud });

      // S5d · I3: si el intento en Kepler truena DESPUÉS de guardar la corrección, no se dice «no se pudo corregir»
      const cB = await pedir();
      await knex('finance.expense_proof_lines').where({ id: (await lineaDe(cB.id)).id }).update({ project_code: PROYECTO_ANT });
      await firmar(cB.id);
      const reintentarDeVerdad = svc.reintentar;
      svc.reintentar = async () => { throw new Error('se cayó la conexión con Kepler (prueba)'); };
      let fixB = null; let errB = null;
      try { fixB = await corregir([{ renglon: 1, proyecto: PROYECTO }], cB.id); } catch (e) { errB = e; } finally { svc.reintentar = reintentarDeVerdad; }
      const vB = await vale(cB.id);
      check(!errB && (await lineaDe(cB.id)).project_code === PROYECTO && fixB?.kepler?.status === 'retry' && /quedó corregido.*falló.*reintenta sola/.test(fixB?.kepler?.nota || '')
        && vB.kepler_request_status === 'retry',
      '⭐ S5d. el intento truena tras guardar: la respuesta dice que quedó corregido y que se reintenta sola (no un error)', { err: errB?.message, kepler: fixB?.kepler });

      // S6 · sin firmar: se corrige y espera la firma, sin tocar Kepler
      const cU = await pedir();
      await knex('finance.expense_proof_lines').where({ id: (await lineaDe(cU.id)).id }).update({ project_code: PROYECTO_ANT });
      const fixU = await corregir([{ renglon: 1, proyecto: PROYECTO }], cU.id);
      const vU = await vale(cU.id);
      check(fixU.kepler === null && (await lineaDe(cU.id)).project_code === PROYECTO && vU.status === 'recibida' && vU.kepler_request_status === 'pending'
        && !vU.folio_solicitud && (await enKepler(vU.kepler_request_mark)).length === 0,
      'S6. sin firmar: el proyecto se corrige y el vale espera su firma, sin tocar Kepler', { kepler: fixU.kepler, st: vU.kepler_request_status, status: vU.status });

      // S7 · el latido: lo firmado que la Suite no pudo escribir suena (aquí, al menos el de H, rechazado a propósito)
      const frenadasBD = Number((await knex('finance.expense_proofs').where({ tenant_id: T, origen: 'solicitud' }).whereIn('status', FIRMADAS)
        .whereNull('folio_solicitud').whereIn('kepler_request_status', ['rejected_by_kepler', 'stuck']).count({ n: '*' }))[0].n);
      const mS = await svc.ciclo();
      const latS = await latidoError();
      check(frenadasBD >= 1 && mS.frenadas === frenadasBD && latS.status === 'error' && latS.error.includes(`${frenadasBD} solicitud(es) firmadas que la Suite no pudo escribir`),
        `S7. ${frenadasBD} firmada(s) sin escribir → latido en ROJO con la cuenta, y la corregida ya no cuenta`, { m: mS.frenadas, frenadasBD, latS });

      // S8 · el cambio de año: en diciembre, la base abierta sin presupuesto del año siguiente suena. Fuera de diciembre se
      //      prueba que NO suena; su regla con cualquier fecha la prueban las unitarias (basesSinPresupuestoSiguiente).
      if (hoy.slice(5, 7) !== '12') {
        check(!(mS.sin_presupuesto_siguiente || []).length && !/Sin presupuestos de/.test(latS.error || ''), 'S8. fuera de diciembre, la alarma del cambio de año no suena', mS.sin_presupuesto_siguiente);
      } else {
        const sig = Number(hoy.slice(0, 4)) + 1;
        check(!(mS.sin_presupuesto_siguiente || []).includes(SUC), `S8. diciembre: con un presupuesto de ${sig} en el catálogo, la ${SUC} no suena`, mS.sin_presupuesto_siguiente);
        const otrosSig = (await knex('kepler_ods.kdcp').where({ sucursal: SUC }).select(knex.raw('btrim(c1) AS c1')))
          .filter((r) => r.c1 !== PROYECTO_SIG && anoDelProyecto(r.c1, sig) === sig).length;
        if (otrosSig) {
          console.log(`  ◻ NO MEDIDO — S8: el catálogo de esta base ya trae ${otrosSig} presupuesto(s) de ${sig} en la ${SUC}: no se puede dejarla sin ninguno`);
        } else {
          await knex.raw('DELETE FROM kepler_ods.kdcp WHERE ctid = ?::tid', [ctidSig]);
          sembradas.kdcp = sembradas.kdcp.filter((c) => c !== ctidSig);
          try {
            const mS2 = await svc.ciclo();
            const latS2 = await latidoError();
            check((mS2.sin_presupuesto_siguiente || []).includes(SUC) && new RegExp(`Sin presupuestos de ${sig} en Kepler [0-9, ]*${SUC}`).test(latS2.error || ''),
              `S8. diciembre: sin ninguno de ${sig}, la ${SUC} suena con el año y la base`, { m: mS2.sin_presupuesto_siguiente, latS2 });
          } finally {
            await sembrar('kdcp', [{ sucursal: SUC, c1: PROYECTO_SIG, c2: 'PRESUPUESTO DE PRUEBA DEL AÑO SIGUIENTE' }]);
            ctidSig = sembradas.kdcp[sembradas.kdcp.length - 1];
          }
        }
      }
    }
  } finally {
    // ── Limpieza: exactamente lo que se creó ─────────────────────────────────────────────────────
    if (decisionesSembradas.length) await knex('finance.cfdi_norm_authorizations').where({ tenant_id: T }).whereIn('cfdi_uuid', decisionesSembradas).del().catch((e) => console.log(`  ! limpieza: ${e.message}`));
    if (cfdisSembrados.length) await knex('fiscal.cfdis').where({ tenant_id: T }).whereIn('uuid', cfdisSembrados).del().catch((e) => console.log(`  ! limpieza: ${e.message}`));
    const err = (q) => q.catch((e) => console.log(`  ! limpieza: ${e.message}`));
    if (ids.length) {
      await err(knex('finance.expense_request_kepler_attempts').whereIn('proof_id', ids).del());
      await err(knex('finance.expense_proof_lines').whereIn('proof_id', ids).del());
      await err(knex('finance.expense_proofs').whereIn('id', ids).del());
    }
    for (const [tabla, ctids] of Object.entries(sembradas)) {
      if (ctids.length) await err(knex.raw(`DELETE FROM kepler_ods.${tabla} WHERE ctid = ANY(?::tid[])`, [ctids]));
    }
    if (sw0) await err(knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).update({ encendida: sw0.encendida, tope_dia: sw0.tope_dia, nota: sw0.nota, updated_at: sw0.updated_at }));
    if (!latido0) await err(knex('analytics.cron_runs').where({ tenant_id: T, job_key: JOB }).del());
    for (const [n, v] of Object.entries(env0)) { if (v === undefined) delete process.env[n]; else process.env[n] = v; }
    await sink.onModuleDestroy();
    await kep.cerrar();
    const quedan = Number((await knex('finance.expense_proofs').whereIn('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).count({ n: '*' }))[0].n);
    check(quedan === 0, `limpieza: los ${ids.length} vales de la prueba se borraron`, quedan);
  }
}

main()
  .then(async () => {
    await knex.destroy();
    console.log(`\n  ${ok} ✓ · ${fail} ✗`);
    if (!fail && sinMedir) noMedido(sinMedir);
    process.exit(fail ? 1 : 0);
  })
  .catch(async (e) => {
    console.error('  ✗ la prueba se cayó:', e?.stack || e);
    await knex.destroy().catch(() => undefined);
    process.exit(1);
  });
