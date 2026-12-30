#!/usr/bin/env node
'use strict';
/**
 * [PGP.266] R1 — Lo que Caja General ya pagó en efectivo no se vuelve a pagar. Servicio REAL (ts-node) contra base real, como
 * app_runtime, con un Kepler sintético en `kepler_ods` (acreedor CZZ266), todo en una transacción que se revierte.
 *
 * El caso: Caja General pagó una compra y la ligó a su entrada en `finance.cash_ledger`; nadie capturó su X-D-26, Kepler la
 * sigue debiendo y el Calendario la ofrecía completa. Verifica (la tabla de pruebas de la ficha, D1 y D3):
 *   1. pagada completa: no sale en la lista, sí en «pagadas en caja» con su folio, y programarla da 409 con el porqué;
 *   2. pagada en parte: la lista ofrece sólo el resto; el resto se programa y un centavo más no;
 *   3. egreso cancelado (o borrado): la factura se libera completa;
 *   4. un gasto (X-A-10) se frena igual que una compra;
 *   5. CONTROL: el mismo folio en OTRA sucursal, y una factura sin egreso, se programan como siempre;
 *   6. Kepler registra su X-D-26 de la 0011 por una parte: no se resta dos veces. ⛔ CONTROLES: el de un banco, el cancelado y
 *      el que tiene su propio renglón en el libro no cuentan como el pago de este egreso;
 *   7. ya programada y Caja la paga después: preparar, autorizar y liberar el día dan 409; en efectivo, marcar pagado no se frena;
 *   8. una obligación CAPTURADA con su llave de Kepler se frena igual;
 *   9. el egreso de otro tenant no frena nada.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp266-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, llave;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ PaymentCalendarService: Servicio, keplerPayableId: llave } = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/payment-calendar.service.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp266-pagado-en-caja');

const PROV = 'CZZ266';
const AUTOR = '00000000-0000-4000-8000-000000000266';

function servicio(trx) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
    tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    ledger: null,
  });
  // La norma fiscal del CFDI ([PGP.225]) es otra regla, con su propia prueba: aquí no se mide.
  s.assertNormaFiscal = async () => undefined;
  return s;
}
/** El status HTTP y el mensaje con que rechaza el servicio (null si no rechazó). */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { status: e?.getStatus?.() ?? e?.status ?? 0, msg: String(e?.message) }; }
}

