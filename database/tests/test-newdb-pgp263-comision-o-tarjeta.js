#!/usr/bin/env node
'use strict';
/**
 * [PGP.263] Una comisión del banco o una compra con tarjeta no marca pagado a un proveedor — servicio REAL (ts-node)
 * contra base real, como app_runtime, todo dentro de una transacción que se revierte al final (cero efecto).
 *
 * Cada pago tiene su importe y UNA salida por ese importe, su mismo día: lo único que cambia es el concepto. El valor
 * esperado sale de qué es cada salida para el banco, no de la expresión que la reconoce:
 *   1. SPEI y recibo de luz («COMISION FEDERAL…»): se pagan. Sin concepto: se paga, como antes (control);
 *   2. ⛔ comisión, IVA de la comisión y compra con tarjeta: siguen pendientes, sin evidencia;
 *   3. el SPEI verdadero ya no se disputa con la comisión por el mismo importe de otra cuenta;
 *   4. el cargo de un CONTRATO sí se paga con su comisión (generado por su camino real);
 *   5. los candados que protegen (liberar a la semana, «ya salió», ajustar al saldo): la comisión no es la salida de un
 *      proveedor y sí la del contrato; ⛔ la compra con tarjeta SIGUE contando: no se afirma que no salió;
 *   6. «Marcar pagado»: con la comisión no hay salida; con la tarjeta se pide revisarla.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp263-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, V, S, D, VAL, CON, MES;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const lib = (f) => require(path.join(__dirname, '../../libs/finance/src/lib', f));
  ({ PaymentCalendarService: Servicio } = lib('payment-calendar/payment-calendar.service.ts'));
  V = lib('payment-calendar/pagos-vencidos.sql.ts');
  S = lib('payment-calendar/salio-antes-de-cambiar.ts');
  D = lib('payment-calendar/debe-menos.ts');
  VAL = lib('payment-calendar/validacion-pago.sql.ts');
  CON = lib('charge-contracts/contratos-de-cargo.sql.ts');
  MES = lib('charge-contracts/cargo-del-mes.sql.ts');
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp263-comision-o-tarjeta');

function servicio(trx) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    logger: { log() {}, warn() {}, error() {}, debug() {} },
    tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    ledger: null,
  });
  return s;
}

// Las formas que escribe cada banco, con los números y los comercios inventados.
const SPEI = 'SPEI ENVIADO BANCO/0000000000 000 0000000';
const LUZ = 'COMISION FEDERAL DE ELECTRICIDAD';
const COMISION = 'APLI TASA DE DES DEBITO/000000000 TERMINALES PUNTO DE VENTA';
const IVA = 'IVA TASA DE DESC CREDITO/000000000 TERMINALES PUNTO DE VENTA';
const TARJETA = 'Compra - Disposicion por POS por (850.00) mxn en COMERCIO DE PRUEBA | Recibo # 0';
const CUOTA = 'COM SERV BANCA DE PRUEBA/00000000';

(async () => {
  console.log('\n[PGP.263] Una comisión o una compra con tarjeta no marca pagado a un proveedor — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    await knex.transaction(async (trx) => {
      await trx.raw('SELECT set_config(\'app.tenant_id\', ?, true)', [T]);
      // Un año lejano: ningún dato real cae en la ventana.
      const HOY = '2099-05-20', DIA = '2099-05-10';
      await trx('finance.bank_accounts').where({ tenant_id: T }).update({ active: false });
      const cuenta = async (bank, label) => (await trx('finance.bank_accounts')
        .insert({ tenant_id: T, bank, account_label: label, kind: 'bank', active: true }).returning('*'))[0];
      const bbva = await cuenta('BBVA', 'PRUEBA-263-1'), bajio = await cuenta('BBAJIO', 'PRUEBA-263-2');
      let n = 0;
      const edo = {};
      for (const c of [bbva, bajio]) {
        edo[c.id] = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: c.id, period: '2099-05' }).returning('*'))[0];
        await trx('finance.bank_statement_files').insert({ tenant_id: T, bank_account_id: c.id, bank: 'prueba', file_sha1: `pgp263-${n++}`,
          date_from: '2099-05-01', date_to: '2099-05-19', lines_in_file: 1, lines_new: 1, opening_balance: 0, closing_balance: 0,
          total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo' });
      }
      const salida = async (c, fecha, monto, concepto) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: c.id, statement_id: edo[c.id].id, movement_date: fecha, amount_out: monto, concept: concepto,
        client_uuid: `pgp263-${Date.now()}-${n++}`,
      }).returning('*'))[0];
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: DIA }).returning('*'))[0];
      const pago = async (monto, extra = {}) => (await trx('finance.payment_allocations')
        .insert({ tenant_id: T, lot_id: lote.id, classification: 'gasto', amount_assigned: monto, ...extra }).returning('*'))[0];

      // El cargo del contrato, por su camino real: una cuota fija que el banco cobra como comisión.
      const contrato = await CON.crearContrato(trx, T, 'smoke_pgp263', { cuenta_id: bbva.id, cadencia: 'mensual', tipo: 'cuota_comision',
        acreedor: 'Banca de prueba', dia_desde: 10, dia_hasta: 10, inicio: '2099-01-01',
        renglones: [{ concepto: 'comision', descripcion: 'Servicio de banca', cabeza_banco: 'COM SERV BANCA', regla_importe: 'fijo', importe_fijo: 830.5 }] });
      await CON.confirmarContrato(trx, T, contrato, 'smoke_pgp263', {});

      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime', '0. corre con el rol de la app');
      await MES.generarCargosDelMes(trx, T, 'smoke_pgp263', '2099-05-09');
      const delContrato = (await trx.raw(`
        SELECT a.id::text AS id, a.amount_assigned::float8 AS monto, to_char(l.lot_date, 'YYYY-MM-DD') AS dia
          FROM finance.payment_allocations a
          JOIN finance.payment_calendar_lots l ON l.id = a.lot_id
          JOIN finance.payment_allocation_items i ON i.allocation_id = a.id AND i.obligation_source = 'financial_commitment'
          JOIN finance.financial_commitments fc ON fc.id = i.obligation_id AND fc.contract_id = ?
         WHERE fc.period = '2099-05'`, [contrato])).rows[0];
      ok(delContrato?.monto === 830.5 && delContrato?.dia === DIA, `0. el contrato programó su cargo de mayo (${JSON.stringify(delContrato ?? null)})`);

      // Un pago por concepto, cada uno con su importe.
      const caso = async (monto, concepto, c = bbva) => { const a = await pago(monto); const m = await salida(c, DIA, monto, concepto); return { ...a, monto, mov: m.id }; };
      const spei = await caso(1101.01, SPEI), luz = await caso(1202.02, LUZ), mudo = await caso(1303.03, null);
      const comision = await caso(474.74, COMISION), iva = await caso(445.44, IVA), tarjeta = await caso(850, TARJETA, bajio);
      const tapado = await pago(19.82); const speiTapado = await salida(bajio, DIA, 19.82, SPEI);
      await salida(bbva, DIA, 19.22, IVA); await salida(bbva, '2099-05-11', 20.05, COMISION);
      await salida(bbva, DIA, 830.5, CUOTA);

      // ── 5. Los candados que protegen, ANTES de pagar nada ────────────────────────────────────────────
      const filas = [comision, tarjeta, mudo].map((p) => ({ id: p.id, monto: p.monto, lot_date: DIA, cuenta: null }))
        .concat([{ id: delContrato.id, monto: 830.5, lot_date: DIA, cuenta: null }]);
      const t = new Map((await trx.raw(V.SQL_SALIDA_DE_BANCO, V.paramsSalidaDeBanco(T, HOY, filas))).rows.map((r) => [r.id, V.testigoDelBanco(r)]));
      ok(t.get(comision.id) === false, '5. liberar a la semana: la comisión no es la salida del pago, «no salió»');
      ok(t.get(tarjeta.id) === true, '5. ⛔ liberar a la semana: la compra con tarjeta lo CONSERVA');
      ok(t.get(delContrato.id) === true && t.get(mudo.id) === true, '5. el cargo del contrato y la salida sin concepto siguen contando');
      const salio = async (p, monto) => (await trx.raw(S.SQL_SALIDA_QUE_LO_PAGO, [T, monto, DIA, HOY, p.id, null])).rows[0] ?? null;
      ok(await salio(comision, comision.monto) === null, '5. «ya salió»: la comisión no impide cancelar ni mover el pago');
      ok(await salio(tarjeta, 850) !== null && await salio(delContrato, 830.5) !== null && await salio(mudo, mudo.monto) !== null,
        '5. ⛔ «ya salió»: la compra con tarjeta, el cargo del contrato y la salida sin concepto sí lo impiden');
      const ajusta = async (monto) => (await trx.raw(D.SQL_YA_SALIO_DEL_BANCO, [T, monto, DIA, HOY, T, monto, DIA, HOY])).rows[0].salio;
      ok(await ajusta(comision.monto) === false && await ajusta(850) === true && await ajusta(mudo.monto) === true,
        '5. ajustar al saldo: la comisión no lo detiene; la tarjeta y la salida sin concepto sí');

      // ── 6. «Marcar pagado» ──────────────────────────────────────────────────────────────────────────
      await trx('finance.payment_allocations').whereIn('id', [comision.id, spei.id]).update({ bank_account_id: bbva.id, payment_method: 'transferencia' });
      await trx('finance.payment_allocations').where({ id: tarjeta.id }).update({ bank_account_id: bajio.id, payment_method: 'transferencia' });
      const v = await VAL.leerValidacionDelDia(trx, T, DIA, HOY);
      ok(['sin_movimiento', 'esperando_banco'].includes(v.get(comision.id)?.estado) && v.get(comision.id)?.movimiento_id === null,
        `6. con la comisión no hay salida que validar (${v.get(comision.id)?.estado})`);
      ok(v.get(tarjeta.id)?.estado === 'discrepa' && /compra con tarjeta/.test(v.get(tarjeta.id)?.motivo ?? ''), `6. con la tarjeta se pide revisarla (${v.get(tarjeta.id)?.estado})`);
      ok(v.get(spei.id)?.movimiento_id === spei.mov, '6. control: el SPEI sí es la salida del pago');
      await trx('finance.payment_allocations').whereIn('id', [comision.id, spei.id, tarjeta.id]).update({ bank_account_id: null, payment_method: null });

      // ── 1–4. El banco dispara el pago (ESCRIBE) ─────────────────────────────────────────────────────
      const r = await servicio(trx).pagarPorElBanco(HOY, 'smoke_pgp263');
      const fila = async (a) => trx('finance.payment_allocations').where({ id: a.id }).first();
      for (const [a, mov, que] of [[spei, spei.mov, 'el SPEI'], [luz, luz.mov, 'el recibo de luz'], [mudo, mudo.mov, 'la salida sin concepto']]) {
        const f = await fila(a);
        ok(f.status === 'executed' && f.paid_bank_movement_id === mov, `1. ${que} paga su pago (${f.status})`);
      }
      for (const [a, que] of [[comision, 'una comisión'], [iva, 'el IVA de una comisión'], [tarjeta, 'una compra con tarjeta']]) {
        const f = await fila(a);
        ok(f.status === 'pending' && f.paid_bank_movement_id === null, `2. ⛔ ${que} no lo marca pagado (${f.status})`);
      }
      const tp = await fila(tapado);
      ok(tp.status === 'executed' && tp.paid_bank_movement_id === speiTapado.id, `3. el SPEI verdadero ya no lo tapan las comisiones de otra cuenta (${tp.status})`);
      const c = await fila(delContrato);
      ok(c.status === 'executed' && Number(c.paid_bank_amount) === 830.5, `4. el cargo del contrato sí se paga con su comisión (${c.status})`);
      ok(r.pagados === 5 && r.sin_decidir.disputada === 1 && r.sin_decidir.sin_salida === 2, `el resultado lo dice: 5 pagados, la tarjeta por revisar y 2 sin salida (${JSON.stringify(r.sin_decidir)})`);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message); }
  } finally {
    await knex.destroy();
  }
  console.log(`\n  ${pass} ✓ · ${fail} ✗\n`);
  process.exit(fail ? 1 : 0);
})();
