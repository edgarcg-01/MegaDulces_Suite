#!/usr/bin/env node
'use strict';
/**
 * `[RH.26.4]` La fecha REAL de las checadas de un reloj que perdió su fecha (`hr.v_attendance_logs_real` y
 * `hr.v_site_punches`). Contra una base real, dentro de una transacción que se deshace, con la migración
 * 20261210163534 aplicada ahí mismo. Lo que se defiende:
 *   · reloj con la corrección ENCENDIDA: 3 checadas del lector que llegaron el mismo día con 2 días enteros de atraso
 *     → se leen 2 días después (fecha real), con `date_shift_days = 2` y la original a la mano;
 *   · ese mismo reloj NO corre: una sola checada con 2 días ese día de llegada (no llega a 3), una con 31.9 h (no es
 *     un día entero: el lector la leyó tarde), una al día, y la carga única de Mega Talento (no es del lector);
 *   · un reloj con la fecha ADELANTE (atraso de −1 día) se corrige igual, hacia atrás;
 *   · un reloj SIN la corrección, con el mismo atraso de 2 días, no cambia (sólo se enciende por reloj);
 *   · anular la corrección (con motivo) deja todo como estaba; no puede haber dos vigentes en un reloj;
 *   · `app_runtime` no tiene DELETE sobre la tabla de correcciones (se anula, no se borra).
 * PRUEBA NEGATIVA: con el `down`, la misma checada vuelve a su fecha cruda en `hr.v_site_punches` (si no volviera,
 * la prueba no estaría midiendo la migración).
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-rh26-4-fecha-real');

const T = '00000000-0000-0000-0000-00000000d01c';
const MIG = require('../migrations-newdb/20261210163534_rh26_4_fecha_real_de_checadas.js');
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const salir = () => { console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`); process.exit(fail ? 1 : (pass ? 0 : 2)); };

const HORA = 3600 * 1000, DIA = 24 * HORA;
/** Una checada que el reloj grabó en `grabada` (UTC) y llegó `atrasoMs` después. */
const checada = (dev, codigo, grabada, atrasoMs, source = 'agente') => {
  const at = new Date(grabada);
  const local = new Date(at.getTime() - 6 * HORA).toISOString().slice(0, 19).replace('T', ' ');   // México, UTC−6
  return { tenant_id: T, device_id: dev, device_user_id: codigo, punched_at: at.toISOString(), punched_local: local,
    imported_at: new Date(at.getTime() + atrasoMs).toISOString(), source };
};

