/* eslint-disable no-console */
/**
 * `[ECA.10.2]` — **Notas del SAT que Kepler no descontó**, con el servicio REAL contra un Postgres real (anexo NS de
 * ECA). Lo que el spec del motor no ve: las lecturas de verdad (`fiscal.cfdis` con el trozo `CfdiRelacionados` del XML
 * y las DOS convenciones de fecha, `analytics.v_supplier_rfc`, `kdxe`/`kdxf` sin los cargos cancelados de `kdm1`),
 * RLS y GRANT como `app_runtime`, el contenedor REAL de Nest (que el módulo arme el servicio con sus tres
 * dependencias), y el endpoint que ESCRIBE —marcar, cambiar la marca, quitarla— con el payload de la pantalla
 * (regla 13).
 *
 * Datos sintéticos (RFC, claves, sucursal 87 y UUID que no existen en ningún Kepler ni en el SAT). Se borra al final
 * exactamente lo que se sembró (el ODS, por `ctid`).
 *
 *   DATABASE_URL_NEW=postgresql://…local… node database/tests/test-newdb-eca10-notas-sat.js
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
assertSafeTarget('test-newdb-eca10-notas-sat', { url: ADMIN_URL });
const { noMedido } = require('./_lib/no-medido');

// ── Los módulos REALES; de platform-core, doble sólo la infraestructura de Nest ─────────────────────
const PC = (r) => path.join(RAIZ, 'libs', 'platform-core', 'src', 'lib', r);
const CONTRATOS = path.join(RAIZ, 'libs', 'contracts', 'src');
const STUB = path.join(os.tmpdir(), `.stub-eca10-${process.pid}.js`);
fs.writeFileSync(STUB, `'use strict';
module.exports = {
  ...require(${JSON.stringify(PC('date/mx-date.ts'))}),
  Permission: require(${JSON.stringify(path.join(CONTRATOS, 'authz', 'permissions.ts'))}).Permission,
  TenantKnexService: class TenantKnexService {}, TenantContextService: class TenantContextService {}, ScopeService: class ScopeService {},
  TenantCacheService: class TenantCacheService {},
  RolesGuard: class RolesGuard {}, RequirePermissions: () => () => undefined, RequireAnyPermission: () => () => undefined,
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
let NotasSatService; let NotasSatController; let FinanceCreditorStatementsModule; let CreditorStatementsService; let todayMx;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: {
      module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
      experimentalDecorators: true, emitDecoratorMetadata: true,
    },
  });
  const DIR = path.join(RAIZ, 'libs', 'finance', 'src', 'lib', 'creditor-statements');
  ({ NotasSatService } = require(path.join(DIR, 'notas-sat.service.ts')));
  ({ NotasSatController } = require(path.join(DIR, 'notas-sat.controller.ts')));
  ({ FinanceCreditorStatementsModule } = require(path.join(DIR, 'finance-creditor-statements.module.ts')));
  ({ CreditorStatementsService } = require(path.join(DIR, 'creditor-statements.service.ts')));
  ({ todayMx } = require(PC('date/mx-date.ts')));
} catch (e) {
  noMedido(`no se pudo cargar el servicio real con ts-node: ${e?.message}`);
}
const { Logger } = require('@nestjs/common');
Logger.overrideLogger(process.env.VERBOSE ? ['log', 'warn', 'error'] : ['error']);

// ── La base: cada transacción como la API (app_runtime + tenant), la siembra como administrador ─────
const knex = require('knex')({ client: 'pg', connection: ADMIN_URL, pool: { min: 0, max: 6 } });
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO_TENANT = '00000000-0000-0000-0000-0000000005e1';
const ROL_API = 'app_runtime';
const TABLA = 'finance.sat_credit_note_reviews';
const tk = {
  run(a, b) {
    const fn = typeof a === 'function' ? a : b;
    return knex.transaction(async (trx) => {
      await trx.raw(`SET LOCAL ROLE ${ROL_API}`);
      await trx.raw(`SET LOCAL app.tenant_id = '${T}'`);
      return fn(trx);
    });
  },
  get global() { return knex; },
};
const ctx = { requireTenantId: () => T, getTenantId: () => T };
/** El caché por tenant de la plataforma, en memoria: la lectura cara se guarda; la marca se lee siempre. */
const guardado = new Map();
let calculos = 0;
const cache = {
  getOrSet: async (k, _ttl, f) => { if (!guardado.has(k)) { calculos++; guardado.set(k, await f()); } return guardado.get(k); },
  invalidate: async (k) => { guardado.delete(k); },
};

