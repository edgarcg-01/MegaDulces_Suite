#!/usr/bin/env node
'use strict';
/**
 * [PGP.263] R2 (D5) — Un pago partido admite una parte en efectivo, y el banco no la busca ni la suelta. Servicio REAL
 * (ts-node) contra base real, como app_runtime, todo dentro de una transacción que se revierte al final (cero efecto).
 *
 * El caso: un pago se entregó parte en transferencia y parte en efectivo de Caja General. «Partir» no admitía efectivo,
 * las partes quedaron como «transferencia» y esperaban una salida del banco que nunca iba a llegar.
 *
 * Las partes en transferencia y en efectivo llevan el MISMO importe a propósito: es donde una puede robarle la salida a la
 * otra. Verifica, con el cuerpo que manda la pantalla:
 *   1. transferencia + cheque + efectivo = tres pagos del mismo día y grupo; la de efectivo, con su caja, sin cuenta de
 *      origen ni destino aunque el cuerpo traiga una; la factura repartida suma lo de antes; la bitácora dice la caja;
 *   2. ⛔ efectivo sin caja, transferencia sin cuenta y método que no existe: 400 y nada cambia;
 *   3. el banco: UNA salida por ese importe paga la transferencia (la de efectivo no se la disputa) y no toca el efectivo;
 *   4. a la semana: el efectivo sin pagar se CONSERVA y dice por qué. CONTROL: la transferencia sin salida sí se libera;
 *   5. «ya salió»: una salida ajena del mismo importe no impide mover el efectivo. ⛔ CONTROL: la transferencia sí, aun
 *      con una parte hermana en efectivo por lo mismo (contarla la hacía «ambigua» y dejaba cancelar lo que sí salió);
 *   6. ajustar al saldo: igual, el efectivo se ajusta y la transferencia que ya salió no;
 *   7. «Marcar pagado»: el efectivo autorizado se marca a mano, sin evidencia de banco; ⛔ sin autorizar, no;
 *   8. Kepler: el efectivo marcado pagado no es candidato al escritor del X-D-26 (DEF5) y la regla dice por qué.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp263r2-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, P, B, K;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const lib = (f) => require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar', f));
  ({ PaymentCalendarService: Servicio } = lib('payment-calendar.service.ts'));
  P = lib('partir-en-transferencias.ts');
  B = lib('pago-por-el-banco.sql.ts');
  K = lib('kepler-pago/pago-kepler.armador.ts');
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp263-parte-en-efectivo');

/** La base de pruebas no tiene Kepler: ahí cada factura sigue debiéndose completa y sin abonos. */
const sinPagar = { estado: 'sin_pagar', desfase_dias: null, pagado: 0, pagos: [],
  facturas: { pagada: 0, saldada_sin_dinero: 0, en_parte: 0, sin_pagar: 1, sin_medir: 0 } };
function servicio(trx, saldos) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined, debug: () => undefined },
    tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    ledger: null,
  });
  s.saldosDeKepler = async (_trx, ids) => new Map(ids.filter((id) => saldos.has(id)).map((id) => [id, saldos.get(id)]));
  s.abonosDeLasFacturas = async () => new Map();
  s.cierresKepler = async (_trx, pagos) => new Map(pagos.map((p) => [p.id, sinPagar]));
  s.assertFacturasVigentes = async () => undefined;
  return s;
}

/** Una CLABE con su dígito de control bien puesto. */
function clabe(base17) {
  const pesos = [3, 7, 1];
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(base17[i]) * pesos[i % 3]) % 10;
  return base17 + String((10 - (suma % 10)) % 10);
}
/** El código y el mensaje de lo que el servicio rechaza; null si no rechazó. */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { codigo: e?.getStatus?.() ?? null, mensaje: String(e?.message ?? e) }; }
}

