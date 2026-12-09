/**
 * `[CB.112]` LAS COMPRAS CON TARJETA: LA CONFIRMACIÓN QUE ESCRIBE Y LA PASADA, CONTRA POSTGRES REAL — el motor
 * (`libs/finance/src/lib/bank/compras-tarjeta/compras-tarjeta.motor.ts`), el mismo código que corren el endpoint y el
 * worker, con la bitácora `finance.bank_card_purchase_kepler_writes` de verdad, **como `app_runtime` y con el tenant
 * fijado**, con el payload que mandará la pantalla. Todo en UNA transacción que se revierte.
 *
 * Lo que se sustituye, y por qué: la LECTURA de la compra (`leerComprasTarjeta`, que necesita el ODS de Kepler y ya se
 * verificó en sólo lectura contra prod) y la de la factura son dobles con guion; los tres ESCRITORES de Kepler también
 * (Kepler no existe en el CI). Lo que es real: la confirmación (relee el renglón del banco, corre la misma validación
 * que el escritor, guarda y corrige), la cola, el reclamo, el orden de los tres escritores y desde dónde se retoma, lo
 * que se guarda, la escalera, las restricciones de la tabla, el RLS.
 *
 *   A. Apagada (KEPLER_COMPRAS_TARJETA): la pasada no lee nada.
 *   B. Confirmar con el payload de la pantalla → `confirmada` con lo que confirmó la persona. NEGATIVAS: un reparto que
 *      no suma, una factura de otro comercio, una compra que Kepler ya tiene y un renglón que no existe NO se guardan.
 *      Corregir mientras nada se escribió, sí.
 *   C. Encendida pero sin sucursal encendida o sin cuenta con fecha (DTJ3): apagada, sin leer.
 *   D. CONTROL: solicitud → gasto → pago, en ese orden y con lo que cada escritor necesita; `escrito` con los folios.
 *   E. Idempotencia: la pasada siguiente no llama a nadie.
 *   F. El pago falla → `reintento` con la solicitud y el gasto anotados y su cita; antes de la cita no se toca; vencida,
 *      se escribe SÓLO el pago. ⛔ Ya escrita, la compra no se corrige.
 *   G. Un escritor que revienta → `en_duda`, y la pasada no la retoma.
 *   H. Finanzas la capturó mientras tanto → `cedido`, sin llamar a nadie.
 *   I. Una compra anterior al cambio de manos espera (atraso de Finanzas); el tope del día también frena.
 *   J. Agotó la escalera → `declarado`, con a quién espera.
 *   K. Las restricciones de la tabla, el RLS y que `app_runtime` no borra.
 *   M. `[CB.113]` La lectura de la pantalla (`leerEstado`) dice, antes de la pasada, si la completa se escribirá sola o por
 *      qué no (dial apagado, sucursal apagada). NEGATIVA verificada: con la regla del dial rota, M se pone rojo.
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

let motor, armador;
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
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el motor con ts-node: ${e.message}`);
  process.exit(2);
}
const { confirmar, correrPasada, leerBitacora, leerEstado, TABLA } = motor;
const { CONCEPTOS_DEL_FRENTE, marcaDeLaCompra } = armador;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cb112-compras-tarjeta');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000cb112';
const HOY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const HORA = '18:00';
const diasAntes = (n) => { const d = new Date(`${HOY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
// Datos inventados: el repo es público.
const CUENTA = '9412';
const RFC = 'GDC010101AB1';
const [VENTAS, TRASPASO] = CONCEPTOS_DEL_FRENTE;
const parte = (c, importe) => ({ concepto: c.concepto, cuenta: c.cuenta, texto: c.texto, proyecto: '9-50-26-02', departamento: '1-09-50-00', importe });

(async () => {
  try {
    console.log('\n[CB.112] Las compras con tarjeta — la confirmación y la pasada REALES contra Postgres, como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    if (!(await knex.raw('SELECT to_regclass(?) t', [TABLA])).rows[0].t) {
      noMedido(`la base no tiene ${TABLA} (falta la migración 20261207175141)`);
      return;
    }

    await knex.transaction(async (trx) => {
      // ── Los hechos, como dueño de la base (el banco y los diales no los escribe app_runtime) ─────────────────────
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const [cta] = await trx('finance.bank_accounts').insert({ tenant_id: T, bank: 'BANBAJIO', account_label: CUENTA, alias: 'PRUEBA CB112' }).returning('id');
      const ctaId = cta.id ?? cta;
      const [arch] = await trx('finance.bank_statement_files').insert({
        tenant_id: T, bank_account_id: ctaId, bank: 'BANBAJIO', file_sha1: randomUUID(), date_from: '2026-10-01', date_to: '2026-11-30',
        lines_in_file: 7, lines_new: 7, opening_balance: 0, closing_balance: 0, total_in: 0, total_out: 0, balance_ok: true, account_check: 'en_archivo',
      }).returning('id');
      const archId = arch.id ?? arch;
      // compra: [fecha del banco, fecha de la compra, importe]
      const DEF = {
        A: ['2026-11-11', '2026-11-10', 1699.55], B: ['2026-11-12', '2026-11-12', 500], C: ['2026-11-13', '2026-11-13', 820.4],
        D: ['2026-10-30', '2026-10-30', 300], E: ['2026-11-14', '2026-11-14', 250], G: ['2026-11-15', '2026-11-15', 120.1], Z: ['2026-11-16', '2026-11-16', 999.99],
        S: ['2026-11-17', '2026-11-17', 77.7],
        // DTJ5 «sin intervención»: Q trae la propuesta COMPLETA (se escribe sola); P tiene un pendiente (espera a una persona).
        // ⛔ Relativas a HOY: la escritura sola sólo mira `DIAS_AUTOMATICO` días atrás, y con una fecha fija la prueba se
        // pondría roja sola dos meses después (siempre quedan después del cambio de manos, 2026-11-01).
        Q: [diasAntes(19), diasAntes(19), 450.25], P: [diasAntes(18), diasAntes(18), 310.5],
      };
      const ids = {};
      let n = 0;
      for (const [k, [fb, , imp]] of Object.entries(DEF)) {
        ids[k] = randomUUID();
        await trx('finance.bank_statement_lines').insert({
          id: ids[k], tenant_id: T, file_id: archId, bank_account_id: ctaId, line_no: ++n, seq: n, movement_date: fb,
          concept: `Compra - Disposicion por POS | prueba ${k}`, amount_out: imp, running_balance: 0, line_key: `cb112-prueba-${ids[k]}`,
        });
      }
      const UUIDS = Object.fromEntries(Object.keys(DEF).map((k) => [k, randomUUID()]));
      const dial = async (campos) => { await trx.raw('RESET ROLE'); try { await campos(); } finally { await trx.raw('SET LOCAL ROLE app_runtime'); } };
      const interruptor = (o) => dial(() => trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta', sucursal: '00' }).update(o));
      const desdeCuenta = (fecha) => dial(() => trx('finance.bank_accounts').where({ id: ctaId }).update({ compras_tarjeta_kepler_desde: fecha }));
      // Que el control no dependa de lo que traiga la base: todo apagado, sin fecha, salvo lo que la prueba encienda.
      await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta' }).update({ encendida: false, tope_dia: 10 });
      if (!(await trx('commercial.kepler_push_switch').where({ tenant_id: T, tipo: 'compras_tarjeta', sucursal: '00' }).first())) {
        await trx('commercial.kepler_push_switch').insert({ tenant_id: T, sucursal: '00', tipo: 'compras_tarjeta', encendida: false, tope_dia: 10 });
      }

      await trx.raw('SET LOCAL ROLE app_runtime');
      let sp = 0;
      const run = async (fn) => {
        const k = ++sp;
        const nombre = `sp_cb112_${k}`;
        await trx.raw(`SAVEPOINT ${nombre}`);
        try { const r = await fn(trx); await trx.raw(`RELEASE SAVEPOINT ${nombre}`); return r; }
        catch (e) { await trx.raw(`ROLLBACK TO SAVEPOINT ${nombre}`); throw e; }
      };
      const falla = async (fn) => { try { await run(fn); return null; } catch (e) { return e.message; } };

      // ── La lectura de mentira: lo que devolvería leerComprasTarjeta con el ODS ──────────────────────────────────
      const enKepler = new Map(); // compra → motivo de «ya_en_kepler»
      let lecturas = 0;
      const compraDe = (k) => ({ id: ids[k], cuenta: CUENTA, fechaBanco: DEF[k][0], fechaCompra: DEF[k][1], fechaDe: 'concepto', importe: DEF[k][2], rfc: RFC, tarjeta: '1234', comercio: 'GASOLINERA DE PRUEBA' });
      const leerCompras = async (_trx, desde, hasta, confirmaciones) => {
        lecturas++;
        const compras = Object.keys(DEF).filter((k) => DEF[k][0] >= desde && DEF[k][0] <= hasta).map((k) => {
          const ya = enKepler.get(ids[k]);
          return {
            id: ids[k], cuenta: CUENTA, banco: 'BANBAJIO', fecha_banco: DEF[k][0], importe: DEF[k][2],
            estado: ya ? 'ya_en_kepler' : confirmaciones.has(ids[k]) ? 'confirmada' : 'por_confirmar', motivo: ya ?? null,
            kepler_pago: ya ? { sucursal: '00', doc: ya } : null, compra: compraDe(k), propuesta: propuestaDe(k), confirmacion: confirmaciones.get(ids[k]) ?? null,
          };
        });
        return { medido: true, motivo: null, desde, hasta, compras, resumen: {}, historia: { gastos: 0, desde } };
      };
      // La propuesta de la Suite para Q y P (para las demás, ninguna: no se pueden escribir solas).
      const propuestaDe = (k) => (k === 'Q' || k === 'P') ? {
        compra: compraDe(k), sucursal: { valor: '00', evidencia: 5, de: 5 }, acreedor: { valor: 'G0042', evidencia: 5, de: 5 },
        // P trae TODO completo y válido salvo un pendiente: así lo único que la frena es la regla «con un pendiente no se escribe sola».
        factura: { estado: 'una', factura: { uuid: UUIDS[k], rfc: RFC, total: DEF[k][2], fecha: DEF[k][1], serie: 'B', folio: '100' + k.charCodeAt(0) } },
        reparto: { partes: [parte(VENTAS, DEF[k][2])], de: { sucursal: '00', folio: '0000001', fecha: '2026-11-01' }, base: 'tarjeta_y_comercio', evidencia: 3, de_total: 3 },
        pendientes: k === 'P' ? ['la tarjeta ••1234 no tiene historia en esta sucursal'] : [],
      } : null;
      const leerFactura = async (_trx, uuid) => {
        const k = Object.keys(UUIDS).find((x) => UUIDS[x] === uuid);
        // S: la norma fiscal la frena (lo que devolvería leerFrenosDelRegistro para una S01 sin la firma de Contabilidad).
        return k ? { uuid, rfc: k === 'Z' ? 'OTR010101AB1' : RFC, total: DEF[k][2], fecha: DEF[k][1], serie: 'B', folio: `10${k.charCodeAt(0)}`,
          freno: k === 'S' ? 'Es S01, sin efectos fiscales (se decide en Finanzas › Facturas fuera de norma)' : null } : null;
      };

      // ── Los escritores de mentira, con guion ─────────────────────────────────────────────────────────────────
      const llamadas = [];
      const porMarca = new Map(Object.keys(DEF).map((k) => [marcaDeLaCompra(ids[k]), k]));
      const folioSol = (k) => `00010${k.charCodeAt(0)}`.slice(-7);
      const folioGas = (k) => `00020${k.charCodeAt(0)}`.slice(-7);
      const deGasto = new Map(Object.keys(DEF).map((k) => [folioGas(k), k]));
      const deSolicitud = new Map(Object.keys(DEF).map((k) => [folioSol(k), k]));
      const guion = { pago: new Map(), solicitud: new Map() };
      const escritores = {
        solicitudes: { entregar: async (e) => {
          const k = porMarca.get(e.marca); llamadas.push(['solicitud', k, e]);
          const g = (guion.solicitud.get(k) || []).shift(); if (g) return g();
          return { estado: 'escrito', sucursal: e.sucursal, folio: folioSol(k), total: DEF[k][2], contador: { llave: 'x', antes: '1', nuevo: '2', atrasado: false } };
        } },
        gastos: { entregar: async (e) => {
          const k = deSolicitud.get(e.solicitud); llamadas.push(['gasto', k, e]);
          return { estado: 'escrito', sucursal: e.sucursal, folio: folioGas(k), poliza: 77, tablaPoliza: 'kdc22611', total: DEF[k][2], contador: { llave: 'x', antes: '1', nuevo: '2', atrasado: false } };
        } },
        pagos: { entregar: async (e) => {
          const k = deGasto.get(e.facturas[0].folio); llamadas.push(['pago', k, e]);
          const g = (guion.pago.get(k) || []).shift(); if (g) return g();
          return { estado: 'escrito', kepler: { sucursal: e.sucursal, folios: [`00030${k.charCodeAt(0)}`.slice(-7)], facturas: 1, serie: '1', tipo: 26 } };
        } },
      };
      const dep = { tenantId: T, run, leerCompras, leerFactura, escritores, encendida: false };
      const quien = { id: null, nombre: 'persona-de-finanzas' };
      // El payload de la pantalla: el reparto propuesto (o corregido), la factura elegida, la unidad si la sabe.
      const pantalla = (k, o = {}) => ({ statement_line_id: ids[k], kepler_branch: '00', creditor: 'G0042', parts: [parte(VENTAS, DEF[k][2])], invoice_uuid: UUIDS[k], ...o });
      const fila = async (k) => (await leerBitacora(trx, T, { ids: [ids[k]] }))[0];
      const pasada = () => correrPasada(dep, HOY, HORA);

      // ── A. Apagada ──────────────────────────────────────────────────────────────────────────────────────────────
      const r0 = await pasada();
      ok(r0.apagado && lecturas === 0 && llamadas.length === 0 && /KEPLER_COMPRAS_TARJETA/.test(r0.motivos[0]),
        'A. con KEPLER_COMPRAS_TARJETA apagada: apagado, no se lee la propuesta ni se llama a nadie', { r0, lecturas });

      // ── B. Confirmar con el payload de la pantalla ──────────────────────────────────────────────────────────────
      const cA = await confirmar(dep, pantalla('A', { parts: [parte(TRASPASO, 1000), parte(VENTAS, 699.55)], unit: 'torton 12' }), quien, HOY, HORA);
      const fA = await fila('A');
      ok(cA.ok && fA && fA.status === 'confirmada' && fA.kepler_branch === '00' && fA.creditor === 'G0042' && fA.invoice_uuid === UUIDS.A
        && !fA.without_invoice && fA.unit === 'torton 12' && fA.confirmed_by_name === 'persona-de-finanzas' && fA.bank_date === '2026-11-11'
        && fA.purchase_date === '2026-11-10' && Number(fA.amount) === 1699.55 && fA.parts.length === 2 && fA.attempts === 0,
        'B. confirmar guarda lo que confirmó la persona: sucursal, acreedor, reparto, factura, unidad, quién, las dos fechas y el importe', { cA, fA });
      ok(cA.ok && cA.escritura.estado === 'confirmada' && cA.escritura.partes.length === 2, 'B. y devuelve la fila para la pantalla', cA);

      const noSuma = await confirmar(dep, pantalla('B', { parts: [parte(VENTAS, 499.99)] }), quien, HOY, HORA);
      ok(!noSuma.ok && /suma 499\.99/.test(noSuma.motivos.join(' ')) && !(await fila('B')),
        'B. ⛔ NEGATIVA: un reparto que no suma la compra no se guarda (ni por un centavo)', noSuma);
      const otroComercio = await confirmar(dep, pantalla('Z'), quien, HOY, HORA);
      ok(!otroComercio.ok && /otro emisor/.test(otroComercio.motivos.join(' ')) && !(await fila('Z')),
        'B. ⛔ NEGATIVA: una factura de otro comercio no se guarda', otroComercio);
      enKepler.set(ids.C, 'ya casada con X-D-26 0000999');
      const yaEsta = await confirmar(dep, pantalla('C'), quien, HOY, HORA);
      ok(!yaEsta.ok && /Kepler ya tiene esta compra/.test(yaEsta.motivos[0]) && !(await fila('C')),
        'B. ⛔ NEGATIVA: una compra que Kepler ya tiene no se confirma', yaEsta);
      enKepler.delete(ids.C);
      const noExiste = await confirmar(dep, { ...pantalla('A'), statement_line_id: randomUUID() }, quien, HOY, HORA);
      ok(!noExiste.ok && /no está en la descarga/.test(noExiste.motivos[0]), 'B. ⛔ NEGATIVA: un renglón que no existe en la descarga', noExiste);
      const fueraDeNorma = await confirmar(dep, pantalla('S'), quien, HOY, HORA);
      ok(!fueraDeNorma.ok && /no se puede usar para registrar el gasto: Es S01/.test(fueraDeNorma.motivos.join(' ')) && !(await fila('S')),
        'B. ⛔ NEGATIVA: una factura que la norma fiscal frena no se guarda, y el motivo es el de la norma', fueraDeNorma);
      const sinQuien = await confirmar(dep, pantalla('B'), { id: null, nombre: '' }, HOY, HORA);
      ok(!sinQuien.ok && !(await fila('B')), 'B. ⛔ NEGATIVA: sin quién confirma, no se guarda', sinQuien);

      // Corregir mientras nada se escribió: se puede (la persona se equivocó de departamento).
      const corr = await confirmar(dep, pantalla('A', { parts: [parte(TRASPASO, 1200), parte(VENTAS, 499.55)] }), quien, HOY, HORA);
      const fA2 = await fila('A');
      ok(corr.ok && fA2.parts[0].importe === 1200 && fA2.unit === null && /Corregida/.test(fA2.note || '') && fA2.id === fA.id,
        'B. corregir antes de escribir reemplaza el reparto en el MISMO renglón y lo dice', fA2);
      for (const k of ['B', 'C', 'E', 'G']) ok((await confirmar(dep, pantalla(k), quien, HOY, HORA)).ok, `B. se confirma ${k}`);
      const cD = await confirmar(dep, pantalla('D', { invoice_uuid: null, without_invoice: true }), quien, HOY, HORA);
      ok(cD.ok && (await fila('D')).without_invoice === true && (await fila('D')).invoice_uuid === null, 'B. «sin factura» se guarda como declaración, sin UUID', cD);

      // ── C. Encendida, pero sin sucursal o sin cuenta ────────────────────────────────────────────────────────────
      dep.encendida = true;
      const leidasAntes = lecturas;
      const r1 = await pasada();
      ok(r1.apagado && lecturas === leidasAntes && llamadas.length === 0 && r1.motivos.some((m) => /interruptor/.test(m)) && r1.motivos.some((m) => /DTJ3/.test(m)),
        'C. encendida pero con la sucursal apagada y la cuenta sin fecha: apagada, dice las dos cosas, no lee ni escribe', { r1, leidas: lecturas - leidasAntes });
      await interruptor({ encendida: true });
      const r2 = await pasada();
      ok(r2.apagado && r2.motivos.length === 1 && /DTJ3/.test(r2.motivos[0]) && llamadas.length === 0, 'C. con la sucursal encendida y la cuenta todavía sin fecha: sigue apagada (DTJ3)', r2);
      await desdeCuenta('2026-11-01');

      // ── D. CONTROL: la pasada escribe ───────────────────────────────────────────────────────────────────────────
      guion.pago.set('B', [() => ({ estado: 'rechazado', motivo: 'Kepler no contestó a tiempo' })]);
      guion.solicitud.set('E', [() => { throw new Error('se cayó la conexión después del COMMIT'); }]);
      enKepler.set(ids.C, 'Kepler ya tiene el pago X-D-26 0000888 de esa cuenta por ese importe (sin casar todavía)');
      const r3 = await pasada();
      ok(!r3.apagado && r3.candidatos === 5 && r3.escritos === 2 && r3.cedidos === 1 && r3.en_duda === 1 && r3.rechazados === 1 && r3.esperando === 1,
        'D. 6 confirmadas: 1 espera (atraso), 5 candidatas → A y G escritas, B con el pago fallido, C cedida, E en duda', r3);
      const deA = llamadas.filter((l) => l[1] === 'A');
      ok(deA.map((l) => l[0]).join('>') === 'solicitud>gasto>pago', 'D. A: los tres escritores, en orden', deA.map((l) => l[0]));
      const [, , sA] = deA[0];
      ok(sA.sucursal === '00' && sA.acreedor === 'G0042' && sA.tope_dia === 10 && sA.tope_alcance === 'acreedor' && sA.formaPago === 'tarjeta'
        && sA.marca === marcaDeLaCompra(ids.A) && sA.comprobante.uuid === UUIDS.A && sA.fechaSolicitud === '2026-11-10'
        && sA.renglones.reduce((s, x) => s + Math.round(x.importe * 100), 0) === 169955 && sA.capturadaEn.fecha === HOY && sA.solicita === 'persona-de-finanzas',
        'D. la solicitud lleva sucursal, acreedor, el tope por acreedor, forma «tarjeta», la marca de la compra, la factura y el reparto CORREGIDO', sA);
      const [, , gA] = deA[1];
      ok(gA.solicitud === folioSol('A') && gA.fecha === '2026-11-10' && /^CB112 [0-9a-f]{8}$/.test(gA.vale) && gA.tope_dia === 10
        && gA.esperado.total === 1699.55 && gA.esperado.acreedor === 'G0042' && gA.esperado.fecha === '2026-11-10',
        'D. el gasto clona ESA solicitud, con la fecha de la compra y lo esperado para compararlo con lo vivo', gA);
      const [, , pA] = deA[2];
      ok(pA.fecha === '2026-11-11' && pA.referencia === 'TARJETA' && pA.acreedor === 'G0042' && pA.importe === 1699.55 && pA.origen.account_label === CUENTA
        && pA.origen.bank === 'BANBAJIO' && pA.destino === null && pA.facturas.length === 1 && pA.facturas[0].folio === folioGas('A') && pA.facturas[0].aplicado === 1699.55,
        'D. el pago es del día del banco, «TARJETA», de la cuenta de la tarjeta, aplicado entero al gasto', pA);
      const fAe = await fila('A');
      ok(fAe.status === 'escrito' && fAe.kepler_solicitud === folioSol('A') && fAe.kepler_gasto === folioGas('A') && fAe.kepler_pagos.length === 1
        && fAe.written_at && fAe.attempts === 1 && /Escrita por la Suite/.test(fAe.note || ''),
        'D. A queda escrita con sus tres folios, cuándo y un intento', fAe);

      // ── H. Cedida ───────────────────────────────────────────────────────────────────────────────────────────────
      const fC = await fila('C');
      ok(fC.status === 'cedido' && /0000888/.test(fC.note || '') && !llamadas.some((l) => l[1] === 'C'),
        'H. C: Finanzas la capturó mientras tanto → cedida con el documento de Kepler, sin llamar a nadie', fC);

      // ── G. En duda ──────────────────────────────────────────────────────────────────────────────────────────────
      const fE = await fila('E');
      ok(fE.status === 'en_duda' && /COMMIT/.test(fE.note || '') && fE.kepler_solicitud === null, 'G. E: el escritor reventó → en duda, con lo que dijo', fE);

      // ── I. Atraso ───────────────────────────────────────────────────────────────────────────────────────────────
      const fD = await fila('D');
      ok(fD.status === 'confirmada' && fD.attempts === 0 && !llamadas.some((l) => l[1] === 'D'),
        'I. D (del 30-oct, antes del cambio de manos del 1-nov) espera: no se lee, no se reclama, no gasta intento', fD);

      // ── F. El pago falló ────────────────────────────────────────────────────────────────────────────────────────
      const fB = await fila('B');
      ok(fB.status === 'reintento' && fB.kepler_solicitud === folioSol('B') && fB.kepler_gasto === folioGas('B') && fB.kepler_pagos.length === 0
        && fB.next_at && /Gasto 0002066 escrito; el pago falló/.test(fB.note || '') && fB.attempts === 1,
        'F. B: el pago falló → reintento con la solicitud y el gasto ANOTADOS y su cita', fB);
      const reconfB = await confirmar(dep, pantalla('B'), quien, HOY, HORA);
      ok(!reconfB.ok && /ya se empezó a escribir/.test(reconfB.motivos[0]), 'F. ⛔ con la solicitud escrita la compra ya no se corrige', reconfB);

      // ── E. Idempotencia ─────────────────────────────────────────────────────────────────────────────────────────
      const antes = llamadas.length;
      const r4 = await pasada();
      ok(llamadas.length === antes && r4.escritos === 0, 'E. la pasada siguiente no llama a nadie: lo escrito no vuelve, B espera su cita, E está en duda', { r4, nuevas: llamadas.length - antes });

      // F (cont.): vencida la cita, se escribe SÓLO el pago.
      await trx(TABLA).where({ tenant_id: T, statement_line_id: ids.B }).update({ next_at: trx.raw(`now() - interval '1 minute'`) });
      const r5 = await pasada();
      const nuevas = llamadas.slice(antes);
      ok(r5.escritos === 1 && nuevas.length === 1 && nuevas[0][0] === 'pago' && nuevas[0][1] === 'B' && nuevas[0][2].facturas[0].folio === folioGas('B'),
        'F. vencida la cita, B retoma DESDE el pago: ni la solicitud ni el gasto se vuelven a pedir', nuevas.map((l) => [l[0], l[1]]));
      const fB2 = await fila('B');
      ok(fB2.status === 'escrito' && fB2.attempts === 2 && fB2.kepler_pagos.length === 1, 'F. B queda escrita al segundo intento', fB2);
      const reconfA = await confirmar(dep, pantalla('A'), quien, HOY, HORA);
      ok(!reconfA.ok, 'F. ⛔ una compra escrita no se corrige', reconfA);

      // ── I (cont.). El tope del día ──────────────────────────────────────────────────────────────────────────────
      const escritasHoy = (await leerBitacora(trx, T)).filter((f) => f.status === 'escrito' && Object.values(ids).includes(f.statement_line_id)).length;
      await interruptor({ tope_dia: escritasHoy });
      await trx(TABLA).where({ tenant_id: T, statement_line_id: ids.E }).update({ status: 'confirmada', note: 'devuelta para probar el tope' });
      const antesTope = llamadas.length;
      const r6 = await pasada();
      ok(r6.esperando >= 1 && llamadas.length === antesTope && r6.fallas.some((f) => /compras hoy/.test(f)),
        `I. con ${escritasHoy} escritas hoy y tope ${escritasHoy}, la siguiente espera y lo dice`, r6);
      await interruptor({ tope_dia: 10 });

      // ── J. Agotó la escalera ────────────────────────────────────────────────────────────────────────────────────
      await trx(TABLA).where({ tenant_id: T, statement_line_id: ids.E }).update({ status: 'rechazado', attempts: 6, note: 'Kepler (00) no tiene permisos sobre kdc2' });
      const r7 = await pasada();
      const fE2 = await fila('E');
      ok(r7.declarados >= 1 && fE2.status === 'declarado' && /espera a Sistemas/.test(fE2.note || ''),
        'J. con 6 intentos se DECLARA y dice a quién espera (un GRANT → Sistemas)', fE2);

      // ── M. [CB.113] La lectura de la pantalla dice, antes de la pasada, lo que la pasada va a dejar ─────────────
      const enLaPantalla = async () => {
        const e = await leerEstado(dep, '2026-11-01', HOY, HOY);
        return { e, de: (k) => e.compras.find((c) => c.id === ids[k]) };
      };
      const m0 = await enLaPantalla();
      ok(m0.de('Q') && m0.de('Q').no_se_escribe_sola === 'apagada' && m0.de('Q').escritura === null && m0.de('P') && m0.de('P').no_se_escribe_sola === null
        && m0.e.configuracion.automatico === false && m0.e.configuracion.sucursales_encendidas.includes('00'),
        'M. con el dial automático APAGADO, la completa (Q) dice «apagada» (espera a una persona); la del pendiente (P) no lleva porqué', { Q: m0.de('Q') && m0.de('Q').no_se_escribe_sola, conf: m0.e.configuracion });
      ok(m0.de('A') && m0.de('A').escritura && m0.de('A').no_se_escribe_sola === null, 'M. lo que ya tiene bitácora no lleva porqué: la pantalla lo lee de su escritura', m0.de('A') && m0.de('A').no_se_escribe_sola);
      dep.automatico = true;
      const m1 = await enLaPantalla();
      ok(m1.de('Q') && m1.de('Q').no_se_escribe_sola === null && m1.e.configuracion.automatico === true,
        'M. con el dial ENCENDIDO, la lectura dice que Q se escribe sola: la pantalla la cuenta en camino, no como pendiente', m1.de('Q') && m1.de('Q').no_se_escribe_sola);
      await interruptor({ encendida: false });
      const m2 = await enLaPantalla();
      ok(m2.de('Q') && m2.de('Q').no_se_escribe_sola === 'sucursal_apagada', 'M. ⛔ con su sucursal apagada, la misma Q dice «sucursal_apagada» (la captura Finanzas)', m2.de('Q') && m2.de('Q').no_se_escribe_sola);
      ok(m2.de('P') && m2.de('P').no_se_escribe_sola === 'sucursal_apagada',
        'M. ⛔ y la INCOMPLETA (P) también: lo que captura Finanzas no se le pide a una persona', m2.de('P') && m2.de('P').no_se_escribe_sola);
      await interruptor({ encendida: true });
      dep.automatico = false;

      // ── L. DTJ5 «sin intervención»: la propuesta completa se escribe SOLA ───────────────────────────────────────
      const antesAuto = llamadas.length;
      const r8 = await pasada();
      ok(r8.automaticas === 0 && !(await fila('Q')) && llamadas.length === antesAuto,
        'L. CONTROL: con el dial automático APAGADO, Q (propuesta completa) no se toca: sin confirmación no hay renglón', r8);
      dep.automatico = true;
      const r9 = await pasada();
      const deQ = llamadas.slice(antesAuto).filter((l) => l[1] === 'Q');
      const fQ = await fila('Q');
      ok(r9.automaticas === 1 && deQ.map((l) => l[0]).join('>') === 'solicitud>gasto>pago' && fQ && fQ.status === 'escrito'
        && fQ.confirmed_by_name === 'SUITE (automático)' && fQ.confirmed_by === null && /sin confirmación de una persona \(DTJ5\): revisar el reparto/.test(fQ.note || ''),
        'L. con el dial ENCENDIDO, Q se confirma sola como «SUITE (automático)» y se escribe en la misma pasada (solicitud > gasto > pago)', { r9, fQ });
      ok(deQ[0] && deQ[0][2].solicita === 'SUITE (automático)' && deQ[0][2].comprobante.uuid === UUIDS.Q && deQ[0][2].renglones.length === 1,
        'L. la solicitud dice que la pidió la Suite (c48) y lleva la factura propuesta', deQ[0] && deQ[0][2]);
      ok(!(await fila('P')) && r9.esperan_persona >= 1 && !llamadas.slice(antesAuto).some((l) => l[1] === 'P'),
        'L. ⛔ NEGATIVA: P tiene todo menos un pendiente → NO se escribe sola, espera a una persona', r9);
      const fA3 = await fila('A');
      ok(fA3.confirmed_by_name === 'persona-de-finanzas', 'L. lo que confirmó una persona no lo pisa la Suite', fA3.confirmed_by_name);
      const antesOtra = llamadas.length;
      const r10 = await pasada();
      ok(r10.automaticas === 0 && llamadas.length === antesOtra, 'L. idempotente: la pasada siguiente no vuelve a confirmar ni a escribir Q', r10);
      dep.automatico = false;

      // ── K. Restricciones, RLS, sin DELETE ───────────────────────────────────────────────────────────────────────
      const base = { tenant_id: T, account_label: CUENTA, bank_date: '2026-11-20', purchase_date: '2026-11-20', amount: 10, kepler_branch: '00', creditor: 'G0042',
        parts: JSON.stringify([parte(VENTAS, 10)]), confirmed_by_name: 'x', confirmed_at: new Date().toISOString() };
      const ins = (o) => falla((t) => t(TABLA).insert({ ...base, statement_line_id: randomUUID(), invoice_uuid: randomUUID(), ...o }));
      ok(/invoice_ck/.test(await ins({ without_invoice: true }) || ''), 'K. ⛔ factura Y «sin factura» a la vez: la tabla lo rechaza');
      ok(/invoice_ck/.test(await ins({ invoice_uuid: null }) || ''), 'K. ⛔ ni factura ni «sin factura»: la tabla lo rechaza');
      ok(/written_ck/.test(await ins({ status: 'escrito' }) || ''), 'K. ⛔ «escrito» sin sus folios: la tabla lo rechaza');
      ok(/creditor_ck/.test(await ins({ creditor: 'C0001' }) || ''), 'K. ⛔ un acreedor que no es de gasto: la tabla lo rechaza');
      ok(/parts_ck/.test(await ins({ parts: '[]' }) || ''), 'K. ⛔ un reparto vacío: la tabla lo rechaza');
      ok(/status_ck/.test(await ins({ status: 'listo' }) || ''), 'K. ⛔ un estado inventado: la tabla lo rechaza');
      ok(/unique|duplicate/i.test(await ins({ statement_line_id: ids.A }) || ''), 'K. ⛔ dos renglones de la misma compra: la llave lo rechaza');
      ok((await ins({})) === null, 'K. CONTROL: el mismo renglón, bien formado, sí entra');
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [OTRO]);
      const ajenas = (await leerBitacora(trx, OTRO)).length + (await trx(TABLA).count('* as n'))[0].n * 1;
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      ok(ajenas === 0, 'K. RLS: con otro tenant, app_runtime no ve ningún renglón', ajenas);
      ok(/permission denied/i.test(await falla((t) => t(TABLA).where({ tenant_id: T }).del()) || ''), 'K. app_runtime no puede borrar la bitácora');

      throw new Error('__ROLLBACK__');
    }).catch((e) => { if (e.message !== '__ROLLBACK__') throw e; });

    const quedo = (await knex.raw(`SELECT count(*)::int n FROM finance.bank_accounts WHERE alias = 'PRUEBA CB112'`)).rows[0].n;
    ok(quedo === 0, 'todo se revirtió: no quedó la cuenta de prueba', quedo);
  } catch (e) {
    fail++;
    console.log('  ✗ la prueba reventó:', e.message);
  } finally {
    console.log(`\n${fail === 0 ? (nm ? '⚠️' : '✅') : '❌'} CB.112 compras con tarjeta: ${pass} ✓ / ${fail} ✗${nm ? ` · ${nm} NO MEDIDO` : ''}\n`);
    await knex.destroy();
    process.exit(fail ? 1 : nm ? 2 : 0);
  }
})();
