#!/usr/bin/env node
/* eslint-disable no-console */
'use strict';
/**
 * [PGP.266] R2 — El X-D-26 encuentra su egreso y sale de la cola. Servicio REAL (ts-node) contra base real, como app_runtime,
 * con un Kepler sintético en `kepler_ods` (acreedor CZZ267), todo en una transacción que se revierte.
 *
 * El caso: Caja pagó una compra y ligó el egreso a su entrada; días después Kepler recibe el X-D-26. Es el mismo dinero con otra
 * llave, y la cola lo ofrecía para capturarlo otra vez. Verifica (ficha, D2 y D3):
 *   1. exacto (± $1), de una compra, de un gasto o de varios documentos: sale de la bandeja, la campana y «Mi trabajo»;
 *   2. «por confirmar», y NO se oculta: falta un documento en el libro, el importe no coincide, o sobra dinero sin aplicar;
 *   3. un egreso explica UN pago: dos pagos iguales sobre la misma entrada quedan los dos a la vista; el segundo abono sale limpio;
 *   4. CONTROLES: otra sucursal, egreso cancelado, otro tenant y un X-D-26 sin egreso siguen en la cola sin marca; el pago por
 *      banco y el cancelado en Kepler no reclaman el egreso;
 *   5. una pantalla abierta desde antes no lo captura (409), ni por el lote; cancelar el egreso lo devuelve a la cola;
 *   6. el autollenado no registra solo el «por confirmar», y el Cuadre reconoce el ligado con su folio.
 *
 * La cola se arma con la definición de `[CGA-A.22]`, leída de su migración (ver test-newdb-caja-ligar-documento.js).
 */
const fs = require('fs');
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp266-${'x'.repeat(40)}`;

// El candado del corte ([CGS.14]) es otra regla, con su propia prueba: aquí taparía el rechazo que se mide.
process.env.CAJA_CANDADO_CAPTURA = 'off';

const T = '00000000-0000-0000-0000-00000000d01c';
const AUTOR = '00000000-0000-4000-8000-000000000267';
const PROV = 'CZZ267';
let pass = 0, fail = 0, nomedido = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const skip = (m) => { nomedido++; console.log('  ⃝ NO MEDIDO —', m); };

let Servicio, planearVuelta, renglonesLigados, bandejaSinConfirmar, BANDEJAS;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const caja = path.join(__dirname, '../../libs/finance/src/lib/caja');
  ({ CashLedgerService: Servicio } = require(path.join(caja, 'cash-ledger.service.ts')));
  ({ planearVuelta } = require(path.join(caja, 'caja-autollenado.engine.ts')));
  ({ renglonesLigados } = require(path.join(caja, 'caja-pagos-ligados.query.ts')));
  ({ bandejaSinConfirmar } = require(path.join(caja, 'caja-jornadas.query.ts')));
  ({ BANDEJAS } = require(path.join(__dirname, '../../libs/trade/src/lib/users/me-work.ts')));
} catch (e) {
  console.log(`  ⃝ NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp266-liga-xd26');

const servicio = (trx) => new Servicio(
  { run: (fn) => trx.transaction((sp) => fn(sp)) },
  { requireTenantId: () => T, get: () => ({ tenantId: T, userId: AUTOR }) },
);
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { status: e?.getStatus?.() ?? e?.status ?? 0, msg: String(e?.message) }; }
}