(async () => {
  const knex = require('knex')(require('../knexfile-newdb.js').development);
  const REVERTIR = new Error('revertir');
  try { await knex.raw('SELECT 1'); } catch (e) { noMedido(`sin base: ${e.message}`); await knex.destroy().catch(() => undefined); return salir(); }
  try {
    await knex.transaction(async (trx) => {
      if (!(await trx.raw(`SELECT to_regclass('hr.attendance_logs') t`)).rows[0].t) { noMedido('la base no tiene hr.attendance_logs'); throw REVERTIR; }
      await MIG.up(trx);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);

      const sitio = (await trx.raw(`SELECT code FROM hr.attendance_sites WHERE tenant_id = ? LIMIT 1`, [T])).rows[0]?.code ?? null;
      const reloj = async (serie) => (await trx('hr.attendance_devices')
        .insert({ tenant_id: T, serial_number: serie, label: `Prueba ${serie}`, ...(sitio ? { site_code: sitio } : {}) }).returning(['id']))[0].id;
      const atras = await reloj('RH264-ATRAS'), adelante = await reloj('RH264-ADELANTE'), sinFix = await reloj('RH264-SIN');
      const encender = (dev) => trx('hr.attendance_date_fixes').insert({ tenant_id: T, device_id: dev, reason: 'prueba RH.26.4', created_by_name: 'prueba' }).returning(['id']);
      const [fx] = await encender(atras);
      await encender(adelante);

      // Reloj 2 días ATRÁS: grabó el 2026-11-28 (México 08:00, 08:10, 08:20) y llegó el 30 con 2 días + 1 min.
      const dosDias = 2 * DIA + 60 * 1000;
      await trx('hr.attendance_logs').insert([
        checada(atras, 'A1', '2026-11-28T14:00:00Z', dosDias), checada(atras, 'A2', '2026-11-28T14:10:00Z', dosDias),
        checada(atras, 'A3', '2026-11-28T14:20:00Z', dosDias),
        // Sola con 2 días el día que llegó (el 3-dic): no llega a 3.
        checada(atras, 'S1', '2026-12-01T15:00:00Z', dosDias),
        // Leída tarde: 31.9 h no es un día entero.
        checada(atras, 'T1', '2026-11-22T13:01:00Z', 31.9 * HORA),
        // Al día.
        checada(atras, 'H1', '2026-12-05T14:00:00Z', 60 * 1000),
        // La carga única de Mega Talento: 3 con 2 días exactos, pero no son del lector.
        checada(atras, 'M1', '2026-11-10T14:00:00Z', dosDias, 'carga_unica'), checada(atras, 'M2', '2026-11-10T14:05:00Z', dosDias, 'carga_unica'),
        checada(atras, 'M3', '2026-11-10T14:10:00Z', dosDias, 'carga_unica'),
        // Reloj ADELANTE un día: grabó el 2026-11-29 y llegó el 28 (atraso −1 día + 2 min).
        checada(adelante, 'D1', '2026-11-29T14:00:00Z', -DIA + 120 * 1000), checada(adelante, 'D2', '2026-11-29T14:05:00Z', -DIA + 120 * 1000),
        checada(adelante, 'D3', '2026-11-29T14:10:00Z', -DIA + 120 * 1000),
        // Reloj SIN la corrección, el mismo atraso de 2 días.
        checada(sinFix, 'N1', '2026-11-28T14:00:00Z', dosDias), checada(sinFix, 'N2', '2026-11-28T14:10:00Z', dosDias),
        checada(sinFix, 'N3', '2026-11-28T14:20:00Z', dosDias),
      ]);

      const leer = async () => new Map((await trx.raw(`
        SELECT r.device_user_id AS c, r.date_shift_days AS k, to_char(r.punched_local, 'YYYY-MM-DD HH24:MI') AS real,
               to_char(r.punched_local_raw, 'YYYY-MM-DD HH24:MI') AS cruda
          FROM hr.v_attendance_logs_real r WHERE r.device_id IN (?, ?, ?)`, [atras, adelante, sinFix])).rows.map((r) => [r.c, r]));
      let m = await leer();
      ok(['A1', 'A2', 'A3'].every((c) => m.get(c)?.k === 2) && m.get('A1')?.real === '2026-11-30 08:00' && m.get('A1')?.cruda === '2026-11-28 08:00',
        `2 días atrás, 3 el mismo día de llegada → +2 días: A1 ${m.get('A1')?.cruda} → ${m.get('A1')?.real}`);
      ok(m.get('S1')?.k === 0, 'una sola con 2 días ese día de llegada: no se corre (hacen falta 3)');
      ok(m.get('T1')?.k === 0 && m.get('T1')?.real === m.get('T1')?.cruda, 'leída tarde (31.9 h, no es día entero): no se corre');
      ok(m.get('H1')?.k === 0, 'la que llegó al día: no se corre');
      ok(['M1', 'M2', 'M3'].every((c) => m.get(c)?.k === 0), 'la carga única de Mega Talento: no se corre (no es del lector)');
      ok(['D1', 'D2', 'D3'].every((c) => m.get(c)?.k === -1) && m.get('D1')?.real === '2026-11-28 08:00',
        `reloj ADELANTE un día → −1 día: D1 ${m.get('D1')?.cruda} → ${m.get('D1')?.real}`);
      ok(['N1', 'N2', 'N3'].every((c) => m.get(c)?.k === 0 && m.get(c)?.real === m.get(c)?.cruda),
        'reloj SIN la corrección, mismo atraso: no cambia (se enciende por reloj)');

      const vs = (await trx.raw(`SELECT work_date, punch_time FROM hr.v_site_punches WHERE serial_number = 'RH264-ATRAS' AND device_user_id = 'A1'`)).rows[0];
      ok(vs?.work_date === '2026-11-30' && vs?.punch_time === '08:00:00',
        `hr.v_site_punches (la que lee la asistencia) da el día real: ${vs?.work_date} ${vs?.punch_time}`);
      const total = Number((await trx.raw(`SELECT count(*)::int n FROM hr.v_attendance_logs_real WHERE device_id IN (?, ?, ?)`, [atras, adelante, sinFix])).rows[0].n);
      ok(total === 15, `ni se pierde ni se duplica una checada: 15 en la tabla, ${total} en la vista`);
      const colsSitio = (await trx.raw(`SELECT string_agg(column_name, ',' ORDER BY ordinal_position) c FROM information_schema.columns
        WHERE table_schema = 'hr' AND table_name = 'v_site_punches'`)).rows[0].c;
      ok(colsSitio === 'tenant_id,site_code,person_code,user_id,person_name,serial_number,device_user_id,punched_at,punched_local,work_date,punch_time,punch_type,verify_mode,source',
        `hr.v_site_punches conserva sus 14 columnas de 20261007100000 (una de más rompe a quien la vuelva a declarar): ${colsSitio}`);

      const falla = async (fn) => { await trx.raw('SAVEPOINT rh264'); try { await fn(); await trx.raw('RELEASE SAVEPOINT rh264'); return null; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT rh264'); return e; } };
      let e = await falla(() => encender(atras));
      ok(!!e && e.code === '23505', 'dos correcciones vigentes en el mismo reloj: rechazado (índice único)');
      e = await falla(() => trx('hr.attendance_date_fixes').where({ id: fx.id }).update({ voided_at: trx.fn.now() }));
      ok(!!e && e.code === '23514', 'anular sin motivo: rechazado');

      await trx('hr.attendance_date_fixes').where({ id: fx.id }).update({ voided_at: trx.fn.now(), void_reason: 'prueba: se apaga', voided_by_name: 'prueba' });
      m = await leer();
      ok(['A1', 'A2', 'A3'].every((c) => m.get(c)?.k === 0 && m.get(c)?.real === m.get(c)?.cruda), 'anulada (con motivo): sus checadas vuelven a la fecha cruda');
      ok(m.get('D1')?.k === -1, 'anular la de un reloj no apaga la de otro');

      const g = (await trx.raw(`SELECT string_agg(privilege_type, ',' ORDER BY privilege_type) p FROM information_schema.role_table_grants
        WHERE table_schema = 'hr' AND table_name = 'attendance_date_fixes' AND grantee = 'app_runtime'`)).rows[0].p || '';
      ok(!g.split(',').includes('DELETE') && g.includes('INSERT') && g.includes('UPDATE'), `app_runtime sin DELETE en las correcciones (tiene: ${g})`);

      // Con el rol de la app (no superusuario, ley 8): ve la corrección de SU tenant y nada de otro.
      const comoApp = async (tenant) => {
        await trx.raw('SAVEPOINT rh264app');
        try {
          await trx.raw('SET LOCAL ROLE app_runtime');
          await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
          return (await trx.raw(`SELECT work_date FROM hr.v_site_punches WHERE serial_number = 'RH264-ADELANTE' AND device_user_id = 'D1'`)).rows;
        } finally { await trx.raw('ROLLBACK TO SAVEPOINT rh264app'); await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]); }
      };
      const hayRol = (await trx.raw(`SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime'`)).rows.length > 0;
      if (hayRol) {
        const propio = await comoApp(T);
        ok(propio.length === 1 && propio[0].work_date === '2026-11-28', `como app_runtime, su tenant: D1 en su día real (28-nov) — ${JSON.stringify(propio)}`);
        const ajeno = await comoApp('00000000-0000-0000-0000-0000000000ff');
        ok(ajeno.length === 0, `como app_runtime, otro tenant: no ve la checada ni su corrección (${ajeno.length} filas)`);
      } else noMedido('la base no tiene el rol app_runtime: RLS no medida con el rol de la app');

      // PRUEBA NEGATIVA: con el down, D1 (que seguía corregida) vuelve a su fecha cruda en la vista del sitio.
      await trx('hr.attendance_date_fixes').where({ created_by_name: 'prueba' }).update({ created_by_name: `migración [RH.26.4]` });
      await MIG.down(trx);
      const neg = (await trx.raw(`SELECT work_date FROM hr.v_site_punches WHERE serial_number = 'RH264-ADELANTE' AND device_user_id = 'D1'`)).rows[0];
      ok(neg?.work_date === '2026-11-29', `PRUEBA NEGATIVA: con el down, D1 vuelve a ${neg?.work_date} (la cruda): la prueba mide la migración`);

      throw REVERTIR;
    });
  } catch (e) {
    if (e !== REVERTIR) { fail++; console.log('  ✗ error inesperado:', e && e.message); }
  } finally {
    await knex.destroy().catch(() => undefined);
  }
  salir();
})();
