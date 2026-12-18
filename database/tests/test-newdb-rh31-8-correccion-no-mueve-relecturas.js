#!/usr/bin/env node
'use strict';
/**
 * `[RH.31.8]` La corrección de fecha (RH.26.4) no corre lo que sólo llegó tarde por una caída (la relectura de RH.31.1).
 * Contra una base real, dentro de una transacción que se deshace, con 20261210163534 y 20261217112847 aplicadas ahí.
 *   · relectura DESPUÉS de encender la corrección (un lote que abarca más de 30 min, 3 con ≈ 1 día de atraso) → no se corre;
 *   · reloj con la fecha corrida DESPUÉS de encenderla (avisa cada checada: lotes de una) → se sigue corriendo;
 *   · la misma relectura llegada ANTES de encenderla (la historia de Catedral) → se corre como siempre.
 * PRUEBA NEGATIVA: con el `down`, la relectura posterior vuelve a correrse (si no, la prueba no mide la migración).
 */
const path = require('path');
try { require('dotenv').config({ path: path.resolve(__dirname, '..', '..', '.env'), quiet: true }); } catch { /* opcional */ }
require('./_lib/assert-safe-target').assertSafeTarget('test-newdb-rh31-8-correccion-no-mueve-relecturas');

const T = '00000000-0000-0000-0000-00000000d01c';
const RH264 = require('../migrations-newdb/20261210163534_rh26_4_fecha_real_de_checadas.js');
const MIG = require('../migrations-newdb/20261217112847_rh31_correccion_fecha_no_mueve_relecturas.js');
let pass = 0, fail = 0, nm = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓', m); } else { fail++; console.log('  ✗', m); } };
const noMedido = (m) => { nm++; console.log('  ·  NO MEDIDO —', m); };
const salir = () => { console.log(`\n  ${pass} ✓ · ${fail} ✗ · ${nm} no medido`); process.exit(fail ? 1 : (pass ? 0 : 2)); };

/** Las columnas que lee la vista de RH.26.4 (y esta migración). */
const COLUMNAS_LOGS = ["tenant_id", "device_id", "device_user_id", "device_uid", "verify_mode", "verify_label", "punch_type", "punch_label",
  "work_code", "employee_id", "imported_at", "user_id", "source", "punched_at", "punched_local"];
const MIN = 60 * 1000, HORA = 60 * MIN, DIA = 24 * HORA;
/** Una checada grabada en `grabada` (UTC) que llegó en `llegada` (UTC). México es UTC−6. */
const checada = (dev, codigo, grabada, llegada) => {
  const at = new Date(grabada);
  return { tenant_id: T, device_id: dev, device_user_id: codigo, punched_at: at.toISOString(),
    punched_local: new Date(at.getTime() - 6 * HORA).toISOString().slice(0, 19).replace('T', ' '),
    imported_at: new Date(llegada).toISOString(), source: 'agente' };
};

