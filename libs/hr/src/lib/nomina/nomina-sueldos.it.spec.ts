/**
 * `[NE.4.4]` — **El sueldo pactado, contra Postgres real** (ley 6: un endpoint que escribe no está
 * probado hasta que corrió contra una base real, con el rol de la app y con lo que manda la pantalla).
 * Corre `HrNominaSueldosService` de verdad, cada llamada como `app_runtime` y con su tenant, dentro de
 * UNA transacción que se revierte: no deja nada.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL; nunca contra prod.
 * ⛔ Nombres e importes INVENTADOS: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { HrNominaSueldosService } from './nomina-sueldos.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const { medir, URL } = baseRealDisponible('el sueldo pactado no se prueba contra la base', '[NE.4.4]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const QUIEN = '00000000-0000-0000-0000-0000000004e4';
const ANA = '00000000-0000-0000-0000-0000000a4401';
const BETO = '00000000-0000-0000-0000-0000000a4402';
const MIG = '20261217134701_ne44a_el_sueldo_pactado_con_vigencia';
const MIG_C = '20261217161208_ne44c_el_banco_pactado';
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };
const IMP = { weeklyPayMinor: '250000', baseMinor: '400000', pantryMinor: '10000', punctualityMinor: '40000', attendanceMinor: '40000', bankMinor: '0' };

suite('[NE.4.4] el sueldo pactado (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: HrNominaSueldosService;
  const cambio = (o: Record<string, string> = {}) => ({ ...IMP, desde: '2030-01-04', autoridad: 'Dirección', idempotencyKey: randomUUID(), ...o });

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
    if (!(await trx.raw(`SELECT to_regprocedure('current_tenant_id()') AS f`)).rows[0].f) {
      await trx.raw(`CREATE FUNCTION current_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS
                       $fn$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $fn$`);
    }
    if (!(await trx.raw(`SELECT to_regclass('identity.tenants') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE identity.tenants (id uuid PRIMARY KEY, slug text)`);
    }
    if (!(await trx.raw(`SELECT to_regclass('identity.users') AS t`)).rows[0].t) {
      await trx.raw(`CREATE TABLE identity.users (
        id uuid PRIMARY KEY, tenant_id uuid NOT NULL, username text NOT NULL, role_name text NOT NULL,
        nombre text, password_hash text, deleted_at timestamptz,
        CONSTRAINT users_tenant_id_composite UNIQUE (tenant_id, id))`);
    }
    await trx.raw(`GRANT SELECT ON identity.users TO app_runtime`);
    if (!(await trx.raw(`SELECT to_regclass('hr.agreed_salaries') AS t`)).rows[0].t) await mig(MIG).up(trx);
    if (!(await trx.schema.withSchema('hr').hasColumn('agreed_salaries', 'bank_minor'))) await mig(MIG_C).up(trx);
    for (const [id, nombre] of [[ANA, 'Ana Prueba Sueldo'], [BETO, 'Beto Prueba Sueldo'], [QUIEN, 'Quien Firma Prueba']]) {
      await trx.raw(
        `INSERT INTO identity.users (id, tenant_id, username, nombre, password_hash, role_name)
         VALUES (?, ?, ?, ?, 'x', 'administrativo') ON CONFLICT (id) DO NOTHING`,
        [id, M, `prueba_${id.slice(-5)}`, nombre],
      );
    }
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
    svc = new HrNominaSueldosService(tk as never, ctx as never);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('el primer sueldo se abre; el cambio cierra el vigente el día antes, en una sola llamada', async () => {
    const a = await svc.cambiar(ANA, cambio());
    expect(a).toMatchObject({ repetida: false, cerrado: null, tramo: { validFrom: '2030-01-04', validTo: null, source: 'suite', weeklyPayMinor: '250000' } });
    const b = await svc.cambiar(ANA, cambio({ desde: '2030-02-01', weeklyPayMinor: '260000' }));
    expect(b.cerrado).toEqual({ id: a.tramo.id, validTo: '2030-01-31' });
    const h = await svc.historia(ANA);
    expect(h.tramos.map((t) => [t.validFrom, t.validTo, t.weeklyPayMinor])).toEqual([
      ['2030-02-01', null, '260000'], ['2030-01-04', '2030-01-31', '250000'],
    ]);
    expect(h.tramos[1].endedNote).toMatch(/Relevado/);
  });

  it('repetir con la misma llave no abre dos sueldos', async () => {
    const llave = randomUUID();
    const uno = await svc.cambiar(BETO, cambio({ idempotencyKey: llave }));
    const dos = await svc.cambiar(BETO, cambio({ idempotencyKey: llave }));
    expect(dos).toMatchObject({ repetida: true, tramo: { id: uno.tramo.id } });
    expect((await svc.historia(BETO)).tramos).toHaveLength(1);
  });

  it('rechaza reescribir la historia, el mismo sueldo y los importes que no son centavos', async () => {
    await expect(svc.cambiar(ANA, cambio({ desde: '2030-01-15', weeklyPayMinor: '1' }))).rejects.toThrow(/después/);
    await expect(svc.cambiar(ANA, cambio({ desde: '2030-03-01', weeklyPayMinor: '260000' }))).rejects.toThrow(/igual al vigente/);
    await expect(svc.cambiar(ANA, cambio({ weeklyPayMinor: '2500.50' }))).rejects.toThrow(/centavos enteros/);
    await expect(svc.cambiar(ANA, cambio({ desde: '2030-03-01', weeklyPayMinor: '1', autoridad: ' ' }))).rejects.toThrow(/quién lo decidió/);
  });

  it('la app no puede editar un importe: sólo relevarlo', async () => {
    const id = (await svc.historia(ANA)).tramos[0].id;
    await expect(trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`UPDATE hr.agreed_salaries SET weekly_pay_minor = 1 WHERE id = ?`, [id]);
    })).rejects.toThrow(/permission denied|permiso denegado/i);
  });

  it('lo que llegó del Access sin persona sale en la lista, se liga una vez y no cambia de persona', async () => {
    await trx('hr.agreed_salaries').insert({
      tenant_id: M, access_code: 'P-0001', access_name: 'CARLA PRUEBA SUELDO', weekly_pay_minor: 180000, base_minor: 300000,
      pantry_minor: 0, punctuality_minor: 30000, attendance_minor: 30000, source: 'access', authority: 'Carga del Access', valid_from: '2030-01-04',
    });
    const l = await svc.listar();
    const sin = l.sinPersona.find((s) => s.accessCode === 'P-0001');
    expect(sin).toMatchObject({ accessName: 'CARLA PRUEBA SUELDO', weeklyPayMinor: '180000' });

    // Ana ya tiene sueldo en esas fechas: no se le liga otro a ciegas.
    await expect(svc.ligar(sin!.id, ANA)).rejects.toThrow(/ya tiene un sueldo/);
    const nueva = '00000000-0000-0000-0000-0000000a4403';
    await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, nombre, password_hash, role_name) VALUES (?, ?, 'prueba_a4403', 'Carla Prueba Sueldo', 'x', 'administrativo')`, [nueva, M]);
    const r = await svc.ligar(sin!.id, nueva);
    expect(r).toMatchObject({ repetida: false, tramo: { source: 'access', weeklyPayMinor: '180000' } });
    expect(await svc.ligar(sin!.id, nueva)).toMatchObject({ repetida: true });
    await expect(svc.ligar(sin!.id, BETO)).rejects.toThrow(/otra persona/);
    const despues = await svc.listar();
    expect(despues.sinPersona.find((s) => s.accessCode === 'P-0001')).toBeUndefined();
  });
  it('[R4c] el banco pactado viaja con el sueldo: más que lo pactado se rechaza y la app no lo edita', async () => {
    const NUEVO = '00000000-0000-0000-0000-0000000a4404';
    await trx.raw(`INSERT INTO identity.users (id, tenant_id, username, nombre, password_hash, role_name) VALUES (?, ?, 'prueba_a4404', 'Dora Prueba Sueldo', 'x', 'administrativo')`, [NUEVO, M]);
    await expect(svc.cambiar(NUEVO, cambio({ bankMinor: '250001' }))).rejects.toThrow(/efectivo quedaría negativo/);
    const r = await svc.cambiar(NUEVO, cambio({ bankMinor: '200000' }));
    expect(r.tramo).toMatchObject({ weeklyPayMinor: '250000', bankMinor: '200000' });
    expect((await svc.historia(NUEVO)).tramos[0]).toMatchObject({ bankMinor: '200000' });
    await expect(trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`UPDATE hr.agreed_salaries SET bank_minor = 1 WHERE id = ?`, [r.tramo.id]);
    })).rejects.toThrow(/permission denied|permiso denegado/i);
  });
});
