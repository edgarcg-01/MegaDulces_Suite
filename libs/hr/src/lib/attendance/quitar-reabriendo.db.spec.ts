import path from 'path';
import knexLib, { Knex } from 'knex';

/**
 * `[RH.29.6]` Quitar una incidencia de una semana YA CERRADA (opción A): se reabre la semana con el mismo justificante y
 * se anula, en UNA transacción. Lo que se defiende, contra la base:
 *   · sin justificante, o si la semana no está cerrada, no pasa nada;
 *   · si quitarla se rechaza (sin permiso de calificar), la semana NO queda reabierta (todo o nada);
 *   · con permiso: el cierre queda reabierto con el justificante, la incidencia anulada con él, y las dos cosas en la bitácora.
 * El `tk` de prueba envuelve cada llamada en un SAVEPOINT, como la transacción real de cada request.
 * Sin `HR_DB_TEST_URL` se declara NO MEDIDO. ⚠️ Nunca apuntar a producción.
 */
const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const mig = (n: string) => require(path.resolve(__dirname, '../../../../../database/migrations-newdb', `${n}.js`));
const FASE = [
  '20261007100000_hr_relojes_y_checadas', '20261007110000_hr_horarios_y_alertas', '20261007304401_hr_incidencias_y_cierres',
  '20261008094812_hr_agente_corridas', '20261008094813_hr_ordenes_quien', '20261012151620_hr_secciones_por_ficha',
  '20261109110836_hr_person_schedules_varios_horarios',
];

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.29.6] NO MEDIDO: sin HR_DB_TEST_URL no se prueba quitar de una semana cerrada contra la base.');