const MIGS = path.join(__dirname, '..', 'migrations-newdb');
const MIG_A22 = '20261019143732_cga_a22_route_collections_en_vivo_por_fdw.js';
const ESCRIBE_LA_COLA = /CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(?:finance\.v_caja_movimientos_pendientes|\$\{PEND\})\s+AS/;
/** La cola como en prod. Devuelve la razón si no se puede medir. */
async function armarCola(trx, hayRol) {
  const ultima = fs.readdirSync(MIGS).filter((f) => f.endsWith('.js')).sort()
    .filter((f) => ESCRIBE_LA_COLA.test(fs.readFileSync(path.join(MIGS, f), 'utf8'))).pop();
  if (ultima !== MIG_A22) return `la vista de la cola la escribe ${ultima}, posterior a [CGA-A.22]: actualizar de dónde sale`;
  const def = fs.readFileSync(path.join(MIGS, MIG_A22), 'utf8').match(/const DEF_PENDIENTES = `([\s\S]*?)`;/)?.[1];
  if (!def) return `no encontré DEF_PENDIENTES en ${MIG_A22}`;
  if (!(await trx.raw(`SELECT to_regclass('analytics.route_collections') AS t`)).rows[0].t) {
    await trx.raw(`CREATE TABLE analytics.route_collections (tenant_id uuid NOT NULL, truck text, almacen text, cobro_folio text, fecha date,
      cuenta text, doc_tipo text, folio_corte text, importe numeric, referencia text)`);
  }
  await trx.raw('DROP VIEW IF EXISTS finance.v_caja_movimientos_pendientes CASCADE');
  await trx.raw(`CREATE VIEW finance.v_caja_movimientos_pendientes AS ${def}`);
  if (hayRol) await trx.raw('GRANT SELECT ON analytics.route_collections, finance.v_caja_movimientos_pendientes TO app_runtime');
  return null;
}

