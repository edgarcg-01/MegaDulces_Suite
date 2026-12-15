/**
 * `[CAU.1.3]` EL ALTA DE UN COBRO DE CLIENTE EN KEPLER DESDE EL BANCO, CONTRA POSTGRES REAL — el motor
 * (`libs/finance/src/lib/bank/cobros-clientes/registrar-cobro.motor.ts`) con la bitácora de verdad
 * (`registrar-cobro.bitacora.ts` sobre `finance.bank_customer_payment_kepler_writes`), **como `app_runtime` y con el tenant
 * fijado**. Todo en UNA transacción que se revierte, y se prueba el rollback.
 *
 * Lo que se sustituye: Kepler (no existe en el CI) es un doble con guion. Lo real: el reclamo, lo que se guarda, las
 * restricciones de la tabla y el RLS. Cuentas y folios inventados (repo público).
 *
 *   A. CONTROL: el alta queda `escrito` con folio, UUID, evidencia y quién dio el clic.
 *   B. El segundo clic devuelve `ya_estaba` y no llama a Kepler.
 *   C. Rechazado → otro clic lo vuelve a intentar (intentos = 2) y lo escribe.
 *   D. En duda → la vuelta siguiente encuentra el cobro en Kepler y lo da por escrito SIN pedir otra alta.
 *   E. Kepler ya tenía el cobro (lo tecleó una persona): `cedido` con SU folio, sin alta.
 *   F. Dos reclamos con el mismo previo: sólo uno gana (el reclamo exige estado e intentos).
 *   G. Estado, folio, importe, forma de pago, llave única, sin DELETE, RLS de lectura y de escritura.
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

let motor, bitacora;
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
  const DIR = path.join(RAIZ, 'libs/finance/src/lib/bank/cobros-clientes');
  motor = require(path.join(DIR, 'registrar-cobro.motor.ts'));
  bitacora = require(path.join(DIR, 'registrar-cobro.bitacora.ts'));
} catch (e) {
  console.log(`  ·  NO MEDIDO — no se pudo cargar el motor con ts-node: ${e.message}`);
  process.exit(2);
}
const { registrarCobroCliente } = motor;
const { bitacoraAltasKnex, TABLA_ALTAS } = bitacora;

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cau13-alta-cobros-clientes');

const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000ca013';
const USUARIO = '00000000-0000-0000-0000-0000000ca0a1';

const propuesta = () => ({
  estado: 'lista', line_key: 'L', sucursal: '06', cliente: 'C9001', por: 'codigo', evidencia: 'MD06C9001', importe: 1160,
  factura: { doc_code: 'UD0601', folio: '0000951', importe: 1160, saldo: 1160, fecha: '2026-12-01', vencimiento: null }, forma_pago: '01',
});

/** Kepler de mentira: `vivos` responde por vuelta; `alta` según el guion. */
function keplerDe(o = {}) {
  const k = { altas: 0, vueltas: 0 };
  k.api = {
    encendida: () => ({ encendida: true, motivo: null }),
    vivos: async () => (o.vivos ? o.vivos[Math.min(k.vueltas++, o.vivos.length - 1)] : []),
    alta: async () => {
      k.altas++;
      if (o.lanza) throw new Error('ECONNRESET');
      return o.alta || { preparada: true, resultado: { estado: 'alta', folio: '0000672', uuid: 'AAAA-1111' } };
    },
  };
  return k;
}

