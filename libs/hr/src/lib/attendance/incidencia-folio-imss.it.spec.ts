/**
 * `[NE.4.3]` — **El folio del IMSS de una incapacidad, contra Postgres real** (ley 6: un endpoint que
 * escribe no está probado hasta que corrió contra una base real, con el rol de la app y con lo que manda
 * la pantalla). Corre `HrAttendanceIncidentsService` de verdad, cada llamada como `app_runtime` y con su
 * tenant, dentro de UNA transacción que se revierte: no deja nada.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL (el job de integración del CI la fija); nunca
 * contra prod. ⛔ Nada de datos reales: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { HrAttendanceIncidentsService } from './attendance-incidents.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const { medir, URL } = baseRealDisponible('el folio del IMSS no se prueba contra la base', '[NE.4.3]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const QUIEN = '00000000-0000-0000-0000-0000000004e3';
const SITIO = 'prueba-ne43';
/** Las de la fase RH que crean la tabla de incidencias (las mismas que `attendance-logic.service.db.spec.ts`), si la base viene vacía. */
const BASE_RH = [
  '20261007100000_hr_relojes_y_checadas', '20261007110000_hr_horarios_y_alertas', '20261007304401_hr_incidencias_y_cierres',
  '20261008094812_hr_agente_corridas', '20261008094813_hr_ordenes_quien', '20261119093204_hr_horario_distinto_salida_y_comida',
];
const MIG = '20261217092523_ne43a_folio_imss_de_la_incapacidad';
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };
const ACTOR = { puedeCalificar: true, puedeAuditar: false };

suite('[NE.4.3] el folio del IMSS de una incapacidad (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: HrAttendanceIncidentsService;
  const captura = (o: Record<string, unknown>) => svc.capturar(
    { site_code: SITIO, person_code: '71', incident_type: 'incapacidad', date_from: '2027-03-01', date_to: '2027-03-03', note: 'Prueba', ...o }, ACTOR);
  const bitacora = (id: string) => trx('hr.attendance_incident_log').where({ incident_id: id }).orderBy('acted_at').select('action', 'detail');

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Lo mínimo que la base necesita si no viene de las migraciones (una base vacía en local).
    await trx.raw(`DO $$ BEGIN CREATE ROLE app_runtime; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    for (const s of ['hr', 'identity']) {
      await trx.raw(`CREATE SCHEMA IF NOT EXISTS ${s}`);
      await trx.raw(`GRANT USAGE ON SCHEMA ${s} TO app_runtime`);
    }
    await trx.raw(`CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
                     $fn$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $fn$`).catch(() => undefined);
    if (!(await trx.raw(`SELECT to_regclass('identity.users') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE identity.users (id uuid PRIMARY KEY, tenant_id uuid NOT NULL, nombre text, deleted_at timestamptz)`);
    }
    await trx.raw(`GRANT SELECT ON identity.users TO app_runtime`);
    if (!(await trx.raw(`SELECT to_regclass('hr.attendance_incidents') AS t`)).rows[0].t) {
      for (const n of BASE_RH) await mig(n).up(trx);
    }
    await mig(MIG).up(trx);
    await trx('hr.attendance_sites').insert({ tenant_id: M, code: SITIO, name: 'Sitio de prueba' }).onConflict(['tenant_id', 'code']).ignore();

    // `tk.run`: un SAVEPOINT por llamada, con el rol de la app y el tenant, como en prod.
    const tk = {
      run: <T>(tenant: string, fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenant]);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        return r;
      }),
    };
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: QUIEN, username: 'prueba' }) };
    svc = new HrAttendanceIncidentsService(tk as never, ctx as never);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('⭐ la captura guarda el folio tal como lo guarda NomiPAQ, aunque llegue con espacios y minúsculas', async () => {
    const r = await captura({ imss_folio: 'ab-123 456', imss_case: 'inicial' });
    expect(r).toMatchObject({ imss_folio: 'AB123456', imss_case: 'inicial', status: 'calificada' });
  });

  it('⭐ sin folio también se captura; después se completa, queda en la bitácora y repetirlo no cambia nada', async () => {
    const r = await captura({ person_code: '72' });
    expect(r).toMatchObject({ imss_folio: null, imss_case: null });
    const c = await svc.completarFolio(r.id, { imss_folio: 'XY000123', imss_case: 'subsecuente' });
    expect(c).toMatchObject({ imss_folio: 'XY000123', imss_case: 'subsecuente' });
    expect((await bitacora(r.id)).map((b) => b.action)).toEqual(['creada', 'editada']);
    await svc.completarFolio(r.id, { imss_folio: 'xy000123', imss_case: 'subsecuente' });
    expect(await bitacora(r.id)).toHaveLength(2);
    const corregido = await svc.completarFolio(r.id, { imss_folio: 'XY000124', imss_case: 'subsecuente' });
    expect(corregido.imss_folio).toBe('XY000124');
    expect((await bitacora(r.id)).at(-1)?.detail).toMatch(/antes XY000123/);
  });

  it('⛔ no acepta un folio sin forma, sin caso, vacío, en vacaciones ni en una anulada', async () => {
    const r = await captura({ person_code: '73' });
    await expect(svc.completarFolio(r.id, { imss_folio: 'AB12', imss_case: 'inicial' })).rejects.toThrow(/dos letras y seis/);
    await expect(svc.completarFolio(r.id, { imss_folio: 'AB123456' })).rejects.toThrow(/inicial o una subsecuente/);
    await expect(svc.completarFolio(r.id, {})).rejects.toThrow(/Escribe el folio/);
    await expect(captura({ person_code: '74', incident_type: 'vacaciones', imss_folio: 'AB123456', imss_case: 'inicial' })).rejects.toThrow(/sólo va/);
    await svc.paso(r.id, 'anular', 'Prueba de anulada', ACTOR);
    await expect(svc.completarFolio(r.id, { imss_folio: 'AB123456', imss_case: 'inicial' })).rejects.toThrow(/anulada/);
  });

  it('⛔ la base misma rechaza un folio sin forma, aunque lo escriba la app sin pasar por la validación', async () => {
    const r = await captura({ person_code: '75' });
    const tk = (svc as unknown as { tk: { run: <T>(t: string, fn: (x: Knex.Transaction) => Promise<T>) => Promise<T> } }).tk;
    await expect(tk.run(M, (t) => t('hr.attendance_incidents').where({ id: r.id }).update({ imss_folio: 'ab12', imss_case: 'inicial' })))
      .rejects.toThrow(/attendance_incidents_imss_ck/);
  });
});