// RFC, acreedor y UUID SINTÉTICOS.
const RFC = 'QNS991231AA1';          // acreedor CZNS01 en Kepler
const RFC_SIN_ACREEDOR = 'QNT991231BB2';
const ACR = 'CZNS01';
const SUC = '87';
const u = (n) => `ECA10${String(n).padStart(3, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`.toUpperCase();
const N = { C1: u(1), C2: u(2), A1: u(3), CANC: u(4), D0: u(5), NUL: u(6), SATCANC: u(7), ANT: u(8) }; // notas (tipo E)
const F = { C1: u(101), C2: u(102), A1: u(103), CANC: u(104), D0: u(105), NUL: u(106), ANT: u(108) }; // facturas (tipo I)
const QUIEN = 'Ana Prueba Tesorería';
/** Lo que manda la pantalla. */
const RECLAMADA = { estado: 'reclamada_al_proveedor', motivo: '' };
const NO_APLICA = { estado: 'no_aplica', motivo: 'El proveedor la canceló y timbró otra' };
const req = { user: { username: 'ana.prueba', full_name: QUIEN } };

let ok = 0;
let fail = 0;
const check = (cond, label, detalle) => {
  if (cond) { ok++; console.log(`  ✓ ${label}`); } else { fail++; console.log(`  ✗ ${label}${detalle === undefined ? '' : ` → ${JSON.stringify(detalle)}`}`); }
};
const dias = (iso, n) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const falla = async (p) => { try { await p; return null; } catch (e) { return e?.status ?? e?.response?.statusCode ?? e?.code ?? e?.message; } };
const rel = (f) => `<cfdi:Comprobante Version="4.0" TipoDeComprobante="E"><cfdi:CfdiRelacionados TipoRelacion="01"><cfdi:CfdiRelacionado UUID="${f}"/></cfdi:CfdiRelacionados><cfdi:Emisor Rfc="x"/></cfdi:Comprobante>`;

