import knexLib, { type Knex } from 'knex';
import * as path from 'node:path';

/**
 * `[RH.29.5]` El historial del saldo de horas extra, contra la base: un ajuste quitado deja de contar en el saldo y
 * aparece en `ajustesQuitados` con quién lo quitó, cuándo y por qué; uno vigente no aparece ahí; y lo de otra
 * persona no se le mezcla. Se corre con `HR_DB_TEST_URL` (nunca prod), todo en una transacción que se deshace.
 */
const URL = process.env['HR_DB_TEST_URL'];
const TENANT = '00000000-0000-0000-0000-00000000d01c';
const ROLLBACK = new Error('rollback-intencional');
const RAIZ = path.resolve(__dirname, '../../../../..');
const mig = (n: string) => require(path.join(RAIZ, 'database/migrations-newdb', `${n}.js`));
const FASE = [
  '20261007100000_hr_relojes_y_checadas', '20261007110000_hr_horarios_y_alertas', '20261007304401_hr_incidencias_y_cierres',
  '20261008094812_hr_agente_corridas', '20261008094813_hr_ordenes_quien', '20261012122707_hr_horas_extra_ajustes',
  '20261012151620_hr_secciones_por_ficha',
];

const suite = URL && !/prod|railway|\.222:5434/i.test(URL) ? describe : describe.skip;
if (!URL) console.warn('[RH.29.5] NO MEDIDO: sin HR_DB_TEST_URL no se prueba el historial del saldo contra la base.');

suite('[RH.29.5] historial del saldo de horas extra, contra la base', () => {
  it('lo quitado sale del saldo y entra al historial con quién, cuándo y por qué', async () => {
    const { HrAttendanceReportService } = await import('./attendance-report.service');
    const knex: Knex = knexLib({ client: 'pg', connection: URL, pool: { min: 0, max: 1 } });
    const r: Record<string, unknown> = {};
    try {
      await knex.transaction(async (trx) => {
        const aplicadas = new Set((await trx.raw('SELECT name FROM public.knex_migrations')).rows.map((x: { name: string }) => x.name.replace(/\.js$/, '')));
        for (const m of FASE) if (!aplicadas.has(m)) await mig(m).up(trx);
        await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [TENANT]);
        const ctx = { get: () => ({ tenantId: TENANT, userId: null, username: 'rh_prueba' }), requireTenantId: () => TENANT };
        const tk = { run: async (_t: string, cb: (t: Knex.Transaction) => Promise<unknown>) => cb(trx) };
        const ot = new HrAttendanceReportService(tk as never, ctx as never);

        const site = `rh-hq-${Date.now()}`;
        await trx('hr.attendance_sites').insert({ tenant_id: TENANT, code: site, name: 'Prueba historial saldo', warehouse_code: '01' });
        const [dev] = await trx('hr.attendance_devices').insert({ tenant_id: TENANT, serial_number: `RH-HQ-${Date.now()}`, site_code: site }).returning('id');
        const deviceId = typeof dev === 'object' ? dev.id : dev;
        const logs: Array<Record<string, unknown>> = [];
        for (const codigo of ['21', '22']) {
          for (let i = 0; i < 6; i++) {
            const f = new Date(Date.parse('2026-09-28T12:00:00Z') + i * 86400000).toISOString().slice(0, 10);
            for (const h of ['08:00', '13:00', '14:00', '18:00']) {
              logs.push({ tenant_id: TENANT, device_id: deviceId, device_user_id: codigo, punched_local: `${f} ${h}:00`, punched_at: `${f}T${h}:00-06:00`, source: 'manual' });
            }
          }
        }
        await trx('hr.attendance_logs').insert(logs);

        const vigente = await ot.crearAjusteHorasExtra({ site_code: site, person_code: '21', minutes: 120, reason: 'saldo que traía de antes', effective_date: '2026-09-28' });
        const quitado = await ot.crearAjusteHorasExtra({ site_code: site, person_code: '21', minutes: 300, reason: 'se capturó de más', effective_date: '2026-09-29' });
        const ajeno = await ot.crearAjusteHorasExtra({ site_code: site, person_code: '22', minutes: 60, reason: 'de otra persona', effective_date: '2026-09-29' });
        await ot.anularAjusteHorasExtra(quitado.id, 'eran 2 horas, no 5');
        await ot.anularAjusteHorasExtra(ajeno.id, 'tampoco aplicaba');

        const b = await ot.bancoHorasExtra({ site_code: site, date_to: '2026-10-03' });
        const p21 = b.personas.find((x) => x.codigo === '21');
        const p22 = b.personas.find((x) => x.codigo === '22');
        r['ajustes21'] = p21?.ajustes.map((a) => a.id);
        r['ajustesMin21'] = p21?.ajustesMin;
        r['quitados21'] = p21?.ajustesQuitados?.map((a) => [a.id, a.minutos, a.motivo, a.quitadoPor, a.motivoQuitado, !!a.quitadoEn]);
        r['quitados22'] = p22?.ajustesQuitados?.map((a) => a.id);
        r['ids'] = { vigente: vigente.id, quitado: quitado.id, ajeno: ajeno.id };
        // Una persona sin nada quitado trae la lista vacía (≠ undefined, que es «API anterior»).
        const solo = await ot.bancoHorasExtra({ site_code: site, date_to: '2026-10-03', person_code: '22' });
        r['solo22'] = solo.personas.map((x) => x.ajustesQuitados?.length);
        throw ROLLBACK;
      });
    } catch (e) { if (e !== ROLLBACK) throw e; } finally { await knex.destroy(); }

    const ids = r['ids'] as { vigente: string; quitado: string; ajeno: string };
    expect(r['ajustes21']).toEqual([ids.vigente]);
    expect(r['ajustesMin21']).toBe(120);
    expect(r['quitados21']).toEqual([[ids.quitado, 300, 'se capturó de más', 'rh_prueba', 'eran 2 horas, no 5', true]]);
    expect(r['quitados22']).toEqual([ids.ajeno]);
    expect(r['solo22']).toEqual([1]);
  }, 120_000);
});
