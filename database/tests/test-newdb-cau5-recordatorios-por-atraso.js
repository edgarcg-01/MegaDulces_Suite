/**
 * `[CAU.5]` LA BANDEJA DE SALIDA DEL RECORDATORIO POR ATRASO, CONTRA POSTGRES REAL — `finance.customer_payment_reminders`
 * **como `app_runtime` y con el tenant fijado**, con el mismo `INSERT … ON CONFLICT` y el mismo reclamo que usa
 * `recordatorio-por-atraso.service.ts`. Todo en UNA transacción que se revierte, y se prueba el rollback. Cuentas y
 * correos inventados (repo público).
 *
 *   A. CONTROL: anotar entra en `pendiente`.
 *   B. Anotar la misma cuenta el mismo día otra vez no duplica (la pasada repetida); al día siguiente sí entra.
 *   C. El reclamo exige estado e intentos: dos reclamos con el mismo previo, sólo uno gana.
 *   D. Estado, importe y `enviado` sin hora: rechazados. Sin DELETE. RLS de lectura y de escritura.
 *   Sin la tabla (falta la migración): NO MEDIDO, nunca verde.
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }

let pass = 0, fail = 0, nm = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m, extra !== undefined ? JSON.stringify(extra) : ''); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };

const knex = require('knex')(require('../knexfile-newdb.js').development);
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-cau5-recordatorios-por-atraso');

const TABLA = 'finance.customer_payment_reminders';
const T = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000ca015';
const CUENTA = 'C9005';
// El mismo INSERT que `anotar()` del servicio.
const INSERT = `INSERT INTO ${TABLA} (tenant_id, sucursal, cliente_code, reminder_date, email, customer_email, rehearsal, overdue_amount, max_days_overdue)
           VALUES (?, ?, ?, ?::date, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, sucursal, cliente_code, reminder_date) DO NOTHING`;

(async () => {
  try {
    console.log('\n[CAU.5] La bandeja del recordatorio por atraso — como app_runtime\n');
    const id = (await knex.raw('SELECT system_identifier::text sid, current_database() db FROM pg_control_system()')).rows[0];
    console.log(`   base ${id.db} · system_identifier ${id.sid}`);
    if (!(await knex.raw('SELECT to_regclass(?) t', [TABLA])).rows[0].t) {
      noMedido(`la base no tiene ${TABLA} (falta la migración 20261217142305)`);
      return;
    }

    await knex.transaction(async (trx) => {
      await trx.raw('SET LOCAL ROLE app_runtime');
      const fijarTenant = (t) => trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [t]);
      await fijarTenant(T);
      let sp = 0;
      const run = async (fn) => {
        const n = `sp${++sp}`;
        await trx.raw(`SAVEPOINT ${n}`);
        try { const r = await fn(trx); await trx.raw(`RELEASE SAVEPOINT ${n}`); return r; }
        catch (e) { await trx.raw(`ROLLBACK TO SAVEPOINT ${n}`); throw e; }
      };
      const falla = async (fn) => { try { await run(fn); return null; } catch (e) { return e.message; } };
      const anotar = (dia, tenant = T) => run((t) => t.raw(INSERT, [tenant, '06', CUENTA, dia, 'cliente@ejemplo.com', 'cliente@ejemplo.com', false, 1234.5, 40]));

      const a = await anotar('2026-12-17');
      ok(a.rowCount === 1, 'A. CONTROL: anotar la cuenta entra', a.rowCount);
      const fila = await trx(TABLA).where({ sucursal: '06', cliente_code: CUENTA, reminder_date: '2026-12-17' }).first();
      ok(fila && fila.status === 'pendiente' && fila.attempts === 0 && Number(fila.overdue_amount) === 1234.5, 'A. queda pendiente, sin intentos, con su importe', fila);

      const b = await anotar('2026-12-17');
      ok(b.rowCount === 0, 'B. la misma cuenta el mismo día otra vez: no entra (la pasada repetida no duplica)', b.rowCount);
      const c = await anotar('2026-12-18');
      ok(c.rowCount === 1, 'B. CONTROL: al día siguiente sí entra', c.rowCount);

      // El reclamo de `mandar()`: exige pendiente e intentos.
      const reclamar = () => run((t) => t(TABLA).where({ tenant_id: T, id: fila.id, status: 'pendiente', attempts: 0 }).update({ attempts: 1, updated_at: t.fn.now() }));
      ok(await reclamar() === 1, 'C. el primer reclamo gana');
      ok(await reclamar() === 0, 'C. el segundo con el mismo previo no gana: no se manda dos veces');

      const ins = (p) => falla((t) => t(TABLA).insert({
        tenant_id: T, sucursal: '06', cliente_code: 'C9006', reminder_date: '2026-12-17', email: 'x@ejemplo.com', customer_email: 'x@ejemplo.com',
        overdue_amount: 10, max_days_overdue: 5, ...p,
      }));
      ok(/status_ck/.test(await ins({ status: 'inventado' }) || ''), 'D. un estado que no existe → rechazado (status_ck)');
      ok(/amount_ck/.test(await ins({ overdue_amount: 0 }) || ''), 'D. importe cero → rechazado (amount_ck)');
      ok(/sent_ck/.test(await ins({ status: 'enviado', sent_at: null }) || ''), 'D. enviado sin hora → rechazado (sent_ck)');
      ok(await ins({ status: 'enviado', sent_at: new Date().toISOString() }) === null, 'D. CONTROL: enviado con hora sí entra');
      ok(/permission|permiso/i.test(await falla((t) => t(TABLA).where({ cliente_code: CUENTA }).del()) || ''),
        'D. app_runtime NO borra: un correo que salió no se olvida');
      await fijarTenant(OTRO);
      const ajenas = Number((await trx(TABLA).whereIn('cliente_code', [CUENTA, 'C9006']).count({ n: '*' }))[0].n);
      ok(ajenas === 0, 'D. RLS: con otro tenant no se ve ningún renglón', ajenas);
      ok(/row-level security|seguridad|pol[ií]tica/i.test(await falla((t) => t.raw(INSERT, [T, '06', 'C9007', '2026-12-17', 'y@ejemplo.com', 'y@ejemplo.com', false, 5, 5])) || ''),
        'D. RLS: con otro tenant no se escribe uno de éste (WITH CHECK)');
      await fijarTenant(T);

      throw Object.assign(new Error('rollback'), { esRollback: true });
    }).catch((e) => { if (!e.esRollback) throw e; });

    const quedaron = await knex.transaction(async (t) => {
      await t.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      return (await t.raw(`SELECT count(*)::int n FROM ${TABLA} WHERE cliente_code = ANY(?)`, [[CUENTA, 'C9006', 'C9007']])).rows[0].n;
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