async function main() {
  console.log('[ECA.10] Notas del SAT que Kepler no descontó (servicio real, como app_runtime)');
  if (!(await knex.raw('SELECT 1 FROM pg_roles WHERE rolname = ?', [ROL_API])).rows.length) noMedido(`no existe el rol ${ROL_API}: sin él no se prueba RLS ni GRANT como en la API`);
  if (!(await knex.schema.withSchema('finance').hasTable('sat_credit_note_reviews'))) noMedido('falta la migración de ECA.10 (20261204140337) en esta base');
  for (const t of ['kdxd', 'kdxe', 'kdxf', 'kdm1']) if (!(await knex.schema.withSchema('kepler_ods').hasTable(t))) noMedido(`falta kepler_ods.${t} en esta base`);

  // ── A. El contenedor REAL de Nest arma el módulo ───────────────────────────────────────────────
  console.log('\n— A. Nest arma el módulo con el servicio y su controlador');
  const tipos = (Reflect.getMetadata('design:paramtypes', NotasSatService) || []).map((t) => t && t.name);
  check(JSON.stringify(tipos) === JSON.stringify(['TenantKnexService', 'TenantContextService', 'TenantCacheService']),
    'design:paramtypes del servicio = [TenantKnexService, TenantContextService, TenantCacheService]', tipos);
  const { Test } = require('@nestjs/testing');
  const { Global, Module: NestModule } = require('@nestjs/common');
  const P = require('@megadulces/platform-core');
  class PlataformaDoble {}
  const dobles = [{ provide: P.TenantKnexService, useValue: tk }, { provide: P.TenantContextService, useValue: ctx }, { provide: P.TenantCacheService, useValue: cache }];
  NestModule({ providers: dobles, exports: dobles.map((d) => d.provide) })(PlataformaDoble);
  Global()(PlataformaDoble);
  const ref = await Test.createTestingModule({ imports: [PlataformaDoble, FinanceCreditorStatementsModule] }).compile();
  const ctl = ref.get(NotasSatController);
  const svc = ref.get(NotasSatService);
  check(ctl instanceof NotasSatController && svc instanceof NotasSatService && svc.tk === tk && svc.cache === cache,
    'el controlador y el servicio salen del contenedor con la plataforma inyectada (nada undefined)');

  const hoy = todayMx();
  const sembradas = { kdxd: [], kdxe: [], kdxf: [], kdm1: [] };
  const sembrar = async (tabla, filas) => {
    for (const f of filas) {
      const cols = Object.keys(f);
      const r = await knex.raw(`INSERT INTO kepler_ods.${tabla} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) RETURNING ctid::text AS ctid`, cols.map((c) => f[c]));
      sembradas[tabla].push(r.rows[0].ctid);
    }
  };
  try {
    // ── Siembra ────────────────────────────────────────────────────────────────────────────────
    const dF = dias(hoy, -40);   // facturas del proveedor
    const dK = dias(hoy, -39);   // su entrada en Kepler
    const dN = dias(hoy, -20);   // las notas
    // ContPAQi guarda la hora LOCAL como si fuera UTC (sqlDiaDelCfdi): 02:30 «UTC» es ese día; leída en hora de México
    // sería el día ANTERIOR. Así la prueba distingue la lectura buena de la mala.
    const cfdi = (uuid, tipo, total, fecha, extra = {}) => ({
      tenant_id: T, uuid, tipo_comprobante: tipo, serie: tipo === 'E' ? 'NC' : 'F', folio: uuid.slice(5, 8), fecha: `${fecha}T02:30:00Z`,
      total, moneda: 'MXN', emisor_rfc: RFC, emisor_nombre: 'PROVEEDOR NS PRUEBA', receptor_rfc: 'RCP991231RC1', rol: 'recibidas',
      estatus_sat: 'vigente', source: 'contpaqi_add', aso_contabilidad: tipo === 'E', ...extra,
    });
    await knex('fiscal.cfdis').insert([
      cfdi(F.C1, 'I', 10_000, dF), cfdi(F.C2, 'I', 11_000, dF), cfdi(F.A1, 'I', 12_000, dF), cfdi(F.CANC, 'I', 13_000, dF),
      cfdi(F.D0, 'I', 10_000, dF, { emisor_rfc: RFC_SIN_ACREEDOR }), cfdi(F.NUL, 'I', 5_000, dF),
      cfdi(N.C1, 'E', 1_000, dN, { xml: rel(F.C1) }), cfdi(N.C2, 'E', 1_000, dN, { xml: rel(F.C2) }), cfdi(N.A1, 'E', 1_000, dN, { xml: rel(F.A1) }),
      cfdi(N.CANC, 'E', 1_000, dN, { xml: rel(F.CANC), aso_contabilidad: false }),
      cfdi(N.D0, 'E', 1_000, dN, { xml: rel(F.D0), emisor_rfc: RFC_SIN_ACREEDOR }),
      cfdi(N.NUL, 'E', 5_000, dN, { xml: rel(F.NUL) }),
      // Anula la factura entera, que Kepler saldó aplicándole un ANTICIPO (cargo 60): también se pagó → C4, no C2.
      cfdi(F.ANT, 'I', 14_000, dF), cfdi(N.ANT, 'E', 14_000, dN, { xml: rel(F.ANT) }),
      // Cancelada ANTE EL SAT: no rebaja nada (la regla N0 de normaFiscalDelCfdi), aunque relacione la factura de C1.
      cfdi(N.SATCANC, 'E', 1_000, dN, { xml: rel(F.C1), estatus_sat: 'cancelado' }),
    ]);
    await sembrar('kdxd', [{ sucursal: SUC, c1: SUC, c2: ACR, c3: 'PROVEEDOR NS PRUEBA KEPLER', c10: RFC }]);
    const ent = (folio, importe, c5 = 1) => ({ sucursal: SUC, c1: SUC, c2: ACR, c3: 'A', c4: 20, c5, c6: folio, c7: dK, c11: importe, c16: '0-F-1' });
    await sembrar('kdxe', [
      // Importes distintos: cada factura del CFDI tiene UNA pareja posible (como en la vida real).
      ent('9000001', 10_000, 3), ent('9000002', 11_000), ent('9000003', 12_000), ent('9000004', 13_000), ent('9000005', 14_000),
      { sucursal: SUC, c1: SUC, c2: ACR, c3: 'D', c4: 55, c5: 1, c6: '9000055', c7: dK, c11: 1_000 },
      { sucursal: SUC, c1: SUC, c2: ACR, c3: 'D', c4: 55, c5: 1, c6: '9000056', c7: dK, c11: 0 },   // la cancelada: Kepler deja 0
    ]);
    const apl = (cargoTipo, cargoFolio, factura, importe) => ({ sucursal: SUC, c1: SUC, c2: ACR, c3: dK, c4: cargoTipo, c5: 1, c6: cargoFolio, c7: 20, c8: 1, c9: factura, c10: importe });
    await sembrar('kdxf', [
      apl(26, '9000026', '9000002', 11_000),   // C2: pagada completa con dinero
      apl(55, '9000055', '9000003', 1_000),    // A1: la nota aplicada
      apl(55, '9000056', '9000004', 1_000),    // CANC: la nota aplicada… y cancelada en kdm1
      apl(60, '9000060', '9000005', 14_000),   // ANT: saldada con un anticipo
    ]);
    await sembrar('kdm1', [{ sucursal: SUC, c1: SUC, c2: 'X', c3: 'D', c4: 55, c5: 1, c6: '9000056', c10: ACR, c43: 'C' }]);

    // ── B. La lectura ──────────────────────────────────────────────────────────────────────────
    console.log('\n— B. La lectura de la pantalla (GET sin parámetros: el último año)');
    const t0 = Date.now();
    const r = await ctl.leer(undefined);
    const ms = Date.now() - t0;
    const g = (nota) => r.grupos.find((x) => x.notas.some((n) => n.uuid === nota.toLowerCase()));
    check(r.desde === dias(hoy, -365), 'por defecto, un año de timbrado (D-NS3)', r.desde);
    check(g(N.C1)?.clase === 'C1' && g(N.C1)?.falta === 1000 && g(N.C1)?.en_saldo_abierto === 1000,
      'C1: la nota no está en Kepler y la factura sigue debiendo los $1,000 (con impuestos)', g(N.C1));
    check(!g(N.SATCANC) && g(N.C1)?.notas.length === 1, '⛔ la nota CANCELADA ante el SAT no entra (ni suma a la de C1)', g(N.SATCANC)?.clase ?? g(N.C1)?.notas.length);
    check(g(N.C1)?.facturas_kepler[0]?.folio === '9000001' && g(N.C1)?.facturas_kepler[0]?.saldo === 10000 && g(N.C1)?.nombre === 'PROVEEDOR NS PRUEBA KEPLER',
      'la factura de Kepler que casó, con su saldo y el nombre del acreedor de Kepler', g(N.C1)?.facturas_kepler);
    check(g(N.C2)?.clase === 'C2' && g(N.C2)?.falta === 1000 && g(N.C2)?.en_saldo_abierto === 0, 'C2: la factura se pagó completa con dinero', g(N.C2));
    check(g(N.ANT)?.clase === 'C4' && g(N.ANT)?.facturas_kepler[0]?.pagado_con_dinero === 14000,
      '⛔ C4: la nota anula una factura que Kepler saldó con un ANTICIPO (cargo 60 cuenta como dinero)', g(N.ANT)?.clase);
    check(g(N.C1)?.facturas_kepler[0]?.acreedor === ACR && g(N.C1)?.acreedores[0] === ACR, 'la factura de Kepler dice de qué acreedor es, y ése va primero', g(N.C1)?.facturas_kepler[0]);
    check(!g(N.A1), 'A1: la nota aplicada en Kepler no pide revisión (no viaja con detalle)');
    check(r.clases.A1.grupos >= 1, 'A1 se cuenta en los totales', r.clases.A1);
    check(g(N.CANC)?.clase === 'C1', '⛔ la nota de Kepler CANCELADA (kdm1.c43 = C) no cuenta: la del SAT sigue faltando', g(N.CANC)?.clase);
    check(g(N.CANC)?.notas[0]?.en_contpaqi === false && g(N.C1)?.notas[0]?.en_contpaqi === true, 'la marca de ContPAQi viaja por nota', [g(N.CANC)?.notas[0]?.en_contpaqi, g(N.C1)?.notas[0]?.en_contpaqi]);
    check(g(N.D0)?.clase === 'D0' && g(N.D0)?.acreedores.length === 0, 'D0: el emisor no es acreedor en Kepler — se declara, no se dibuja como cero', g(N.D0)?.clase);
    check(!g(N.NUL) && r.clases.N.grupos >= 1, 'N: la nota que anula una factura que Kepler nunca registró no pide revisión', g(N.NUL)?.clase);
    check(g(N.C1)?.notas[0]?.fecha === dN, 'el día de la nota se lee según su fuente (02:30 «UTC» de ContPAQi = ese día, no el anterior)', g(N.C1)?.notas[0]?.fecha);
    const p = r.proveedores.find((x) => x.codigo === ACR);
    check(p?.falta === 17000 && p?.en_saldo_abierto === 2000 && p?.notas === 4 && p?.revisadas === 0, 'por proveedor: lo que falta, lo abierto y las notas por revisar', p);
    console.log(`    (lectura en ${ms} ms)`);
    const antes = calculos;
    await ctl.leer(undefined);
    check(calculos === antes, 'la segunda lectura sale de la lectura guardada (no vuelve a leer Kepler)', calculos - antes);
    await ctl.leer(undefined, '1');
    check(calculos === antes + 1, '«Volver a leer» (refresh=1) sí vuelve a leer Kepler', calculos - antes);
    check(await falla(ctl.leer('2026-13-01')) === 400, '⛔ fecha de inicio mal escrita → 400');
    check(await falla(ctl.leer('2024-12-31')) === 400, '⛔ antes de 2025 → 400');

    // ── B2. [ECA.10.5] Las de UN acreedor, para su estado de cuenta ────────────────────────────
    console.log('\n— B2. [ECA.10.5] Las notas de un acreedor, para su estado de cuenta');
    const leidas = calculos;
    const da = await ctl.deAcreedor(ACR);
    const ids = new Set(da.grupos.map((x) => x.id));
    check(da.acreedor === ACR && ids.has(N.C1.toLowerCase()) && ids.has(N.C2.toLowerCase()) && ids.has(N.ANT.toLowerCase()),
      'las de esta clave: C1, C2 y la del anticipo', [...ids]);
    check(!ids.has(N.D0.toLowerCase()), '⛔ la del RFC que no es de ningún acreedor (D0) no cae en este estado de cuenta');
    check(da.proveedor?.codigo === ACR && da.proveedor?.falta === p?.falta, 'lo que le falta, igual que en la pestaña', da.proveedor);
    check(calculos === leidas, 'sale de la MISMA lectura guardada: ni un segundo motor ni otra lectura de Kepler', calculos - leidas);
    const k1 = da.grupos.find((x) => x.id === N.C1.toLowerCase())?.facturas_kepler[0];
    check(k1?.sub === 3, 'el subtipo viaja desde kdxe.c5 (la llave entera del documento)', k1?.sub);
    const ec = await ref.get(CreditorStatementsService).estadoCuenta(ACR, { pendientes: true });
    const llave = (suc, tipo, sub, folio) => `${suc}|${Number(tipo)}|${Number(sub)}|${String(folio).trim()}`;
    const docs = new Map(ec.documentos.map((d) => [llave(d.sucursal, d.tipo_doc, d.sub, d.folio), d]));
    const d1 = k1 && docs.get(llave(k1.sucursal, k1.tipo, k1.sub, k1.folio));
    check(!!d1 && d1.saldo === k1.saldo, 'su factura ES un documento del estado de cuenta, con el mismo saldo (la llave casa)', d1 && [d1.saldo, k1.saldo]);
    check(!!k1 && !docs.get(llave(k1.sucursal, k1.tipo, 1, k1.folio)), '⛔ control: con otro subtipo no casa');
    check(JSON.stringify(da.rfcs) === JSON.stringify([RFC]), 'dice con qué RFC se buscaron sus notas (el de la clave en Kepler)', da.rfcs);
    check(await falla(ctl.deAcreedor('no válida!')) === 400, '⛔ clave mal escrita → 400');
    const nadie = await ctl.deAcreedor('ZZNADIE9');
    check(nadie.grupos.length === 0 && nadie.proveedor === null && nadie.rfcs.length === 0,
      '⛔ una clave SIN RFC en Kepler: lista vacía y rfcs vacío — la pantalla dice que no se pudo buscar, no «ninguna falta»', nadie);
    // Revisión del PR: con el caché vencido, dos lecturas a la vez esperan la MISMA (no dos lecturas caras contra el ODS).
    const antesJuntas = calculos;
    await Promise.all([ctl.leer(undefined, '1'), ctl.leer(undefined, '1'), ctl.deAcreedor(ACR)]);
    check(calculos === antesJuntas + 1, 'tres pantallas a la vez con el caché vencido → UNA lectura de Kepler', calculos - antesJuntas);

    // ── C. La marca, con el payload de la pantalla ─────────────────────────────────────────────
    console.log('\n— C. Marcar, cambiar y quitar la marca (lo que manda la pantalla)');
    const m1 = await ctl.marcar(N.C1.toLowerCase(), RECLAMADA, req);
    check(m1.revision.estado === 'reclamada_al_proveedor' && m1.revision.motivo === null && m1.revision.por === QUIEN, 'marcar «reclamada al proveedor» sin motivo', m1);
    let r2 = await ctl.leer(undefined);
    check(r2.grupos.find((x) => x.notas.some((n) => n.uuid === N.C1.toLowerCase()))?.notas[0]?.revision?.estado === 'reclamada_al_proveedor',
      '⭐ la siguiente lectura ya trae la marca aunque la clasificación esté guardada en caché');
    check(r2.proveedores.find((x) => x.codigo === ACR)?.revisadas === 1, 'el proveedor cuenta 1 revisada');
    check(await falla(ctl.marcar(N.C1, { estado: 'no_aplica', motivo: '  ' }, req)) === 400, '⛔ «no aplica» sin motivo → 400');
    const m2 = await ctl.marcar(N.C1, NO_APLICA, req);
    check(m2.revision.estado === 'no_aplica' && m2.revision.motivo === NO_APLICA.motivo, 'cambiar a «no aplica» con motivo (el UUID en mayúsculas también vale)', m2);
    const filas = await knex(TABLA).where({ tenant_id: T, cfdi_uuid: N.C1.toLowerCase() }).orderBy('created_at');
    check(filas.length === 2 && filas[0].undone_at && filas[0].undone_by === QUIEN && !filas[1].undone_at && filas[1].created_by === QUIEN,
      'la marca anterior queda como historia (undone_at) y sólo una está viva', filas.map((f) => ({ s: f.status, undone: !!f.undone_at })));
    const q = await ctl.quitar(N.C1.toLowerCase(), req);
    check(q.quitada === true, 'quitar la marca');
    r2 = await ctl.leer(undefined);
    check(r2.grupos.find((x) => x.notas.some((n) => n.uuid === N.C1.toLowerCase()))?.notas[0]?.revision === null, 'sin marca después de quitarla');
    check(await falla(ctl.quitar(N.C1, req)) === 404, '⛔ quitar otra vez → 404');
    check(await falla(ctl.marcar(F.C1, RECLAMADA, req)) === 404, '⛔ marcar una FACTURA (no una nota) → 404');
    check(await falla(ctl.marcar('no-es-uuid', RECLAMADA, req)) === 400, '⛔ UUID inválido → 400');
    check(await falla(ctl.marcar(N.C2, { estado: 'pagada' }, req)) === 400, '⛔ estado que no existe → 400');
    check(await falla(ctl.marcar(N.C2, RECLAMADA, { user: {} })) === 400, '⛔ sin usuario en la sesión → 400');

    // ── D. RLS, GRANT y los candados de la tabla ───────────────────────────────────────────────
    console.log('\n— D. RLS entre tenants, GRANT y los candados de la tabla');
    await ctl.marcar(N.C2, RECLAMADA, req);
    const comoOtro = (fn) => knex.transaction(async (trx) => { await trx.raw(`SET LOCAL ROLE ${ROL_API}`); await trx.raw(`SET LOCAL app.tenant_id = '${OTRO_TENANT}'`); return fn(trx); });
    check(Number((await comoOtro((trx) => trx(TABLA).count({ n: '*' })))[0].n) === 0, '⛔ otro tenant no ve las marcas de éste (RLS)');
    check(await falla(comoOtro((trx) => trx(TABLA).insert({ tenant_id: T, cfdi_uuid: N.A1.toLowerCase(), status: 'no_aplica', reason: 'intruso', created_by: 'x' }))) === '42501',
      '⛔ otro tenant no puede escribir una marca a nombre de éste (WITH CHECK)');
    check(await falla(tk.run((trx) => trx(TABLA).where({ cfdi_uuid: N.C2.toLowerCase() }).del())) === '42501', '⛔ app_runtime no puede BORRAR marcas (sin GRANT DELETE)');
    const candado = (p) => falla(knex.transaction(async (trx) => {
      await trx(TABLA).insert({ tenant_id: T, cfdi_uuid: N.A1.toLowerCase(), status: 'capturada_en_kepler', created_by: 'x', ...p });
      throw Object.assign(new Error('sin error'), { code: 'NINGUNO' });
    }));
    check(await candado({}) === 'NINGUNO', 'control: una marca válida entra (y se revierte)');
    check(await candado({ status: 'no_aplica' }) === '23514', '⛔ «no aplica» sin motivo → CHECK de la base');
    check(await candado({ status: 'pagada' }) === '23514', '⛔ estado que no existe → CHECK de la base');
    check(await candado({ cfdi_uuid: N.A1 }) === '23514', '⛔ UUID en mayúsculas → CHECK de la base');
    check(await candado({ cfdi_uuid: N.C2.toLowerCase() }) === '23505', '⛔ dos marcas vivas de la misma nota → índice único');
    await ref.close();
  } finally {
    // ── Limpieza: exactamente lo que se creó ─────────────────────────────────────────────────────
    const err = (qq) => qq.catch((e) => console.log(`  ! limpieza: ${e.message}`));
    const todas = [...Object.values(N), ...Object.values(F)];
    await err(knex(TABLA).where({ tenant_id: T }).whereIn('cfdi_uuid', todas.map((x) => x.toLowerCase())).del());
    await err(knex('fiscal.cfdis').where({ tenant_id: T }).whereIn('uuid', todas).del());
    for (const [tabla, ctids] of Object.entries(sembradas)) {
      if (ctids.length) await err(knex.raw(`DELETE FROM kepler_ods.${tabla} WHERE ctid = ANY(?::tid[])`, [ctids]));
    }
    const quedan = Number((await knex('fiscal.cfdis').where({ tenant_id: T }).whereIn('uuid', todas).count({ n: '*' }))[0].n)
      + Number((await knex(TABLA).whereIn('cfdi_uuid', todas.map((x) => x.toLowerCase())).count({ n: '*' }))[0].n);
    check(quedan === 0, 'limpieza: los CFDI, las marcas y el ODS sembrados se borraron', quedan);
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