(async () => {
  try {
    console.log('\n[CAU.1.3] El alta de cobros de clientes — el motor REAL con la bitácora real, como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    if (!(await knex.raw('SELECT to_regclass(?) t', [TABLA_ALTAS])).rows[0].t) {
      noMedido(`la base no tiene ${TABLA_ALTAS} (falta la migración 20261214143237)`);
      return;
    }

    const ids = { a: randomUUID(), c: randomUUID(), d: randomUUID(), e: randomUUID(), f: randomUUID() };
    const todos = Object.values(ids);
    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      const fijarTenant = (t) => trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await fijarTenant(T);
      let sp = 0;
      // Cada operación en su SAVEPOINT, como la transacción propia que le da el servicio.
      const run = async (fn) => {
        const n = `sp_cau13_${++sp}`;
        await trx.raw(`SAVEPOINT ${n}`);
        try { const r = await fn(trx); await trx.raw(`RELEASE SAVEPOINT ${n}`); return r; }
        catch (e) { await trx.raw(`ROLLBACK TO SAVEPOINT ${n}`); throw e; }
      };
      const falla = async (fn) => { try { await run(fn); return null; } catch (e) { return e.message; } };
      const b = bitacoraAltasKnex(run, T, USUARIO);
      const ahora = { hoy: '2026-12-14', hora: '19:05', iso: new Date().toISOString() };
      const dep = (sid) => ({ statement_line_id: sid, fecha: '2026-12-13', hora: '09:16', propuesta: propuesta(), banco: '4166', formas: { '01': 'Efectivo' } });
      const correr = (sid, k) => registrarCobroCliente(dep(sid), { bitacora: b, kepler: k.api, ahora }, { ensayo: false });
      const crudo = async (sid) => (await trx.raw(`SELECT status, attempts, kepler_folio, kepler_uuid, created_by::text cb, amount::text amount,
        invoice_docto, bank_key, payment_form, evidence FROM ${TABLA_ALTAS} WHERE statement_line_id = ?`, [sid])).rows[0];

      // A
      const kA = keplerDe();
      const rA = await correr(ids.a, kA);
      const fA = await crudo(ids.a);
      ok(rA.estado === 'escrito' && rA.folio === '0000672' && kA.altas === 1, 'A. CONTROL: el alta queda escrita con su folio', rA);
      ok(fA && fA.status === 'escrito' && fA.kepler_uuid === 'AAAA-1111' && fA.cb === USUARIO && fA.amount === '1160.00'
        && fA.invoice_docto === 'UD0601-0000951' && fA.bank_key === '4166' && fA.payment_form === '01' && fA.evidence.version === 'CAU.1.3',
        'A. el renglón guarda UUID, quién dio el clic, importe, factura, banco, forma y evidencia', fA);

      // B
      const rB = await correr(ids.a, kA);
      ok(rB.estado === 'ya_estaba' && kA.altas === 1, 'B. el segundo clic devuelve ya_estaba y no pide otra alta', rB);

      // C
      const kC1 = keplerDe({ alta: { preparada: true, resultado: { estado: 'rechazada', error: 'Factura saldada' } } });
      const rC1 = await correr(ids.c, kC1);
      const kC2 = keplerDe();
      const rC2 = await correr(ids.c, kC2);
      const fC = await crudo(ids.c);
      ok(rC1.estado === 'rechazado' && rC2.estado === 'escrito' && fC.attempts === 2, 'C. rechazado → otro clic lo vuelve a intentar y lo escribe (intentos 2)', { rC1, rC2, a: fC.attempts });

      // D
      const kD1 = keplerDe({ lanza: true });
      const rD1 = await correr(ids.d, kD1);
      const kD2 = keplerDe({ vivos: [[{ folio: '0000700', estatus: '' }]] });
      const rD2 = await correr(ids.d, kD2);
      ok(rD1.estado === 'en_duda' && (await crudo(ids.d)).status === 'escrito' && rD2.folio === '0000700' && kD2.altas === 0,
        'D. en duda → la vuelta siguiente lo halla en Kepler y lo da por escrito sin pedir otra alta', { rD1, rD2 });

      // E
      const kE = keplerDe({ vivos: [[{ folio: '0000650', estatus: '' }]] });
      const rE = await correr(ids.e, kE);
      ok(rE.estado === 'cedido' && (await crudo(ids.e)).kepler_folio === '0000650' && kE.altas === 0, 'E. Kepler ya lo tenía: cedido con SU folio, sin alta', rE);

      // F
      const kF = keplerDe({ alta: { preparada: true, resultado: { estado: 'rechazada', error: 'x' } } });
      await correr(ids.f, kF);
      const previo = await b.leer(ids.f);
      const nueva = { statement_line_id: ids.f, kepler_branch: '06', customer_code: 'C9001', invoice_docto: 'UD0601-0000951', bank_key: '4166',
        deposit_date: '2026-12-13', amount: 1160, payment_form: '01', evidence: {} };
      const uno = await b.reclamar(nueva, previo);
      const dos = await b.reclamar(nueva, previo);
      ok(uno === true && dos === false, 'F. dos reclamos con el mismo previo: sólo uno gana', { uno, dos });

      // G
      const base = (p = {}) => ({
        tenant_id: T, statement_line_id: randomUUID(), kepler_branch: '06', customer_code: 'C9001', invoice_docto: 'UD0601-0000951',
        bank_key: '4166', deposit_date: '2026-12-13', amount: 10, payment_form: '01', status: 'rechazado', evidence: '{}', ...p,
      });
      const ins = (p) => falla((t) => t(TABLA_ALTAS).insert(base(p)));
      ok(/status_ck/.test(await ins({ status: 'inventado' }) || ''), 'G. un estado que no existe → rechazado (status_ck)');
      ok(/folio_ck/.test(await ins({ status: 'escrito', kepler_folio: null }) || ''), 'G. escrito sin folio → rechazado (folio_ck)');
      ok(/folio_ck/.test(await ins({ status: 'cedido', kepler_folio: '12' }) || ''), 'G. cedido con folio que no es de 7 dígitos → rechazado');
      ok(/amount_ck/.test(await ins({ amount: 0 }) || ''), 'G. importe cero → rechazado (amount_ck)');
      ok(/form_ck/.test(await ins({ payment_form: 'EF' }) || ''), 'G. forma de pago que no es clave del SAT → rechazada (form_ck)');
      ok(await ins({}) === null, 'G. CONTROL: bien formado, sí entra');
      ok(/unique|duplicate|duplicad/i.test(await ins({ statement_line_id: ids.a }) || ''), 'G. el mismo depósito dos veces → llave única');
      ok(/permission|permiso/i.test(await falla((t) => t(TABLA_ALTAS).where({ statement_line_id: ids.a }).del()) || ''),
        'G. app_runtime NO borra: un alta en Kepler no se olvida');
      await fijarTenant(OTRO);
      const ajenas = Number((await trx(TABLA_ALTAS).whereIn('statement_line_id', todos).count({ n: '*' }))[0].n);
      ok(ajenas === 0, 'G. RLS: con otro tenant no se ve ningún renglón', ajenas);
      ok(/row-level security|seguridad|pol[ií]tica/i.test(await ins({}) || ''), 'G. RLS: con otro tenant no se escribe uno de éste (WITH CHECK)');
      await fijarTenant(T);

      throw Object.assign(new Error('rollback'), { esRollback: true });
    }).catch((e) => { if (!e.esRollback) throw e; });

    const quedaron = await knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      return (await t.raw(`SELECT count(*)::int n FROM ${TABLA_ALTAS} WHERE statement_line_id = ANY(?::uuid[])`, [todos])).rows[0].n;
    });
    ok(quedaron === 0, 'ROLLBACK real: no quedó ningún renglón de la prueba');
  } catch (e) {
    fail++;
    console.log('  ✗ error inesperado:', e.stack || e.message);
  } finally {
    await knex.destroy();
    console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`);
    process.exit(fail ? 1 : (pass ? 0 : 2));
  }
})();
