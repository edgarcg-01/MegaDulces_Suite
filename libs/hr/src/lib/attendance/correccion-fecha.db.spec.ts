/**
 * `[RH.26.4]` Corregir la fecha de un reloj, contra una base REAL y con el rol de la app (`app_runtime`, no
 * superusuario): lo que escribe no está probado hasta ejercerse contra la base (ley 6), y con el payload que manda la
 * pantalla (`{ reason }`, `rh.service.ts`).
 *
 * Lo que se mide:
 *   · un reloj sin corrección: `estado()` lo dice con `correccionFecha: null` y la asistencia lee la fecha del reloj;
 *   · encender sin motivo → 400; con motivo → la asistencia (`diasPorPersona`) lee el día REAL y `estado()` dice cuántas
 *     checadas mueve y cuántos días;
 *   · encender otra vez → 409; reloj que no existe → 404;
 *   · deshacer (anular con motivo) → la asistencia vuelve a la fecha del reloj, `estado()` la da por anulada con quién
 *     y por qué; deshacer otra vez → 409.
 *
 * Todo corre en UNA transacción que se revierte. Sin `HR_DB_TEST_URL` (o si apunta a producción) se salta y lo dice.
 */
import path from 'path';
import knexLib, { Knex } from 'knex';

const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const RAIZ = path.resolve(__dirname, '../../../../..');
const MIG = '20261210163534_rh26_4_fecha_real_de_checadas';

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.26.4] NO MEDIDO: sin HR_DB_TEST_URL no se prueba la corrección de fecha contra la base.');

suite('[RH.26.4] corregir la fecha de un reloj, contra la base y con el rol de la app', () => {
  it('encender, leer el día real, deshacer y volver a la fecha del reloj', async () => {
    const { HrAttendanceDevicesService } = await import('./attendance-devices.service');
    const reader = await import('./attendance-reader');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        const aplicada = (await trx.raw(`SELECT to_regclass('hr.v_attendance_logs_real') IS NOT NULL AS hay`)).rows[0].hay;
        if (!aplicada) await require(path.join(RAIZ, 'database/migrations-newdb', `${MIG}.js`)).up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);

        const sello = String(Date.now()).slice(-7);
        const SITIO = `rh264-${sello}`;
        const SERIE = `RH264API${sello}`;
        await trx('hr.attendance_sites').insert({ tenant_id: TENANT, code: SITIO, name: 'Plaza RH264', warehouse_code: '03' });
        await trx('hr.attendance_devices').insert({ tenant_id: TENANT, serial_number: SERIE, site_code: SITIO, label: 'Reloj RH264', is_active: true });
        const dev = String((await trx('hr.attendance_devices').where({ serial_number: SERIE }).first('id')).id);
        // El reloj grabó el 2026-11-28 (México) y llegó dos días después: la persona checó el 30.
        const DOS_DIAS = 2 * 86400_000 + 60_000;
        // Una persona, tres checadas de un día (entrada, comida, salida): un renglón persona-día.
        const filas = ['08:00', '13:00', '17:00'].map((h) => {
          const at = new Date(`2026-11-28T${h}:00-06:00`);
          return { tenant_id: TENANT, device_id: dev, device_user_id: '90', punched_at: at, punched_local: `2026-11-28 ${h}:00`,
            imported_at: new Date(at.getTime() + DOS_DIAS), source: 'agente' };
        });
        await trx('hr.attendance_logs').insert(filas);

        // De aquí en adelante, con el rol de la app (ley 8: nunca probar como superusuario).
        await trx.raw('SET LOCAL ROLE app_runtime');
        const tk = { run: async (tt: string, cb: (x: Knex.Transaction) => Promise<unknown>) => { await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tt]); return cb(trx); } };
        const tenantCtx = { requireTenantId: () => TENANT, get: () => ({ userId: null, username: 'rh.prueba' }) };
        const svc = new HrAttendanceDevicesService(tk as never, tenantCtx as never, {} as never);
        const suyo = async () => ((await svc.estado()) as Array<{ serie: string; correccionFecha?: unknown }>).find((x) => x.serie === SERIE);
        const dias = async () => (await reader.diasPorPersona(trx, SITIO, '2026-11-27', '2026-12-01')).map((d) => d.fecha).sort();
        const codigo = async (fn: () => Promise<unknown>) => {
          await trx.raw('SAVEPOINT p');
          try { await fn(); await trx.raw('RELEASE SAVEPOINT p'); return 'sin error'; } catch (e) {
            await trx.raw('ROLLBACK TO SAVEPOINT p');
            return String((e as { getStatus?: () => number }).getStatus?.() ?? (e as Error).message);
          }
        };

        r['antes'] = (await suyo())?.correccionFecha;
        r['diasAntes'] = await dias();
        r['sinMotivo'] = await codigo(() => svc.encenderCorreccionFecha(SERIE, 'ya'));
        r['noExiste'] = await codigo(() => svc.encenderCorreccionFecha('NO-EXISTE', 'perdió la fecha'));
        r['encender'] = await svc.encenderCorreccionFecha(SERIE, 'El reloj perdió la fecha dos días');
        r['otraVez'] = await codigo(() => svc.encenderCorreccionFecha(SERIE, 'otra vez lo mismo'));
        const encendida = (await suyo())?.correccionFecha as { activa: boolean; por: string; tramos: Array<{ dias: number; checadas: number; desde: string }> };
        r['encendida'] = [encendida?.activa, encendida?.por, JSON.stringify(encendida?.tramos)];
        r['diasCon'] = await dias();
        r['deshacerSinMotivo'] = await codigo(() => svc.anularCorreccionFecha(SERIE, ''));
        r['deshacer'] = await svc.anularCorreccionFecha(SERIE, 'Se revisó: no hacía falta');
        r['deshacerOtraVez'] = await codigo(() => svc.anularCorreccionFecha(SERIE, 'otra vez lo mismo'));
        const anulada = (await suyo())?.correccionFecha as { activa: boolean; anuladaPor?: string; motivoAnulacion?: string; tramos: unknown[] };
        r['anulada'] = [anulada?.activa, anulada?.anuladaPor, anulada?.motivoAnulacion, anulada?.tramos.length];
        r['diasDespues'] = await dias();
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    } finally {
      await knex.destroy();
    }

    expect(r['antes']).toBeNull();
    expect(r['diasAntes']).toEqual(['2026-11-28']);
    expect(r['sinMotivo']).toBe('400');
    expect(r['noExiste']).toBe('404');
    expect(r['encender']).toEqual({ ok: true });
    expect(r['otraVez']).toBe('409');
    expect(r['encendida']).toEqual([true, 'rh.prueba', JSON.stringify([{ dias: 2, checadas: 3, desde: '2026-11-28', hasta: '2026-11-28' }])]);
    expect(r['diasCon']).toEqual(['2026-11-30']);
    expect(r['deshacerSinMotivo']).toBe('400');
    expect(r['deshacer']).toEqual({ ok: true });
    expect(r['deshacerOtraVez']).toBe('409');
    expect(r['anulada']).toEqual([false, 'rh.prueba', 'Se revisó: no hacía falta', 0]);
    expect(r['diasDespues']).toEqual(['2026-11-28']);
  }, 60_000);
});
