#!/usr/bin/env node
'use strict';
/**
 * [PGP.260] R1 — el pago YA PAGADO que el banco devolvió. Servicio REAL (ts-node) contra base real, con un Kepler
 * sintético en `kepler_ods` (sucursal 00, acreedor CZZ260, año 2099), todo dentro de una transacción que se revierte.
 * Se siembra como superusuario y el servicio corre como `app_runtime` (permisos y RLS de verdad).
 *
 * `fail()` ESCRIBE (estado, motivo, bitácora). Verifica:
 *   1. la vista antes de marcar: la devolución de ESTA salida, su causa y el X-D-26 cancelado → se puede;
 *   2. ⛔ sin motivo, se niega;
 *   3. con motivo: el pago queda `failed`, con su motivo y UNA fila `rebotado` que guarda la salida, la devolución y Kepler;
 *   4. ⛔ con el X-D-26 todavía vivo en Kepler (D2), se niega y no cambia nada;
 *   5. ⛔ sin devolución en el banco (D1), se niega;
 *   6. ⛔ la devolución que ya se usó no marca a otro pago (uno a uno, por la bitácora);
 *   7. ⛔ marcarlo otra vez se niega;
 *   8. ⛔ la salida devuelta ya no valida al pago (la validación de «Pagado»), y una salida sin devolver sí (control);
 *   9. moverlo después de un rebote por CUENTA CANCELADA: el pago nuevo va sin cuenta destino y la respuesta lo dice;
 *  10. control: un pendiente que rebotó por otra causa se mueve con su cuenta destino.
 * De la revisión independiente del PR (2026-12-14):
 *  11. ⛔ Tesorería reenvió el mismo importe el mismo día: marcado el primero, moverlo se niega porque el reenvío ya salió;
 *  12. ⛔ un pago escrito en dos X-D-26 (P7): con uno vivo se niega y dice cuál; con los dos cancelados, se puede;
 *  13. ⛔ un cargo de contrato se niega (al moverlo se volvería a ligar con la misma salida);
 *  14. ⛔ un gasto que ejerció su partida del presupuesto se niega (no hay movimiento inverso);
 *  15. ⛔ sin documento ligado y con un pago vivo de su factura en Kepler se niega; cancelado ése, se puede;
 *  16. «CUENTA CANCELADA» fuera del formato de Banorte: la vista lo avisa Y el pago movido va sin cuenta destino.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp260-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, leerValidacionDelDia;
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
  ({ leerValidacionDelDia } = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/validacion-pago.sql.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp260-rebote');

const nada = () => undefined;
const PROV = 'CZZ260';
/** El error que lanza Nest, por su mensaje. */
const rechazo = async (p) => { try { await p; return null; } catch (e) { return e?.response?.message ?? e?.message ?? String(e); } };

