#!/usr/bin/env node
'use strict';
/**
 * [PGP.260] R1.4 — el pago que se marcó pagado con su COMPROBANTE y rebotó: no tiene salida ligada (el banco la devolvió antes
 * de que se ligara). Servicio REAL (ts-node) contra base real, con Kepler sintético (acreedor CZZ262, año 2099), en una
 * transacción que se revierte. Se siembra como superusuario y el servicio corre como `app_runtime`. El caso 12 usa dos
 * conexiones y borra lo suyo.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp260-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Servicio, leerValidacionDelDia, SQL_POR_SALIDA, SQL_POR_CUENTA;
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
  ({ SQL_EN_FILA_POR_LA_DEVOLUCION: SQL_POR_SALIDA } = require(path.join(D, 'pago-rebotado.sql.ts')));
  ({ SQL_EN_FILA_POR_CUENTA_E_IMPORTE: SQL_POR_CUENTA } = require(path.join(D, 'salida-del-comprobante.ts')));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}
const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp260-comprobante');

const nada = () => undefined;
const PROV = 'CZZ262', HOY = '2099-03-30', YO = 'prueba_pgp260c', MOTIVO = 'el banco lo devolvió';
const rechazo = async (p) => { try { await p; return null; } catch (e) { return e?.response?.message ?? e?.message ?? String(e); } };
const json = (d) => (typeof d === 'string' ? JSON.parse(d) : d);

(async () => {
  console.log('\n[PGP.260] R1.4 · se marcó con su comprobante y rebotó — servicio real como app_runtime, rollback\n');
  const ROLLBACK = new Error('rollback');
  try {
    const hay = (await knex.raw(`SELECT to_regclass('kepler_ods.kdm1') IS NOT NULL AS ods, EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`)).rows[0];
    if (!hay.ods) { console.log('  · NO MEDIDO: este entorno no tiene kepler_ods'); await knex.destroy(); process.exit(2); }
    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      const doc = (folio, estado) => trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: folio, c10: PROV, c43: estado });
      const cuenta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'SANTANDER', account_label: 'PRUEBA-2620', kind: 'bank' }).returning('*'))[0];
      const edo = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cuenta.id, period: '2099-03' }).returning('*'))[0];
      const archivo = (await trx('finance.bank_statement_files').insert(await filaDeArchivo(trx, cuenta.id)).returning('*'))[0];
      let n = 0;
      const mov = async (fecha, out, inn, concepto, extra = {}) => (await trx('finance.bank_movements').insert({
        tenant_id: T, bank_account_id: cuenta.id, statement_id: edo.id, movement_date: fecha, amount_out: out, amount_in: inn, concept: concepto,
        client_uuid: `pgp260c-${Date.now()}-${n++}`, ...extra }).returning('*'))[0];
      const linea = async (fecha, out, inn, quien) => (await trx('finance.bank_statement_lines').insert({
        tenant_id: T, file_id: archivo.id, bank_account_id: cuenta.id, line_no: ++n, seq: n, movement_date: fecha, concept: out ? 'PAGO TRANSFERENCIA SPEI' : 'ABONO TRANSFERENCIA SPEI',
        amount_out: out, amount_in: inn, running_balance: 0, counterparty_name: quien, line_key: `pgp260c-${n}` }).returning('*'))[0];
      const lotes = new Map();
      const lote = async (dia) => {
        if (!lotes.has(dia)) {
          await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: dia }).del();
          lotes.set(dia, (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: dia }).returning('*'))[0]);
        }
        return lotes.get(dia);
      };
      const comprobante = async (fecha, importe, extra = {}) => (await trx('finance.supplier_payment_proofs').insert({ tenant_id: T, sucursal: 'CAL', doc_prefix: 'CAL',
        folio: `pgp260c-${n++}`, status: 'validado', files: '[]', ocr_monto: importe, ocr_fecha: fecha, ocr_cuenta_origen: '55002620', pago_monto: importe, pago_date: fecha, ...extra }).returning('*'))[0];
      // Como lo deja `pagarPorComprobante`: pagado, con su PDF y sin salida ligada.
      const conPdf = async (importe, { folio = null, fecha = '2099-03-10', extra = {} } = {}) => {
        const c = await comprobante(fecha, importe);
        const [a] = await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: (await lote('2099-03-10')).id, classification: 'proveedor_mercancia', amount_assigned: importe,
          payment_method: 'transferencia', status: 'executed', executed_at: trx.fn.now(), bank_account_id: cuenta.id, destination_account_text: 'CLABE 000000000000000262', paid_proof_id: c.id,
          ...(folio ? { kepler_payment_sucursal: '00', kepler_payment_doc_prefix: 'XD2601', kepler_payment_folio: folio, kepler_payment_linked_by: 'sistema:banco' } : {}), ...extra }).returning('*');
        await trx('finance.supplier_payment_proofs').where({ id: c.id }).update({ folio: a.id });
        return a;
      };
      const s = Object.create(Servicio.prototype);
      Object.assign(s, { logger: { log: nada, warn: nada, error: nada, debug: nada },
        tenantCtx: { requireTenantId: () => T, get: () => ({ tenantId: T, userId: null }) }, tk: { run: (fn) => trx.transaction((sp) => fn(sp)) }, ledger: null });
      const como = async (fn) => { await trx.raw('RESET ROLE'); const r = await fn(); if (hay.rol) await trx.raw('SET LOCAL ROLE app_runtime'); return r; };
      const fila = (id) => trx('finance.payment_allocations').where({ id }).first();
      const hist = (id, event = 'rebotado') => trx('finance.payment_allocation_history').where({ allocation_id: id, event });
      const marcar = (id, dep, motivo = MOTIVO) => s.fail(id, motivo, YO, undefined, HOY, dep);
      const niega = async (id, rx, dep) => { const v = await s.vistaDelRebote(id, HOY); const m = await rechazo(marcar(id, dep));
        const f = await fila(id); return { bien: !v.puede && rx.test(v.motivo_no ?? '') && rx.test(m ?? '') && f.status === 'executed' && !f.paid_bank_movement_id && !(await hist(id)).length, m, v }; };
      const devuelta = async (importe, fecha = '2099-03-10') => { const sa = await mov(fecha, importe, 0, 'PAGO TRANSFERENCIA SPEI'); const d = await mov('2099-03-11', 0, importe, 'DEV. DEPOSITO ELECTRONICO'); return { sa, d }; };

      // 1. El caso: PDF del 10, sale el 10, el banco lo devuelve el 11.
      const c = await como(async () => { await doc('0026201', 'C'); const m = await devuelta(1234.56); await mov('2099-03-10', 1237.56, 0, 'OTRO IMPORTE'); await mov('2099-03-14', 1234.56, 0, 'FUERA DE LA VENTANA', { deleted_at: trx.fn.now() }); return { ...m, pago: await conPdf(1234.56, { folio: '0026201' }) }; });
      // El reporte: el worker no la liga (la salida regresó) y el botón no salía.
      const conf = await s.confirmarPorElBanco(HOY); ok(!(await fila(c.pago.id)).paid_bank_movement_id, `1. control: «confirmar por el banco» no liga la salida devuelta (${JSON.stringify(conf)})`);
      const v = await s.vistaDelRebote(c.pago.id, HOY);
      ok(v.puede === true && v.salida_del_comprobante?.fecha === '2099-03-10' && v.devolucion?.fecha === '2099-03-11', `1. ⭐ encuentra la salida por el comprobante y su devolución (${v.motivo_no ?? 'se puede'})`);
      ok(/Di por qué rebotó/.test((await rechazo(marcar(c.pago.id, undefined, ' '))) ?? ''), '2. ⛔ sin motivo se niega');
      await marcar(c.pago.id);
      const f1 = await fila(c.pago.id), h1 = await hist(c.pago.id), b1 = json(h1[0]?.detail)?.banco;
      ok(f1.status === 'failed' && f1.paid_bank_movement_id === c.sa.id && Number(f1.paid_bank_amount) === 1234.56 && !!f1.paid_bank_date && f1.paid_proof_id === c.pago.paid_proof_id
        && h1.length === 1 && h1[0].created_by === YO && b1.salida.id === c.sa.id && b1.devolucion.id === c.d.id && b1.salida_por_comprobante === c.pago.paid_proof_id,
        '3. queda rebotado, con la salida ligada (fecha e importe), su comprobante y UNA fila en la bitácora');
      ok(/Solo se marca|Sólo un pago/.test((await rechazo(marcar(c.pago.id))) ?? ''), '3. ⛔ marcarlo otra vez se niega');
      const mv = await s.reprogram(c.pago.id, '2099-03-12', 'pago_devuelto', undefined, YO, HOY);
      const nuevo = await fila(mv.id);
      ok(nuevo.status === 'pending' && Number(nuevo.amount_assigned) === 1234.56 && !nuevo.paid_proof_id && !nuevo.paid_bank_movement_id, '4. se mueve: nace pendiente, sin el comprobante ni la salida viejos');
      const v4 = (await leerValidacionDelDia(trx, T, '2099-03-12', HOY)).get(nuevo.id);
      ok(!v4?.movimiento_id && !v4?.comprobante_id, `4. ⛔ ni la salida ni el PDF viejos validan el pago movido (${v4?.estado})`);
      const pz = await s.pagarPorElBanco(HOY); ok(!pz.ids_pagados.includes(nuevo.id) && (await fila(nuevo.id)).status === 'pending', '4. ⛔ el worker no paga el movido con la salida que regresó');

      // 5. Regresó como un depósito cualquiera (R1.3), marcado con su PDF.
      const dp = await como(async () => { await doc('0026202', 'C'); const sa = await mov('2099-03-10', 3010, 0, 'PAGO SPEI'); const d = await mov('2099-03-20', 0, 3010, 'ABONO SPEI'); return { sa, d, pago: await conPdf(3010, { folio: '0026202' }) }; });
      const v5 = await s.vistaDelRebote(dp.pago.id, HOY);
      ok(!v5.puede && v5.deposito?.puede === true && v5.deposito.opciones[0].id === dp.d.id && !!v5.salida_del_comprobante, '5. regresó como depósito: se ofrece para que lo elija una persona');
      await marcar(dp.pago.id, dp.d.id, 'se mandó a otra cuenta y lo devolvieron');
      ok((await fila(dp.pago.id)).paid_bank_movement_id === dp.sa.id && json((await hist(dp.pago.id))[0].detail).banco.devolucion.tipo === 'deposito', '5. y al marcarlo liga la salida y el depósito');

      // 6. D2.
      const g1 = await como(async () => { await devuelta(3020); return conPdf(3020); }); const g2 = await como(() => conPdf(3020));
      const r6 = await niega(g1.id, /también puede ser de otro pago/), r6b = await niega(g2.id, /también puede ser de otro pago/);
      ok(r6.bien && r6b.bien, `6. ⛔ D2: dos pagos iguales y una sola salida, se niegan los dos (${r6.m})`);
      const va = await como(async () => { await devuelta(3030); await mov('2099-03-12', 3030, 0, 'PAGO SPEI'); return conPdf(3030); });
      const r6c = await niega(va.id, /Hay 2 salidas por ese importe/); ok(r6c.bien, `6. ⛔ D2: dos salidas posibles (${r6c.m})`);
      const pe = await como(async () => { await devuelta(3040); const a = await conPdf(3040);
        await trx('finance.payment_allocations').insert({ tenant_id: T, lot_id: (await lote('2099-03-11')).id, classification: 'proveedor_mercancia', amount_assigned: 3040, payment_method: 'transferencia', status: 'pending' }); return a; });
      ok((await niega(pe.id, /también puede ser de otro pago/)).bien, '6. ⛔ D2: un pendiente igual también la puede reclamar');
      // Control: la salida ya ligada a otro pago no estorba ni se toma.
      const li = await como(async () => { const x = await devuelta(3050); const otra = await mov('2099-03-09', 3050, 0, 'PAGO SPEI OTRO');
        await conPdf(3050, { extra: { paid_bank_movement_id: otra.id } }); return { ...x, pago: await conPdf(3050) }; });
      const v6 = await s.vistaDelRebote(li.pago.id, HOY); ok(v6.salida_del_comprobante?.fecha === '2099-03-10', '6. control: la salida que ya es de otro pago no cuenta como posible');

      // 7. D3 y los límites de la búsqueda.
      const nada7 = await como(() => conPdf(3060)); const r7 = await niega(nada7.id, /no muestra una salida/); ok(r7.bien, `7. ⛔ D3: el banco no la muestra (${r7.m})`);
      const l3 = await como(async () => { await mov('2099-03-07', 3070, 0, 'PAGO SPEI'); return conPdf(3070); }), l4 = await como(async () => { await mov('2099-03-06', 3080, 0, 'PAGO SPEI'); return conPdf(3080); });
      ok(!!(await s.vistaDelRebote(l3.id, HOY)).salida_del_comprobante && (await niega(l4.id, /no muestra una salida/)).bien, '7. hasta 3 días de diferencia; a 4 ya no');
      const ce = await como(async () => { await mov('2099-03-10', 3090.01, 0, 'PAGO SPEI'); return conPdf(3090); }); ok((await niega(ce.id, /no muestra una salida/)).bien, '7. ⛔ el importe es exacto: un centavo de diferencia no');
      const od = await como(async () => { await mov('2099-03-10', 3100, 0, 'SPEI ENVIADO Cuenta Beneficiario: 111111111111111111'); return conPdf(3100); }); ok((await niega(od.id, /no muestra una salida/)).bien, '7. ⛔ la que el banco mandó a otra cuenta destino no es la suya');
      const sc = await como(async () => { await devuelta(3110); return conPdf(3110, { extra: { bank_account_id: null } }); }); ok((await niega(sc.id, /no dice de qué cuenta salió/)).bien, '7. ⛔ sin cuenta de origen no se adivina');
      const sd = await como(async () => { await mov('2099-03-10', 3120, 0, 'PAGO SPEI'); return conPdf(3120); }); ok((await niega(sd.id, /no muestra una devoluci/)).bien, '7. ⛔ salió y no ha regresado: se niega');

      // 8 y 9. Reenviado y vivo en Kepler: igual que un pago del banco.
      const re = await como(async () => { await devuelta(3130); await mov('2099-03-25', 3130, 0, 'PAGO SPEI REENVIO'); return conPdf(3130); });
      const r8 = await niega(re.id, /volvió a salir el 25 de marzo/); ok(r8.bien, '8. ⛔ ya se reenvió: se niega');
      const vk = await como(async () => { await doc('0026203', 'N'); await devuelta(3140); return conPdf(3140, { folio: '0026203' }); });
      ok((await niega(vk.id, /sigue vivo el X-D-26/)).bien, '9. ⛔ vivo en Kepler: se niega');
      // 10. Uno a uno con lo ya marcado: la salida de un rebote ya movido (cancelado) no se vuelve a usar.
      const tr = await como(() => conPdf(1234.56)); const r10 = await niega(tr.id, /no muestra una salida/);
      ok(r10.bien, `10. ⛔ la salida de un pago que ya se marcó y se movió no le sirve a otro (${r10.m})`);

      // 11. El aviso automático «sin salida en el banco».
      const av = await como(async () => {
        const mk = async (i, f) => { if (f) await f(i); return conPdf(i); };
        const r = { nada: await mk(4010), dev: await mk(4020, (i) => devuelta(i)), desc: await mk(4030, (i) => linea('2099-03-10', i, 0, 'P')),
          ajena: await mk(4040, async (i) => { const m = await mov('2099-03-10', i, 0, 'PAGO SPEI'); await linea('2099-03-10', i, 0, 'P'); await conPdf(i, { extra: { paid_bank_movement_id: m.id } }); }) };
        await linea('2099-03-29', 1, 0, 'cobertura'); return r;
      });
      await s.avisarSinSalidaEnElBanco(HOY);
      const aviso = async (a) => (await hist(a.id, 'sin_salida_en_el_banco')).length;
      ok(await aviso(av.nada) === 1, '11. sin salida en el banco: avisa');
      ok(await aviso(av.dev) === 0, '11. ⭐ salió y la devolvieron: ya no dice que no salió');
      ok(await aviso(av.desc) === 0, '11. salió según la descarga, aunque el libro no la tenga: no avisa');
      ok(await aviso(av.ajena) === 1, '11. la única salida es de otro pago: avisa');
      await s.avisarSinSalidaEnElBanco(HOY); ok(await aviso(av.nada) === 1, '11. y avisa una sola vez');
      throw ROLLBACK;
    });
  } catch (e) { if (e !== ROLLBACK) { fail++; console.log('  ✗ error:', e.message, e.stack?.split('\n')[1]); } }

  // 12. Dos personas a la vez: el del comprobante (por cuenta e importe) espera al del banco (por su salida). Es el mismo candado.
  let cta;
  try {
    const m = await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      cta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BBVA', account_label: `PRUEBA-262-${Date.now()}`, kind: 'bank' }).returning('*'))[0];
      const e = (await trx('finance.bank_statements').insert({ tenant_id: T, bank_account_id: cta.id, period: '2099-03' }).returning('*'))[0];
      return (await trx('finance.bank_movements').insert({ tenant_id: T, bank_account_id: cta.id, statement_id: e.id, movement_date: '2099-03-10', amount_out: 9.5, amount_in: 0, client_uuid: `pgp260g-${Date.now()}` }).returning('*'))[0];
    });
    const [t1, t2, t3] = [await knex.transaction(), await knex.transaction(), await knex.transaction()];
    for (const t of [t1, t2, t3]) await t.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
    await t1.raw(SQL_POR_SALIDA, [T, m.id]);
    let paso = false;
    const espera = t2.raw(SQL_POR_CUENTA, [cta.id, '9.50']).then(() => { paso = true; });
    await t3.raw(SQL_POR_CUENTA, [cta.id, '9.51']); await t3.rollback();
    await new Promise((r) => setTimeout(r, 400));
    const antes = paso; await t1.commit(); await espera; await t2.rollback();
    ok(antes === false && paso === true, '12. dos rebotes del mismo importe y cuenta van en fila; otro importe no espera');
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
  for (const { c, t } of cols) f[c] = c === 'tenant_id' ? T : c === 'bank_account_id' ? cuentaId : t === 'date' ? '2099-03-31' : /int|numeric/.test(t) ? 0 : t === 'jsonb' ? '{}' : t === 'boolean' ? true : c === 'account_check' ? 'sin_testigo' : `pgp260c-${Date.now()}`;
  return f;
}