suite('[RH.29.6] quitar de una semana cerrada: reabre y quita, todo o nada', () => {
  it('reabre con el justificante, anula, deja bitácora; sin permiso no reabre nada', async () => {
    const { HrAttendanceReportService } = await import('./attendance-report.service');
    const { HrAttendanceIncidentsService } = await import('./attendance-incidents.service');
    const { HrAttendanceClosuresService } = await import('./attendance-closures.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    const fallo = async (fn: () => Promise<unknown>): Promise<string> => {
      try { await fn(); return 'sin error'; } catch (e) {
        const x = e as { status?: number; getStatus?: () => number; code?: string };
        return String(x.getStatus?.() ?? x.status ?? x.code ?? 'error');
      }
    };
    try {
      await knex.transaction(async (trx) => {
        const aplicadas = new Set((await trx.raw('SELECT name FROM public.knex_migrations')).rows.map((x: { name: string }) => x.name.replace(/\.js$/, '')));
        for (const m of FASE) if (!aplicadas.has(m)) await mig(m).up(trx);
        // [RH.26.4] El lector de asistencia lee la vista de la fecha real.
        if (!(await trx.raw(`SELECT to_regclass('hr.v_attendance_logs_real') AS v`)).rows[0].v) await mig('20261210163534_rh26_4_fecha_real_de_checadas').up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        const actor = { tenantId: TENANT, userId: '11111111-0000-0000-0000-00000000000a', username: 'rh_a' };
        const ctx = { get: () => actor, requireTenantId: () => TENANT };
        const tk = {
          global: trx,
          run: async (_t: string, cb: (t: Knex.Transaction) => Promise<unknown>) => {
            await trx.raw('SAVEPOINT req');
            try { const out = await cb(trx); await trx.raw('RELEASE SAVEPOINT req'); return out; } catch (e) { await trx.raw('ROLLBACK TO SAVEPOINT req'); throw e; }
          },
        };
        const report = new HrAttendanceReportService(tk as never, ctx as never);
        const incidents = new HrAttendanceIncidentsService(tk as never, ctx as never);
        const closures = new HrAttendanceClosuresService(tk as never, ctx as never, report, incidents);
        const califica = { puedeCalificar: true, puedeAuditar: false };
        const captura = { puedeCalificar: false, puedeAuditar: false };

        const site = `rh-qr-${Date.now()}`;
        await trx('hr.attendance_sites').insert({ tenant_id: TENANT, code: site, name: 'Prueba quitar reabriendo', warehouse_code: '01' });
        await trx('hr.attendance_devices').insert({ tenant_id: TENANT, serial_number: `RH-QR-${Date.now()}`, site_code: site });

        const vac = await incidents.capturar({ site_code: site, person_code: '15', incident_type: 'vacaciones', date_from: '2026-09-14', note: 'se capturó por error' }, califica);
        const otra = await incidents.capturar({ site_code: site, person_code: '16', incident_type: 'vacaciones', date_from: '2026-09-15', note: 'esta sí' }, califica);
        r['sinMotivo'] = await fallo(() => closures.quitarReabriendo(vac.id, '   ', califica));
        r['noCerrada'] = await fallo(() => closures.quitarReabriendo(vac.id, 'sí vino a trabajar', califica));

        const cierre = await closures.cerrar({ site_code: site, period_start: '2026-09-10' }) as { id: string };
        r['cerrada'] = (await trx('hr.attendance_incidents').where({ id: vac.id }).first('status'))?.status;
        // Sólo «Quitar» (sin reabrir) sigue respondiendo como siempre: semana cerrada.
        r['quitarNormal'] = await fallo(() => incidents.paso(vac.id, 'anular', 'sí vino a trabajar', califica));

        // ⛔ Sin permiso de calificar: se rechaza el quitar y la semana NO queda reabierta.
        r['sinPermiso'] = await fallo(() => closures.quitarReabriendo(vac.id, 'sí vino a trabajar', captura));
        r['sigueCerrada'] = (await trx('hr.attendance_closures').where({ id: cierre.id }).first('reopened_at'))?.reopened_at === null;
        r['sigueCerradaInc'] = (await trx('hr.attendance_incidents').where({ id: vac.id }).first('status'))?.status;

        const res = await closures.quitarReabriendo(vac.id, '  sí vino a trabajar  ', califica);
        r['respuesta'] = [res.incidencia.status, res.reabiertas];
        const c = await trx('hr.attendance_closures').where({ id: cierre.id }).first('reopened_at', 'reopen_reason', 'reopened_by_name');
        r['cierre'] = [c?.reopened_at !== null, c?.reopen_reason, c?.reopened_by_name];
        const i = await trx('hr.attendance_incidents').where({ id: vac.id }).first('status', 'void_reason', 'voided_by_name');
        r['incidencia'] = [i?.status, i?.void_reason, i?.voided_by_name];
        r['otraVuelveACalificada'] = (await trx('hr.attendance_incidents').where({ id: otra.id }).first('status'))?.status;
        r['bitacora'] = (await trx('hr.attendance_incident_log').where({ incident_id: vac.id }).select('action')).map((x: { action: string }) => x.action).sort();
        r['otraVez'] = await fallo(() => closures.quitarReabriendo(vac.id, 'sí vino a trabajar', califica));
        throw ROLLBACK;
      });
    } catch (e) { if (e !== ROLLBACK) throw e; } finally { await knex.destroy(); }

    expect(r['sinMotivo']).toBe('400');
    expect(r['noCerrada']).toBe('409');
    expect(r['cerrada']).toBe('cerrada');
    expect(r['quitarNormal']).toBe('409');
    expect(r['sinPermiso']).toBe('403');
    expect(r['sigueCerrada']).toBe(true);
    expect(r['sigueCerradaInc']).toBe('cerrada');
    expect(r['respuesta']).toEqual(['anulada', [{ desde: '2026-09-10', hasta: '2026-09-16' }]]);
    expect(r['cierre']).toEqual([true, 'Para quitar una incidencia: sí vino a trabajar', 'rh_a']);
    expect(r['incidencia']).toEqual(['anulada', 'sí vino a trabajar', 'rh_a']);
    expect(r['otraVuelveACalificada']).toBe('calificada');
    // acted_at es la hora de la transacción (la prueba corre en una sola): se compara el conjunto, no el orden.
    expect(r['bitacora']).toEqual(['anulada', 'cerrada', 'creada', 'reabierta']);
    expect(r['otraVez']).toBe('409');
  }, 120_000);
});