(async () => {
  console.log('\n[PGP.266] R1: lo pagado en caja no se paga otra vez — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = await knex.raw(`SELECT to_regclass('kepler_ods.kdxe') IS NOT NULL AND to_regclass('kepler_ods.kdxf') IS NOT NULL
                                       AND to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('analytics.v_supplier_payables') IS NOT NULL
                                       AND to_regclass('finance.cash_ledger') IS NOT NULL AS ods`);
    if (!hay.rows[0].ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods, la vista de por pagar o el libro de caja'); await knex.destroy(); process.exit(2); }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      const DIA = '2099-03-10';
      const [prov] = await trx('catalog.suppliers').insert({ tenant_id: T, code: PROV, name: 'PROVEEDOR DE PRUEBA 266' }).returning('*');
      const factura = (folio, importe, { suc = '00', tipo = 20 } = {}) => trx('kepler_ods.kdxe').insert({
        sucursal: suc, c1: suc, c2: PROV, c3: 'A', c4: tipo, c5: 1, c6: folio, c7: '2099-03-01', c10: '2099-03-09', c11: importe, c20: importe,
      });
      /** Un pago de Kepler (X-D-26) aplicado a una factura, por la cuenta dada. */
      const pagoKepler = async (pago, folio, importe, { cuenta = '0011', cancelado = false } = {}) => {
        await trx('kepler_ods.kdxe').insert({ sucursal: '00', c1: '00', c2: PROV, c3: 'D', c4: 26, c5: 1, c6: pago, c7: '2099-03-05', c11: importe, c20: 0 });
        await trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: pago, c9: '2099-03-05', c10: PROV, c16: importe, c43: cancelado ? 'C' : '', c45: cuenta });
        await trx('kepler_ods.kdxf').insert({ sucursal: '00', c1: '00', c2: PROV, c3: '2099-03-05', c4: 26, c5: 1, c6: pago, c7: 20, c8: 1, c9: folio, c10: importe });
      };
      let n = 0;
      const egreso = async (doc, monto, extra = {}) => (await trx('finance.cash_ledger').insert({
        tenant_id: T, folio: `CG-2099-9${String(++n).padStart(4, '0')}`, tipo: 'gasto', sucursal: '00', fecha: '2099-03-02', kepler_cuenta: '201-001', kepler_concepto: '001',
        glosa: 'egreso de prueba pgp266', monto, origen_tipo: doc.includes('|XA1001|') ? 'gasto' : 'orden_entrada', origen_ref: doc, created_by: AUTOR, ...extra,
      }).returning('*'))[0];
      const id = (folio, { suc = '00', tipo = '20' } = {}) => llave(suc, tipo, '1', folio);
      const item = (folio, applied_amount, o) => ({ obligation_source: 'kepler_payable', obligation_id: id(folio, o), applied_amount });

      await factura('2660001', 1000);                         // 1. pagada completa
      await factura('2660002', 1000);                         // 2. pagada en parte
      await factura('2660003', 1000);                         // 3. egreso cancelado
      await factura('2660004', 500, { tipo: 10 });            // 4. gasto
      await factura('2660001', 700, { suc: '08' });           // 5. el mismo folio en otra sucursal
      await factura('2660006', 300);                          // 5. sin egreso
      for (const f of ['2660010', '2660011', '2660012', '2660013']) await factura(f, 1000); // 6.
      await factura('2660020', 1000); await factura('2660021', 1000); await factura('2660022', 1000); // 7.
      await factura('2660030', 1000);                         // 8. capturada
      await factura('2660040', 1000);                         // 9. otro tenant

      const e1 = await egreso('00|XA2001|2660001', 1000);
      await egreso('00|XA2001|2660002', 400);
      await egreso('00|XA2001|2660003', 1000, { estado: 'cancelado', cancel_reason: 'egreso de prueba por error', cancelled_by: AUTOR, cancelled_at: trx.fn.now() });
      await egreso('00|XA1001|2660004', 500);
      for (const f of ['2660010', '2660011', '2660012', '2660013']) await egreso(`00|XA2001|${f}`, 400);
      await pagoKepler('P266010', '2660010', 400);
      await pagoKepler('P266011', '2660011', 100, { cuenta: '0004' });
      await pagoKepler('P266012', '2660012', 400, { cancelado: true });
      await pagoKepler('P266013', '2660013', 400);
      await egreso('00|X-D-26|P266013|0011', 400, { origen_tipo: 'pago_proveedor' });

      const otro = '00000000-0000-0000-0000-000000000266';
      const [{ hay: tablaTenants }] = (await trx.raw(`SELECT to_regclass('identity.tenants') IS NOT NULL AS hay`)).rows;
      let conOtroTenant = false;
      if (tablaTenants) {
        try {
          await trx.transaction(async (sp) => {
            await sp('identity.tenants').insert({ id: otro, slug: 'prueba-266', nombre: 'Prueba 266' });
            await sp.raw("SELECT set_config('app.tenant_id', ?, true)", [otro]);
            await sp('finance.cash_ledger').insert({ tenant_id: otro, folio: 'CG-2099-90999', tipo: 'gasto', sucursal: '00', fecha: '2099-03-02', kepler_cuenta: '201-001', kepler_concepto: '001',
              glosa: 'egreso de otro tenant', monto: 1000, origen_tipo: 'orden_entrada', origen_ref: '00|XA2001|2660040', created_by: AUTOR });
          });
          conOtroTenant = true;
        } catch (e) { console.log(`  ◻ 9. NO MEDIDO — no se pudo sembrar otro tenant: ${e.message.slice(0, 140)}`); }
        await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      }
      await trx('budget.daily_capacity').insert({ tenant_id: T, capacity_date: DIA, authorized_amount: 100000 });
      const [cap] = await trx('commercial.supplier_payment_obligations').insert({
        tenant_id: T, supplier_id: prov.id, invoice_folio: 'F-266', concept: 'prueba 266', original_amount: 1000, original_due_date: '2099-03-09', status: 'pending', authorized_by: 'prueba',
        kepler_sucursal: '00', kepler_doc_tipo: 20, kepler_doc_sub: 1, kepler_folio: '2660030',
      }).returning('*');
      await egreso('00|XA2001|2660030', 1000);

      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime', '0. corre con el rol de la app');
      const s = servicio(trx);
      const lista = async () => new Map((await s.listObligations({ search: PROV, limit: 5000 })).rows.map((r) => [r.entity_ref, Number(r.available_amount)]));
      const ref = (folio, { suc = '00', tipo = '20' } = {}) => `oblig:${suc}|${tipo}|1|${folio}`;
      const crear = (items) => s.createAllocation({ date: DIA, items }, 'prueba');

      const l = await lista();
      const enCaja = new Map((await s.listPagadasEnCaja()).filter((r) => r.folio.startsWith('266')).map((r) => [r.entity_ref, r]));

      // ── 1. Pagada completa.
      const p1 = enCaja.get(ref('2660001'));
      ok(!l.has(ref('2660001')), '1. la pagada completa en caja no sale en la lista');
      ok(p1 && p1.caja_folio === e1.folio && p1.caja_fecha === '2099-03-02' && p1.pagado === 1000 && p1.pendiente === 1000, `1. sale en «pagadas en caja» con su folio y su día (${p1?.caja_folio}, ${p1?.caja_fecha})`);
      const r1 = await rechazo(() => crear([item('2660001', 1000)]));
      ok(r1?.status === 409 && r1.msg.includes(e1.folio) && /No se vuelve a pagar/.test(r1.msg), `1. ⛔ programarla: 409 (${r1?.msg})`);

      // ── 2. Pagada en parte.
      ok(l.get(ref('2660002')) === 600, `2. la pagada en parte ofrece sólo el resto (${l.get(ref('2660002'))} de 1000)`);
      const r2 = await rechazo(() => crear([item('2660002', 600.01)]));
      ok(r2?.status === 409 && /Sólo faltan \$600\.00/.test(r2.msg), `2. ⛔ un centavo más que el resto: 409 (${r2?.msg})`);
      const a2 = await crear([item('2660002', 500)]);
      const r2b = await rechazo(() => crear([item('2660002', 100.01)]));
      ok(a2 && r2b?.status === 400 && /reservados \$500\.00/.test(r2b.msg), `2. ⛔ el resto no se reserva dos veces (${r2b?.msg})`);
      const r2c = await rechazo(() => s.addItem(a2.id, item('2660001', 1000), 'prueba'));
      ok(r2c?.status === 409, '2. ⛔ sumar a un pago que ya existe una factura pagada en caja: 409');

      // ── 3 y 4. Egreso cancelado y gasto.
      ok(l.get(ref('2660003')) === 1000 && !enCaja.has(ref('2660003')), '3. con el egreso cancelado la factura se libera completa');
      const r4 = await rechazo(() => crear([item('2660004', 500, { tipo: '10' })]));
      ok(!l.has(ref('2660004', { tipo: '10' })) && r4?.status === 409, '4. un gasto X-A-10 pagado en caja se frena igual');

      // ── 5. Controles.
      ok(l.get(ref('2660001', { suc: '08' })) === 700 && l.get(ref('2660006')) === 300, '5. CONTROL: el mismo folio en otra sucursal y la factura sin egreso se ofrecen completas');
      ok((await rechazo(() => crear([item('2660001', 700, { suc: '08' })]))) === null && (await rechazo(() => crear([item('2660006', 300)]))) === null, '5. CONTROL: y se programan');

      // ── 6. Kepler ya tiene una parte.
      ok(l.get(ref('2660010')) === 600 && !enCaja.has(ref('2660010')), `6. con su X-D-26 de la 0011 el egreso deja de restarse (${l.get(ref('2660010'))} = lo que Kepler debe)`);
      ok(l.get(ref('2660011')) === 500, `6. ⛔ un pago de banco no es el de la caja: se sigue restando (${l.get(ref('2660011'))})`);
      ok(l.get(ref('2660012')) === 600, `6. ⛔ un X-D-26 cancelado no cuenta (${l.get(ref('2660012'))})`);
      ok(l.get(ref('2660013')) === 200, `6. ⛔ un X-D-26 con su propio renglón en el libro es otro egreso (${l.get(ref('2660013'))})`);

      // ── 7. Ya programada, y Caja la paga después.
      const a7 = await crear([item('2660020', 1000)]), b7 = await crear([item('2660021', 1000)]), c7 = await crear([item('2660022', 1000)]);
      const efectivo = { payment_method: 'efectivo', cash_register_text: 'Caja General' };
      await s.prepare(b7.id, efectivo, 'prueba');
      await s.prepare(c7.id, efectivo, 'prueba');
      await s.authorize(c7.id, 'direccion');
      for (const f of ['2660020', '2660021', '2660022']) await egreso(`00|XA2001|${f}`, 1000);
      const r7a = await rechazo(() => s.prepare(a7.id, efectivo, 'prueba'));
      ok(r7a?.status === 409, `7. ⛔ preparar lo que Caja ya pagó: 409 (${r7a?.status})`);
      const r7b = await rechazo(() => s.authorize(b7.id, 'direccion'));
      ok(r7b?.status === 409 && /en efectivo/.test(r7b.msg), `7. ⛔ autorizarlo: 409 (${r7b?.status})`);
      await trx('finance.payment_allocations').whereNotIn('id', [b7.id, c7.id]).whereIn('lot_id', trx('finance.payment_calendar_lots').select('id').where({ lot_date: DIA })).del();
      await trx('finance.payment_allocations').whereIn('id', [b7.id, c7.id]).update({ priority_rank: 1 });
      const r7c = await rechazo(() => s.releaseLot(DIA, 'direccion'));
      ok(r7c?.status === 409, `7. ⛔ liberar el día completo: 409 (${r7c?.status}: ${r7c?.msg?.slice(0, 80)})`);
      const r7d = await rechazo(() => s.execute(c7.id, 'tesoreria', DIA));
      ok(r7d === null, `7. el efectivo ya autorizado se marca pagado: ese egreso ES el pago (${r7d ? r7d.msg : 'pasó'})`);

      // ── 8. Capturada.
      const r8 = await rechazo(() => crear([{ obligation_source: 'supplier_payable', obligation_id: cap.id, applied_amount: 1000 }]));
      ok(!l.has(ref('2660030')) && r8?.status === 409, `8. una obligación capturada con su llave se frena igual (${r8?.status})`);

      // ── 9. Otro tenant.
      if (conOtroTenant) ok(l.get(ref('2660040')) === 1000, '9. el egreso de otro tenant no frena nada');
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ se cayó:', e.stack || e); }
  }
  console.log(`\n  ${pass} ✓ · ${fail} ✗\n`);
  await knex.destroy();
  process.exit(fail ? 1 : 0);
})();