(async () => {
  const knex = require('knex')(require('../knexfile-newdb.js').development);
  const REVERTIR = new Error('revertir');
  try { await knex.raw('SELECT 1'); } catch (e) { noMedido(`sin base: ${e.message}`); await knex.destroy().catch(() => undefined); return salir(); }
  try {
    await knex.transaction(async (trx) => {
      if (!(await trx.raw(`SELECT to_regclass('hr.attendance_logs') t`)).rows[0].t) { noMedido('la base no tiene hr.attendance_logs'); throw REVERTIR; }
      // Una base atrasada (p. ej. el Docker local con migraciones de septiembre) no mide nada: se declara, no es un ✗.
      const faltan = (await trx.raw(`SELECT c FROM unnest(?::text[]) c WHERE NOT EXISTS (
          SELECT 1 FROM information_schema.columns i WHERE i.table_schema = 'hr' AND i.table_name = 'attendance_logs' AND i.column_name = c)`,
        [COLUMNAS_LOGS])).rows.map((r) => r.c);
      if (faltan.length) { noMedido(`a hr.attendance_logs le faltan columnas de migraciones previas: ${faltan.join(", ")}`); throw REVERTIR; }
      if (!(await trx.raw(`SELECT to_regclass('hr.attendance_sites') s`)).rows[0].s) { noMedido("la base no tiene hr.attendance_sites"); throw REVERTIR; }
      await RH264.up(trx);
      await MIG.up(trx);
      await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [T]);
      const sitio = (await trx.raw(`SELECT code FROM hr.attendance_sites WHERE tenant_id = ? LIMIT 1`, [T])).rows[0]?.code ?? null;
      const reloj = async (serie) => (await trx('hr.attendance_devices')
        .insert({ tenant_id: T, serial_number: serie, label: `Prueba ${serie}`, ...(sitio ? { site_code: sitio } : {}) }).returning(['id']))[0].id;
      const caida = await reloj('RH318-CAIDA'), corrida = await reloj('RH318-CORRIDA'), vieja = await reloj('RH318-VIEJA');
      for (const dev of [caida, corrida, vieja]) {
        await trx('hr.attendance_date_fixes').insert({ tenant_id: T, device_id: dev, reason: 'prueba RH.31.8', created_by_name: 'prueba' });
      }
      const encendida = new Date((await trx.raw(`SELECT now() AS t`)).rows[0].t).getTime();

      // Caída de ≈ 24 h DESPUÉS de encender: el lector relee en UN lote (misma llegada) lo de la víspera.
      const vuelve = encendida + 30 * DIA;
      const relectura = (dev, pref, llegada) => [
        checada(dev, `${pref}1`, llegada - DIA + 5 * MIN, llegada), checada(dev, `${pref}2`, llegada - DIA + 3 * MIN, llegada),
        checada(dev, `${pref}3`, llegada - DIA + 1 * MIN, llegada), checada(dev, `${pref}4`, llegada - DIA + 9 * HORA, llegada),
      ];
      // Reloj con la fecha 1 día atrás DESPUÉS de encender: avisa cada checada (una por lote, llegadas distintas).
      const vivo = (i) => checada(corrida, `V${i}`, vuelve - DIA + i * MIN, vuelve + i * MIN + 30 * 1000);
      // La misma relectura, llegada ANTES de encender (como la historia de Catedral).
      await trx('hr.attendance_logs').insert([
        ...relectura(caida, 'R', vuelve), vivo(1), vivo(2), vivo(3), ...relectura(vieja, 'H', encendida - 10 * DIA),
      ]);

      const k = async (dev) => new Map((await trx.raw(`SELECT device_user_id c, date_shift_days k FROM hr.v_attendance_logs_real WHERE device_id = ?`, [dev]))
        .rows.map((r) => [r.c, Number(r.k)]));
      let m = await k(caida);
      ok(['R1', 'R2', 'R3', 'R4'].every((c) => m.get(c) === 0), `relectura tras encender: no se corre (${JSON.stringify([...m])})`);
      m = await k(corrida);
      ok(['V1', 'V2', 'V3'].every((c) => m.get(c) === 1), `fecha corrida tras encender, en vivo: se corre +1 (${JSON.stringify([...m])})`);
      m = await k(vieja);
      ok(['H1', 'H2', 'H3'].every((c) => m.get(c) === 1) && m.get('H4') === 0, `la historia (llegó antes de encender): igual que RH.26.4 (${JSON.stringify([...m])})`);
      const total = Number((await trx.raw(`SELECT count(*)::int n FROM hr.v_attendance_logs_real WHERE device_id IN (?, ?, ?)`, [caida, corrida, vieja])).rows[0].n);
      ok(total === 11, `ni se pierde ni se duplica una checada: 11 en la tabla, ${total} en la vista`);

      // PRUEBA NEGATIVA: con el down (la regla de RH.26.4), la relectura posterior SÍ se corre.
      await MIG.down(trx);
      m = await k(caida);
      ok(['R1', 'R2', 'R3'].every((c) => m.get(c) === 1), `PRUEBA NEGATIVA: con el down, la relectura vuelve a correrse (${JSON.stringify([...m])})`);
      throw REVERTIR;
    });
  } catch (e) {
    if (e !== REVERTIR) { fail++; console.log('  ✗ error:', e.message); }
  } finally { await knex.destroy().catch(() => undefined); }
  salir();
})();
