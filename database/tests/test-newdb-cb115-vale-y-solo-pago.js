/**
 * `[CB.115]` + `[CB.116]` UN SOLO GASTO POR COMPRA CON TARJETA, CONTRA POSTGRES REAL — los dos candados que evitan el gasto
 * doble, con el código que corren la API y el worker, **como `app_runtime` y con el tenant fijado**, contra la bitácora
 * `finance.bank_card_purchase_kepler_writes` y `fiscal.cfdis` de verdad. Todo en UNA transacción que se revierte.
 *
 * Lo que se sustituye, y por qué: la lectura de la compra, de su factura y del reparto del gasto (necesitan el ODS de Kepler,
 * que en el CI está vacío) y los tres escritores. Lo real: la consulta del candado del vale, lo que se guarda, las
 * restricciones de la tabla, el RLS y qué escritor se llama.
 *
 *   V. El vale (`frenoDelValePorTarjeta`): lo frena la compra que la tarjeta ya registró, por UUID o por el folio del ticket.
 *      NEGATIVAS: otro acreedor, otro folio, otra factura elegida, la cedida, la que sólo registró el pago, la que nadie ha
 *      escrito y la de otro tenant NO lo frenan.
 *   P. Sólo el pago (`correrPasada`): el gasto ya estaba en Kepler → la bitácora nace con sus folios y se llama SÓLO al
 *      escritor de pagos. ⛔ Nunca a la solicitud ni al gasto. Idempotente.
 *   Q. La que una persona confirmó y quedó detenida por ese gasto se convierte, y dice quién la había confirmado.
 *   R. NEGATIVAS: sin renglones que leer no se registra; si al llegar su turno el gasto ya está pagado, se cede; con lo
 *      automático apagado no se toca.
 *   Sin la tabla (falta la migración): NO MEDIDO, nunca verde.
 */
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
const RAIZ = path.resolve(__dirname, '..', '..');

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

