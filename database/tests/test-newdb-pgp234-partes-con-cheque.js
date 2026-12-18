#!/usr/bin/env node
'use strict';
/**
 * [PGP.234] Un pago que sale en varias partes, cada una con su método (transferencia o cheque) — servicio REAL (ts-node) y
 * migración REAL contra base real, todo dentro de una transacción que se revierte al final (cero efecto).
 *
 * El pedido (Francisco, 2026-11-30): «de una nómina se paga vía transferencia y cheques; en preparación podemos cargar el
 * cheque y la transferencia». Decisiones DVT2–DVT5 (anexo VT §10): un cheque es una parte, va a nombre de la persona, vale
 * para cualquier pago. Las cifras son de prueba. ⚠️ El saldo de Kepler (`saldosDeKepler`) es un DOBLE, como en la prueba de
 * PGP.190: la base de pruebas no tiene Kepler. Lo que se prueba es lo que ESCRIBE, con el cuerpo que manda la pantalla:
 *   0. la migración `pgp234` corre dos veces; su CHECK rechaza el nombre en una transferencia, de 1 letra y de 61;
 *   1. la nómina en 1 transferencia + 2 cheques: tres pagos del mismo día y del mismo grupo, cada uno con SU método; la
 *      transferencia con la cuenta destino, cada cheque con su número y a nombre de su persona; las facturas repartidas
 *      suman lo de antes; la bitácora dice el método y el cheque de cada parte; la respuesta, el método;
 *   2. ⛔ un cheque sin número, el mismo cheque dos veces en el pago, un nombre de 61 letras y un método que no es
 *      transferencia ni cheque: 400 y nada cambia;
 *   3. ⛔ un cheque cuyo número ya usa OTRO pago vivo de la misma cuenta: 400 y el reparto entero se deshace;
 *   4. el tope de BBVA es por transferencia: un CHEQUE de BBVA de más de un millón pasa; la transferencia, no;
 *   5. preparar un pago entero con cheque guarda el nombre; volver a prepararlo como transferencia lo limpia;
 *   6. reprogramar un cheque lo deja a nombre de la misma persona;
 *   7. «varias transferencias» (PGP.190) sigue igual: sus avisos dicen «transferencia» y sus partes son transferencias.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp234-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const avisos = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, P;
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
  P = require(path.join(__dirname, '../../libs/finance/src/lib/payment-calendar/partir-en-transferencias.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const migracion190 = require('../migrations-newdb/20261120202543_pgp190_pago_partido_en_transferencias.js');
const migracion = require('../migrations-newdb/20261130113333_pgp234_cheque_a_nombre_de.js');

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp234-partes-con-cheque');

/** El servicio real con el saldo de Kepler sustituido (la base de pruebas no tiene Kepler). */
function servicio(trx, saldos) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    logger: { log() { /* lo informativo no se mira */ }, warn(m) { avisos.push(String(m)); }, error(m) { avisos.push(String(m)); }, debug() { /* ídem */ } },
    tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    ledger: null,
  });
  s.saldosDeKepler = async (_trx, ids) => new Map(ids.filter((id) => saldos.has(id)).map((id) => [id, saldos.get(id)]));
  s.abonosDeLasFacturas = async () => new Map();
  return s;
}

/** Una CLABE con su dígito de control bien puesto (la misma regla que `clabeValida`). */
function clabe(base17) {
  const pesos = [3, 7, 1];
  let suma = 0;
  for (let i = 0; i < 17; i++) suma += (Number(base17[i]) * pesos[i % 3]) % 10;
  return base17 + String((10 - (suma % 10)) % 10);
}

/** Lo que el servicio rechaza con 400, con su mensaje (null si no rechazó). */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return e?.status === 400 || e?.getStatus?.() === 400 ? String(e.message) : `NO-400: ${e?.message}`; }
}

