#!/usr/bin/env node
'use strict';
/**
 * [PGP.261] Los comprobantes del banco, soltados en bloque — servicios REALES (ts-node) con el rol `app_runtime`, contra
 * base real y dentro de una transacción que se revierte al final (cero efecto).
 *
 * La lectura del PDF (modelo) y el bucket son un doble: lo que se prueba es lo que pasa DESPUÉS de leer. Verifica:
 *   1. ⭐ un pago que nadie preparó casa por la CUENTA de un comprobante anterior validado de ese proveedor: se liga, se le
 *      fija la cuenta de origen y queda en la bitácora con qué lo reconoció;
 *   2. ⭐ otro casa por el FOLIO del proveedor escrito en el concepto; ⛔ la cuenta de un comprobante con diferencias no prueba;
 *   3. ⭐ un anticipo (sin factura) casa por la cuenta que Compras le pidió;
 *   4. ⛔ sin segunda prueba no liga: devuelve el pago posible, con su proveedor y sus facturas, y no sube el archivo;
 *   5. ⭐ al elegirlo, se liga por el camino del renglón con la lectura que el servidor ya tenía (no lee otra vez);
 *   6. ⭐ el mismo importe a dos proveedores: cada PDF va al suyo;
 *   7. ⛔ el MISMO archivo otra vez, sin clave de rastreo y con otro pago igual esperando: repetido, no paga el segundo;
 *   8. ⛔ el pago que alguien preparó con otra cuenta mientras se leía: no se pisa;
 *   9. ⛔ preparado con otra cuenta, con cheque o rebotado: no liga y dice por qué; uno programado lejos sí se puede elegir;
 *  10. el worker los da por pagados con las reglas de siempre y quedan en la fila que escribe el X-D-26;
 *  11. ⛔ otro tenant no ve ni liga nada.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

process.env.JWT_SECRET = process.env.JWT_SECRET || `prueba-local-pgp261b-${'x'.repeat(40)}`;
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000261b0';
const HOY = '2099-05-12';
const DIA = '2099-05-10';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };

let Calendario, Comprobantes, Lecturas, sqlBanco;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', moduleResolution: 'node', target: 'es2021', experimentalDecorators: true, emitDecoratorMetadata: true, ignoreDeprecations: '6.0' },
  });
  const tsc = require('typescript');
  const base = tsc.readConfigFile(path.join(__dirname, '../../tsconfig.base.json'), tsc.sys.readFile).config;
  require('tsconfig-paths').register({ baseUrl: path.join(__dirname, '../..'), paths: base.compilerOptions.paths });
  require('reflect-metadata');
  const lib = path.join(__dirname, '../../libs/finance/src/lib');
  ({ PaymentCalendarService: Calendario } = require(path.join(lib, 'payment-calendar/payment-calendar.service.ts')));
  ({ SupplierPaymentProofsService: Comprobantes } = require(path.join(lib, 'supplier-payment-proofs/supplier-payment-proofs.service.ts')));
  ({ OcrReadingsService: Lecturas } = require('@megadulces/platform-core'));
  sqlBanco = require(path.join(lib, 'payment-calendar/pago-por-el-banco.sql.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el servicio real con ts-node: ${e.message}`);
  process.exit(2);
}

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-pgp261-comprobantes-en-bloque');
const nada = () => undefined;

(async () => {
  console.log('\n[PGP.261] Los comprobantes del banco, en bloque — servicios reales, rollback al final\n');
  const ROLLBACK = new Error('rollback');
  try {
    const { rows: [hay] } = await knex.raw(`SELECT to_regclass('kepler_ods.kdxe') IS NOT NULL AND to_regclass('kepler_ods.kdm1') IS NOT NULL AS ods,
      EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') AS rol`);
    if (!hay.ods || !hay.rol) {
      console.log(`  · NO MEDIDO: a este entorno le falta ${[!hay.ods && 'kepler_ods', !hay.rol && 'el rol app_runtime'].filter(Boolean).join(', ')}`);
      await knex.destroy();
      process.exit(0);
    }

    await knex.transaction(async (trx) => {
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);

      // ── Kepler sintético: las facturas (referencia = folio del proveedor) y los pagos viejos de donde sale la cuenta.
      const factura = (folio, c2, referencia) => trx('kepler_ods.kdxe').insert({ sucursal: '00', c1: '00', c2, c3: 'A', c4: 20, c5: 1, c6: folio, c7: '2099-04-01', c11: 1000, c16: referencia });
      const oid = async (folio) => (await trx.raw(`SELECT md5('kepler_payable|00|20|1|' || ?)::uuid::text AS id`, [folio])).rows[0].id;
      const CLABE_E = '072180001112223334', CLABE_F = '014180009998887776';
      const pagoViejo = async (folio, c10, cuenta, status) => {
        await trx('kepler_ods.kdm1').insert({ sucursal: '00', c1: '00', c2: 'X', c3: 'D', c4: 26, c5: 1, c6: folio, c10, c63: 'XD2601-' });
        await trx('finance.supplier_payment_proofs').insert({
          tenant_id: T, sucursal: '00', doc_prefix: 'XD2601', folio, metodo_pago: 'transferencia', pago_monto: 1, files: JSON.stringify([]),
          ocr_cuenta_dest: cuenta, status, created_by: 'prueba_pgp261b',
        });
      };
      await pagoViejo('9261001', 'CZZ61E', CLABE_E, 'validado');
      await pagoViejo('9261002', 'CZZ61F', CLABE_F, 'recibido'); // con diferencias: esa cuenta no prueba nada

      const proveedor = async (code, name) => (await trx('catalog.suppliers').insert({ tenant_id: T, code, name }).returning('*'))[0];
      await proveedor('CZZ61E', 'DULCES E DE PRUEBA');
      await proveedor('CZZ61F', 'DULCES F DE PRUEBA');
      const provG = await proveedor('CZZ61G', 'DULCES G DEL ANTICIPO');

      // ── El Calendario. Etiquetas de cuenta que ninguna cuenta real termina igual.
      const cuenta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BBVA', account_label: '7719926101', kind: 'bank' }).returning('*'))[0];
      const otraCuenta = (await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'SANTANDER', account_label: '8819926102', kind: 'bank' }).returning('*'))[0];
      const lote = async (fecha) => {
        await trx('finance.payment_calendar_lots').where({ tenant_id: T, lot_date: fecha }).del();
        return (await trx('finance.payment_calendar_lots').insert({ tenant_id: T, lot_date: fecha }).returning('*'))[0];
      };
      const hoy = await lote(DIA), lejos = await lote('2099-05-30');
      const pago = async (importe, origen, obligacion, extra = {}, dia = hoy) => {
        const a = (await trx('finance.payment_allocations').insert({
          tenant_id: T, lot_id: dia.id, classification: 'proveedor_mercancia', amount_assigned: importe, ...extra,
        }).returning('*'))[0];
        await trx('finance.payment_allocation_items').insert({ tenant_id: T, allocation_id: a.id, obligation_source: origen, obligation_id: obligacion, applied_amount: importe });
        return a;
      };
      const dePagar = async (importe, folio, c2, referencia, extra = {}, dia = hoy) => { await factura(folio, c2, referencia); return pago(importe, 'kepler_payable', await oid(folio), extra, dia); };

      const porCuenta = await dePagar(1111.11, 'FZZ61001', 'CZZ61E', 'E-70001');
      const porFolio = await dePagar(2222.22, 'FZZ61002', 'CZZ61F', 'F-55120');
      const obl = (await trx('commercial.supplier_payment_obligations').insert({
        tenant_id: T, supplier_id: provG.id, original_amount: 3333.33, concept: 'Anticipo de prueba', nature: 'anticipo', authorized_by: 'prueba_pgp261b', payee_account_number: '0199887766',
      }).returning('*'))[0];
      const anticipo = await pago(3333.33, 'supplier_payable', obl.id);
      const sinPrueba = await dePagar(4444.44, 'FZZ61004', 'CZZ61F', 'F-55140');
      const deE = await dePagar(6666.66, 'FZZ61006', 'CZZ61E', 'E-70006');
      const deF = await dePagar(6666.66, 'FZZ61007', 'CZZ61F', 'F-55170');
      const gemelo1 = await dePagar(7777.77, 'FZZ61008', 'CZZ61E', 'E-70008');
      const gemelo2 = await dePagar(7777.77, 'FZZ61009', 'CZZ61E', 'E-70009');
      const carrera = await dePagar(8888.88, 'FZZ61010', 'CZZ61E', 'E-70010');
      const conOtra = await dePagar(9999.91, 'FZZ61011', 'CZZ61E', 'E-70011', { bank_account_id: otraCuenta.id, payment_method: 'transferencia' });
      const conCheque = await dePagar(9999.91, 'FZZ61012', 'CZZ61E', 'E-70012', { payment_method: 'cheque' });
      const rebotado = await dePagar(9999.91, 'FZZ61013', 'CZZ61E', 'E-70013', { status: 'failed', failure_reason: 'prueba' });
      const programadoLejos = await dePagar(9980.92, 'FZZ61014', 'CZZ61E', 'E-70014', {}, lejos);

      // Desde aquí, con el rol de la app: la RLS y los permisos cuentan.
      await trx.raw('SET LOCAL ROLE app_runtime');
      let lectura = null, subidas = 0, leidas = 0, alSubir = nada;
      const lecturas = new Lecturas();
      const deTenant = (tenant) => ({
        logger: { log: nada, warn: nada, error: nada, debug: nada },
        tenantCtx: { requireTenantId: () => tenant, get: () => ({ tenantId: tenant, userId: null }) },
        tk: { run: (fn) => trx.transaction(async (sp) => { await sp.raw("SELECT set_config('app.tenant_id', ?, true)", [tenant]); return fn(sp); }) },
      });
      const servicio = (tenant) => Object.assign(Object.create(Comprobantes.prototype), deTenant(tenant), {
        readings: lecturas,
        // El doble del modelo: deja su lectura donde la deja el de verdad (`runOcr`), por la huella del archivo.
        runOcr: async (dataUri) => {
          leidas++;
          const { ocr_status, ...campos } = lectura;
          const sha256 = lecturas.hash(String(dataUri).replace(/^data:[^,]*,/, ''));
          lecturas.remember(tenant, sha256, campos, ocr_status);
          return { ...lectura, sha256 };
        },
        uploadFile: async () => { subidas++; await alSubir(); return { role: 'comprobante', url: 'prueba/pgp261b.pdf', kind: 'pdf' }; },
      });
      const s = servicio(T);
      let n = 0;
      const archivo = () => `data:application/pdf;base64,${Buffer.from(`pdf-${++n}`).toString('base64')}`;
      const leer = (o) => { lectura = {
        monto: 0, fecha: DIA, cuenta_origen: '0489 7719 9261 01', beneficiario: 'COMO LO ESCRIBE EL BANCO', clave_rastreo: `PGP261B${n}X`,
        concepto: 'PAGO DE FACTURAS', cuenta_destino: null, banco_destino: 'BANCO', metodo: 'SPEI', ocr_status: 'ok', ...o,
      }; };
      const soltar = (pdf = archivo(), svc = s) => svc.comprobanteDelCalendario(pdf, 'prueba_pgp261b', HOY);
      const filasCal = (id) => trx('finance.supplier_payment_proofs').where({ tenant_id: T, doc_prefix: 'CAL', folio: id });
      const elPago = (id) => trx('finance.payment_allocations').where({ id }).first();
      const bitacora = async (id) => (await trx('finance.payment_allocation_history').where({ allocation_id: id, event: 'comprobante_soltado' }))
        .map((h) => (typeof h.detail === 'string' ? JSON.parse(h.detail) : h.detail));

      // 1. por la cuenta de un comprobante anterior
      leer({ monto: 1111.11, cuenta_destino: CLABE_E });
      const r1 = await soltar();
      const p1 = await elPago(porCuenta.id), b1 = await bitacora(porCuenta.id);
      ok(r1.estado === 'casa' && r1.pago_id === porCuenta.id && r1.prueba?.por === 'cuenta_destino', `1. ⭐ casa por la cuenta del proveedor (${r1.estado}${r1.motivo ? ': ' + r1.motivo : ''})`);
      ok(r1.pago?.titulo === 'DULCES E DE PRUEBA' && r1.pago?.dia === DIA && r1.pago?.facturas[0] === 'E-70001', `1. dice de quién es, de qué día y qué paga (${JSON.stringify(r1.pago)})`);
      ok(p1.bank_account_id === cuenta.id && p1.payment_method === 'transferencia' && p1.status === 'pending', '1. le fija la cuenta del PDF y el método; pagarlo le toca al worker');
      ok(b1.length === 1 && b1[0].regla === 'PGP.261' && b1[0].prueba.por === 'cuenta_destino' && b1[0].cuenta_fijada === cuenta.id, '1. UNA fila en la bitácora, con qué lo reconoció');

      // 2. por el folio del proveedor; la cuenta de un comprobante con diferencias no cuenta
      leer({ monto: 2222.22, cuenta_destino: CLABE_F });
      const r2a = await soltar();
      ok(r2a.estado === 'falta_prueba' && (await filasCal(porFolio.id)).length === 0, `2. ⛔ la cuenta de un comprobante con diferencias no prueba nada (${r2a.estado})`);
      leer({ monto: 2222.22, cuenta_destino: CLABE_F, concepto: 'FACT 55120 55121' });
      const r2 = await soltar();
      ok(r2.estado === 'casa' && r2.pago_id === porFolio.id && r2.prueba?.valor === '55120', `2. ⭐ casa por el folio del proveedor en el concepto (${r2.estado})`);

      // 3. el anticipo
      leer({ monto: 3333.33, cuenta_destino: '0199887766' });
      const r3 = await soltar();
      ok(r3.estado === 'casa' && r3.pago_id === anticipo.id && r3.pago?.titulo === 'DULCES G DEL ANTICIPO', `3. ⭐ el anticipo casa por la cuenta que Compras le pidió (${r3.estado})`);

      // 4–5. sin segunda prueba: se elige
      const antes = subidas;
      leer({ monto: 4444.44, concepto: 'FACT 140' }); // los últimos 3 dígitos del folio no bastan
      const pdf4 = archivo();
      const r4 = await soltar(pdf4);
      ok(r4.estado === 'falta_prueba' && r4.pago_id === null && subidas === antes && (await filasCal(sinPrueba.id)).length === 0, `4. ⛔ sin segunda prueba no liga ni sube el archivo (${r4.estado})`);
      ok(r4.posibles?.length === 1 && r4.posibles[0].id === sinPrueba.id && r4.posibles[0].liga === true && r4.posibles[0].titulo === 'DULCES F DE PRUEBA' && r4.posibles[0].facturas[0] === 'F-55140',
        `4. ⭐ ofrece el pago posible, con su proveedor y sus facturas (${JSON.stringify(r4.posibles)})`);
      const leidasAntes = leidas;
      const r5 = await s.comprobanteDelRenglon(sinPrueba.id, pdf4, 'prueba_pgp261b', HOY, true);
      ok(r5.estado === 'ligado' && leidas === leidasAntes && (await elPago(sinPrueba.id)).bank_account_id === cuenta.id, `5. ⭐ al elegirlo se liga sin leer otra vez el PDF (${r5.estado}${r5.motivo ? ': ' + r5.motivo : ''})`);
      ok((await bitacora(sinPrueba.id))[0]?.regla === 'PGP.191', '5. y la bitácora dice que lo eligió una persona, no la regla');

      // 6. el mismo importe a dos proveedores
      leer({ monto: 6666.66, concepto: 'FACT 55170' });
      const r6f = await soltar();
      leer({ monto: 6666.66, cuenta_destino: CLABE_E });
      const r6e = await soltar();
      ok(r6f.pago_id === deF.id && r6e.pago_id === deE.id && r6f.estado === 'casa' && r6e.estado === 'casa', `6. ⭐ el mismo importe a dos proveedores: cada PDF va al suyo (${r6f.estado}, ${r6e.estado})`);

      // 7. el mismo archivo otra vez, con un gemelo esperando
      leer({ monto: 7777.77, clave_rastreo: null, concepto: 'FACT 70008' });
      const pdf7 = archivo();
      const r7a = await soltar(pdf7);
      leer({ monto: 7777.77, clave_rastreo: null, concepto: 'FACT 70009' }); // la lectura podría variar: lo que repite es el archivo
      const r7b = await soltar(pdf7);
      const r7c = await s.comprobanteDelRenglon(gemelo2.id, pdf7, 'prueba_pgp261b', HOY);
      ok(r7a.estado === 'casa' && r7a.pago_id === gemelo1.id && r7b.estado === 'repetido' && r7c.estado === 'repetido' && (await filasCal(gemelo2.id)).length === 0,
        `7. ⛔ el mismo archivo no paga dos, ni en bloque ni en su renglón (${r7a.estado}, ${r7b.estado}, ${r7c.estado})`);
      leer({ monto: 7777.77, clave_rastreo: null, concepto: 'FACT 70009' });
      const r7d = await soltar();
      ok(r7d.estado === 'casa' && r7d.pago_id === gemelo2.id, `7. CONTROL: otro archivo, el del gemelo, sí (${r7d.estado})`);

      // 8. alguien lo prepara con otra cuenta mientras se lee
      leer({ monto: 8888.88, cuenta_destino: CLABE_E });
      alSubir = async () => { await trx('finance.payment_allocations').where({ id: carrera.id }).update({ bank_account_id: otraCuenta.id }); };
      const r8 = await soltar();
      alSubir = nada;
      ok(r8.estado === 'ya_tiene' && (await elPago(carrera.id)).bank_account_id === otraCuenta.id && (await filasCal(carrera.id)).length === 0, `8. ⛔ no pisa la cuenta que alguien puso mientras se leía (${r8.estado})`);

      // 9. los que no
      leer({ monto: 9999.91, cuenta_destino: CLABE_E, concepto: 'FACT 70011 70012 70013' });
      const r9 = await soltar();
      const porque = new Map((r9.posibles ?? []).map((p) => [p.id, p]));
      ok(r9.estado === 'sin_pago' && [conOtra, conCheque, rebotado].every((p) => porque.get(p.id)?.liga === false)
        && /otra cuenta/.test(porque.get(conOtra.id).motivo) && /cheque/.test(porque.get(conCheque.id).motivo) && /rebotó/.test(porque.get(rebotado.id).motivo),
      `9. ⛔ otra cuenta, cheque y rebotado no ligan, y dice por qué (${(r9.posibles ?? []).map((p) => p.motivo).join(' | ')})`);
      leer({ monto: 9980.92, cuenta_destino: CLABE_E });
      const r9b = await soltar();
      ok(r9b.estado === 'sin_pago' && r9b.posibles?.length === 1 && r9b.posibles[0].id === programadoLejos.id && r9b.posibles[0].liga === true, `9. uno programado a 20 días no casa solo, pero se puede elegir (${r9b.estado})`);

      // 10. el worker
      const cal = Object.assign(Object.create(Calendario.prototype), deTenant(T), { ledger: null });
      const w = await cal.pagarPorComprobante('prueba_pgp261b');
      const ligados = [porCuenta, porFolio, anticipo, sinPrueba, deE, deF, gemelo1, gemelo2];
      const despues = await trx('finance.payment_allocations').whereIn('id', ligados.map((p) => p.id));
      ok(despues.length === 8 && despues.every((p) => p.status === 'executed' && p.paid_proof_id) && w.pagados === 8, `10. el worker da por pagados los 8 (${JSON.stringify({ pagados: w.pagados, ligados: w.ligados })})`);
      const enFila = new Set((await trx.raw(sqlBanco.SQL_PROBADOS_SIN_LIGAR, [T, '2000-01-01', 5000])).rows.map((x) => x.id));
      ok(ligados.every((p) => enFila.has(p.id)) && ![carrera, conOtra, conCheque, rebotado, programadoLejos].some((p) => enFila.has(p.id)), '10. y quedan en la fila que escribe el X-D-26; los demás no');

      // 11. otro tenant
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [OTRO]);
      await trx('finance.bank_accounts').insert({ tenant_id: OTRO, bank: 'BBVA', account_label: '7719926101', kind: 'bank' }); // con su propia cuenta: llega a buscar pagos
      leer({ monto: 9980.92, cuenta_destino: CLABE_E });
      const r11 = await soltar(archivo(), servicio(OTRO));
      await trx.raw("SELECT set_config('app.tenant_id', ?, true)", [T]);
      ok(r11.estado === 'sin_pago' && r11.posibles?.length === 0, `11. ⛔ otro tenant no ve nuestros pagos, ni para elegirlos (${r11.estado}, ${r11.posibles?.length} posibles)`);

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