(async () => {
  console.log('\n[PGP.260] R1 · el pago ya pagado que el banco devolvió — servicio real como app_runtime, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AS ods,
                                       EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`);
    if (!hay.rows[0].ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods'); await knex.destroy(); process.exit(0); }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      // ── Kepler: el X-D-26 que la Suite escribió para cada pago. El de A y el de D, cancelados; el de B, vivo.
      const doc = (folio, estado) => trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: folio, c10: PROV, c43: estado });
      await doc('0026001', 'C'); await doc('0026002', 'N'); await doc('0026004', 'C');

      // ── El banco: una cuenta, sus salidas y las devoluciones con la forma medida de Banorte.
      const cuenta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BANORTE', account_label: 'PRUEBA-260', kind: 'bank' }).returning('*'))[0];
      const edo = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cuenta.id, period: '2099-03' }).returning('*'))[0];
      let n = 0;
      const mov = async (fecha, out, inn, concepto) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: cuenta.id, statement_id: edo.id, movement_date: fecha, amount_out: out, amount_in: inn, concept: concepto,
        client_uuid: `pgp260-${Date.now()}-${n++}`,
      }).returning('*'))[0];
      const sA = await mov('2099-03-10', 1000.5, 0, 'COMPRA ORDEN DE PAGO SPEI 100399 =REFERENCIA CTA/CLABE: 000000000000000001');
      const dA = await mov('2099-03-10', 0, 1000.5, 'DEV.SPEICUENTA CANCELADA REFERENCIA: 100399');
      const sB = await mov('2099-03-11', 2000, 0, 'COMPRA ORDEN DE PAGO SPEI 110399 =REFERENCIA CTA/CLABE: 000000000000000002');
      await mov('2099-03-11', 0, 2000, 'DEV.SPEIESTRUCTURA INF ADIC INREFERENCIA: 110399');
      const sC = await mov('2099-03-12', 3000, 0, 'COMPRA ORDEN DE PAGO SPEI 120399 =REFERENCIA CTA/CLABE: 000000000000000003');

      // ── El Calendario: cuatro pagos ya pagados por el banco y ligados a su X-D-26.
      await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: '2099-03-10' }).del();
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: '2099-03-10' }).returning('*'))[0];
      const pagado = async (salida, folio, importe, extra = {}) => (await trx('finance.payment_allocations').insert({
        tenant_id: T, lot_id: lote.id, classification: 'proveedor_mercancia', amount_assigned: importe, payment_method: 'transferencia',
        status: 'executed', executed_at: trx.fn.now(), bank_account_id: cuenta.id, destination_account_text: `CLABE 0000000000000${folio}`,
        paid_bank_movement_id: salida.id, paid_bank_date: salida.movement_date, paid_bank_amount: importe,
        kepler_payment_sucursal: '00', kepler_payment_doc_prefix: 'XD2601', kepler_payment_folio: folio, kepler_payment_linked_by: 'sistema:banco', ...extra,
      }).returning('*'))[0];
      const A = await pagado(sA, '0026001', 1000.5);
      const B = await pagado(sB, '0026002', 2000);
      const C = await pagado(sC, '0026003', 3000);
      // El control del 10: un pendiente, sin salida en el banco, con su cuenta destino.
      const E = (await trx('finance.payment_allocations').insert({
        tenant_id: T, lot_id: lote.id, classification: 'proveedor_mercancia', amount_assigned: 777, payment_method: 'transferencia',
        status: 'pending', bank_account_id: cuenta.id, destination_account_text: 'CLABE 000000000000000777',
      }).returning('*'))[0];

      const s = Object.create(Servicio.prototype);
      Object.assign(s, {
        logger: { log: nada, warn: nada, error: nada, debug: nada },
        tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
        tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
        ledger: null,
      });
      if (hay.rows[0].rol) await trx.raw('SET LOCAL ROLE app_runtime');
      else console.log('  · sin el rol app_runtime: corre como el usuario de la conexión');
      const fila = (a) => trx('finance.payment_allocations').where({ id: a.id }).first();
      const hist = (a) => trx('finance.payment_allocation_history').where({ allocation_id: a.id, event: 'rebotado' });

      const v = await s.vistaDelRebote(A.id);
      ok(v.puede === true && v.devolucion?.referencia === '100399' && v.devolucion?.causa === 'CUENTA CANCELADA' && v.cuenta_cancelada === true
        && v.kepler.estado === 'cancelado' && v.kepler.documento === 'XD2601-0026001 de CEDIS',
        `1. la vista: la devolución de esta salida, «CUENTA CANCELADA», y el X-D-26 cancelado → se puede (${JSON.stringify(v)})`);

      const sinMotivo = await rechazo(s.fail(A.id, '  ', 'prueba_pgp260'));
      ok(/por qué rebotó/.test(sinMotivo ?? '') && (await fila(A)).status === 'executed', `2. ⛔ sin motivo se niega (${sinMotivo})`);

      await s.fail(A.id, 'Cuenta del proveedor cancelada', 'prueba_pgp260');
      const a = await fila(A);
      const hA = await hist(A);
      const det = hA[0] && (typeof hA[0].detail === 'string' ? JSON.parse(hA[0].detail) : hA[0].detail);
      ok(a.status === 'failed' && a.failure_reason === 'Cuenta del proveedor cancelada' && a.paid_bank_movement_id === sA.id && a.kepler_payment_folio === '0026001',
        `3. queda rebotado con su motivo, y conserva la salida y el X-D-26 como evidencia (${a.status})`);
      ok(hA.length === 1 && hA[0].status_from === 'executed' && hA[0].status_to === 'failed' && hA[0].created_by === 'prueba_pgp260'
        && det?.banco?.devolucion?.id === dA.id && det?.banco?.salida?.id === sA.id && det?.kepler?.estado === 'cancelado' && det?.regla === 'PGP.260',
        '3. UNA fila «rebotado» con quién, la salida, la devolución y lo que se vio en Kepler');

      const vivo = await rechazo(s.fail(B.id, 'Rebotó', 'prueba_pgp260'));
      ok(/sigue vivo el X-D-26 XD2601-0026002 de CEDIS/.test(vivo ?? '') && (await fila(B)).status === 'executed' && (await hist(B)).length === 0,
        `4. ⛔ D2: con el X-D-26 vivo en Kepler se niega y no cambia nada (${vivo})`);

      const sinDev = await rechazo(s.fail(C.id, 'Rebotó', 'prueba_pgp260'));
      ok(/no muestra una devoluci/.test(sinDev ?? '') && (await fila(C)).status === 'executed', `5. ⛔ D1: sin devolución en el banco se niega (${sinDev})`);

      // 8. La validación de «Pagado» (la que habilita marcarlo y la que usa execute): la salida devuelta no valida a nadie.
      const val = await leerValidacionDelDia(trx, T, '2099-03-10', '2099-03-20');
      ok(val.get(A.id)?.movimiento_id !== sA.id && val.get(C.id)?.movimiento_id === sC.id,
        `8. ⛔ la salida devuelta ya no valida al pago; la que no se devolvió sí (A: ${val.get(A.id)?.estado}, C: ${val.get(C.id)?.estado})`);

      // 9. Rebotó por CUENTA CANCELADA: el pago movido no vuelve a esa cuenta.
      const movA = await s.reprogram(A.id, '2099-03-17', 'pago_devuelto', undefined, 'prueba_pgp260', '2099-03-14');
      const nuevoA = await fila({ id: movA.id });
      ok(movA.cuenta_destino_quitada === true && nuevoA.status === 'pending' && nuevoA.reprogrammed_from_id === A.id
        && nuevoA.destination_account_text === null && nuevoA.supplier_payment_account_id === null && nuevoA.bank_account_id === cuenta.id,
        `9. movido tras «CUENTA CANCELADA»: va sin cuenta destino y la respuesta lo dice (destino: ${nuevoA.destination_account_text})`);

      // 10. Control: un pendiente que rebotó por otra causa se mueve con su cuenta.
      await s.fail(E.id, 'Cuenta bancaria errónea', 'prueba_pgp260');
      const movE = await s.reprogram(E.id, '2099-03-17', 'cuenta_erronea', undefined, 'prueba_pgp260', '2099-03-14');
      const nuevoE = await fila({ id: movE.id });
      ok(!movE.cuenta_destino_quitada && nuevoE.destination_account_text === 'CLABE 000000000000000777',
        `10. control: otro rebote se mueve con su cuenta destino (${nuevoE.destination_account_text})`);

      // 6. Otra salida del mismo importe, el mismo día y con la misma referencia-fecha: la devolución ya es de A.
      await trx.raw('RESET ROLE');
      const sD = await mov('2099-03-10', 1000.5, 0, 'COMPRA ORDEN DE PAGO SPEI 100399 =REFERENCIA CTA/CLABE: 000000000000000004');
      const D = await pagado(sD, '0026004', 1000.5);
      if (hay.rows[0].rol) await trx.raw('SET LOCAL ROLE app_runtime');
      const usada = await rechazo(s.fail(D.id, 'Rebotó', 'prueba_pgp260'));
      ok(/ya se us/.test(usada ?? '') && (await fila(D)).status === 'executed', `6. ⛔ la devolución que ya marcó a otro pago no se vuelve a usar (${usada})`);

      const otraVez = await rechazo(s.fail(A.id, 'Otra vez', 'prueba_pgp260'));
      ok(/Solo se marca como fallido/.test(otraVez ?? '') && (await hist(A)).length === 1, `7. ⛔ marcarlo otra vez se niega (${otraVez})`);

      // ── De la revisión independiente. Cada caso: su salida, su devolución del mismo día con el rastreo de Santander, y su pago.
      const como = async (fn) => { await trx.raw('RESET ROLE'); const r = await fn(); if (hay.rows[0].rol) await trx.raw('SET LOCAL ROLE app_runtime'); return r; };
      const devuelto = async (rastreo, importe, folio, extra) => {
        const salida = await mov('2099-03-10', importe, 0, `SPEI ENVIADO BBVA/${rastreo} 012 0100399`);
        await mov('2099-03-10', 0, importe, `SPEI DEVUELTOSANTANDER/${rastreo} 012 0100399`);
        return pagado(salida, folio, importe, extra);
      };
      const renglon = (pago, fuente, obligacion, importe) => trx('finance.payment_allocation_items').insert({
        tenant_id: T, allocation_id: pago.id, obligation_source: fuente, obligation_id: obligacion, applied_amount: importe });

      // 11. El reenvío del mismo día.
      const F = await como(async () => {
        await doc('0026011', 'C');
        const pago = await devuelto('0000000011', 4400, '0026011');
        await mov('2099-03-10', 4400, 0, 'SPEI ENVIADO BBVA/0000000022 012 0100399');
        return pago;
      });
      await s.fail(F.id, 'El banco lo devolvió', 'prueba_pgp260');
      const reenvio = await rechazo(s.reprogram(F.id, '2099-03-17', 'pago_devuelto', undefined, 'prueba_pgp260', '2099-03-14'));
      ok((await fila(F)).status === 'failed' && /ya salió del banco/.test(reenvio ?? ''), `11. ⛔ el reenvío del mismo día ya pagó: moverlo se niega (${reenvio})`);

      // 12. Dos X-D-26 (P7): la bitácora guarda los dos, el pago sólo el primero.
      const H = await como(async () => {
        await doc('0026012', 'C'); await doc('0026013', 'N');
        const pago = await devuelto('0000000033', 5500, '0026012');
        await trx('finance.payment_allocation_history').insert({ tenant_id: T, allocation_id: pago.id, event: 'escrito_en_kepler', status_from: 'executed', status_to: 'executed',
          created_by: 'sistema:banco', detail: JSON.stringify({ sucursal: '00', prefijo: 'XD2601', folios: ['0026012', '0026013'] }) });
        return pago;
      });
      const segundo = await rechazo(s.fail(H.id, 'Rebotó', 'prueba_pgp260'));
      ok(/sigue vivo el X-D-26 XD2601-0026013 de CEDIS/.test(segundo ?? '') && !/0026012/.test(segundo ?? '') && (await fila(H)).status === 'executed',
        `12. ⛔ con el segundo X-D-26 vivo se niega y dice cuál (${segundo})`);
      await como(() => trx('kepler_ods.kdm1').where({ sucursal: '00', c6: '0026013', c10: PROV }).update({ c43: 'C' }));
      const vH = await s.vistaDelRebote(H.id);
      ok(vH.puede === true && /0026012.* y .*0026013/.test(vH.kepler.documento ?? ''), `12. con los dos cancelados se puede y nombra los dos (${vH.kepler.documento})`);

      // 13. Cargo de contrato.
      const I = await como(async () => {
        await doc('0026014', 'C');
        const contrato = (await trx('finance.charge_contracts').insert({ tenant_id: T, creditor_name: 'Prueba 260', charge_bank_account_id: cuenta.id, day_from: 1, day_to: 1, origin: 'manual', created_by: 'prueba' }).returning('*'))[0];
        const linea = (await trx('finance.charge_contract_lines').insert({ tenant_id: T, contract_id: contrato.id, concept: 'renta', description: 'Renta', amount_rule: 'fijo', fixed_amount: 6600, created_by: 'prueba' }).returning('*'))[0];
        const cargo = (await trx('finance.financial_commitments').insert({ tenant_id: T, concept: 'Renta', beneficiary: 'Prueba 260', subtype: 'arrendamiento', original_amount: 6600,
          authorized_by: 'prueba', contract_id: contrato.id, contract_line_id: linea.id, period: '2099-03', amount_basis: 'fijo' }).returning('*'))[0];
        const pago = await devuelto('0000000044', 6600, '0026014');
        await renglon(pago, 'financial_commitment', cargo.id, 6600);
        return pago;
      });
      const contrato = await rechazo(s.fail(I.id, 'Rebotó', 'prueba_pgp260'));
      ok(/cargo de contrato/.test(contrato ?? '') && (await fila(I)).status === 'executed', `13. ⛔ un cargo de contrato se niega (${contrato})`);

      // 14. Gasto con partida del presupuesto.
      const J = await como(async () => {
        await doc('0026015', 'C');
        const presupuesto = (await trx('budget.budgets').insert({ tenant_id: T, name: 'Prueba 260', fiscal_year: 2099 }).returning('*'))[0];
        const partida = (await trx('budget.budget_lines').insert({ tenant_id: T, budget_id: presupuesto.id, concept: 'Prueba 260', original_amount: 9000 }).returning('*'))[0];
        const gasto = (await trx('budget.expense_obligations').insert({ tenant_id: T, concept: 'Prueba 260', beneficiary: 'Prueba 260', original_amount: 7700, budget_line_id: partida.id }).returning('*'))[0];
        const pago = await devuelto('0000000055', 7700, '0026015');
        await renglon(pago, 'budget_expense', gasto.id, 7700);
        return pago;
      });
      const presupuesto = await rechazo(s.fail(J.id, 'Rebotó', 'prueba_pgp260'));
      ok(/partida del presupuesto/.test(presupuesto ?? '') && (await fila(J)).status === 'executed', `14. ⛔ un gasto que ejerció su partida se niega (${presupuesto})`);

      // 15. Sin documento ligado, pero Tesorería lo capturó a mano en Kepler.
      const K = await como(async () => {
        await trx('kepler_ods.kdxe').insert({ sucursal: '00', c1: '00', c2: PROV, c3: 'A', c4: 20, c5: 1, c6: 'FZZ260K', c7: '2099-03-01', c11: 8800 });
        await trx('kepler_ods.kdxf').insert({ sucursal: '00', c1: '00', c2: PROV, c3: '2099-03-11', c4: 26, c5: 1, c6: '0026016', c7: 20, c8: 1, c9: 'FZZ260K', c10: 8800 });
        const pago = await devuelto('0000000066', 8800, null, { kepler_payment_sucursal: null, kepler_payment_doc_prefix: null, kepler_payment_linked_by: null });
        const oid = (await trx.raw("SELECT md5('kepler_payable|00|20|1|FZZ260K')::uuid::text AS id")).rows[0].id;
        await renglon(pago, 'kepler_payable', oid, 8800);
        return pago;
      });
      const sinLigar = await rechazo(s.fail(K.id, 'Rebotó', 'prueba_pgp260'));
      ok(/no ligó: XD2601-0026016 de CEDIS/.test(sinLigar ?? '') && (await fila(K)).status === 'executed', `15. ⛔ con un pago de su factura vivo en Kepler y sin ligar se niega (${sinLigar})`);
      await como(() => doc('0026016', 'C'));
      ok((await s.vistaDelRebote(K.id)).puede === true, '15. cancelado ése en Kepler, se puede');

      // 16. «CUENTA CANCELADA» sin el formato de Banorte: lo que la vista promete es lo que hace «Mover».
      const L = await como(async () => {
        await doc('0026017', 'C');
        const salida = await mov('2099-03-10', 9900, 0, 'SPEI ENVIADO BBVA/0000000077 012 0100399');
        await mov('2099-03-10', 0, 9900, 'SPEI DEVUELTO CUENTA CANCELADA');
        return pagado(salida, '0026017', 9900);
      });
      const vL = await s.vistaDelRebote(L.id);
      await s.fail(L.id, 'El banco lo devolvió', 'prueba_pgp260');
      const movL = await s.reprogram(L.id, '2099-03-17', 'pago_devuelto', undefined, 'prueba_pgp260', '2099-03-14');
      ok(vL.cuenta_cancelada === true && vL.devolucion?.causa === null && movL.cuenta_destino_quitada === true && (await fila({ id: movL.id })).destination_account_text === null,
        '16. «CUENTA CANCELADA» en otro formato: la vista lo avisa y el pago movido va sin cuenta destino');

      // ── R1.1: el importe volvió a salir. «Hoy» es después de la salida; sin eso la ventana (hasta hoy) está vacía.
      const HOY = '2099-03-20';
      const { cuenta2, edo2 } = await como(async () => {
        const c2 = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BBVA', account_label: 'PRUEBA-260-B', kind: 'bank' }).returning('*'))[0];
        return { cuenta2: c2, edo2: (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: c2.id, period: '2099-03' }).returning('*'))[0] };
      });
      const enLaOtra = async (fecha, importe, concepto) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: cuenta2.id, statement_id: edo2.id, movement_date: fecha, amount_out: importe, amount_in: 0, concept: concepto,
        client_uuid: `pgp260b-${Date.now()}-${n++}` }).returning('*'))[0];

      // 17. Reenviado el mismo día desde otra cuenta, con su X-D-26 ya cancelado (el caso del 11-dic).
      const M = await como(async () => { await doc('0026018', 'C'); const p = await devuelto('0000000088', 1110, '0026018'); await enLaOtra('2099-03-10', 1110, 'PROVEEDOR/GUIA:0000001'); return p; });
      const vM = await s.vistaDelRebote(M.id, HOY);
      const reM = await rechazo(s.fail(M.id, 'Rebotó', 'prueba_pgp260', undefined, HOY));
      ok(vM.puede === false && /volvió a salir el 10 de marzo \(BBVA PRUEBA-260-B, \$1,110\.00\)/.test(vM.motivo_no ?? '') && /volver a capturar/.test(vM.motivo_no ?? '')
        && reM === vM.motivo_no && (await fila(M)).status === 'executed' && (await hist(M)).length === 0,
        `17. ⛔ reenviado desde otra cuenta: no se marca, la factura no queda libre, y dice que falta capturarlo en Kepler (${reM})`);

      // 18. Lo mismo con el X-D-26 vivo: no pide cancelarlo.
      await como(() => trx('kepler_ods.kdm1').where({ sucursal: '00', c6: '0026018', c10: PROV }).update({ c43: 'N' }));
      const vivo18 = (await s.vistaDelRebote(M.id, HOY)).motivo_no ?? '';
      ok(/X-D-26 XD2601-0026018 de CEDIS sigue vivo en Kepler: no lo canceles sin volver a capturarlo/.test(vivo18) && !/Cancélalo primero/.test(vivo18), `18. ⛔ con el X-D-26 vivo no pide sólo cancelarlo (${vivo18})`);

      // 19. Una persona sabe que esa salida es de otro pago: sigue, y queda en la bitácora con lo que se vio.
      await como(() => trx('kepler_ods.kdm1').where({ sucursal: '00', c6: '0026018', c10: PROV }).update({ c43: 'C' }));
      const corto = await rechazo(s.fail(M.id, 'Rebotó', 'prueba_pgp260', 'es otro', HOY));
      await s.fail(M.id, 'Rebotó', 'prueba_pgp260', 'esa salida pagó la factura de otro proveedor', HOY);
      const det19 = (await hist(M))[0]?.detail; const d19 = typeof det19 === 'string' ? JSON.parse(det19) : det19;
      ok(/volvió a salir/.test(corto ?? '') && (await fila(M)).status === 'failed' && d19?.aunque_salio?.motivo_de_la_persona === 'esa salida pagó la factura de otro proveedor'
        && Number(d19?.aunque_salio?.salida?.importe) === 1110, '19. con el porqué (10 letras o más) sí se marca, y la bitácora guarda la otra salida y el motivo');

      // 20. Control: la otra salida ya es la prueba de otro pago.
      const N20 = await como(async () => { await doc('0026020', 'C'); const p = await devuelto('0000000099', 2220, '0026020'); await pagado(await enLaOtra('2099-03-10', 2220, 'OTRO PROVEEDOR'), '0026021', 2220); return p; });
      ok((await s.vistaDelRebote(N20.id, HOY)).puede === true, '20. control: si la otra salida ya prueba otro pago, se puede marcar');

      // 21. El reenvío del mismo día desde la MISMA cuenta, antes de marcar: la devolución no lo tapa.
      const O21 = await como(async () => { await doc('0026022', 'C'); const p = await devuelto('0000000101', 3330, '0026022'); await mov('2099-03-10', 3330, 0, 'SPEI ENVIADO BBVA/0000000102 012 0100399'); return p; });
      const v21 = await s.vistaDelRebote(O21.id, HOY);
      ok(v21.puede === false && /volvió a salir/.test(v21.motivo_no ?? ''), `21. ⛔ reenviado el mismo día desde la misma cuenta: tampoco se marca (${(v21.motivo_no ?? '').slice(0, 70)})`);

      // 22. Control: una salida de otro importe no cuenta.
      const Q22 = await como(async () => { await doc('0026023', 'C'); const p = await devuelto('0000000103', 4440, '0026023'); await enLaOtra('2099-03-10', 4442, 'PROVEEDOR'); return p; });
      ok((await s.vistaDelRebote(Q22.id, HOY)).puede === true, '22. control: con una salida de otro importe, se puede marcar');
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message); }
  } finally {
    await knex.destroy();
    console.log(`\n${pass} ✓ / ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  }
})();
