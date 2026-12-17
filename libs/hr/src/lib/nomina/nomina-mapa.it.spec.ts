/**
 * `[NE.4.2]` — **RH confirma o corrige el mapa de claves de NomiPAQ, contra Postgres real** (ley 6: un
 * endpoint que escribe no está probado hasta que corrió contra una base real, con el rol de la app y
 * con lo que manda la pantalla). Corre `HrNominaMapaService` de verdad, cada llamada como
 * `app_runtime` (con RLS forzada, los permisos por columna y el trigger que cuida lo firmado), dentro
 * de UNA transacción que se revierte: no deja nada.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL (el job de integración del CI la fija); nunca
 * contra prod. ⛔ Nada de datos reales: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { todayMx } from '@megadulces/platform-core';
import type { HrDecideReglaDto } from '@megadulces/contracts';
import { HrNominaMapaService } from './nomina-mapa.service';
import { diaAnterior } from './mapa-de-incidencias';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const { medir, URL } = baseRealDisponible('el mapa de claves de NomiPAQ no se prueba contra la base', '[NE.4.2]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const QUIEN = '00000000-0000-0000-0000-0000000004e2';
const MIGS = ['20261216102147_ne42_prenomina_sombra', '20261217082255_ne42b_el_mapa_de_incidencias_se_confirma'];
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };

suite('[NE.4.2] el mapa de claves de NomiPAQ (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: HrNominaMapaService;
  const HOY = todayMx();

  /** Lo que haría la pantalla: decide sobre lo que acaba de leer. */
  const vistaDe = async (suiteKind: string): Promise<HrDecideReglaDto['vista']> => {
    const r = (await svc.mapa()).reglas.find((x) => x.suiteKind === suiteKind);
    return r ? { nomipaqCode: r.nomipaqCode, estado: r.estado } : null;
  };
  const filas = (suiteKind: string) => trx('hr.payroll_incidence_map').where({ tenant_id: M, suite_kind: suiteKind })
    .orderBy('created_at').select('nomipaq_code', 'source', 'deleted_at', 'deleted_by', 'confirmed_by', 'note', 'ended_note',
      trx.raw(`to_char(valid_from,'YYYY-MM-DD') AS valid_from`), trx.raw(`to_char(valid_to,'YYYY-MM-DD') AS valid_to`));

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);

    // Lo mínimo que la base necesita si no viene de las migraciones (una base vacía en local).
    await trx.raw(`DO $$ BEGIN CREATE ROLE app_runtime; EXCEPTION WHEN duplicate_object THEN NULL; END $$`);
    for (const s of ['hr', 'identity', 'contpaqi_ods']) {
      await trx.raw(`CREATE SCHEMA IF NOT EXISTS ${s}`);
      await trx.raw(`GRANT USAGE ON SCHEMA ${s} TO app_runtime`);
    }
    await trx.raw(`CREATE OR REPLACE FUNCTION current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
                     $fn$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $fn$`).catch(() => undefined);
    if (!(await trx.raw(`SELECT to_regclass('identity.users') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE identity.users (id uuid PRIMARY KEY, tenant_id uuid NOT NULL, nombre text, deleted_at timestamptz)`);
      await trx.raw(`INSERT INTO identity.users (id, tenant_id, nombre) VALUES (?, ?, 'Persona De Prueba')`, [QUIEN, M]);
    }
    await trx.raw(`GRANT SELECT ON identity.users TO app_runtime`);
    // El testigo: la tarjeta de NomiPAQ. Sin `contpaqi_nom` la migración no crea la vista; se siembra una tabla con su forma.
    if (!(await trx.raw(`SELECT to_regclass('contpaqi_ods.v_nomipaq_incidencia') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE contpaqi_ods.v_nomipaq_incidencia (period_id int, period_type int, period_from date, period_to date,
                       employee_code text, incidence_date date, incidence_code text, incidence text, value numeric)`);
      for (const [c, n] of [['FINJ', 'Falta injustificada'], ['ENFG', 'Incapacidad general'], ['PSS', 'Permiso sin goce'], ['CAST', 'Castigo'], ['VAC', 'Vacaciones'], ['PCS', 'Permiso con goce']]) {
        await trx.raw(`INSERT INTO contpaqi_ods.v_nomipaq_incidencia VALUES (1, 5, '2026-12-05', '2026-12-11', '9001', '2026-12-08', ?, ?, 1)`, [c, n]);
      }
    }
    await trx.raw(`GRANT SELECT ON contpaqi_ods.v_nomipaq_incidencia TO app_runtime`);
    if (!(await trx.raw(`SELECT to_regclass('hr.payroll_incidence_map') AS t`)).rows[0].t) await mig(MIGS[0]).up(trx);
    await mig(MIGS[1]).up(trx);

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
    const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: QUIEN }) };
    svc = new HrNominaMapaService(tk as never, ctx as never);
    (svc as unknown as { logger: unknown }).logger = { log() {}, warn() {}, error() {} };
  }, 60_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('lee el mapa como lo ve RH: propuestas, tipos sin regla y las claves que se han tecleado', async () => {
    const m = await svc.mapa();
    expect(m.reglas.find((r) => r.suiteKind === 'incapacidad')).toMatchObject({ nomipaqCode: 'ENFG', estado: 'propuesto', nombreTipo: 'Incapacidad', nombreClave: 'Incapacidad general', notaDeRh: false, enNomipaq: true, cambiaManana: false });
    expect(m.reglas.find((r) => r.suiteKind === 'descanso')).toMatchObject({ nomipaqCode: null, nombreClave: null });
    expect(m.sinRegla.map((s) => s.suiteKind)).toContain('amonestacion');
    expect(m.claves.map((c) => c.clave)).toEqual(expect.arrayContaining(['FINJ', 'CAST']));
    expect(m.propuestos + m.confirmados).toBe(m.reglas.length);
  });

  it('⛔ no decide sobre algo distinto de lo que la pantalla mostró, ni con una clave que nunca se tecleó', async () => {
    await expect(svc.decide({ suiteKind: 'incapacidad', nomipaqCode: 'ENFG', vista: { nomipaqCode: 'VAC', estado: 'propuesto' } })).rejects.toThrow(/cambió/);
    await expect(svc.decide({ suiteKind: 'incapacidad', nomipaqCode: 'ZZZ', nota: 'motivo largo', vista: await vistaDe('incapacidad') })).rejects.toThrow(/nunca se ha tecleado/);
    await expect(svc.decide({ suiteKind: 'no_existe', nomipaqCode: 'FINJ', vista: null })).rejects.toThrow(/no es un tipo/);
    expect((await filas('incapacidad')).map((f) => f.source)).toEqual(['propuesto']);
  });

  it('⭐ confirmar firma la propuesta, conserva su fecha y repetirlo no duplica', async () => {
    const r = await svc.decide({ suiteKind: 'incapacidad', nomipaqCode: 'ENFG', vista: await vistaDe('incapacidad') });
    expect(r.accion).toBe('confirmar');
    expect(r.regla).toMatchObject({ estado: 'confirmado', nomipaqCode: 'ENFG', confirmadoEl: HOY });
    const otra = await svc.decide({ suiteKind: 'incapacidad', nomipaqCode: 'ENFG', vista: await vistaDe('incapacidad') });
    expect(otra.accion).toBe('sin_cambio');
    const f = await filas('incapacidad');
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ source: 'confirmado', confirmed_by: QUIEN, valid_to: null });
  });

  it('⭐ corregir una propuesta la retira con firma y la firmada empieza en la MISMA fecha', async () => {
    const antes = (await filas('falta_injustificada'))[0];
    const r = await svc.decide({ suiteKind: 'falta_injustificada', nomipaqCode: 'PSS', nota: 'Prueba: RH la teclea como permiso', vista: await vistaDe('falta_injustificada') });
    expect(r.accion).toBe('corregir_propuesta');
    expect(r.regla).toMatchObject({ notaDeRh: true, cambiaManana: false });
    const f = await filas('falta_injustificada');
    expect(f).toHaveLength(2);
    expect(f[0]).toMatchObject({ source: 'propuesto', nomipaq_code: 'FINJ', deleted_by: QUIEN });
    expect(f[0].deleted_at).not.toBeNull();
    expect(f[1]).toMatchObject({ source: 'confirmado', nomipaq_code: 'PSS', valid_from: antes.valid_from, note: 'Prueba: RH la teclea como permiso' });
  });

  it('⭐ cambiar una firmada cierra su vigencia ayer con motivo y la nueva empieza hoy; sin motivo se rechaza', async () => {
    await expect(svc.decide({ suiteKind: 'incapacidad', nomipaqCode: null, vista: await vistaDe('incapacidad') })).rejects.toThrow(/motivo/);
    const r = await svc.decide({ suiteKind: 'incapacidad', nomipaqCode: null, nota: 'Prueba: ya no se teclea', vista: await vistaDe('incapacidad') });
    expect(r.accion).toBe('cambiar_confirmada');
    // Empezó hoy: la pantalla ya no ofrece cambiarla hasta mañana, como lo exige el servidor.
    expect(r.regla).toMatchObject({ cambiaManana: true, notaDeRh: true });
    const f = await filas('incapacidad');
    expect(f).toHaveLength(2);
    expect(f[0]).toMatchObject({ nomipaq_code: 'ENFG', valid_to: diaAnterior(HOY), ended_note: 'Prueba: ya no se teclea', deleted_at: null });
    expect(f[1]).toMatchObject({ nomipaq_code: null, source: 'confirmado', valid_from: HOY, valid_to: null });
  });

  it('⭐ un tipo sin regla se da de alta firmado desde el inicio del mapa', async () => {
    const r = await svc.decide({ suiteKind: 'amonestacion', nomipaqCode: 'CAST', nota: 'Prueba: la amonestación es castigo', vista: null });
    expect(r.accion).toBe('alta');
    expect(r.regla).toMatchObject({ estado: 'confirmado', nomipaqCode: 'CAST', nombreClave: 'Castigo' });
    expect((await svc.mapa()).sinRegla.map((s) => s.suiteKind)).not.toContain('amonestacion');
  });

  it('⛔ la base misma no deja retirar ni devolver a propuesta una regla firmada, aunque lo intente la app', async () => {
    const tk = (svc as unknown as { tk: { run: <T>(t: string, fn: (x: Knex.Transaction) => Promise<T>) => Promise<T> } }).tk;
    await expect(tk.run(M, (t) => t('hr.payroll_incidence_map').where({ suite_kind: 'amonestacion' }).whereNull('deleted_at')
      .update({ deleted_at: t.fn.now(), deleted_by: QUIEN }))).rejects.toThrow(/no se retira/);
    await expect(tk.run(M, (t) => t('hr.payroll_incidence_map').where({ suite_kind: 'amonestacion' }).whereNull('deleted_at')
      .update({ source: 'propuesto', confirmed_by: null, confirmed_at: null }))).rejects.toThrow(/vuelve a propuesta/);
    // Y el permiso por columna: la clave de una regla no se reescribe, ni siquiera de una propuesta.
    await expect(tk.run(M, (t) => t('hr.payroll_incidence_map').where({ suite_kind: 'descanso' }).update({ nomipaq_code: 'FINJ' })))
      .rejects.toThrow(/permission denied|permiso denegado/);
  });
});