/** Lo que rebota en la base (el nombre del constraint), o null si entró. */
async function rebota(trx, fn) {
  try { await trx.transaction(async (sp) => { await fn(sp); throw new Error('__revertir__'); }); return null; } catch (e) { return e.message === '__revertir__' ? null : (e.constraint || e.message); }
}

(async () => {
  console.log('\n[PGP.234] Un pago en varias partes: transferencia y cheques — servicio y migración reales, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    await knex.transaction(async (trx) => {
      await trx.raw('SELECT set_config(\'app.tenant_id\', ?, true)', [T]);
      await migracion190.up(trx);
      // 0. La migración real, dos veces, y su CHECK.
      await migracion.up(trx);
      await migracion.up(trx);
      ok(await trx.schema.withSchema('finance').hasColumn('payment_allocations', 'payee_name_text'), '0. la migración deja `payee_name_text` (y otra vez no truena: idempotente)');

      const lote = async (fecha, extra = {}) => {
        await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: fecha }).del();
        return (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: fecha, ...extra }).returning('*'))[0];
      };
      const lDia = await lote('2099-08-07'), lOtro = await lote('2099-08-14');
      const cuenta = async (bank, label) => (await trx('finance.bank_accounts').insert({ tenant_id: T, bank, account_label: label, kind: 'bank', active: true }).returning('id'))[0].id;
      const BTE = await cuenta('BANORTE', 'PRUEBA-234-7744'), STDR = await cuenta('SANTANDER', 'PRUEBA-234-2169'), BBVA = await cuenta('BBVA', 'PRUEBA-234-5712');
      const DESTINO = `BANORTE · CLABE ${clabe('07218000123456789')}`;

      const ck = (sp, extra) => sp('finance.payment_allocations').insert({ tenant_id: T, lot_id: lOtro.id, classification: 'gasto', amount_assigned: 10, created_by: 'smoke_pgp234', ...extra });
      const r0a = await rebota(trx, (sp) => ck(sp, { payment_method: 'transferencia', payee_name_text: 'ALGUIEN' }));
      const r0b = await rebota(trx, (sp) => ck(sp, { payment_method: 'cheque', payee_name_text: 'A' }));
      const r0c = await rebota(trx, (sp) => ck(sp, { payment_method: 'cheque', payee_name_text: 'X'.repeat(61) }));
      const r0d = await rebota(trx, (sp) => ck(sp, { payment_method: 'cheque', payee_name_text: 'X'.repeat(60) }));
      ok(r0a === 'payment_allocations_payee_name_ck' && r0b === r0a && r0c === r0a && r0d === null,
        `0. NEGATIVAS del CHECK: nombre en una transferencia, de 1 letra y de 61 rebotan; de 60 entra (${r0a}, ${r0b}, ${r0c}, ${r0d})`);

      let k = 0;
      const ob = () => `00000000-0000-4000-8000-0000002340${String(++k).padStart(2, '0')}`;
      const saldos = new Map();
      /** Un pago con sus facturas de Kepler del acreedor de nómina: [{ aplicado, folio }]. */
      const mk = async (lot, facturas, extra = {}) => {
        const total = Math.round(facturas.reduce((s, f) => s + f.aplicado, 0) * 100) / 100;
        const a = (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: lot.id, classification: 'gasto', amount_assigned: total, created_by: 'smoke_pgp234', ...extra }).returning('*'))[0];
        const its = [];
        for (const f of facturas) {
          const id = ob();
          saldos.set(id, { debe: f.aplicado, entity_ref: `oblig:01|10|1|${f.folio}`, payee_code: 'GN001' });
          its.push((await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: a.id, obligation_source: 'kepler_payable', obligation_id: id,
            applied_amount: f.aplicado, created_at: trx.raw(`clock_timestamp()`) }).returning('*'))[0]);
        }
        return { a, its };
      };
      const s = servicio(trx, saldos);
      const fila = (id) => trx('finance.payment_allocations').where({ id }).first();
      const renglones = (allocationId) => trx('finance.payment_allocation_items').where({ allocation_id: allocationId }).orderBy('created_at');
      const delGrupo = (grupo) => trx('finance.payment_allocations').where({ split_from_id: grupo }).whereNot({ status: 'cancelled' }).orderBy('created_at');
      /** Nada cambió en ESTE pago: su importe, sin grupo, sin método, y ninguna parte nacida de él. */
      const sinCambio = async (pago, total) => {
        const f = await fila(pago.a.id);
        const nuevos = await trx('finance.payment_allocations').where({ split_from_id: pago.a.id }).count({ n: '*' });
        return Number(f.amount_assigned) === total && f.split_from_id === null && f.payment_method === null && Number(nuevos[0].n) === 0;
      };
      const transf = (amount, bank_account_id) => ({ payment_method: 'transferencia', amount, bank_account_id });
      const cheque = (amount, bank_account_id, numero, nombre) => ({ payment_method: 'cheque', amount, bank_account_id, reference_text: numero, payee_name_text: nombre });
      const cuerpo = (partes) => ({ destination_account_text: DESTINO, partes });

      // 1. La nómina de PH: 1 transferencia + 2 cheques.
      const c1 = await mk(lDia, [{ aplicado: 104546.4, folio: '0000198' }]);
      const r1 = await s.prepararEnPartes(c1.a.id, cuerpo([
        transf(90000, BTE), cheque(2187.6, STDR, '17219', '  María del  Carmen Pérez '), cheque(12358.8, STDR, 'CHEQUE 17220', 'Gerardo Castro Ramírez'),
      ]), 'tesoreria_prueba');
      const g1 = await delGrupo(c1.a.id);
      ok(r1.partes.length === 3 && r1.partes.map((p) => p.payment_method).join(',') === 'transferencia,cheque,cheque' && r1.partes[0].id === c1.a.id,
        `1. la respuesta: 3 partes, ${r1.partes.map((p) => `${p.parte} de ${p.de} ${p.payment_method}`).join(' · ')}`);
      ok(g1.length === 3 && g1.every((x) => x.lot_id === lDia.id && x.split_from_id === c1.a.id), '1. tres pagos del MISMO día y del mismo grupo');
      const [t1, ch1, ch2] = g1;
      ok(t1.payment_method === 'transferencia' && t1.bank_account_id === BTE && t1.destination_account_text === DESTINO && t1.payee_name_text === null && Number(t1.amount_assigned) === 90000,
        '1. la transferencia: $90,000.00 desde Banorte a la cuenta destino, sin nombre de cheque');
      ok(ch1.payment_method === 'cheque' && ch1.bank_account_id === STDR && ch1.reference_text === '17219' && ch1.payee_name_text === 'María del Carmen Pérez'
        && ch1.destination_account_text === null && Number(ch1.amount_assigned) === 2187.6,
        `1. el 1er cheque: 17219 de Santander, $2,187.60, a nombre de «${ch1.payee_name_text}» (espacios limpios), sin cuenta destino`);
      ok(ch2.payment_method === 'cheque' && ch2.reference_text === 'CHEQUE 17220' && ch2.payee_name_text === 'Gerardo Castro Ramírez' && Number(ch2.amount_assigned) === 12358.8,
        '1. el 2º cheque: 17220, $12,358.80, a nombre de su persona');
      const its1 = (await Promise.all(g1.map((x) => renglones(x.id)))).flat();
      ok(its1.length === 3 && its1.every((i) => i.obligation_id === c1.its[0].obligation_id) && Math.round(its1.reduce((t, i) => t + Number(i.applied_amount), 0) * 100) === 10454640,
        '1. la factura de nómina queda abonada en tres renglones que suman lo de antes');
      const h1 = await trx('finance.payment_allocation_history').where({ allocation_id: ch1.id, event: P.EVENTO_PARTIDO_EN_TRANSFERENCIAS }).first();
      const d1 = typeof h1?.detail === 'string' ? JSON.parse(h1.detail) : h1?.detail;
      ok(d1?.regla === 'PGP.234' && d1.partes.map((p) => `${p.metodo}${p.cheque ? ' ' + p.cheque : ''}`).join(',') === 'transferencia,cheque 17219,cheque 17220',
        '1. la bitácora dice el método y el número de cada parte');
      const tdes = await s.transferenciasDe(trx, T, g1);
      ok(tdes.get(ch2.id)?.parte === 3 && tdes.get(ch2.id)?.de === 3, '1. el renglón del día dice «3 de 3» del 2º cheque');

      // 2. Lo que se rechaza, y que nada cambie.
      const c2 = await mk(lDia, [{ aplicado: 1000, folio: '0002' }]);
      const m2a = await rechazo(() => s.prepararEnPartes(c2.a.id, cuerpo([transf(600, BTE), cheque(400, STDR, '', 'Alguien Pérez')]), 'tesoreria_prueba'));
      const m2b = await rechazo(() => s.prepararEnPartes(c2.a.id, cuerpo([cheque(500, STDR, '17300', 'Uno Pérez'), cheque(500, STDR, '017300', 'Dos Pérez')]), 'tesoreria_prueba'));
      const m2c = await rechazo(() => s.prepararEnPartes(c2.a.id, cuerpo([transf(600, BTE), cheque(400, STDR, '17301', 'N'.repeat(61))]), 'tesoreria_prueba'));
      // `[PGP.263]` D5 (firmada por Edgar): el efectivo ya es un método válido de una parte; el inválido es otro.
      const m2d = await rechazo(() => s.prepararEnPartes(c2.a.id, cuerpo([transf(600, BTE), { payment_method: 'cargo_automatico', amount: 400, bank_account_id: STDR }]), 'tesoreria_prueba'));
      const m2e = await rechazo(() => s.prepararEnPartes(c2.a.id, cuerpo([transf(600, BTE), cheque(300, STDR, '17302', 'Tres Pérez')]), 'tesoreria_prueba'));
      ok(/parte 2 es un cheque: escribe su número/.test(m2a ?? '') && /cheque 17300 está dos veces/.test(m2b ?? '') && /de 2 a 60 letras/.test(m2c ?? '')
        && /en transferencia, en cheque o en efectivo/.test(m2d ?? '') && /Las partes suman \$900\.00/.test(m2e ?? '') && await sinCambio(c2, 1000),
        `2. ⛔ sin número, cheque repetido, nombre de 61, método inválido y partes que no suman: 400 y nada cambia («${m2a}» · «${m2b}» · «${m2e}»)`);

      // 3. Un cheque que ya usa otro pago vivo de la misma cuenta: el reparto entero se deshace.
      const c3 = await mk(lDia, [{ aplicado: 5000, folio: '0003' }]);
      const m3 = await rechazo(() => s.prepararEnPartes(c3.a.id, cuerpo([transf(3000, BTE), cheque(2000, STDR, '17219', 'Otra Persona')]), 'tesoreria_prueba'));
      ok(/cheque 17219 de esa cuenta ya está en otro pago/.test(m3 ?? '') && await sinCambio(c3, 5000), `3. ⛔ el cheque 17219 ya es de otro pago: «${m3}» y el reparto entero se deshace`);
      // Control: el mismo número desde OTRA cuenta sí entra (la chequera es de cada cuenta).
      const m3b = await rechazo(() => s.prepararEnPartes(c3.a.id, cuerpo([transf(3000, BTE), cheque(2000, BBVA, '17219', 'Otra Persona')]), 'tesoreria_prueba'));
      ok(m3b === null, `3. control: el cheque 17219 de OTRA cuenta sí entra (${m3b})`);

      // 4. El tope de BBVA es por transferencia.
      const c4 = await mk(lDia, [{ aplicado: 1300000, folio: '0004' }]);
      const m4a = await rechazo(() => s.prepararEnPartes(c4.a.id, cuerpo([transf(100000, BTE), cheque(1200000, BBVA, '9001', 'Proveedor Grande')]), 'tesoreria_prueba'));
      ok(m4a === null, `4. un CHEQUE de BBVA de $1,200,000.00 pasa: el tope es del SPEI (${m4a})`);
      const c4b = await mk(lDia, [{ aplicado: 1300000, folio: '0004B' }]);
      const m4b = await rechazo(() => s.prepararEnPartes(c4b.a.id, cuerpo([cheque(100000, STDR, '17400', 'Proveedor Grande'), transf(1200000, BBVA)]), 'tesoreria_prueba'));
      ok(/1,000,000/.test(m4b ?? '') && await sinCambio(c4b, 1300000), `4. ⛔ la TRANSFERENCIA de BBVA de $1,200,000.00 sí topa: «${m4b}»`);

      // 5. Preparar entero con cheque y nombre; re-preparar como transferencia lo limpia.
      const c5 = await mk(lDia, [{ aplicado: 2500, folio: '0005' }]);
      await s.prepare(c5.a.id, { payment_method: 'cheque', bank_account_id: STDR, reference_text: '17500', payee_name_text: 'Juana Pérez' }, 'tesoreria_prueba');
      const f5 = await fila(c5.a.id);
      await s.prepare(c5.a.id, { payment_method: 'transferencia', bank_account_id: BTE, destination_account_text: DESTINO, payee_name_text: 'Juana Pérez' }, 'tesoreria_prueba');
      const f5b = await fila(c5.a.id);
      ok(f5.payee_name_text === 'Juana Pérez' && f5b.payment_method === 'transferencia' && f5b.payee_name_text === null,
        '5. un pago entero con cheque guarda el nombre; preparado otra vez como transferencia, el nombre se limpia');

      // 6. Reprogramar un cheque: el nuevo pago sigue a nombre de la misma persona.
      const c6 = await mk(lDia, [{ aplicado: 800, folio: '0006' }]);
      await s.prepare(c6.a.id, { payment_method: 'cheque', bank_account_id: STDR, reference_text: '17600', payee_name_text: 'Pedro Pérez' }, 'tesoreria_prueba');
      const r6 = await s.reprogram(c6.a.id, '2099-08-21', 'otro', 'prueba', 'tesoreria_prueba', '2099-08-01');
      const f6 = await fila(r6.id);
      ok(f6?.payee_name_text === 'Pedro Pérez' && f6.payment_method === 'cheque' && f6.reference_text === '17600', `6. reprogramado, el cheque sigue a nombre de «${f6?.payee_name_text}»`);

      // 7. «Varias transferencias» (PGP.190) sigue igual.
      const c7 = await mk(lDia, [{ aplicado: 900, folio: '0007' }]);
      const m7 = await rechazo(() => s.prepararEnTransferencias(c7.a.id, { destination_account_text: DESTINO, transferencias: [{ amount: 600, bank_account_id: BTE }, { amount: 200, bank_account_id: BTE }] }, 'tesoreria_prueba'));
      await s.prepararEnTransferencias(c7.a.id, { destination_account_text: DESTINO, transferencias: [{ amount: 600, bank_account_id: BTE }, { amount: 300, bank_account_id: BBVA }] }, 'tesoreria_prueba');
      const g7 = await delGrupo(c7.a.id);
      ok(/Las transferencias suman \$800\.00/.test(m7 ?? '') && g7.length === 2 && g7.every((x) => x.payment_method === 'transferencia' && x.payee_name_text === null),
        '7. «varias transferencias» sigue igual: su aviso dice «transferencias» y sus partes son transferencias');

      ok(!avisos.length, `ningún aviso inesperado en el log${avisos.length ? `: ${avisos.join(' | ')}` : ''}`);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ la prueba tronó:', e.message); }
  } finally {
    await knex.destroy();
  }
  console.log(`\n  ${pass} ✓ · ${fail} ✗`);
  process.exit(fail ? 1 : (pass ? 0 : 2));
})();