let motor, armador, vale, reglas;
try {
  require('ts-node').register({
    transpileOnly: true, skipProject: true,
    compilerOptions: { module: 'commonjs', target: 'es2020', esModuleInterop: true, moduleResolution: 'node', ignoreDeprecations: '6.0',
      experimentalDecorators: true, emitDecoratorMetadata: true },
  });
  require('reflect-metadata');
  const ts = require('typescript');
  const cfg = ts.parseConfigFileTextToJson('tsconfig.base.json', fs.readFileSync(path.join(RAIZ, 'tsconfig.base.json'), 'utf8')).config;
  const paths = cfg.compilerOptions.paths || {};
  const Module = require('module');
  const orig = Module._resolveFilename;
  Module._resolveFilename = function (req, ...rest) {
    return orig.call(this, paths[req] ? path.join(RAIZ, paths[req][0]) : req, ...rest);
  };
  const LIB = path.join(RAIZ, 'libs/finance/src/lib/bank/compras-tarjeta');
  motor = require(path.join(LIB, 'compras-tarjeta.motor.ts'));
  armador = require(path.join(LIB, 'compras-tarjeta.armador.ts'));
  vale = require(path.join(LIB, 'compras-tarjeta.vale.ts'));
  reglas = require(path.join(LIB, 'compras-tarjeta.facturas.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el motor con ts-node: ${e.message}`);
  process.exit(2);
}
const { correrPasada, leerBitacora, leerEstado, TABLA } = motor;
const { CONCEPTOS_DEL_FRENTE, marcaDeLaCompra } = armador;
const { frenoDelValePorTarjeta } = vale;
const { gastoPorPagar, QUIEN_SOLO_PAGO } = reglas;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cb115-vale-y-solo-pago');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000cb115';
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const HORA = '18:00';
const diasAntes = (n) => { const d = new Date(`${HOY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
// Datos inventados: el repo es público.
const CUENTA = '9415';
const RFC = 'GDC010101AB1';
const ACREEDOR = 'G0042';
const [VENTAS] = CONCEPTOS_DEL_FRENTE;
const parte = (importe) => ({ concepto: VENTAS.concepto, cuenta: VENTAS.cuenta, texto: VENTAS.texto, proyecto: '9-50-26-02', departamento: '1-09-50-00', importe });

(async () => {
  try {
    console.log('\n[CB.115 + CB.116] Un solo gasto por compra con tarjeta — los dos candados REALES contra Postgres, como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    const hay = (await knex.raw(`SELECT to_regclass(?) t, to_regclass('fiscal.cfdis') f`, [TABLA])).rows[0];
    if (!hay.t || !hay.f) { noMedido(`la base no tiene ${hay.t ? 'fiscal.cfdis' : TABLA}`); return; }

    await knex.transaction(async (trx) => {
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const [cta] = await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BANBAJIO', account_label: CUENTA, alias: 'PRUEBA CB115', compras_tarjeta_kepler_desde: diasAntes(40) }).returning('id');
      const ctaId = cta.id ?? cta;
      const [arch] = await trx('finance.bank_statement_files').insert({
        tenant_id: T, bank_account_id: ctaId, bank: 'BANBAJIO', file_sha1: randomUUID(), date_from: diasAntes(40), date_to: HOY,
        lines_in_file: 5, lines_new: 5, opening_balance: 0, closing_balance: 0, total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo',
      }).returning('id');
      const archId = arch.id ?? arch;
      // P: sólo falta su pago · Q: lo mismo, y alguien la había confirmado · R: su gasto no trae renglones · S: la pagan antes de su turno
      const DEF = { P: [diasAntes(19), 450.25], Q: [diasAntes(18), 310.5], R: [diasAntes(17), 77.7], S: [diasAntes(16), 88.8] };
      const ids = {}, UUIDS = {};
      let n = 0;
      for (const [k, [fecha, imp]] of Object.entries(DEF)) {
        ids[k] = randomUUID(); UUIDS[k] = randomUUID();
        await trx('finance.bank_statement_lines').insert({
          id: ids[k], tenant_id: T, file_id: archId, bank_account_id: ctaId, line_no: ++n, seq: n, movement_date: fecha,
          concept: `Compra - Disposicion por POS | prueba ${k}`, amount_out: imp, running_balance: 0, line_key: `cb115-prueba-${ids[k]}`,
        });
      }
      await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta' }).update({ encendida: false });
      const suc = await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta', sucursal: '06' }).first();
      if (suc) await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta', sucursal: '06' }).update({ encendida: true, tope_dia: 50 });
      else await trx('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: '06', tipo: 'compras_tarjeta', encendida: true, tope_dia: 50 });

      // ── Los hechos del vale: una factura y lo que la bitácora dice de ella ─────────────────────────────────────────
      const cola = 'f3a7b';
      const F = (i) => `aaaaaaaa-bbbb-4ccc-8ddd-0000${i}0${cola}`.slice(0, 36);
      const facturas = { escrita: F('aa'), cedida: F('bb'), pago: F('cc'), sinEscribir: F('dd') };
      const folios = { escrita: '700101', cedida: '700102', pago: '700103', sinEscribir: '700104' };
      for (const k of Object.keys(facturas)) {
        // En mayúsculas, como las guarda el SAT; la bitácora las tiene en `uuid`: el cruce tiene que verlas iguales.
        await trx('fiscal.cfdis').insert({ tenant_id: T, uuid: facturas[k].toUpperCase(), tipo_comprobante: 'I', serie: 'B', folio: folios[k], fecha: `${diasAntes(20)}T18:00:00Z`, emisor_rfc: RFC, total: 500, rol: 'recibidas' });
      }

      await trx.raw('SET LOCAL ROLE app_runtime');
      const renglon = (o) => ({
        tenant_id: T, statement_line_id: randomUUID(), account_label: CUENTA, bank_date: diasAntes(20), purchase_date: diasAntes(20), amount: 500, kepler_branch: '06', creditor: ACREEDOR,
        parts: JSON.stringify([parte(500)]), confirmed_by_name: 'SUITE (automático)', confirmed_at: new Date().toISOString(), ...o,
      });
      const enKepler = { status: 'escrito', kepler_solicitud: '0000201', kepler_gasto: '0000101', kepler_pagos: JSON.stringify(['0000301']) };
      await trx(TABLA).insert([
        renglon({ invoice_uuid: facturas.escrita, ...enKepler }),
        renglon({ invoice_uuid: facturas.cedida, status: 'cedido', kepler_solicitud: '0000202' }),
        renglon({ invoice_uuid: facturas.pago, ...enKepler, kepler_solicitud: '0000203', kepler_gasto: '0000103', confirmed_by_name: QUIEN_SOLO_PAGO }),
        renglon({ invoice_uuid: facturas.sinEscribir, status: 'confirmada' }),
      ]);

      // ── V. El candado del vale ─────────────────────────────────────────────────────────────────────────────────────
      const V = (o = {}) => frenoDelValePorTarjeta(trx, T, { acreedor: ACREEDOR, total: 500, uuid: null, folio: null, fecha: diasAntes(15), ...o });
      const t0 = Date.now();
      const v1 = await V({ folio: `B${folios.escrita}` });
      const ms = Date.now() - t0;
      ok(v1 && /ya se registró en Kepler al pagarse con la tarjeta: el gasto 0000101 de /.test(v1) && /factura B700101/.test(v1), 'V. ⭐ el vale que sólo trae el folio del ticket: lo frena y dice qué gasto es', v1);
      ok(ms < 2000, `V. y contesta a tiempo para quien captura (${ms} ms)`, ms);
      ok(/0000101/.test(await V({ uuid: facturas.escrita }) || '') && /0000101/.test(await V({ uuid: facturas.escrita.toUpperCase() }) || ''), 'V. el que eligió la factura del SAT, en mayúsculas o minúsculas');
      ok((await V({ folio: folios.escrita, acreedor: 'G0043' })) === null, 'V. ⛔ NEGATIVA: el mismo folio con otro acreedor pasa');
      ok((await V({ folio: '700999' })) === null && (await V()) === null, 'V. ⛔ NEGATIVA: otro folio, o ninguno, pasa');
      ok((await V({ uuid: randomUUID(), folio: folios.escrita })) === null, 'V. ⛔ NEGATIVA: quien elige OTRA factura del SAT pasa aunque el folio choque: es la salida');
      ok((await V({ uuid: facturas.cedida })) === null, 'V. ⛔ NEGATIVA: la que la Suite cedió a Finanzas no lo frena');
      ok((await V({ uuid: facturas.pago })) === null, 'V. ⛔ NEGATIVA: donde la Suite sólo registró el pago, el gasto ES el del vale: no lo frena');
      ok((await V({ uuid: facturas.sinEscribir })) === null, 'V. ⛔ NEGATIVA: una confirmada que nadie ha escrito en Kepler no lo frena');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      const ajeno = [await V({ uuid: facturas.escrita }), await frenoDelValePorTarjeta(trx, OTRO, { acreedor: ACREEDOR, total: 500, uuid: facturas.escrita, folio: null, fecha: diasAntes(15) })];
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      ok(ajeno.every((x) => x === null), 'V. RLS: con otro tenant no se ve la compra', ajeno);

      // ── La pasada, con la lectura y los escritores de mentira ──────────────────────────────────────────────────────
      let sp = 0;
      const run = async (fn) => {
        const nombre = `sp_cb115_${++sp}`;
        await trx.raw(`SAVEPOINT ${nombre}`);
        try { const r = await fn(trx); await trx.raw(`RELEASE SAVEPOINT ${nombre}`); return r; }
        catch (e) { await trx.raw(`ROLLBACK TO SAVEPOINT ${nombre}`); throw e; }
      };
      const deK = (x) => ({ sucursal: '06', solicitud: `00010${x.charCodeAt(0)}`.slice(-7), gasto: `00020${x.charCodeAt(0)}`.slice(-7) });
      const pagadas = new Set();
      const usosDe = (k) => [{ via: 'suite', ...deK(k), importe: DEF[k][1], acreedor: ACREEDOR, marca: null, pago: pagadas.has(k) ? '0000999' : null, abonos: pagadas.has(k) ? [{ importe: DEF[k][1], suite: false }] : [] }];
      const facturaDe = (k) => ({ uuid: UUIDS[k], rfc: RFC, total: DEF[k][1], fecha: DEF[k][0], serie: 'B', folio: `900${k.charCodeAt(0)}`, forma_pago: '28', usos: usosDe(k), freno: null });
      const compraDe = (k) => ({ id: ids[k], cuenta: CUENTA, fechaBanco: DEF[k][0], fechaCompra: DEF[k][0], fechaDe: 'concepto', importe: DEF[k][1], rfc: RFC, tarjeta: '1234', comercio: 'GASOLINERA DE PRUEBA' });
      const leerCompras = async (_t, desde, hasta, confirmaciones) => ({
        medido: true, motivo: null, desde, hasta, resumen: {}, historia: { gastos: 0, desde },
        compras: Object.keys(DEF).filter((k) => DEF[k][0] >= desde && DEF[k][0] <= hasta).map((k) => ({
          id: ids[k], cuenta: CUENTA, banco: 'BANBAJIO', fecha_banco: DEF[k][0], importe: DEF[k][1], motivo: null, kepler_pago: null, compra: compraDe(k),
          estado: confirmaciones.has(ids[k]) ? 'confirmada' : 'por_confirmar', confirmacion: confirmaciones.get(ids[k]) ?? null,
          propuesta: {
            compra: compraDe(k), sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: ACREEDOR, evidencia: 5, de: 5 }, factura: { estado: 'una', factura: facturaDe(k) }, reparto: null,
            pendientes: ['la factura ya está en Kepler'], gasto_previo: 'la factura ya está en Kepler',
            // La regla REAL decide si sólo falta el pago.
            pago_de_gasto: gastoPorPagar(compraDe(k), ACREEDOR, facturaDe(k), marcaDeLaCompra(ids[k])),
          },
        })),
      });
      const leerFactura = async (_t, uuid) => { const k = Object.keys(UUIDS).find((x) => UUIDS[x] === uuid); return k ? facturaDe(k) : null; };
      const leerReparto = async (_t, _s, gasto, importe) => (gasto === deK('R').gasto ? [] : [parte(importe)]);
      const llamadas = [];
      const prohibido = (cual) => ({ entregar: async (e) => { llamadas.push([cual, e]); return { estado: 'rechazado', motivo: 'no debía llamarse' }; } });
      const escritores = {
        solicitudes: prohibido('solicitud'), gastos: prohibido('gasto'),
        pagos: { entregar: async (e) => { llamadas.push(['pago', e]); return { estado: 'escrito', kepler: { sucursal: e.sucursal, folios: [`77${e.facturas[0].folio.slice(-5)}`], facturas: 1, serie: '1', tipo: 26 } }; } },
      };
      const dep = { tenantId: T, run, leerCompras, leerFactura, leerReparto, escritores, encendida: true, automatico: false };
      const fila = async (k) => (await leerBitacora(trx, T, { ids: [ids[k]] }))[0];
      const pasada = () => correrPasada(dep, HOY, HORA);

      // Q la había confirmado una persona, y quedó detenida porque su gasto ya existía.
      await trx(TABLA).insert(renglon({ statement_line_id: ids.Q, bank_date: DEF.Q[0], purchase_date: DEF.Q[0], amount: DEF.Q[1], parts: JSON.stringify([parte(DEF.Q[1])]), invoice_uuid: UUIDS.Q,
        status: 'rechazado', attempts: 1, next_at: new Date(Date.now() + 86400000).toISOString(), note: 'No se escribe otro gasto', confirmed_by_name: 'persona-de-finanzas' }));

      // ── R (1). Con lo automático apagado ───────────────────────────────────────────────────────────────────────────
      await pasada();
      ok(!(await fila('P')) && !llamadas.length, 'R. ⛔ con lo automático APAGADO no se registra ningún pago solo', llamadas);
      dep.automatico = true;

      // ── La pantalla dice lo que la pasada va a hacer ───────────────────────────────────────────────────────────────
      const e0 = await leerEstado(dep, diasAntes(30), HOY, HOY);
      const porQue = (k) => e0.compras.find((c) => c.id === ids[k]).no_se_escribe_sola;
      ok(porQue('P') === null && porQue('R') === 'no_pasa', 'R. la pantalla dice que P va en camino y que R (su gasto no trae renglones) espera a una persona', { P: porQue('P'), R: porQue('R') });

      // ── P, Q, R, S. La pasada ──────────────────────────────────────────────────────────────────────────────────────
      // S: entre que entra a la bitácora y que le toca, una persona registra su pago.
      const leerRepartoS = dep.leerReparto;
      dep.leerReparto = async (t, s, gasto, importe) => { const r = await leerRepartoS(t, s, gasto, importe); if (gasto === deK('S').gasto) pagadas.add('S'); return r; };
      const r1 = await pasada();
      ok(llamadas.length === 2 && llamadas.every((l) => l[0] === 'pago'), 'P. ⭐ sólo se llama al escritor de PAGOS: ni una solicitud ni un gasto', llamadas.map((l) => l[0]));
      const pP = (llamadas.find((l) => l[1].facturas && l[1].facturas[0].folio === deK('P').gasto) || [])[1];
      ok(pP && pP.sucursal === '06' && pP.acreedor === ACREEDOR && pP.importe === 450.25 && pP.fecha === DEF.P[0] && pP.referencia === 'TARJETA' && pP.origen.account_label === CUENTA && pP.facturas[0].aplicado === 450.25,
        'P. el pago va a la sucursal del GASTO (no a la de la tarjeta), por lo que cobró el banco y con su fecha', pP);
      const fP = await fila('P');
      ok(fP && fP.status === 'escrito' && fP.kepler_solicitud === deK('P').solicitud && fP.kepler_gasto === deK('P').gasto && fP.kepler_pagos.length === 1 && fP.confirmed_by_name === QUIEN_SOLO_PAGO
        && fP.kepler_branch === '06' && /sólo el pago/.test(fP.note || ''), 'P. la bitácora queda con los folios que ya existían, su pago, y dice que la Suite sólo registró el pago', fP);
      const fQ = await fila('Q');
      ok(fQ && fQ.status === 'escrito' && fQ.confirmed_by_name === QUIEN_SOLO_PAGO && fQ.kepler_gasto === deK('Q').gasto, 'Q. la que una persona confirmó y quedó detenida se destraba con su pago', fQ);
      ok(!(await fila('R')) && r1.fallas.some((f) => /no trae renglones/.test(f)), 'R. ⛔ NEGATIVA: sin renglones que leer no se registra, y se dice', r1);
      const fS = await fila('S');
      ok(fS && fS.status === 'cedido' && /ya tiene su pago en Kepler \(0000999\)/.test(fS.note || ''), 'R. ⛔ NEGATIVA: si alguien la pagó antes de su turno, se cede: no se paga dos veces', fS);

      const antes = llamadas.length;
      const r2 = await pasada();
      ok(llamadas.length === antes && r2.escritos === 0, 'P. idempotente: la pasada siguiente no llama a nadie', r2);

      throw new Error('__ROLLBACK__');
    }).catch((e) => { if (e.message !== '__ROLLBACK__') throw e; });

    const quedo = (await knex.raw(`SELECT count(*)::int n FROM finance.bank_accounts WHERE alias = 'PRUEBA CB115'`)).rows[0].n;
    ok(quedo === 0, 'todo se revirtió: no quedó la cuenta de prueba', quedo);
  } catch (e) {
    fail++;
    console.log('  ✗ la prueba reventó:', e.message);
  } finally {
    console.log(`\n${fail === 0 ? (nm ? '⚠️' : '✅') : '❌'} CB.115 + CB.116 un solo gasto por compra: ${pass} ✓ / ${fail} ✗${nm ? ` · ${nm} NO MEDIDO` : ''}\n`);
    await knex.destroy();
    process.exit(fail ? 1 : nm ? 2 : 0);
  }
})();
