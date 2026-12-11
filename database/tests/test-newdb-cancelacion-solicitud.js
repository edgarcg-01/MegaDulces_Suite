/* eslint-disable no-console */
/**
 * `[PGP.122.23]` **Cancelar una solicitud de gasto desde «Mis gastos»**, con los servicios REALES contra un Postgres real y
 * un Kepler de prueba: quien la pidió la cancela (sin firmar, en el acto) o pide que la cancelen (firmada), y quien
 * autoriza gastos decide en Aprobación › «Solicitudes · cancelaciones». Y (DS76, sección G) quien autoriza la cancela
 * desde el vale, sin que nadie la pida: `POST /finance/expenses/cancelaciones/desde-aprobacion { proof_id, motivo }`.
 *
 * Lo que las pruebas unitarias no ven: el PAYLOAD DE LA PANTALLA (`cancelar-solicitud-dialog.component.ts` manda
 * `{ proof_id, motivo }`; `cancelaciones-solicitud.component.ts` manda `{ autoriza, nota }`), el candado `FOR UPDATE`
 * contra la firma que llega a la vez, el registro en `finance.proposed_actions` con RLS como `app_runtime`, la F3 que
 * cancela la X-A-15 en Kepler (con los permisos de prod: `pq110` + `pgp1228`), dos personas que autorizan a la vez, y que
 * el escritor no vuelva a mandar a Kepler lo que ya se canceló.
 *
 * Carga los `.ts` REALES vía ts-node (`CancelacionSolicitudService`, `SolicitudGastoService`, `ExpenseProofsService`, el
 * escritor y los contratos). De `platform-core` sólo se dobla la infraestructura de Nest, como en
 * `test-newdb-solicitud-gasto-suite.js`; el aviso (`FINANCE_NOTIFIER_PORT`) se dobla para leer a quién va.
 *
 * NO MEDIDO (se declara): que el aviso llegue a la campana (va al cuarto `u:<tenant>:<nombre>`, el mismo mecanismo que la
 * reapertura de GX.29, y el socket sólo entra al cuarto del nombre si el token lo trae); el guardia de permisos de Nest
 * (lo cubre `cancelacion-solicitud.spec.ts` con la simulación de `RolesGuard`); la conexión real a `md`.
 *
 * ⛔ Siembra el ODS de la sucursal 05, crea vales y una base y un rol de Kepler: sólo contra un destino seguro
 * (`assertSafeTarget`), y borra al final exactamente lo que creó. No corre el cron (`ciclo`): tomaría vales ajenos de la
 * base local y los escribiría en el Kepler de prueba.
 *
 *   DATABASE_URL_NEW=postgresql://…local… node database/tests/test-newdb-cancelacion-solicitud.js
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
assertSafeTarget('test-newdb-cancelacion-solicitud', { url: ADMIN_URL });
const { noMedido } = require('./_lib/no-medido');
const { crearKeplerDePrueba } = require('./_lib/kepler-de-prueba');

// ── Los módulos REALES; de platform-core, doble sólo la infraestructura de Nest ─────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const STUB = path.join(os.tmpdir(), `.stub-pgp12221-${process.pid}.js`);
const real = (r) => `...require(${JSON.stringify(PC(r))})`;
fs.writeFileSync(STUB, `'use strict';
module.exports = {
  ${real('kepler/kepler-servidor.ts')},
  // [MCP.40.2] clonarFila y compañía se mudaron a platform-core (2026-12-05): el escritor de la solicitud los usa.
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
const { CancelacionSolicitudService } = require(path.join(EP, 'solicitud-kepler', 'cancelacion-solicitud.service.ts'));
const contratos = require(path.join(CONTRATOS, 'index.ts'));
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
const ctx = { requireTenantId: () => T, getTenantId: () => T, get: () => ({ tenantId: T, username: 'firmante_cancela' }) };
const almacen = { getDataUri: async () => null, signFiles: async (files) => files };
const lector = { extractExpenseReceipt: async () => { throw new Error('la prueba no lee comprobantes'); } };
/** El aviso, doblado para leer a quién va y qué dice. */
const avisos = [];
const notifier = { notify: async (_t, n) => { avisos.push(n); } };

const SUC = '05';
const BASE = 'kepler_prueba_pgp12221';
const ROL = 'kepler_push_pgp12221';
const CLAVE = 'pgp12221_prueba';
const PLANTILLA = '0000079';
const TIPO = 'solicitud_gasto';
// Códigos PROPIOS de la prueba (distintos a los de test-newdb-solicitud-gasto-suite.js), que no existen en ningún Kepler.
const ACR = 'GZCAN1';
const C_GASTO = 'Z42';
const DEPTO = '9-98-98-98';
const PIDE = { nombre: 'Ana Cancela Solicitante', usuario: 'acancela' };
const YO = { username: PIDE.usuario, full_name: PIDE.nombre };
const FIRMA = { username: 'firmante_cancela', full_name: 'Firmante Cancela Prueba' };
const OTRA = { username: 'otra_cancela', full_name: 'Otra Persona Autoriza' };
const ARCHIVO = { role: 'comprobante_1', url: 'https://archivos.prueba.invalid/pgp12221/ticket.jpg', public_id: 'expense-proofs/pgp12221-prueba', kind: 'image', live: false };
/** Lo que manda el diálogo: `motivoDeCancelacion(lo escrito).motivo` (sin espacios de más). */
const MOTIVO = 'El viaje se canceló y ya no se compra';

