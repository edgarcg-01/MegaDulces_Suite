#!/usr/bin/env node
'use strict';
/**
 * [PGP.257] Liberar a mano una factura «por confirmar» — servicio REAL (ts-node) y migración REAL contra base real, con
 * un Kepler sintético en `kepler_ods` (acreedor CZZ257, folios propios), todo dentro de una transacción que se revierte.
 *
 * El pedido (Francisco, 2026-12-08): «vamos desbloqueando manualmente como van apareciendo para evitar pagos dobles».
 * `liberarCorte()` ESCRIBE (la liberación, con lo que bloquea) y `createAllocation`/`addItem` ahora rechazan la copia
 * bloqueada. Verifica, con el cuerpo que manda la pantalla:
 *   0. la migración corre dos veces; sus CHECK rechazan un motivo corto, una factura de Oficinas y una revocación sin motivo;
 *   1. la factura de sucursal con su copia de Oficinas sin pagar: la evidencia ve la copia, la nota de corte CANCELADA
 *      y ningún pago; liberarla registra quién, el motivo y la copia que bloquea;
 *   2. ⛔ agendar la copia bloqueada: 400 en `createAllocation` y en `addItem`, con el porqué;
 *   3. ⛔ liberarla otra vez: 409; ⛔ un motivo corto o una llave de Oficinas: 400; ⛔ una factura que no está «por
 *      confirmar» (vence después del corte): 404;
 *   4. ⛔ una factura cuya copia ya está en un pago vivo: 409 y no se registra nada;
 *   5. ⛔ con un pago de Oficinas por su importe exige `confirmo_sin_pagar`; con él, se libera;
 *   6. una copia de OTRA factura (otra serie) ni bloquea ni se confirma.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp257-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const avisos = [];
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
const migracion = require('../migrations-newdb/20261208152155_pgp257_liberar_por_confirmar.js');

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp257-liberar-por-confirmar');

const PROV = 'CZZ257';
const RAZON = 'revisado con contabilidad: la copia de Oficinas sigue sin pagar';

function servicio(trx) {
  const s = Object.create(Servicio.prototype);
  Object.assign(s, {
    logger: { log() { /* lo informativo no se mira */ }, warn(m) { avisos.push(String(m)); }, error(m) { avisos.push(String(m)); }, debug() { /* ídem */ } },
    tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) },
    tk: { run: (fn) => trx.transaction((sp) => fn(sp)) },
    ledger: null,
  });
  return s;
}

/** El status HTTP y el mensaje con que rechaza el servicio (null si no rechazó). */
async function rechazo(fn) {
  try { await fn(); return null; } catch (e) { return { status: e?.status ?? e?.getStatus?.() ?? 0, msg: String(e?.message) }; }
}
/** Lo que rebota en la base (el nombre del constraint), o null si entró. */
async function rebota(trx, fn) {
  try { await trx.transaction(async (sp) => { await fn(sp); throw new Error('__revertir__'); }); return null; } catch (e) { return e.message === '__revertir__' ? null : (e.constraint || e.message); }
}