(async () => {
  console.log('\n[PGP.266] R2: el X-D-26 encuentra su egreso y sale de la cola — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  const falta = (await knex.raw(`SELECT t FROM unnest(ARRAY['kepler_ods.kdxf','kepler_ods.kdm1','kepler_ods.kdb1','analytics.mv_caja_movimientos',
      'analytics.bank_movement_legs','finance.cash_ledger','finance.cash_ledger_cuts']) t WHERE to_regclass(t) IS NULL`)).rows.map((r) => r.t);
  if (falta.length) { console.log(`  · NO MEDIDO: este entorno no tiene ${falta.join(', ')}`); await knex.destroy(); process.exit(2); }
  const hayRol = (await knex.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`)).rows.length === 1;

  try {
    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const noArmada = await armarCola(trx, hayRol);
      if (noArmada) { skip(noArmada); throw ROLLBACK; }
      for (const [c1, nombre] of [['0011', 'CAJA GENERAL'], ['0004', 'BANCO DE PRUEBA']]) {
        if (!(await trx('kepler_ods.kdb1').whereRaw('btrim(c1) = ?', [c1]).first())) {
          await trx('kepler_ods.kdb1').insert({ sucursal: '00', c1, c2: nombre, c3: c1 === '0011' ? 'EFECTIVO' : 'BANCO', c5: c1 === '0011' ? '102-001' : '102-004' });
        }
      }
      if (!(await trx('finance.cash_ledger_cuts').where('tenant_id', T).where('fecha', '<=', '2025-03-01').first())) {
        await trx('finance.cash_ledger_cuts').insert({ tenant_id: T, folio: `PGP266-${Date.now()}`, fecha: '2025-03-01', sucursal: '00',
          fondo_inicial: 0, fondo_origen: 'contado', created_by: AUTOR, created_by_username: 'pgp266' });
      }

      /** Una entrada (XA2001) o un gasto (XA1001) de Kepler. */
      const documento = (folio, importe, { suc = '00', tipo = 20 } = {}) => trx('kepler_ods.kdm1').insert({
        sucursal: suc, c1: suc, c2: 'X', c3: 'A', c4: tipo, c5: 1, c6: folio, c9: '2025-03-04', c10: PROV, c16: importe, c43: '' });
      /** Un X-D-26 y lo que aplicó: `[[folio, importe, tipo?], …]`. `importe` = lo que salió, si no es la suma. */
      const pago = async (folio, aplica, { suc = '00', cuenta = '0011', cancelado = false, importe } = {}) => {
        const total = importe ?? aplica.reduce((s, a) => s + a[1], 0);
        await trx('kepler_ods.kdm1').insert({ sucursal: suc, c1: suc, c2: 'X', c3: 'D', c4: 26, c5: 1, c6: folio, c9: '2025-03-10', c10: PROV,
          c16: total, c31: 'Che', c32: 'PROVEEDOR DE PRUEBA', c43: cancelado ? 'C' : '', c45: cuenta, c68: '2025-03-10' });
        for (const [doc, monto, tipo = 20] of aplica) {
          await trx('kepler_ods.kdxf').insert({ sucursal: suc, c1: suc, c2: PROV, c3: '2025-03-10', c4: 26, c5: 1, c6: folio, c7: tipo, c8: 1, c9: doc, c10: monto });
        }
      };
      let n = 0;
      const egreso = async (ref, monto, extra = {}) => (await trx('finance.cash_ledger').insert({
        tenant_id: T, folio: `CG-2025-8${String(++n).padStart(4, '0')}`, tipo: 'gasto', sucursal: '00', fecha: '2025-03-05', kepler_cuenta: '201-001', kepler_concepto: '001',
        glosa: 'egreso de prueba pgp266', monto, origen_tipo: ref.includes('|XA1001|') ? 'gasto' : 'orden_entrada', origen_ref: ref, created_by: AUTOR, ...extra,
      }).returning('*'))[0];
      const ref = (folio, suc = '00') => `${suc}|X-D-26|${folio}|0011`;

      // 1. Exactos.
      await documento('2670001', 1000); const e1 = await egreso('00|XA2001|2670001', 1000);
      await pago('P267001', [['2670001', 1000]]);
      await documento('2670002', 500, { tipo: 10 }); await egreso('00|XA1001|2670002', 500.8);
      await pago('P267002', [['2670002', 500, 10]]);                                   // un gasto, con 80 centavos de diferencia
      await documento('2670003', 300); await documento('2670004', 700);
      await egreso('00|XA2001|2670003', 300); await egreso('00|XA2001|2670004', 700);
      await pago('P267003', [['2670003', 300], ['2670004', 700]]);                     // dos entradas, las dos en el libro
      // 2. Por confirmar.
      await documento('2670005', 300); await documento('2670006', 700); await egreso('00|XA2001|2670005', 300);
      await pago('P267005', [['2670005', 300], ['2670006', 700]]);                     // falta una en el libro
      await documento('2670007', 1000); await egreso('00|XA2001|2670007', 995);
      await pago('P267007', [['2670007', 1000]]);                                      // cinco pesos de diferencia
      await documento('2670008', 400); await egreso('00|XA2001|2670008', 400);
      await pago('P267008', [['2670008', 400]], { importe: 900 });                     // 500 sin aplicar
      await documento('2670040', 300); await documento('2670041', 50);
      const e40 = await egreso('00|XA2001|2670040', 300);
      await pago('P267040', [['2670040', 300], ['2670041', 50]], { importe: 300 });  // el importe coincide, pero cubre otra entrada que nadie registró
      // 3. Un egreso, un pago.
      await documento('2670010', 1000); await egreso('00|XA2001|2670010', 500);
      await pago('P267010', [['2670010', 500]]); await pago('P267011', [['2670010', 500]]);
      await documento('2670012', 1000); await egreso('00|XA2001|2670012', 400);
      await pago('P267012', [['2670012', 400]]); await pago('P267013', [['2670012', 600]]);
      await documento('2670014', 1000); await egreso('00|XA2001|2670014', 500);
      await pago('P267014', [['2670014', 500]]); await pago('P267015', [['2670014', 500]]);
      await egreso(ref('P267015'), 500, { origen_tipo: 'pago_proveedor' });            // el gemelo ya tiene su renglón propio
      // 4. Controles.
      await documento('2670020', 800, { suc: '08' }); await documento('2670020', 800); await egreso('00|XA2001|2670020', 800);
      await pago('P267020', [['2670020', 800]], { suc: '08' });                        // el mismo folio en otra sucursal
      await documento('2670021', 800);
      await egreso('00|XA2001|2670021', 800, { estado: 'cancelado', cancel_reason: 'egreso de prueba por error', cancelled_by: AUTOR, cancelled_at: trx.fn.now() });
      await pago('P267021', [['2670021', 800]]);
      await documento('2670022', 800); await pago('P267022', [['2670022', 800]]);      // nadie lo pagó en caja
      await documento('2670023', 300); await egreso('00|XA2001|2670023', 300);
      await pago('P267023', [['2670023', 300]]); await pago('P267024', [['2670023', 300]], { cuenta: '0004' });
      await documento('2670025', 300); await egreso('00|XA2001|2670025', 300);
      await pago('P267025', [['2670025', 300]]); await pago('P267026', [['2670025', 300]], { cancelado: true });
      await documento('2670030', 800); await pago('P267030', [['2670030', 800]]);      // el egreso es de otro tenant
      const otro = '00000000-0000-0000-0000-000000000267';
      let conOtroTenant = false;
      try {
        await trx.transaction(async (sp) => {
          await sp('identity.tenants').insert({ id: otro, slug: 'prueba-267', nombre: 'Prueba 267' });
          await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [otro]);
          await sp('finance.cash_ledger').insert({ tenant_id: otro, folio: 'CG-2025-89999', tipo: 'gasto', sucursal: '00', fecha: '2025-03-05', kepler_cuenta: '201-001',
            kepler_concepto: '001', glosa: 'egreso de otro tenant', monto: 800, origen_tipo: 'orden_entrada', origen_ref: '00|XA2001|2670030', created_by: AUTOR });
        });
        conOtroTenant = true;
      } catch (e) { skip(`otro tenant: ${e.message}`); }
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);

      if (hayRol) await trx.raw('SET LOCAL ROLE app_runtime'); else skip('sin app_runtime: corre como superusuario');
      const s = servicio(trx);
      const cola = async () => {
        const r = await s.movimientosPendientes({ from: '2025-03-01', to: '2025-03-31', limit: 500 });
        return { ...r, por: new Map(r.rows.map((x) => [x.origen_ref, x])) };
      };
      const campana = async () => (await bandejaSinConfirmar(trx, T, '2025-03-31')).movimientos;
      const bandeja = BANDEJAS.find((b) => b.id === 'caja-por-confirmar');
      const miTrabajo = async () => (await bandeja.medir(trx, { tenantId: T, userId: AUTOR, sucursales: null })).total;

      const c = await cola();
      const fuera = (f, m, suc) => ok(!c.por.has(ref(f, suc)), m);
      const limpio = (f, m, suc) => ok(c.por.has(ref(f, suc)) && c.por.get(ref(f, suc)).ya_en_libro == null, `${m} ${c.por.has(ref(f, suc)) ? '' : ' (no está en la cola)'}`);
      const duda = (f, folios, m) => {
        const y = c.por.get(ref(f))?.ya_en_libro;
        ok(y?.como === 'documento_pagado' && y?.certeza === 'por_confirmar' && y?.folio === folios, `${m} (dice: ${JSON.stringify(y ?? 'no está')})`);
      };
      console.log('── 1. Exactos: salen de la cola ──');
      fuera('P267001', 'la compra pagada en caja: su X-D-26 ya no se ofrece');
      fuera('P267002', 'un gasto, con 80 centavos de diferencia: tampoco');
      fuera('P267003', 'un X-D-26 que paga dos entradas, las dos en el libro: tampoco');
      console.log('── 2. Por confirmar: se marcan, no se ocultan ──');
      duda('P267005', 'CG-2025-80005', 'falta una de las dos entradas en el libro');
      duda('P267007', 'CG-2025-80006', 'el importe difiere por $5');
      duda('P267008', 'CG-2025-80007', 'el pago trae $500 sin aplicar');
      duda('P267040', e40.folio, 'el importe coincide, pero Kepler dice que cubre además otra entrada');
      console.log('── 3. Un egreso explica UN pago ──');
      duda('P267010', 'CG-2025-80009', 'dos pagos iguales de la misma entrada: el primero queda a la vista');
      duda('P267011', 'CG-2025-80009', '… y el segundo también');
      fuera('P267012', 'el abono que coincide con el egreso sale');
      limpio('P267013', 'el segundo abono de esa entrada es trabajo normal, sin marca');
      fuera('P267014', 'si el gemelo ya tiene su renglón propio, el otro sí se liga');
      console.log('── 4. Controles ──');
      limpio('P267020', 'el mismo folio en otra sucursal no se liga', '08');
      limpio('P267021', 'un egreso cancelado no liga nada');
      limpio('P267022', 'un pago sin egreso sigue como siempre');
      fuera('P267023', 'el pago del banco no reclama el egreso de la caja');
      fuera('P267025', 'el X-D-26 cancelado en Kepler no reclama el egreso');
      if (conOtroTenant) limpio('P267030', 'el egreso de otro tenant no liga nada');

      console.log('── 5. Las tres listas cuentan lo mismo ──');
      const nuestras = c.rows.filter((r) => r.entidad_code === PROV).length;
      ok(nuestras === 11, `la bandeja ofrece 11 pagos: 6 por confirmar y 5 normales (dio ${nuestras})`);
      const [b0, w0] = [await campana(), await miTrabajo()];
      ok(b0 === c.total, `la campana cuenta lo mismo que la bandeja (${b0} = ${c.total})`);
      ok(c.ya_en_libro === 6, `la bandeja avisa de 6 por confirmar (dice ${c.ya_en_libro})`);

      console.log('── 6. Una pantalla abierta desde antes ──');
      const captura = { tipo: 'gasto', fecha: '2025-03-10', sucursal: '00', kepler_cuenta: '201', kepler_concepto: '001', glosa: 'X-D-26 P267001 · prueba',
        monto: 1000, origen_tipo: 'pago_proveedor', origen_ref: ref('P267001') };
      const r1 = await rechazo(() => s.create(captura, { id: AUTOR, username: 'pgp266' }));
      ok(r1?.status === 409 && r1.msg.includes(e1.folio), `capturarlo a mano da 409 y nombra el egreso (dio ${r1 ? `${r1.status} ${r1.msg.slice(0, 90)}` : 'pasó'})`);
      const r2 = await rechazo(() => s.create({ ...captura, glosa: 'X-D-26 P267022 · prueba', monto: 800, origen_ref: ref('P267022') }, { id: AUTOR, username: 'pgp266' }));
      ok(r2?.status !== 409, `CONTROL: el pago normal no recibe ese 409 (${r2 ? `${r2.status} ${r2.msg.slice(0, 90)}` : 'se capturó'})`);
      const lote = await s.crearLote({ items: [{ origen_ref: ref('P267001') }] }, { id: AUTOR, username: 'pgp266' }).catch((e) => ({ filas: [{ estado: `error ${e.message}` }] }));
      ok(lote.filas[0].estado !== 'guardado', `por el lote tampoco entra (${lote.filas[0].estado}: ${String(lote.filas[0].motivo).slice(0, 90)})`);
      ok(!(await trx('finance.cash_ledger').where({ tenant_id: T, origen_ref: ref('P267001') }).first()), 'en la base no quedó ningún segundo renglón');

      console.log('── 7. Autollenado y Cuadre ──');
      const plan = planearVuelta(c.rows.map((r) => ({ ...r, confirmable: true, cuenta_fuente: 'documento' })), { piso: '2025-01-01', hoy: '2025-12-31' });
      ok(!plan.aplicar.includes(ref('P267010')) && !plan.aplicar.includes(ref('P267007')) && plan.aplicar.includes(ref('P267022')),
        'el autollenado deja los «por confirmar» a una persona y sí registra el normal');
      const lig = await renglonesLigados(trx, [ref('P267001'), ref('P267007'), ref('P267022')]);
      ok(lig.length === 1 && lig[0].origen_ref === ref('P267001') && lig[0].folio === e1.folio, 'el Cuadre reconoce sólo el ligado, con el folio de su egreso');

      console.log('── 8. Cancelar el egreso lo devuelve ──');
      await trx('finance.cash_ledger').where({ id: e1.id }).update({ estado: 'cancelado', cancel_reason: 'prueba de regreso', cancelled_by: AUTOR, cancelled_at: trx.fn.now() });
      const c2 = await cola();
      ok(c2.por.has(ref('P267001')) && c2.por.get(ref('P267001')).ya_en_libro == null, 'vuelve a la bandeja, sin marca');
      ok((await campana()) === b0 + 1 && (await miTrabajo()) === w0 + 1, `y la campana y «Mi trabajo» suman uno (${b0}→${await campana()}, ${w0}→${await miTrabajo()})`);
      throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) { fail++; console.log('  ✗', e.stack ?? e.message); } }
  await knex.destroy();
  console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nomedido} no medido`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
})();