let ok = 0;
let fail = 0;
const check = (cond, label, detalle) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detalle === undefined ? '' : ` → ${JSON.stringify(detalle)}`}`); }
};
/** El estado HTTP que daría la API (las excepciones de Nest lo traen) y su mensaje. */
const http = async (p) => {
  try { const r = await p; return { st: 200, r }; } catch (e) {
    return { st: typeof e.getStatus === 'function' ? e.getStatus() : 'cayó', msg: String(e.message || e) };
  }
};
const diasDesde = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

async function main() {
  console.log('[PGP.122.23] cancelar la solicitud de gasto: sin firmar en el acto, firmada con autorización (servicios reales, como app_runtime)');
  if (!(await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [ROL_API])).rows.length) {
    noMedido(`no existe el rol ${ROL_API} en esta base: sin él no se prueba RLS ni GRANT como en la API`);
  }
  if (!(await knex.schema.withSchema('finance').hasColumn('expense_proofs', 'kepler_request_status'))) {
    noMedido('falta la migración de [PGP.122] (20261115003547) en esta base');
  }
  if (!(await knex.schema.withSchema('finance').hasTable('proposed_actions'))) {
    noMedido('falta finance.proposed_actions en esta base');
  }

  const hoy = todayMx();
  const ayer = diasDesde(hoy, -1);
  const PROYECTO = `9-98-${hoy.slice(2, 4)}-98`;
  const kep = await crearKeplerDePrueba(ADMIN_URL, { base: BASE, rol: ROL, clave: CLAVE, sucursal: SUC, plantilla: PLANTILLA, siguiente: '880001', proyecto: PROYECTO });
  const k = kep.k;
  await k.query('TRUNCATE md.kdxd, md.kdco, md.kdcp, md.kdc3');
  await k.query(`INSERT INTO md.kdxd (c1, c2, c3, c10) VALUES ($1, $2, 'ACREEDOR DE PRUEBA PGP12221 SA DE CV', 'XAXX010101000')`, [SUC, ACR]);
  await k.query(`INSERT INTO md.kdco (c1, c2, c3) VALUES ($1, 'MANTENIMIENTO DE PRUEBA.', '602-008')`, [C_GASTO]);
  await k.query(`INSERT INTO md.kdcp (c1, c2, c3, c4, c5) VALUES ($1, 'PRESUPUESTO DE PRUEBA', $2, '', 'A')`, [PROYECTO, SUC]);
  await k.query(`INSERT INTO md.kdc3 (c1, c2, c3, c4, c5) VALUES ($1, 'DEPTO PRUEBA', '', '', '')`, [DEPTO]);
  // La F3 con los permisos de prod: cancelar la cabecera (pq110_cancelar_oc.sql) y borrar sus renglones (pgp1228).
  await k.query(`GRANT UPDATE (c14, c16, c42, c43, c67, c68, c69) ON md.kdm1 TO ${ROL}`);
  await k.query(`GRANT SELECT, DELETE ON md.kdm6 TO ${ROL}`);
  const ENV = ['KEPLER_GASTO_SOLICITUD', `KEPLER_PUSH_URL_${SUC}`, `KEPLER_SOLGASTO_TEMPLATE_FOLIO_${SUC}`, 'ANTHROPIC_API_KEY'];
  const env0 = Object.fromEntries(ENV.map((n) => [n, process.env[n]]));
  process.env.KEPLER_GASTO_SOLICITUD = 'encendida';
  process.env[`KEPLER_PUSH_URL_${SUC}`] = kep.url;
  process.env[`KEPLER_SOLGASTO_TEMPLATE_FOLIO_${SUC}`] = PLANTILLA;
  delete process.env.ANTHROPIC_API_KEY;

  const sink = new KeplerSolicitudGastoSinkAdapter();
  const alcance = {
    dim: { mode: 'all', values: [], resolvable: true },
    async current(area) { if (area !== 'finanzas') throw new Error(`el alcance se pregunta en el área finanzas, no en «${area}»`); return { dims: { warehouse: this.dim } }; },
  };
  const svc = new SolicitudGastoService(tk, ctx, knex, alcance, sink, undefined, lector, almacen);
  const proofs = new ExpenseProofsService(tk, ctx, {}, almacen, lector, undefined, undefined, undefined, svc);
  const can = new CancelacionSolicitudService(tk, ctx, proofs, svc, notifier);

  const ids = [];
  const sembradas = { kdxd: [], kdco: [], kdcp: [], kdc3: [] };
  const sembrar = async (tabla, filas) => {
    for (const f of filas) {
      const cols = Object.keys(f);
      const r = await knex.raw(`INSERT INTO kepler_ods.${tabla} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING ctid::text AS ctid`, cols.map((c) => f[c]));
      sembradas[tabla].push(r.rows[0].ctid);
    }
  };
  const sw0 = await knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).first();
  const interruptor = (encendida) => knex('commercial.kepler_push_switch')
    .where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).update({ encendida, tope_dia: 100, updated_at: knex.fn.now() });

  let n = 0;
  /** El payload de `finanzas-pedir-gasto.component.ts` (como en test-newdb-solicitud-gasto-suite.js), con su ticket. */
  const pantalla = () => {
    n += 1;
    const folio = `77${String(n).padStart(2, '0')}`;
    return {
      sucursal: SUC, acreedor: ACR,
      renglones: [{ concepto: C_GASTO, proyecto: PROYECTO, departamento: DEPTO, importe: 100 + n }],
      iva: 16, comprobante: { tipo: 'ticket', folio, fecha: ayer, uuid: null },
      forma_pago: 'efectivo', forma_pago_detalle: null, files: [ARCHIVO], comentario: null,
      periodo_del: null, periodo_al: null, unidad: null, necesita_para: null, motivo_fecha: null,
      fuentes: { acreedor: 'habito', renglon_1: 'habito', folio: 'ticket', fecha: 'ticket' }, lectura: null,
    };
  };
  const pedirGasto = async () => { const c = await svc.crear(pantalla(), PIDE); ids.push(c.id); return c; };
  const firmar = (id, quien = FIRMA) => proofs.approve(id, quien.full_name, undefined, quien);
  const vale = (id) => knex('finance.expense_proofs').where({ id }).first('id', 'status', 'motivo_rechazo', 'folio_solicitud', 'kepler_request_status',
    'kepler_request_mark', 'kepler_request_note', 'validated_by', 'aprobado_por');
  const enKepler = async (marca) => (await k.query(`SELECT btrim(c6) AS c6, btrim(c43) AS c43 FROM md.kdm1 WHERE btrim(c26) = $1`, [marca])).rows;
  const renglonesEnKepler = async (folio) => Number((await k.query(`SELECT count(*)::int AS n FROM md.kdm6 WHERE c1 = $1 AND c4 = 15 AND btrim(c6) = $2`, [SUC, folio])).rows[0].n);
  const registros = (proofId) => knex('finance.proposed_actions').where({ tenant_id: T, kind: contratos.KIND_CANCELACION_SOLICITUD })
    .whereRaw(`payload->>'proof_id' = ?`, [proofId]).orderBy('created_at').select('id', 'estado', 'created_by', 'decided_by', 'resultado', 'descripcion', 'payload');
  /** Lo que «Mis gastos» le pone a la fila (`GET /finance/expenses/mine` → `conCancelacion`). */
  const misGastos = async (id, quien = YO) => (await proofs.conCancelacion([{ id }], quien))[0]?.cancelacion;
  const avisosDesde = (i) => avisos.slice(i);

  try {
    check(!!sw0, 'la migración sembró el interruptor solicitud_gasto de la sucursal 05');
    if (!sw0) return;
    await interruptor(true);
    await sembrar('kdxd', [{ sucursal: SUC, c1: SUC, c2: ACR, c3: 'ACREEDOR DE PRUEBA PGP12221 SA DE CV', c10: 'XAXX010101000' }]);
    await sembrar('kdco', [{ sucursal: SUC, c1: C_GASTO, c2: 'MANTENIMIENTO DE PRUEBA.', c3: '602-008' }]);
    await sembrar('kdcp', [{ sucursal: SUC, c1: PROYECTO, c2: 'PRESUPUESTO DE PRUEBA' }]);
    await sembrar('kdc3', [{ sucursal: SUC, c1: DEPTO, c2: 'DEPTO PRUEBA' }]);

    // ── A ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— A. Sin firmar: se cancela en el acto, sólo en la Suite (Kepler nunca la tuvo)');
    const a = await pedirGasto();
    const mgA0 = await misGastos(a.id);
    check(mgA0?.camino === 'automatica' && !mgA0.pedida && !mgA0.cancelada, 'Mis gastos le ofrece «Cancelar solicitud» (camino automática)', mgA0);
    check((await misGastos(a.id, OTRA))?.camino === null, 'a otra persona no se le ofrece cancelar el vale ajeno', await misGastos(a.id, OTRA));
    const aMarca = (await vale(a.id)).kepler_request_mark;
    const corto = await http(can.pedir(a.id, 'nada', YO));
    check(corto.st === 400 && (await registros(a.id)).length === 0, 'motivo corto → 400 y nada registrado', corto);
    const ajeno = await http(can.pedir(a.id, MOTIVO, OTRA));
    check(ajeno.st === 409 && /Sólo quien pidió el gasto/.test(ajeno.msg) && (await vale(a.id)).status === 'recibida', 'otra persona no la cancela (409, con el porqué) y el vale sigue por firmar', ajeno);
    const noExiste = await http(can.pedir('00000000-0000-4000-8000-000000000000', MOTIVO, YO));
    check(noExiste.st === 404, 'un vale que no existe → 404', noExiste);
    const i0 = avisos.length;
    // El payload del diálogo: { proof_id, motivo }.
    const body = { proof_id: a.id, motivo: MOTIVO };
    const rA = await can.pedir(body.proof_id, body.motivo, YO);
    check(rA.estado === 'cancelada' && rA.camino === 'automatica' && rA.proof_id === a.id, 'pedir → cancelada, por la puerta automática', rA);
    const vA = await vale(a.id);
    check(vA.status === 'rechazada' && vA.motivo_rechazo === `${contratos.CANCELADA_POR_QUIEN_LA_PIDIO}: ${MOTIVO}` && vA.kepler_request_status === 'cancelled'
      && vA.validated_by === PIDE.nombre, 'el vale: rechazada con el motivo «Cancelada por quien la pidió: …», cancelled, cerrada por ella', vA);
    check((await enKepler(aMarca)).length === 0, 'Kepler no tiene nada con su marca');
    const regA = await registros(a.id);
    check(regA.length === 1 && regA[0].estado === 'executed' && regA[0].created_by === PIDE.nombre && regA[0].payload?.camino === 'automatica'
      && regA[0].descripcion === MOTIVO, 'el registro: UNO, executed, con su motivo y su camino', regA);
    check(avisosDesde(i0).length === 0, 'la automática no avisa a nadie (nadie la había firmado)', avisosDesde(i0));
    const mgA = await misGastos(a.id);
    check(mgA?.cancelada?.automatica === true && mgA.camino === null && mgA.cancelada.motivo === MOTIVO, 'Mis gastos: «Cancelaste esta solicitud», sin botón', mgA);
    const otraVez = await http(can.pedir(a.id, MOTIVO, YO));
    check(otraVez.st === 409 && /ya está cerrada/.test(otraVez.msg) && (await registros(a.id)).length === 1, 'cancelarla otra vez → 409 y un solo registro', otraVez);
    const firmaTarde = await http(firmar(a.id));
    check(firmaTarde.st !== 200 && (await vale(a.id)).status === 'rechazada' && (await enKepler(aMarca)).length === 0,
      'firmarla después de cancelada no la revive ni la manda a Kepler', firmaTarde);

    // ── B ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— B. Firmada y escrita en Kepler: se PIDE; no autorizar; volver a pedir; dos personas autorizan a la vez (F3)');
    const b = await pedirGasto();
    const fb = await firmar(b.id);
    const folioB = fb?.solicitud_kepler?.folio;
    const vB0 = await vale(b.id);
    check(vB0.status === 'validada' && vB0.kepler_request_status === 'written' && !!folioB && (await enKepler(vB0.kepler_request_mark))[0]?.c43 === 'A',
      `firmada → validada y escrita en Kepler (folio ${folioB}, c43 A)`, { vB0, folioB });
    check(await renglonesEnKepler(folioB) === 1, 'Kepler tiene su renglón (kdm6)');
    const mgB0 = await misGastos(b.id);
    check(mgB0?.camino === 'autorizacion' && mgB0.aviso === null, 'Mis gastos le ofrece «Pedir cancelación» (sin gasto todavía, sin aviso)', mgB0);
    const i1 = avisos.length;
    const pB = await can.pedir(b.id, MOTIVO, YO);
    check(pB.estado === 'pedida' && pB.camino === 'autorizacion', 'pedir → pedida, espera autorización', pB);
    const vB1 = await vale(b.id);
    check(vB1.status === 'validada' && vB1.kepler_request_status === 'written' && (await enKepler(vB1.kepler_request_mark))[0]?.c43 === 'A',
      'pedirla no toca el vale ni Kepler', vB1);
    const avB = avisosDesde(i1);
    check(avB.length === 1 && avB[0].para_usuario === FIRMA.full_name && avB[0].route === '/finanzas/aprobacion-gastos?pestana=cancelaciones'
      && avB[0].data?.cancelacion_id === pB.id, 'avisa a quien la firmó, y el aviso abre la pestaña de cancelaciones', avB);
    const dosVeces = await http(can.pedir(b.id, MOTIVO, YO));
    check(dosVeces.st === 409 && /Ya pediste cancelarla/.test(dosVeces.msg) && (await registros(b.id)).length === 1, 'pedirla dos veces → 409 y un solo registro', dosVeces);
    const mgB1 = await misGastos(b.id);
    check(mgB1?.pedida?.id === pB.id && mgB1.camino === null, 'Mis gastos: «Pediste cancelarla…», sin botón', mgB1);
    const l1 = await can.lista();
    const filaB = l1.por_autorizar.find((f) => f.id === pB.id);
    check(filaB?.plan?.accion === 'cancelar_en_kepler' && filaB.plan.folio === folioB && filaB.pidio === PIDE.nombre && filaB.motivo === MOTIVO,
      'Aprobación la lista «por autorizar», y autorizar la cancelaría en Kepler', filaB);
    check(l1.sin_aprobar.some((f) => f.proof_id === a.id) && !l1.por_autorizar.some((f) => f.proof_id === a.id),
      'la de A va en «Canceladas sin aprobar», no en «por autorizar»');
    const propia = await http(can.decidir(pB.id, true, undefined, YO));
    check(propia.st === 403 && (await registros(b.id))[0].estado === 'pending_approval', 'quien la pidió no autoriza la suya (403)', propia);
    // El payload de «No autorizar»: { autoriza: false, nota }.
    const i2 = avisos.length;
    const nB = await can.decidir(pB.id, false, '  Ya se pagó   en efectivo ', FIRMA);
    check(nB.estado === 'rejected' && nB.resultado === 'No se autorizó: Ya se pagó en efectivo', 'no autorizar → rejected, con la nota sin espacios de más', nB);
    const vB2 = await vale(b.id);
    check(vB2.status === 'validada' && (await enKepler(vB2.kepler_request_mark))[0]?.c43 === 'A', 'no autorizar no toca el vale ni Kepler');
    const avN = avisosDesde(i2);
    check(avN.length === 1 && avN[0].para_usuario === PIDE.nombre && avN[0].severity === 'warn' && /No se autorizó/.test(avN[0].title),
      'avisa a quien la pidió que no se autorizó', avN);
    const yaDecidida = await http(can.decidir(pB.id, true, undefined, FIRMA));
    check(yaDecidida.st === 409 && /ya se decidió/.test(yaDecidida.msg), 'decidir otra vez la misma → 409', yaDecidida);
    const mgB2 = await misGastos(b.id);
    check(mgB2?.negada?.nota === 'Ya se pagó en efectivo' && mgB2.negada.por === FIRMA.full_name && mgB2.camino === 'autorizacion',
      'Mis gastos: «No se autorizó cancelarla (Firmante): …», y puede volver a pedirla', mgB2);
    const pB2 = await can.pedir(b.id, MOTIVO, YO);
    check(pB2.estado === 'pedida' && pB2.id !== pB.id, 'volver a pedirla → otra petición pendiente', pB2);
    // Dos personas autorizan a la vez: exactamente UNA la ejecuta y Kepler la cancela UNA vez.
    const i3 = avisos.length;
    const [d1, d2] = await Promise.all([http(can.decidir(pB2.id, true, undefined, FIRMA)), http(can.decidir(pB2.id, true, undefined, OTRA))]);
    const ganan = [d1, d2].filter((d) => d.st === 200);
    const pierden = [d1, d2].filter((d) => d.st === 409);
    check(ganan.length === 1 && pierden.length === 1 && ganan[0].r.estado === 'executed' && ganan[0].r.resultado === `Cancelada en Kepler, folio ${folioB}`,
      'dos autorizan a la vez → una la ejecuta («Cancelada en Kepler, folio …») y la otra recibe 409', { d1, d2 });
    const vB3 = await vale(b.id);
    check(vB3.status === 'rechazada' && contratos.esMotivoDeCancelacion(vB3.motivo_rechazo) && vB3.kepler_request_status === 'cancelled',
      'el vale: rechazada con un motivo de cancelación, cancelled', vB3);
    const kB = await enKepler(vB3.kepler_request_mark);
    check(kB.length === 1 && kB[0].c43 === 'C' && await renglonesEnKepler(folioB) === 0, 'Kepler: la X-A-15 cancelada (c43 C) y sin renglones, como «Cancela sol gasto»', kB);
    const regB = await registros(b.id);
    const ejecutada = regB.find((r) => r.id === pB2.id);
    check(regB.length === 2 && regB.find((r) => r.id === pB.id)?.estado === 'rejected' && ejecutada?.estado === 'executed'
      && [FIRMA.full_name, OTRA.full_name].includes(ejecutada.decided_by) && ejecutada.resultado === `Cancelada en Kepler, folio ${folioB}`,
      'los registros: la negada y la ejecutada, con quién la decidió', regB);
    const avOk = avisosDesde(i3).filter((x) => x.severity === 'info');
    check(avOk.length === 1 && avOk[0].para_usuario === PIDE.nombre && /Se canceló tu solicitud/.test(avOk[0].title), 'avisa UNA vez a quien la pidió que se canceló', avisosDesde(i3));
    const mgB3 = await misGastos(b.id);
    check(mgB3?.cancelada?.automatica === false && mgB3.cancelada.autorizo === ejecutada?.decided_by && mgB3.camino === null,
      'Mis gastos: «Se canceló…; la autorizó …»', mgB3);
    const l2 = await can.lista();
    check(l2.decididas.filter((f) => f.proof_id === b.id).length === 2 && !l2.por_autorizar.some((f) => f.proof_id === b.id),
      'Aprobación: las dos de B pasan a «Ya decididas»');

    // ── C ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— C. Firmada pero Kepler nunca la recibió (interruptor apagado): autorizar la cierra sólo en la Suite');
    const c = await pedirGasto();
    await interruptor(false);
    await firmar(c.id);
    await interruptor(true);
    const vC0 = await vale(c.id);
    check(vC0.status === 'validada' && !vC0.folio_solicitud && contratos.SIN_ESCRIBIR_EN_KEPLER.includes(vC0.kepler_request_status),
      `firmada con el interruptor apagado → validada, sin folio, ${vC0.kepler_request_status}`, vC0);
    const pC = await can.pedir(c.id, MOTIVO, YO);
    const filaC = (await can.lista()).por_autorizar.find((f) => f.id === pC.id);
    check(pC.estado === 'pedida' && filaC?.plan?.accion === 'solo_en_la_suite', 'pedida, y autorizar sólo la cerraría aquí', filaC);
    const dC = await can.decidir(pC.id, true, undefined, FIRMA);
    const vC = await vale(c.id);
    check(dC.estado === 'executed' && dC.resultado === 'Cancelada en la Suite: Kepler nunca la tuvo' && vC.status === 'rechazada'
      && vC.motivo_rechazo.startsWith(`${contratos.CANCELADA_ANTES_DE_KEPLER}: ${MOTIVO}`) && vC.kepler_request_status === 'cancelled',
      'autorizar → cerrada en la Suite («Cancelada antes de llegar a Kepler: …»), cancelled', { dC, vC });
    const reC = await http(svc.reintentar(c.id, FIRMA.full_name));
    check((await enKepler(vC0.kepler_request_mark)).length === 0 && (await vale(c.id)).kepler_request_status === 'cancelled',
      'el reintento del escritor ya no la manda a Kepler', reC);

    // ── D ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— D. Con el gasto vivo o escribiéndose: autorizar no hace nada, lo dice y la petición sigue pendiente');
    const d = await pedirGasto();
    const fd = await firmar(d.id);
    const folioD = fd?.solicitud_kepler?.folio;
    // El gasto X-A-10 que la Suite generó (PGP.123), como lo deja su escritor.
    await knex('finance.expense_proofs').where({ id: d.id }).update({ kepler_expense_status: 'written', kepler_expense_folio: '0010009' });
    const mgD = await misGastos(d.id);
    check(mgD?.camino === 'autorizacion' && /Ya tiene su comprobación 0010009 en Kepler/.test(mgD.aviso || ''), 'Mis gastos avisa antes de pedir: ya tiene su comprobación', mgD);
    const pD = await can.pedir(d.id, MOTIVO, YO);
    const filaD = (await can.lista()).por_autorizar.find((f) => f.id === pD.id);
    check(filaD?.plan?.accion === 'gasto_vivo', 'Aprobación la lista con el gasto vivo (sin botón de autorizar)', filaD?.plan);
    const vivo = await http(can.decidir(pD.id, true, undefined, FIRMA));
    const regD = (await registros(d.id))[0];
    const vD = await vale(d.id);
    check(vivo.st === 409 && /cancela primero el gasto en Kepler/.test(vivo.msg) && regD.estado === 'pending_approval'
      && /^Último intento: Ya tiene su gasto X-A-10 0010009/.test(regD.resultado || ''),
      'autorizar con el gasto vivo → 409 con qué hacer; la petición sigue pendiente con el último intento', { vivo, regD });
    check(vD.status === 'validada' && (await enKepler(vD.kepler_request_mark))[0]?.c43 === 'A', '… y ni el vale ni Kepler cambiaron');
    // Cancelaron el gasto en Kepler y la solicitud quedó escribiéndose: tampoco a ciegas.
    await knex('finance.expense_proofs').where({ id: d.id }).update({ kepler_expense_status: 'cancelled', kepler_request_status: 'writing' });
    const escribiendo = await http(can.decidir(pD.id, true, undefined, FIRMA));
    check(escribiendo.st === 409 && /se está escribiendo en Kepler/.test(escribiendo.msg) && (await registros(d.id))[0].estado === 'pending_approval',
      'escribiéndose en Kepler → 409, sigue pendiente', escribiendo);
    await knex('finance.expense_proofs').where({ id: d.id }).update({ kepler_request_status: 'written' });
    const dD = await can.decidir(pD.id, true, undefined, FIRMA);
    const regD2 = (await registros(d.id))[0];
    check(dD.estado === 'executed' && (await enKepler(vD.kepler_request_mark))[0]?.c43 === 'C' && regD2.resultado === `Cancelada en Kepler, folio ${folioD}`,
      'resuelto lo de Kepler, autorizar la cancela y el registro ya no dice «Último intento»', { dD, regD2 });

    // ── E ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— E. Cancelar y firmar en el mismo instante: nunca queda cancelada en la Suite y escrita en Kepler');
    for (let i = 0; i < 3; i++) {
      const e = await pedirGasto();
      const eMarca = (await vale(e.id)).kepler_request_mark;
      const [rc, rf] = await Promise.all([http(can.pedir(e.id, MOTIVO, YO)), http(firmar(e.id))]);
      const vE = await vale(e.id);
      const kE = await enKepler(eMarca);
      const regE = await registros(e.id);
      const coherente = vE.status === 'rechazada'
        ? (kE.length === 0 && rc.r?.estado === 'cancelada' && rf.st !== 200 && regE.length === 1 && regE[0].estado === 'executed')
        : (vE.status === 'validada' && rf.st === 200 && kE.length === 1 && (rc.r?.estado === 'pedida' ? regE[0]?.estado === 'pending_approval' : regE.length === 0));
      check(coherente, `carrera ${i + 1}: ${vE.status === 'rechazada' ? 'ganó la cancelación (Kepler sin nada)' : `ganó la firma (Kepler la tiene; cancelar quedó ${rc.r?.estado || rc.st})`}`,
        { status: vE.status, kepler: kE, cancelar: rc.r || rc, firmar: rf.st, registros: regE.map((r) => r.estado) });
      // Lo pendiente se cierra para no dejar basura en la lista.
      if (regE[0]?.estado === 'pending_approval') await can.decidir(regE[0].id, false, 'cierre de la prueba', FIRMA);
    }

    // ── G ───────────────────────────────────────────────────────────────────────────────────────
    // DS76 (Francisco, 2026-12-08, en la revisión local con «Papelería Tony»): quien AUTORIZA la cancela desde el vale.
    // Antes la «rechazaba» y a quien la pidió le decía «Te lo devolvieron… Captúralo de nuevo», sin registro de nada.
    // El payload de la pantalla (`cancelar-solicitud-dialog`, modo quien_autoriza): POST desde-aprobacion { proof_id, motivo }.
    console.log('\n— G. DS76: quien autoriza la cancela desde el vale, sin firmar o firmada; queda registrada y se avisa');
    const MOTIVO_G = 'La solicitaron cancelar, ya no se compra';
    const g = await pedirGasto();
    const gMarca = (await vale(g.id)).kepler_request_mark;
    const gPropia = await http(can.cancelarDesdeAprobacion(g.id, MOTIVO_G, YO));
    check(gPropia.st === 403 && /Tú pediste este gasto/.test(gPropia.msg) && (await registros(g.id)).length === 0 && (await vale(g.id)).status === 'recibida',
      'quien la pidió no la cancela desde Aprobación (403, la manda a «Mis gastos») y nada se registra', gPropia);
    const gCorto = await http(can.cancelarDesdeAprobacion(g.id, 'nada', FIRMA));
    check(gCorto.st === 400 && (await registros(g.id)).length === 0, 'motivo corto → 400 y nada registrado', gCorto);
    const gNoExiste = await http(can.cancelarDesdeAprobacion('00000000-0000-4000-8000-000000000000', MOTIVO_G, FIRMA));
    check(gNoExiste.st === 404, 'un vale que no existe → 404', gNoExiste);
    const iG = avisos.length;
    const bodyG = { proof_id: g.id, motivo: MOTIVO_G };
    const rG = await can.cancelarDesdeAprobacion(bodyG.proof_id, bodyG.motivo, FIRMA);
    check(rG.estado === 'executed' && rG.proof_id === g.id && rG.resultado === 'Cancelada antes de firmarse: Kepler no la tenía',
      'sin firmar → cancelada en el acto («Cancelada antes de firmarse: Kepler no la tenía»)', rG);
    const vG = await vale(g.id);
    check(vG.status === 'rechazada' && vG.motivo_rechazo === `${contratos.CANCELADA_POR_QUIEN_AUTORIZA}: ${MOTIVO_G}` && vG.kepler_request_status === 'cancelled'
      && vG.validated_by === FIRMA.full_name && contratos.esMotivoDeCancelacion(vG.motivo_rechazo),
      'el vale: rechazada con «Cancelada por quien autoriza gastos: …» (un motivo de CANCELACIÓN, no de rechazo), cancelled', vG);
    check((await enKepler(gMarca)).length === 0, 'Kepler no tiene nada con su marca');
    const regG = await registros(g.id);
    check(regG.length === 1 && regG[0].id === rG.id && regG[0].estado === 'executed' && regG[0].created_by === FIRMA.full_name && regG[0].decided_by === FIRMA.full_name
      && regG[0].payload?.camino === contratos.CAMINO_QUIEN_AUTORIZA && regG[0].payload?.status_antes === 'recibida' && regG[0].descripcion === MOTIVO_G,
      'el registro: UNO, executed, de quien autoriza, con su motivo, su camino y el estado de antes', regG);
    const avG = avisosDesde(iG);
    check(avG.length === 1 && avG[0].para_usuario === PIDE.nombre && avG[0].severity === 'info' && /Se canceló tu solicitud/.test(avG[0].title)
      && avG[0].message.includes(`la canceló ${FIRMA.full_name}: ${MOTIVO_G}`), 'avisa a quien la pidió quién la canceló y por qué', avG);
    const mgG = await misGastos(g.id);
    check(mgG?.cancelada?.por_quien_autoriza === true && mgG.cancelada.motivo === MOTIVO_G && mgG.camino === null,
      'Mis gastos: cancelada por quien autoriza (no «Te lo devolvieron… Captúralo de nuevo»), sin botón', mgG);
    const lG = await can.lista();
    const filaG = lG.sin_aprobar.find((f) => f.proof_id === g.id);
    check(filaG?.por_quien_autoriza === true && !lG.decididas.some((f) => f.proof_id === g.id) && !lG.por_autorizar.some((f) => f.proof_id === g.id),
      'Aprobación: va en «Canceladas sin aprobar», marcada de quien autoriza', filaG);
    const gOtraVez = await http(can.cancelarDesdeAprobacion(g.id, MOTIVO_G, OTRA));
    check(gOtraVez.st === 409 && (await registros(g.id)).length === 1, 'cancelarla otra vez → 409 y un solo registro', gOtraVez);
    const gFirmaTarde = await http(firmar(g.id));
    check(gFirmaTarde.st !== 200 && (await vale(g.id)).status === 'rechazada' && (await enKepler(gMarca)).length === 0,
      'firmarla después de cancelada no la revive ni la manda a Kepler', gFirmaTarde);

    console.log('  · firmada y escrita en Kepler, sin que nadie la pidiera; dos que autorizan la cancelan a la vez');
    const h = await pedirGasto();
    const fh = await firmar(h.id);
    const folioH = fh?.solicitud_kepler?.folio;
    const vH0 = await vale(h.id);
    check(vH0.status === 'validada' && vH0.kepler_request_status === 'written' && (await enKepler(vH0.kepler_request_mark))[0]?.c43 === 'A',
      `firmada → escrita en Kepler (folio ${folioH}, c43 A)`, vH0);
    const iH = avisos.length;
    const [h1, h2] = await Promise.all([http(can.cancelarDesdeAprobacion(h.id, MOTIVO_G, FIRMA)), http(can.cancelarDesdeAprobacion(h.id, MOTIVO_G, OTRA))]);
    const hGana = [h1, h2].filter((x) => x.st === 200);
    const hPierde = [h1, h2].filter((x) => x.st === 409);
    check(hGana.length === 1 && hPierde.length === 1 && hGana[0].r.resultado === `Cancelada en Kepler, folio ${folioH}`,
      'dos a la vez → una la cancela en Kepler y la otra recibe 409', { h1, h2 });
    const vH = await vale(h.id);
    const kH = await enKepler(vH0.kepler_request_mark);
    check(vH.status === 'rechazada' && contratos.esMotivoDeCancelacion(vH.motivo_rechazo) && vH.kepler_request_status === 'cancelled'
      && kH.length === 1 && kH[0].c43 === 'C' && await renglonesEnKepler(folioH) === 0,
      'el vale cancelado y Kepler con la X-A-15 cancelada (c43 C) y sin renglones', { vH, kH });
    const regH = await registros(h.id);
    check(regH.length === 1 && regH[0].estado === 'executed' && regH[0].payload?.camino === contratos.CAMINO_QUIEN_AUTORIZA && regH[0].payload?.status_antes === 'validada',
      'UN registro, executed, de quien autoriza, con status_antes validada', regH);
    check(avisosDesde(iH).filter((x) => x.para_usuario === PIDE.nombre).length === 1, 'avisa UNA vez a quien la pidió', avisosDesde(iH));
    const lH = await can.lista();
    const filaH = lH.decididas.find((f) => f.proof_id === h.id);
    check(filaH?.por_quien_autoriza === true && filaH.estado === 'executed' && !lH.sin_aprobar.some((f) => f.proof_id === h.id),
      'Aprobación: la firmada va en «Ya decididas», marcada de quien autoriza', filaH);
    const mgH = await misGastos(h.id);
    check(mgH?.cancelada?.por_quien_autoriza === true && mgH.camino === null, 'Mis gastos: cancelada por quien autoriza', mgH);

    console.log('  · firmada, con una petición de quien la pidió esperando: se cierra ESA (un renglón, no dos)');
    const p = await pedirGasto();
    await firmar(p.id);
    const pP = await can.pedir(p.id, MOTIVO, YO);
    const rP = await can.cancelarDesdeAprobacion(p.id, MOTIVO_G, OTRA);
    const regP = await registros(p.id);
    check(regP.length === 1 && regP[0].id === pP.id && rP.id === pP.id && regP[0].estado === 'executed' && regP[0].decided_by === OTRA.full_name
      && regP[0].resultado.includes(`(la canceló ${OTRA.full_name} desde el vale: ${MOTIVO_G})`),
      'la petición pendiente queda ejecutada, con quién la canceló desde el vale', regP);
    const lP = await can.lista();
    check(!lP.por_autorizar.some((f) => f.proof_id === p.id) && lP.decididas.filter((f) => f.proof_id === p.id).length === 1,
      'Aprobación: ya no espera decisión; una sola fila en «Ya decididas»');

    console.log('  · lo que no se puede: con el gasto vivo, o capturada en Kepler');
    const j = await pedirGasto();
    await firmar(j.id);
    await knex('finance.expense_proofs').where({ id: j.id }).update({ kepler_expense_status: 'written', kepler_expense_folio: '0010019' });
    const vJ0 = await vale(j.id);
    const jVivo = await http(can.cancelarDesdeAprobacion(j.id, MOTIVO_G, FIRMA));
    check(jVivo.st === 409 && /cancela primero el gasto en Kepler/.test(jVivo.msg) && (await registros(j.id)).length === 0
      && (await vale(j.id)).status === 'validada' && (await enKepler(vJ0.kepler_request_mark))[0]?.c43 === 'A',
      'con el gasto vivo → 409 con qué hacer; nada registrado, ni el vale ni Kepler cambian', jVivo);
    const q = await pedirGasto();
    await knex('finance.expense_proofs').where({ id: q.id }).update({ origen: 'interno' });
    const qKepler = await http(can.cancelarDesdeAprobacion(q.id, MOTIVO_G, FIRMA));
    check(qKepler.st === 409 && /no nació en la Suite|«Cancelar en Kepler…»/.test(qKepler.msg) && (await registros(q.id)).length === 0
      && (await vale(q.id)).status === 'recibida', 'un vale que no nació en la Suite → 409 (se cancela por su sucursal y folio)', qKepler);

    // ── F ───────────────────────────────────────────────────────────────────────────────────────
    console.log('\n— F. RLS: el registro es del tenant');
    const deOtro = await tk.run(OTRO_TENANT, (trx) => trx('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD })
      .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids]).count({ n: '*' }));
    const delMio = await tk.run((trx) => trx('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD })
      .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids]).count({ n: '*' }));
    check(Number(deOtro[0].n) === 0 && Number(delMio[0].n) > 0, `como app_runtime, otro tenant ve 0 registros y el suyo ${delMio[0].n}`, { deOtro, delMio });
  } finally {
    // ── Limpieza: exactamente lo que se creó ─────────────────────────────────────────────────────
    const err = (q) => q.catch((e) => console.log(`  ! limpieza: ${e.message}`));
    if (ids.length) {
      await err(knex('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD }).whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids]).del());
      await err(knex('finance.expense_request_kepler_attempts').whereIn('proof_id', ids).del());
      await err(knex('finance.expense_proof_lines').whereIn('proof_id', ids).del());
      await err(knex('finance.expense_proofs').whereIn('id', ids).del());
    }
    for (const [tabla, ctids] of Object.entries(sembradas)) {
      if (ctids.length) await err(knex.raw(`DELETE FROM kepler_ods.${tabla} WHERE ctid = ANY(?::tid[])`, [ctids]));
    }
    if (sw0) await err(knex('commercial.kepler_push_switch').where({ tenant_id: T, sucursal: SUC, tipo: TIPO }).update({ encendida: sw0.encendida, tope_dia: sw0.tope_dia, nota: sw0.nota, updated_at: sw0.updated_at }));
    for (const [nombre, v] of Object.entries(env0)) { if (v === undefined) delete process.env[nombre]; else process.env[nombre] = v; }
    await sink.onModuleDestroy();
    await kep.cerrar();
    const quedan = Number((await knex('finance.expense_proofs').whereIn('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']).count({ n: '*' }))[0].n);
    const quedanReg = Number((await knex('finance.proposed_actions').where({ kind: contratos.KIND_CANCELACION_SOLICITUD })
      .whereRaw(`payload->>'proof_id' = ANY(?::text[])`, [ids.length ? ids : ['x']]).count({ n: '*' }))[0].n);
    check(quedan === 0 && quedanReg === 0, `limpieza: los ${ids.length} vales y sus registros de cancelación se borraron`, { quedan, quedanReg });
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