(async () => {
  console.log('\n[PGP.263] R2: una parte en efectivo — servicio real, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    await knex.transaction(async (trx) => {
      await trx.raw('SELECT set_config(\'app.tenant_id\', ?, true)', [T]);
      // Un año lejano: ningún dato real cae en la ventana.
      const HOY = '2099-09-20', DIA = '2099-09-10';
      await trx('finance.bank_accounts').where({ tenant_id: T }).update({ active: false });
      const cuenta = async (bank, label) => (await trx('finance.bank_accounts')
        .insert({ tenant_id: T, bank, account_label: label, kind: 'bank', active: true }).returning('*'))[0];
      const BTE = await cuenta('BANORTE', 'PRUEBA-263R2-1'), STDR = await cuenta('SANTANDER', 'PRUEBA-263R2-2');
      let n = 0;
      const edo = {};
      for (const c of [BTE, STDR]) {
        edo[c.id] = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: c.id, period: '2099-09' }).returning('*'))[0];
        // La descarga cubre esos días: «no salió» se puede afirmar.
        await trx('finance.bank_statement_files').insert({ tenant_id: T, bank_account_id: c.id, bank: 'prueba', file_sha1: `pgp263r2-${n++}`,
          date_from: '2099-09-01', date_to: '2099-09-19', lines_in_file: 1, lines_new: 1, opening_balance: 0, closing_balance: 0,
          total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo' });
      }
      const salida = async (monto, c = BTE) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: c.id, statement_id: edo[c.id].id, movement_date: DIA, amount_out: monto,
        concept: 'SPEI ENVIADO BANCO/0000000000 000 0000000', client_uuid: `pgp263r2-${Date.now()}-${n++}`,
      }).returning('*'))[0];
      await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: DIA }).del();
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: DIA }).returning('*'))[0];

      await trx.raw('SET LOCAL ROLE app_runtime');
      ok((await trx.raw('SELECT current_user AS u')).rows[0].u === 'app_runtime', '0. corre con el rol de la app');

      const saldos = new Map();
      let k = 0;
      /** Un pago con UNA factura de Kepler por su importe. `debe` = lo que Kepler debe hoy (por omisión, todo). */
      const pago = async (monto, extra = {}, debe = monto) => {
        const a = (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: lote.id, classification: 'gasto', amount_assigned: monto, ...extra }).returning('*'))[0];
        const id = `00000000-0000-4000-8000-00000263${String(++k).padStart(4, '0')}`;
        saldos.set(id, { debe, entity_ref: `oblig:01|10|1|${String(k).padStart(7, '0')}`, payee_code: 'GN001' });
        await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: a.id, obligation_source: 'kepler_payable', obligation_id: id, applied_amount: monto });
        return a;
      };
      const s = servicio(trx, saldos);
      const fila = (id) => trx('finance.payment_allocations').where({ id }).first();
      const transf = (amount, cta = BTE.id) => ({ payment_method: 'transferencia', amount, bank_account_id: cta });
      const cheque = (amount, numero) => ({ payment_method: 'cheque', amount, bank_account_id: STDR.id, reference_text: numero, payee_name_text: 'Persona de Prueba' });
      const efectivo = (amount, caja = 'Caja General') => ({ payment_method: 'efectivo', amount, cash_register_text: caja });
      const cuerpo = (partes) => ({ destination_account_text: `BANORTE · CLABE ${clabe('07218000123456789')}`, partes });

      // ── 1. Partir en los tres métodos ─────────────────────────────────────────────────────────────
      const a1 = await pago(12500.5);
      // La de efectivo trae además una cuenta: no se guarda (no sale de ninguna).
      const r1 = await s.prepararEnPartes(a1.id, cuerpo([transf(5000.25), cheque(2500, '7301'), { ...efectivo(5000.25, '  Caja General  '), bank_account_id: STDR.id }]), 'tesoreria_prueba');
      ok(r1.partes.map((p) => p.payment_method).join(',') === 'transferencia,cheque,efectivo' && r1.partes[2].bank_account_id === null,
        `1. la respuesta: ${r1.partes.map((p) => `${p.parte} de ${p.de} ${p.payment_method}`).join(' · ')}, la de efectivo sin cuenta`);
      const [t1, , e1] = await Promise.all(r1.partes.map((p) => fila(p.id)));
      ok(e1.payment_method === 'efectivo' && e1.cash_register_text === 'Caja General' && e1.bank_account_id === null && e1.destination_account_text === null
        && e1.reference_text === null && e1.payee_name_text === null && Number(e1.amount_assigned) === 5000.25 && e1.lot_id === lote.id && e1.split_from_id === a1.id,
        '1. la parte en efectivo: $5,000.25 de Caja General, mismo día y grupo, sin cuenta de origen ni destino');
      ok(t1.payment_method === 'transferencia' && t1.bank_account_id === BTE.id && t1.cash_register_text === null, '1. la transferencia conserva su cuenta y no lleva caja');
      const suma = (await trx('finance.payment_allocation_items').whereIn('allocation_id', r1.partes.map((p) => p.id)).sum({ s: 'applied_amount' }))[0].s;
      ok(Number(suma) === 12500.5, `1. la factura repartida suma lo de antes (${suma})`);
      const h1 = await trx('finance.payment_allocation_history').where({ allocation_id: e1.id, event: P.EVENTO_PARTIDO_EN_TRANSFERENCIAS }).first();
      const d1 = (typeof h1?.detail === 'string' ? JSON.parse(h1.detail) : h1?.detail)?.partes?.[2];
      ok(d1?.metodo === 'efectivo' && d1.caja === 'Caja General' && d1.origen === null, '1. la bitácora dice que salió en efectivo, de qué caja, y ninguna cuenta');

      // ── 2. Lo que se rechaza ──────────────────────────────────────────────────────────────────────
      const a2 = await pago(1000);
      const r2a = await rechazo(() => s.prepararEnPartes(a2.id, cuerpo([transf(600), efectivo(400, '   ')]), 'tesoreria_prueba'));
      const r2b = await rechazo(() => s.prepararEnPartes(a2.id, cuerpo([transf(600, ''), efectivo(400)]), 'tesoreria_prueba'));
      const r2c = await rechazo(() => s.prepararEnPartes(a2.id, cuerpo([transf(600), { payment_method: 'vales', amount: 400 }]), 'tesoreria_prueba'));
      const f2 = await fila(a2.id);
      ok(r2a?.codigo === 400 && /parte 2 sale en efectivo: escribe de qué caja/.test(r2a.mensaje), `2. ⛔ sin caja: «${r2a?.mensaje}»`);
      ok(r2b?.codigo === 400 && /cuenta de origen/.test(r2b.mensaje) && r2c?.codigo === 400 && /en efectivo/.test(r2c.mensaje),
        `2. ⛔ la transferencia sin cuenta y un método que no existe: «${r2b?.mensaje}» · «${r2c?.mensaje}»`);
      ok(Number(f2.amount_assigned) === 1000 && f2.split_from_id === null && f2.payment_method === null, '2. y nada cambió en el pago');

      // ── 3. El banco paga la transferencia, no el efectivo del mismo importe ───────────────────────
      const m3 = await salida(5000.25);
      const r3 = await s.pagarPorElBanco(HOY, 'smoke_pgp263r2');
      const [t3, e3] = [await fila(t1.id), await fila(e1.id)];
      ok(t3.status === 'executed' && t3.paid_bank_movement_id === m3.id, `3. la salida paga la transferencia: el efectivo no se la disputa (${t3.status})`);
      ok(e3.status === 'pending' && e3.paid_bank_movement_id === null && !r3.ids_pagados.includes(e1.id), `3. ⛔ el efectivo sigue pendiente (${e3.status})`);

      // ── 5. «Ya salió» (antes de la liberación, con pagos vivos) ───────────────────────────────────
      // Pago 5: transferencia y efectivo por lo mismo; hay UNA salida por ese importe.
      const a5 = await pago(6400);
      const r5 = await s.prepararEnPartes(a5.id, cuerpo([transf(3200), efectivo(3200)]), 'tesoreria_prueba');
      await salida(3200);
      // «Mover de día» y «Cancelar» pasan por el mismo candado; se usa el que recibe la fecha de hoy.
      const mover = (id) => s.reprogram(id, '2099-09-25', 'otro', 'prueba', 'tesoreria_prueba', HOY);
      const c5t = await rechazo(() => mover(r5.partes[0].id));
      const c5e = await rechazo(() => mover(r5.partes[1].id));
      ok(c5t?.codigo === 409 && /ya salió del banco/.test(c5t.mensaje) && (await fila(r5.partes[0].id)).status === 'pending',
        `5. ⛔ CONTROL: la transferencia que salió no se mueve, aunque su hermana en efectivo valga lo mismo (${c5t?.codigo}: «${c5t?.mensaje?.slice(0, 60)}…»)`);
      const movido = await trx('finance.payment_allocations').where({ reprogrammed_from_id: r5.partes[1].id }).first();
      ok(c5e === null && movido?.status === 'pending' && movido.payment_method === 'efectivo' && movido.cash_register_text === 'Caja General' && movido.split_from_id === a5.id,
        `5. el efectivo sí se mueve —esa salida no es suya— y conserva su caja y su grupo (${c5e?.mensaje ?? 'sin rechazo'})`);
      // El efectivo SOLO: sin una hermana que vuelva «ambigua» la salida, lo único que lo deja pasar es que no sale del banco.
      const a5s = await pago(3350, { payment_method: 'efectivo', cash_register_text: 'Caja General' });
      const a5t = await pago(3470, { payment_method: 'transferencia', bank_account_id: BTE.id, destination_account_text: 'x' });
      await salida(3350); await salida(3470);
      const c5s = await rechazo(() => mover(a5s.id));
      const c5c = await rechazo(() => mover(a5t.id));
      ok(c5s === null && (await fila(a5s.id)).status === 'cancelled' && c5c?.codigo === 409,
        `5. un efectivo sin partir, con una salida ajena por su importe, se mueve; CONTROL: la transferencia igual no (${c5s?.mensaje ?? 'sin rechazo'} · ${c5c?.codigo})`);

      // ── 6. Ajustar al saldo ───────────────────────────────────────────────────────────────────────
      const a6e = await pago(7100, { payment_method: 'efectivo', cash_register_text: 'Caja General' }, 7000);
      const a6t = await pago(7100, { payment_method: 'transferencia', bank_account_id: BTE.id, destination_account_text: 'x' }, 7000);
      await salida(7100);
      const j6t = await rechazo(() => s.ajustarAlSaldo(a6t.id, 'tesoreria_prueba', HOY));
      const j6e = await rechazo(() => s.ajustarAlSaldo(a6e.id, 'tesoreria_prueba', HOY));
      ok(j6e === null && Number((await fila(a6e.id)).amount_assigned) === 7000, `6. el efectivo baja a lo que Kepler debe (${j6e?.mensaje ?? 'sin rechazo'})`);
      ok(j6t?.codigo === 400 && Number((await fila(a6t.id)).amount_assigned) === 7100, '6. ⛔ CONTROL: la transferencia que ya salió no se ajusta');

      // ── 4. A la semana ────────────────────────────────────────────────────────────────────────────
      const t4 = await pago(8801, { payment_method: 'transferencia', bank_account_id: BTE.id, destination_account_text: 'x' });
      const m4 = await s.motivosDeVencidos(HOY);
      ok(m4.retenidos.find((x) => x.motivo === 'efectivo')?.pagos === 2, `4. la pantalla dice por qué siguen: en efectivo (${JSON.stringify(m4.retenidos)})`);
      const l4 = await s.liberarVencidos(HOY, 'smoke_pgp263r2');
      ok((await fila(e1.id)).status === 'pending' && !l4.ids_liberados.includes(e1.id) && l4.conservados.efectivo === 2,
        `4. ⛔ el efectivo no se libera por el reloj: su factura no vuelve a «por pagar» (${l4.conservados.efectivo} conservados)`);
      ok((await fila(t4.id)).status === 'cancelled' && l4.ids_liberados.includes(t4.id), '4. CONTROL: la transferencia que no salió sí se libera (la regla de siempre sigue viva)');

      // ── 7. «Marcar pagado» ────────────────────────────────────────────────────────────────────────
      const x7 = await rechazo(() => s.execute(e1.id, 'caja_prueba', HOY));
      ok(x7?.codigo === 400 && /no está autorizado/.test(x7.mensaje), `7. ⛔ sin autorizar no se marca pagado («${x7?.mensaje}»)`);
      await trx('finance.payment_allocations').where({ id: e1.id }).update({ authorized_by: 'direccion_prueba', authorized_at: trx.fn.now() });
      const y7 = await rechazo(() => s.execute(e1.id, 'caja_prueba', HOY));
      const f7 = await fila(e1.id);
      ok(y7 === null && f7.status === 'executed' && f7.paid_bank_movement_id === null && f7.payment_method === 'efectivo',
        `7. autorizado, Caja General lo marca pagado a mano, sin evidencia de banco (${y7?.mensaje ?? f7.status})`);

      // ── 8. Kepler ─────────────────────────────────────────────────────────────────────────────────
      const cand = (await trx.raw(B.SQL_PROBADOS_SIN_LIGAR, [T, '2099-01-01', 50])).rows.map((r) => r.id);
      ok(cand.includes(t1.id) && !cand.includes(e1.id), `8. ⛔ el escritor del X-D-26 toma la transferencia y no el efectivo (${cand.length} candidato(s))`);
      const motivos = K.motivosParaNoEscribir({ status: 'executed', payment_method: 'efectivo', origen_kind: null, kepler_payment_folio: null, lot_status: 'released',
        validacion_estado: 'efectivo_no_medido', items: [{ obligation_source: 'kepler_payable', branch_code: '01', kepler_saldada: false }] });
      ok(motivos.some((m) => /sólo se escriben transferencias y cheques/.test(m)), '8. y si llegara ahí, la regla lo detiene');
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ la prueba tronó:', e.message); }
  } finally {
    await knex.destroy();
  }
  console.log(`\n  ${pass} ✓ · ${fail} ✗\n`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
})();
