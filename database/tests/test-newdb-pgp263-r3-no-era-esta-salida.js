#!/usr/bin/env node
'use strict';
/**
 * [PGP.263] R3 (D6) «No era esta salida» — servicio REAL (ts-node) contra base real, como app_runtime, todo dentro de
 * una transacción que se revierte al final (cero efecto).
 *
 * Dos pagos ya pagados por el banco, por el mismo camino que dejó el caso del 7-dic (`paid_bank_movement_id` de una
 * salida de su mismo importe y día). Lo único que cambia es qué salida es; el valor esperado sale de qué es para el banco:
 *   1. el marcado con una COMISIÓN: la pantalla dice que se puede y de qué clase es;
 *   2. sin motivo no se regresa (400) y nada cambia;
 *   3. con motivo vuelve a pendiente, sin la salida, con su fila en la bitácora (y el motivo de la persona);
 *   4. ⛔ el motor del banco NO lo vuelve a casar con esa comisión (R1);
 *   5. ⛔ control: el marcado con un SPEI no se regresa (409) y sigue pagado;
 *   6. ⛔ repetirlo no duplica: el ya regresado se niega y la bitácora sigue con una sola fila.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp263r3-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  ({ PaymentCalendarService: Servicio } = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/payment-calendar.service.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp263-r3-no-era-esta-salida');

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

// La forma que escribe el banco, con los números inventados.
const COMISION = 'COMISION 00000000DAPLICACION DE TASAS DE DESCUENTO DE DEBITO; FAMILIA:VENTAS AL DETALLE (RETAIL)';
const SPEI = 'SPEI ENVIADO BANCO/0000000000 000 0000000';

(async () => {
  console.log('\n[PGP.263] R3 «No era esta salida» — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    await knex.transaction(async (trx) => {
      await trx.raw('SELECT set_config(\'app.tenant_id\', ?, true)', [T]);
      // Un año lejano: ningún dato real cae en la ventana.
      const HOY = '2099-06-20', DIA = '2099-06-10';
      await trx('finance.bank_accounts').where({ tenant_id: T }).update({ active: false });
      const cuenta = (await trx('finance.bank_accounts')
        .insert({ tenant_id: T, bank: 'BANORTE', account_label: 'PRUEBA-263-R3', kind: 'bank', active: true }).returning('*'))[0];
      const edo = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cuenta.id, period: '2099-06' }).returning('*'))[0];
      await trx('finance.bank_statement_files').insert({ tenant_id: T, bank_account_id: cuenta.id, bank: 'prueba', file_sha1: 'pgp263r3-0',
        date_from: '2099-06-01', date_to: '2099-06-19', lines_in_file: 1, lines_new: 1, opening_balance: 0, closing_balance: 0,
        total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo' });
      let n = 0;
      const salida = async (monto, concepto) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: cuenta.id, statement_id: edo.id, movement_date: DIA, amount_out: monto, concept: concepto,
        client_uuid: `pgp263r3-${Date.now()}-${n++}`,
      }).returning('*'))[0];
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: DIA }).returning('*'))[0];
      // Pagado por el banco como lo dejaba el motor antes de R1: con su salida, su fecha y su importe.
      const pagado = async (monto, mov) => (await trx('finance.payment_allocations').insert({
        tenant_id: T, lot_id: lote.id, classification: 'gasto', amount_assigned: monto, status: 'executed', payment_method: 'transferencia',
        executed_at: trx.fn.now(), paid_bank_movement_id: mov.id, paid_bank_date: DIA, paid_bank_amount: mov.amount_out, paid_validated_at: trx.fn.now(),
        kepler_payment_linked_at: trx.fn.now(), kepler_payment_linked_by: null,
      }).returning('*'))[0];

      const comision = await salida(844.24, COMISION), spei = await salida(1101.01, SPEI);
      const porComision = await pagado(845.07, comision), porSpei = await pagado(1101.01, spei);

      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime', '0. corre con el rol de la app');
      const s = servicio(trx);
      const fila = async (a) => trx('finance.payment_allocations').where({ id: a.id }).first();
      const bitacora = async (a) => trx('finance.payment_allocation_history').where({ allocation_id: a.id, event: 'no_era_esta_salida' });

      // ── 1. Lo que ve la pantalla ────────────────────────────────────────────────────────────────────
      const v = await s.vistaNoEraEstaSalida(porComision.id);
      ok(v.puede === true && v.motivo_no === null, `1. el marcado con una comisión se puede regresar (${v.motivo_no ?? 'sí'})`);
      ok(v.salida?.clase === 'comision' && v.salida?.importe === 844.24 && v.kepler.estado === 'sin_documento',
        `1. dice qué salida fue y que Kepler no tiene pago (${JSON.stringify(v.salida)} · ${v.kepler.estado})`);

      // ── 2. Sin motivo, no ───────────────────────────────────────────────────────────────────────────
      let sinMotivo = null;
      try { await s.noEraEstaSalida(porComision.id, '   ', 'smoke_pgp263r3'); } catch (e) { sinMotivo = e; }
      ok(sinMotivo?.getStatus?.() === 400 && (await fila(porComision)).status === 'executed', `2. ⛔ sin motivo no se regresa (${sinMotivo?.getStatus?.()})`);

      // ── 3. Con motivo, vuelve a pendiente ───────────────────────────────────────────────────────────
      await s.noEraEstaSalida(porComision.id, 'No se pagó de otra forma', 'smoke_pgp263r3');
      const f = await fila(porComision);
      ok(f.status === 'pending' && f.paid_bank_movement_id === null && f.executed_at === null && f.paid_bank_amount === null && f.kepler_payment_linked_at === null,
        `3. queda pendiente y sin la salida (${f.status}, ${f.paid_bank_movement_id})`);
      const b = await bitacora(porComision);
      const d = b[0]?.detail ?? {};
      ok(b.length === 1 && b[0].status_from === 'executed' && b[0].status_to === 'pending' && b[0].created_by === 'smoke_pgp263r3',
        '3. su fila en la bitácora dice quién y de qué a qué');
      ok(d.motivo_de_la_persona === 'No se pagó de otra forma' && /una comisión del banco/.test(d.motivo ?? '') && d.banco?.id === comision.id && d.antes?.paid_bank_movement_id === comision.id,
        '3. y guarda el motivo, la salida y lo que había');
      ok((await trx('finance.bank_movements').where({ id: comision.id }).first()).deleted_at === null, '3. la salida no se toca');

      // ── 4. El motor del banco no lo vuelve a casar ──────────────────────────────────────────────────
      await s.pagarPorElBanco(HOY, 'smoke_pgp263r3');
      const g = await fila(porComision);
      ok(g.status === 'pending' && g.paid_bank_movement_id === null, `4. ⛔ el banco no lo vuelve a dar por pagado con la comisión (${g.status})`);

      // ── 5. Control: el SPEI sí era su salida ────────────────────────────────────────────────────────
      const vs = await s.vistaNoEraEstaSalida(porSpei.id);
      ok(vs.puede === false && /no es una comisión ni una compra con tarjeta/.test(vs.motivo_no ?? ''), `5. ⛔ el marcado con un SPEI no se ofrece (${vs.motivo_no})`);
      let conSpei = null;
      try { await s.noEraEstaSalida(porSpei.id, 'intento', 'smoke_pgp263r3'); } catch (e) { conSpei = e; }
      ok(conSpei?.getStatus?.() === 409 && (await fila(porSpei)).status === 'executed', `5. ⛔ y el servidor lo niega: sigue pagado (${conSpei?.getStatus?.()})`);

      // ── 6. Repetirlo no duplica ─────────────────────────────────────────────────────────────────────
      let otraVez = null;
      try { await s.noEraEstaSalida(porComision.id, 'doble clic', 'smoke_pgp263r3'); } catch (e) { otraVez = e; }
      ok(otraVez?.getStatus?.() === 409 && (await bitacora(porComision)).length === 1, `6. ⛔ el segundo intento se niega y no duplica la bitácora (${otraVez?.getStatus?.()})`);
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