(async () => {
  console.log('\n[PGP.257] Liberar a mano una factura «por confirmar» — servicio y migración reales, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = await knex.raw(`SELECT to_regclass('kepler_ods.kdxe') IS NOT NULL AND to_regclass('kepler_ods.kdxf') IS NOT NULL
                                       AND to_regclass('kepler_ods.kdm1') IS NOT NULL AND to_regclass('analytics.v_supplier_payables') IS NOT NULL AS ods`);
    if (!hay.rows[0].ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods ni la vista de por pagar'); await knex.destroy(); process.exit(0); }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      // ── 0. La migración, dos veces, y sus CHECK.
      await migracion.up(trx);
      await migracion.up(trx);
      ok(true, '0. la migración corre dos veces (idempotente)');
      const fila = (x) => ({ tenant_id: T, entity_ref: 'oblig:01|20|1|9999999', obligation_id: '00000000-0000-4000-8000-000000000257', reason: RAZON, created_by: 'prueba', ...x });
      const rebotes = [
        await rebota(trx, (sp) => sp('finance.cutoff_releases').insert(fila({ reason: 'corta' }))),
        await rebota(trx, (sp) => sp('finance.cutoff_releases').insert(fila({ entity_ref: 'oblig:00|20|1|9999999' }))),
        await rebota(trx, (sp) => sp('finance.cutoff_releases').insert(fila({ revoked_at: trx.fn.now(), revoked_by: 'prueba' }))),
        await rebota(trx, (sp) => sp('finance.cutoff_releases').insert(fila({ blocked_entity_refs: ['oblig:00|20|1|1'] }))),
      ];
      ok(rebotes[0] === 'cutoff_releases_reason_ck' && rebotes[1] === 'cutoff_releases_entity_ref_ck' && rebotes[2] === 'cutoff_releases_revoke_ck' && rebotes[3] === 'cutoff_releases_blocked_ck',
        `0. NEGATIVAS del CHECK: motivo corto, factura de Oficinas, revocación sin motivo y bloqueo sin su llave (${rebotes.join(', ')})`);

      // ── El Kepler sintético. Vencen el 20-sep (antes del corte del 1-oct).
      const factura = (suc, folio, ref, importe, saldo, vence = '2026-09-20') => trx('kepler_ods.kdxe').insert({
        sucursal: suc, c1: suc, c2: PROV, c3: 'A', c4: 20, c5: 1, c6: folio, c7: '2026-08-29', c10: vence, c11: importe, c16: ref, c20: saldo,
      });
      // 1. La factura de Padre Hidalgo (01) y su copia en Oficinas, sin pagar; la nota de corte del 30-sep, CANCELADA.
      await factura('01', '0002571', '10-9571', 1000.11, 1000.11);
      await factura('00', '0090001', '10-2571', 1000.11, 1000.11);
      await trx('kepler_ods.kdxf').insert({ sucursal: '01', c1: '01', c2: PROV, c3: '2026-09-30', c4: 55, c5: 1, c6: 'N257001', c7: 20, c8: 1, c9: '0002571', c10: 1000.11 });
      await trx('kepler_ods.kdm1').insert({ sucursal: '01', c1: '01', c2: 'X', c3: 'D', c4: 55, c5: 1, c6: 'N257001', c10: PROV, c43: 'C' });
      // 4. Otra cuya copia ya está en un pago vivo del Calendario.
      await factura('01', '0002572', '10-9572', 2000.22, 2000.22);
      await factura('00', '0090002', '10-2572', 2000.22, 2000.22);
      // 5. Otra con un pago de Oficinas por su importe (X-D-26) y sin copia.
      await factura('01', '0002573', '10-9573', 3000.33, 3000.33);
      await trx('kepler_ods.kdxe').insert({ sucursal: '00', c1: '00', c2: PROV, c3: 'D', c4: 26, c5: 1, c6: 'P257003', c7: '2026-09-25', c11: 3000.33, c20: 0 });
      // 6. Otra cuya «copia» por importe es la factura de OTRA sucursal (serie 30, otro número).
      await factura('01', '0002574', '10-9574', 4000.44, 4000.44);
      await factura('00', '0090004', '30-8888', 4000.44, 4000.44);
      // 3. Una que vence DESPUÉS del corte: no está «por confirmar».
      await factura('01', '0002575', '10-9575', 5000.55, 5000.55, '2026-10-20');

      const s = servicio(trx);
      const ref = (suc, folio) => `oblig:${suc}|20|1|${folio}`;
      const id = (suc, folio) => llave(suc, '20', '1', folio);

      // ── 1. La evidencia y la liberación.
      const e1 = await s.corteEvidencia(ref('01', '0002571'));
      ok(e1.copias.length === 1 && e1.copias[0].folio === '0090001' && e1.copias[0].saldo > 0 && !e1.copias[0].de_otra_factura && e1.copias[0].en_calendario === null,
        `1. la evidencia ve su copia de Oficinas sin pagar (${JSON.stringify(e1.copias.map((c) => [c.folio, c.saldo, c.de_otra_factura]))})`);
      ok(e1.notas.length === 1 && e1.notas[0].tipo === 55 && e1.notas[0].cancelada === true && e1.pagos_en_oficinas.length === 0 && Math.abs(e1.pendiente - 1000.11) < 0.005,
        '1. la nota de corte se ve CANCELADA, ningún pago de Oficinas, y Kepler la debe completa');
      const l1 = await s.liberarCorte({ entity_ref: ref('01', '0002571'), reason: `  ${RAZON}  ` }, 'prueba_pgp257', 'Persona de Prueba');
      ok(l1.bloquea.length === 1 && l1.bloquea[0] === ref('00', '0090001') && l1.por === 'Persona de Prueba' && l1.motivo === RAZON,
        '1. desbloquearla registra quién (su nombre), el motivo limpio y la copia que bloquea');
      const r1 = await trx('finance.cutoff_releases').where({ tenant_id: T, entity_ref: ref('01', '0002571') }).first();
      ok(r1 && r1.created_by === 'prueba_pgp257' && r1.created_by_name === 'Persona de Prueba' && r1.obligation_id === id('01', '0002571') && r1.blocked_obligation_ids.length === 1 && r1.blocked_obligation_ids[0] === id('00', '0090001')
        && r1.evidence && (typeof r1.evidence === 'object' ? r1.evidence : JSON.parse(r1.evidence)).copias?.length === 1 && r1.confirmed_unpaid === false,
        '1. la fila guarda la llave de la factura y la de la copia (las del Calendario) y la evidencia que se vio');
      const lista = await s.corteLiberaciones();
      ok(lista.length === 1 && lista[0].entity_ref === ref('01', '0002571'), '1. la lista de liberaciones la trae');

      // ── 2. ⛔ La copia bloqueada no se agenda.
      const rc = await rechazo(() => s.createAllocation({ date: '2099-01-05', items: [{ obligation_source: 'kepler_payable', obligation_id: id('00', '0090001'), applied_amount: 1000.11 }] }, 'prueba_pgp257'));
      ok(rc && rc.status === 400 && /es la copia de Padre Hidalgo 0002571, que Persona de Prueba desbloqueó el [0-9]{1,2} [a-z]{3} para pagarse por ahí: no se agenda/.test(rc.msg), `2. ⛔ createAllocation con la copia: 400 (${rc && rc.msg.slice(0, 120)})`);
      const lote = (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: '2099-01-06' }).returning('*'))[0];
      const pago = (await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: lote.id, classification: 'proveedor_mercancia', amount_assigned: 10 }).returning('*'))[0];
      const ra = await rechazo(() => s.addItem(pago.id, { obligation_source: 'kepler_payable', obligation_id: id('00', '0090001'), applied_amount: 1000.11 }, 'prueba_pgp257'));
      ok(ra && ra.status === 400 && /es la copia de/.test(ra.msg), `2. ⛔ addItem con la copia: 400 (${ra && ra.msg.slice(0, 80)})`);

      // ── 3. ⛔ Otra vez, sin motivo, con llave de Oficinas, y una que no está «por confirmar».
      const r3a = await rechazo(() => s.liberarCorte({ entity_ref: ref('01', '0002571'), reason: RAZON }, 'otra'));
      ok(r3a && r3a.status === 409 && /^Ya la desbloqueó Persona de Prueba el [0-9]{1,2} [a-z]{3}\.$/.test(r3a.msg), `3. ⛔ desbloquearla otra vez: 409 (${r3a && r3a.msg})`);
      const r3b = await rechazo(() => s.liberarCorte({ entity_ref: ref('01', '0002572'), reason: 'corta' }, 'prueba'));
      const r3c = await rechazo(() => s.liberarCorte({ entity_ref: ref('00', '0090002'), reason: RAZON }, 'prueba'));
      const r3d = await rechazo(() => s.liberarCorte({ entity_ref: ref('01', '0002575'), reason: RAZON }, 'prueba'));
      ok(r3b?.status === 400 && r3c?.status === 400 && r3d?.status === 404,
        `3. ⛔ motivo corto 400, llave de Oficinas 400, vence después del corte 404 (${[r3b?.status, r3c?.status, r3d?.status].join(', ')})`);

      // ── 4. ⛔ Su copia ya está en un pago vivo: 409 y nada se registra.
      await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: pago.id, obligation_source: 'kepler_payable', obligation_id: id('00', '0090002'), applied_amount: 2000.22 });
      const r4 = await rechazo(() => s.liberarCorte({ entity_ref: ref('01', '0002572'), reason: RAZON }, 'prueba'));
      const n4 = await trx('finance.cutoff_releases').where({ entity_ref: ref('01', '0002572') }).count('* as n').first();
      ok(r4?.status === 409 && /0090002 ya está en el pago del 6 ene: se está pagando por ahí/.test(r4.msg) && Number(n4.n) === 0, `4. ⛔ la copia ya está en un pago: 409 y nada se registra (${r4 && r4.msg.slice(0, 90)})`);

      // ── 5. Un pago de Oficinas por su importe: exige confirmar; con la confirmación, se libera.
      const r5 = await rechazo(() => s.liberarCorte({ entity_ref: ref('01', '0002573'), reason: RAZON }, 'prueba'));
      ok(r5?.status === 400 && /confirma/.test(r5.msg), `5. ⛔ sin confirmar con un pago de Oficinas: 400 (${r5 && r5.msg.slice(0, 70)})`);
      const l5 = await s.liberarCorte({ entity_ref: ref('01', '0002573'), reason: RAZON, confirmo_sin_pagar: true }, 'prueba');
      const f5 = await trx('finance.cutoff_releases').where({ entity_ref: ref('01', '0002573') }).first();
      ok(l5.bloquea.length === 0 && f5.confirmed_unpaid === true, '5. con la confirmación se libera, sin copia que bloquear, y queda que se confirmó');

      // ── 6. La factura de OTRA sucursal por el mismo importe ni bloquea ni pide confirmar.
      const e6 = await s.corteEvidencia(ref('01', '0002574'));
      ok(e6.copias.length === 1 && e6.copias[0].de_otra_factura === true, '6. la «copia» de otra serie se marca como de otra factura');
      const l6 = await s.liberarCorte({ entity_ref: ref('01', '0002574'), reason: RAZON }, 'prueba');
      ok(l6.bloquea.length === 0, '6. se libera sin bloquearla y sin pedir confirmación');

      ok(avisos.length === 0, `ningún aviso inesperado en el log${avisos.length ? ': ' + avisos.join(' | ') : ''}`);
      throw ROLLBACK;
    });
  } catch (e) {
    if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message); }
  } finally {
    await knex.destroy();
    console.log(`\n${pass} ✓ · ${fail} ✗`);
    process.exit(fail ? 1 : 0);
  }
})();
