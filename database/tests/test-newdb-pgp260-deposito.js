#!/usr/bin/env node
'use strict';
/**
 * [PGP.260] R1.3 — el pago que se mandó a OTRA cuenta y regresó días después como un abono cualquiera. Servicio REAL
 * (ts-node) contra base real, con Kepler sintético (acreedor CZZ261, año 2099), en una transacción que se revierte. Se
 * siembra como superusuario y el servicio corre como `app_runtime`. El caso 9 (dos a la vez) usa dos conexiones y borra lo suyo.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp260-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, leerValidacionDelDia, porElBanco, SQL_EN_FILA;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const D = path.join(__dirname, '../../libs/finance/src/lib/payment-calendar');
  ({ PaymentCalendarService: Servicio } = require(path.join(D, 'payment-calendar.service.ts')));
  ({ leerValidacionDelDia } = require(path.join(D, 'validacion-pago.sql.ts')));
  porElBanco = require(path.join(D, 'pago-por-el-banco.sql.ts'));
  ({ SQL_EN_FILA_POR_LA_DEVOLUCION: SQL_EN_FILA } = require(path.join(D, 'pago-rebotado.sql.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp260-deposito');

const nada = () => undefined;
const PROV = 'CZZ261', HOY = '2099-03-30', YO = 'prueba_pgp260d', MOTIVO = 'se mandó a otra cuenta y lo devolvieron';
const rechazo = async (p) => { try { await p; return null; } catch (e) { return e?.response?.message ?? e?.message ?? String(e); } };
const json = (d) => (typeof d === 'string' ? JSON.parse(d) : d);

(async () => {
  console.log('\n[PGP.260] R1.3 · se mandó a otra cuenta y regresó como un depósito — servicio real como app_runtime, rollback\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = (await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AS ods, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`)).rows[0];
    if (!hay.ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods'); await knex.destroy(); process.exit(2); }
    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      const doc = (folio, estado) => trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: folio, c10: PROV, c43: estado });
      const cuenta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'SANTANDER', account_label: 'PRUEBA-2610', kind: 'bank' }).returning('*'))[0];
      const edo = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cuenta.id, period: '2099-03' }).returning('*'))[0];
      const archivo = (await trx('finance.bank_statement_files').insert(await filaDeArchivo(trx, cuenta.id)).returning('*'))[0];
      let n = 0;
      const mov = async (fecha, out, inn, concepto, extra = {}) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: cuenta.id, statement_id: edo.id, movement_date: fecha, amount_out: out, amount_in: inn, concept: concepto,
        client_uuid: `pgp260d-${Date.now()}-${n++}`, ...extra }).returning('*'))[0];
      const linea = async (fecha, out, inn, quien) => (await trx('finance.bank_statement_lines').insert({
        tenant_id: T, file_id: archivo.id, bank_account_id: cuenta.id, line_no: ++n, seq: n, movement_date: fecha, concept: out ? 'PAGO TRANSFERENCIA SPEI' : 'ABONO TRANSFERENCIA SPEI',
        amount_out: out, amount_in: inn, running_balance: 0, counterparty_name: quien, line_key: `pgp260d-${n}` }).returning('*'))[0];
      const lotes = new Map();
      const lote = async (dia) => {
        if (!lotes.has(dia)) {
          await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: dia }).del();
          lotes.set(dia, (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: dia }).returning('*'))[0]);
        }
        return lotes.get(dia);
      };
      const pagado = async (salida, folio, importe) => (await trx('finance.payment_allocations').insert({
        tenant_id: T, lot_id: (await lote('2099-03-10')).id, classification: 'proveedor_mercancia', amount_assigned: importe, payment_method: 'transferencia',
        status: 'executed', executed_at: trx.fn.now(), bank_account_id: cuenta.id, destination_account_text: 'CLABE 000000000000000261',
        paid_bank_movement_id: salida.id, paid_bank_date: salida.movement_date, paid_bank_amount: importe,
        kepler_payment_sucursal: '00', kepler_payment_doc_prefix: 'XD2601', kepler_payment_folio: folio, kepler_payment_linked_by: 'sistema:banco' }).returning('*'))[0];
      const s = Object.create(Servicio.prototype);
      Object.assign(s, { logger: { log: nada, warn: nada, error: nada, debug: nada },
        tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) }, tk: { run: (fn) => trx.transaction((sp) => fn(sp)) }, ledger: null });
      const como = async (fn) => { await trx.raw('RESET ROLE'); const r = await fn(); if (hay.rol) await trx.raw('SET LOCAL ROLE app_runtime'); return r; };
      const fila = (id) => trx('finance.payment_allocations').where({ id }).first();
      const hist = (id) => trx('finance.payment_allocation_history').where({ allocation_id: id, event: 'rebotado' });
      const marcar = (id, dep, motivo = MOTIVO, aunque) => s.fail(id, motivo, YO, aunque, HOY, dep);
      const ids = (v) => (v.deposito?.opciones ?? []).map((o) => o.id);

      // El caso: sale el 10, regresa el 20 de otra persona. Libro y descarga.
      const c = await como(async () => {
        await doc('0026101', 'C');
        const sa = await mov('2099-03-10', 1234.56, 0, 'PAGO TRANSFERENCIA SPEI'); const la = await linea('2099-03-10', 1234.56, 0, 'PROVEEDOR');
        const d = await mov('2099-03-20', 0, 1234.56, 'ABONO TRANSFERENCIA SPEI'); await linea('2099-03-20', 0, 1234.56, 'OTRA PERSONA');
        await mov('2099-03-09', 0, 1234.56, 'ABONO ANTERIOR'); await mov('2099-03-21', 0, 1234.57, 'ABONO OTRO IMPORTE');
        await mov('2099-03-21', 0, 1234.56, 'ABONO DE CLIENTE', { customer_code: 'C1' }); await mov('2099-03-31', 0, 1234.56, 'ABONO FUTURO');
        await mov('2099-03-22', 0, 1234.56, 'SPEI DEVUELTOBBVA/0000009999 012');
        const pago = await pagado(sa, '0026101', 1234.56);
        await trx('finance.supplier_payment_proofs').insert({ tenant_id: T, sucursal: '00', doc_prefix: 'XD2601', folio: '0026101', status: 'validado', files: '[]',
          ocr_monto: 1234.56, ocr_fecha: '2099-03-10', ocr_cuenta_origen: '55002610', pago_monto: 1234.56, pago_date: '2099-03-10' });
        return { sa, la, d, pago };
      });
      const v = await s.vistaDelRebote(c.pago.id, HOY);
      ok(v.puede === false && v.deposito?.puede === true && ids(v).length === 1 && ids(v)[0] === c.d.id && v.deposito.opciones[0].contraparte === 'OTRA PERSONA',
        `1. ofrece sólo el depósito bueno (ni anterior, ni otro importe, ni de cliente, ni futuro, ni devolución del banco) y dice quién lo mandó (${JSON.stringify(v.deposito)}${v.motivo_no ? ' · ' + v.motivo_no : ''})`);
      ok(/no muestra una devoluci/.test((await rechazo(marcar(c.pago.id, undefined))) ?? ''), '2. ⛔ sin señalar el depósito se sigue negando');
      ok(/ya no se puede usar/.test((await rechazo(marcar(c.pago.id, c.sa.id))) ?? ''), '2. ⛔ un id que no es de los ofrecidos se niega');
      ok(/Explica qué pasó/.test((await rechazo(marcar(c.pago.id, c.d.id, 'error'))) ?? '') && (await fila(c.pago.id)).status === 'executed', '3. ⛔ sin explicar qué pasó se niega y no cambia nada');

      await marcar(c.pago.id, c.d.id);
      const h = await hist(c.pago.id); const b = json(h[0]?.detail)?.banco;
      ok((await fila(c.pago.id)).status === 'failed' && h.length === 1 && h[0].created_by === YO && b.salida.id === c.sa.id && b.devolucion.id === c.d.id
        && b.devolucion.tipo === 'deposito' && b.devolucion.contraparte === 'OTRA PERSONA' && b.cuenta_equivocada === true, '4. queda rebotado, con UNA fila que guarda salida, depósito, quién lo mandó y quién lo marcó');

      const mv = await s.reprogram(c.pago.id, '2099-03-31', 'cuenta_erronea', undefined, YO, HOY);
      const nuevo = await fila(mv.id);
      ok(mv.cuenta_destino_quitada === true && nuevo.status === 'pending' && nuevo.destination_account_text === null && Number(nuevo.amount_assigned) === 1234.56,
        '5. se puede mover: nace pendiente, por su importe y SIN la cuenta destino equivocada');
      const libro = (await trx.raw(porElBanco.SQL_SALIDAS_POR_EL_BANCO, [T, '2099-03-10', HOY])).rows.map((r) => r.id);
      const descarga = (await trx.raw(porElBanco.SQL_SALIDAS_DE_LA_DESCARGA, [T, HOY, HOY])).rows.map((r) => r.id);
      ok(!libro.includes(c.sa.id) && !descarga.includes(c.la.id), '6. la salida vieja, con su pago ya cancelado, no le sirve a ningún motor (libro y descarga)');
      // Otro pago por el mismo importe, a un día de la salida vieja: ni la salida ni el comprobante viejos lo validan. Después sale
      // de verdad: casa con SU salida y sigue esperando SU comprobante (con el viejo quedaba «validado»).
      const otro = await como(async () => (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: (await lote('2099-03-11')).id, classification: 'proveedor_mercancia',
        amount_assigned: 1234.56, payment_method: 'transferencia', status: 'pending', bank_account_id: cuenta.id }).returning('*'))[0]);
      const valida = async () => (await leerValidacionDelDia(trx, T, '2099-03-11', HOY)).get(otro.id);
      const v7 = await valida();
      ok(!v7?.movimiento_id && !v7?.comprobante_id, `7. ni la salida ni el comprobante viejos validan otro pago (${v7?.estado})`);
      const suya = await como(() => mov('2099-03-12', 1234.56, 0, 'PAGO TRANSFERENCIA SPEI'));
      const v7b = await valida();
      ok(v7b?.movimiento_id === suya.id && !v7b?.comprobante_id && v7b?.estado === 'falta_comprobante', `7. al salir, casa con su salida y espera su propio comprobante (${v7b?.estado})`);

      // 8. Lo que se niega igual.
      const caso = (folio, importe, estado, extra) => como(async () => {
        await doc(folio, estado); const sa = await mov('2099-03-10', importe, 0, 'PAGO SPEI'); const la = await linea('2099-03-10', importe, 0, 'P');
        const d = await mov('2099-03-20', 0, importe, 'ABONO SPEI'); if (extra) await extra(importe); return { sa, la, d, pago: await pagado(sa, folio, importe) };
      });
      const vivo = await caso('0026102', 2001, 'N');
      const vV = await s.vistaDelRebote(vivo.pago.id, HOY);
      ok(vV.deposito?.puede === false && /sigue vivo el X-D-26/.test(vV.deposito.motivo_no ?? '') && /sigue vivo/.test((await rechazo(marcar(vivo.pago.id, vivo.d.id))) ?? ''), '8. ⛔ vivo en Kepler: se niega, y la vista lo dice antes de elegir');
      const re = await caso('0026103', 2002, 'C', (i) => mov('2099-03-25', i, 0, 'PAGO SPEI REENVIO'));
      ok(/volvió a salir el 25 de marzo/.test((await rechazo(marcar(re.pago.id, re.d.id))) ?? ''), '8. ⛔ ya se reenvió (libro): se niega');
      const rd = await caso('0026104', 2003, 'C', (i) => linea('2099-03-25', i, 0, 'P'));
      ok(/volvió a salir el 25 de marzo/.test((await rechazo(marcar(rd.pago.id, rd.d.id))) ?? ''), '8. ⛔ ya se reenvió (sólo en la descarga): se niega');
      const gem = await caso('0026105', 2004, 'C', (i) => linea('2099-03-10', i, 0, 'P'));
      ok(/volvió a salir el 10 de marzo/.test((await rechazo(marcar(gem.pago.id, gem.d.id))) ?? ''), '8. ⛔ dos transferencias iguales el mismo día en la descarga y una sola regresó: la otra sigue contando');
      const pend = await como(async () => (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: (await lote('2099-03-11')).id, classification: 'proveedor_mercancia', amount_assigned: 55, payment_method: 'transferencia', status: 'pending' }).returning('*'))[0]);
      ok(/sólo se señala en un pago ya pagado/.test((await rechazo(marcar(pend.id, c.d.id))) ?? ''), '8. ⛔ un pendiente no acepta depósito');
      // 9. Uno a uno: dos pagos iguales y un solo depósito.
      const u1 = await caso('0026106', 2005, 'C');
      const u2 = await como(async () => { await doc('0026107', 'C'); return pagado(await mov('2099-03-11', 2005, 0, 'PAGO SPEI'), '0026107', 2005); });
      ok(ids(await s.vistaDelRebote(u2.id, HOY)).includes(u1.d.id), '9. control: el depósito libre se ofrece a los dos');
      await marcar(u1.pago.id, u1.d.id);
      ok((await s.vistaDelRebote(u2.id, HOY)).deposito === null && /ya no se puede usar/.test((await rechazo(marcar(u2.id, u1.d.id))) ?? ''), '9. ⛔ el depósito que ya usó otro pago no se vuelve a usar');
      throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message); } }

  // 10. Dos personas a la vez: la segunda espera a que la primera confirme. Dos conexiones, mismo importe y cuenta, salidas distintas.
  let cta;
  try {
    const { a, b } = await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      cta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'SANTANDER', account_label: `PRUEBA-261-${Date.now()}`, kind: 'bank' }).returning('*'))[0];
      const e = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cta.id, period: '2099-03' }).returning('*'))[0];
      const m = async (k, importe) => (await trx('finance.bank_movements').insert({ tenant_id: T, bank_account_id: cta.id, statement_id: e.id, movement_date: '2099-03-10', amount_out: importe, amount_in: 0, client_uuid: `pgp260f-${Date.now()}-${k}` }).returning('*'))[0];
      return { a: await m(1, 9.5), b: await m(2, 9.5) };
    });
    const [t1, t2] = [await knex.transaction(), await knex.transaction()];
    for (const t of [t1, t2]) await t.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
    await t1.raw(SQL_EN_FILA, [T, a.id]);
    let paso = false;
    const espera = t2.raw(SQL_EN_FILA, [T, b.id]).then(() => { paso = true; });
    await new Promise((r) => setTimeout(r, 400));
    const antes = paso; await t1.commit(); await espera; await t2.rollback();
    ok(antes === false && paso === true, '10. dos rebotes del mismo importe y cuenta van en fila: el segundo espera al primero');
  } catch (e) { fail++; console.log('  ✗ error:', e.message); }
  finally {
    if (cta) await knex.transaction(async (trx) => { await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]); await trx('finance.bank_accounts').where({ id: cta.id }).del(); });
    await knex.destroy();
    console.log(`\n${pass} ✓ / ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  }
})();

/** Un archivo de descarga con lo mínimo: llena lo obligatorio sin valor por omisión según su tipo. */
async function filaDeArchivo(trx, cuentaId) {
  const cols = (await trx.raw(`SELECT column_name AS c, data_type AS t FROM information_schema.columns
     WHERE table_schema = 'finance' AND table_name = 'bank_statement_files' AND is_nullable = 'NO' AND column_default IS NULL`)).rows;
  const f = {};
  for (const { c, t } of cols) f[c] = c === 'tenant_id' ? T : c === 'bank_account_id' ? cuentaId : t === 'date' ? '2099-03-31' : /int|numeric/.test(t) ? 0 : t === 'jsonb' ? '{}' : t === 'boolean' ? true : c === 'account_check' ? 'sin_testigo' : `pgp260d-${Date.now()}`;
  return f;
}
