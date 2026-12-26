/**
 * `[RD.C2.5]` El cotejo de solicitudes contra Postgres real, como `app_runtime`, dentro de una
 * transacción que se revierte. Lo que un spec puro no ve: el CHECK de los motivos, la llave de
 * idempotencia, que la app no pueda editar ni borrar (sólo agrega) y que otro tenant no vea nada.
 *
 * ⛔ Catorcena y personas INVENTADAS (año 2099): el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { CommissionCotejoService } from './commission-cotejo.service';

const { medir, URL } = baseRealDisponible('el cotejo de solicitudes de comisiones no se prueba contra la base', '[RD.C2.5]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e1a02';
const VISTA = '20261220151411_rd_commission_solicitudes_tecleadas';
const MIG = '20261220185908_rd_commission_cotejo_de_solicitudes';
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };

suite('[RD.C2.5] cotejo de solicitudes (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: CommissionCotejoService;
  let tenantDeLaLlamada = M;
  const quien = randomUUID();
  let periodo = '';

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    if (!(await trx.raw(`SELECT to_regclass('analytics.v_rd_commission_solicitudes_tecleadas') AS t`)).rows[0].t) await mig(VISTA).up(trx);
    if (!(await trx.raw(`SELECT to_regclass('commercial.commission_request_pairings') AS t`)).rows[0].t) await mig(MIG).up(trx);
    const p = await trx.raw(
      `INSERT INTO commercial.commission_periods (tenant_id, anio, period_no, date_from, date_to)
       VALUES (?, 2099, 7, '2099-04-01', '2099-04-14') RETURNING id::text id`, [M]);
    periodo = p.rows[0].id;

    const tk = {
      run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [tenantDeLaLlamada]);
        const r = await fn(sp);
        await sp.raw(`RESET ROLE`);
        return r;
      }),
    };
    const ctx = {
      requireTenantId: () => tenantDeLaLlamada,
      get: () => ({ tenantId: tenantDeLaLlamada, userId: quien, username: 'prevencion_prueba' }),
    };
    svc = new CommissionCotejoService(tk as never, ctx as never);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('guarda «no se compara con ninguna» y lo devuelve como la pareja vigente', async () => {
    const r = await svc.guardarPareja(periodo, { group_key: 'ZONA PRUEBA|ruta_directa', proof_id: null, idempotency_key: randomUUID() });
    expect(r.parejas).toEqual([expect.objectContaining({ group_key: 'ZONA PRUEBA|ruta_directa', proof_id: null })]);
  });

  it('una tecleada que no es de la catorcena se rechaza y no deja fila', async () => {
    await expect(svc.guardarPareja(periodo, {
      group_key: 'ZONA PRUEBA|vecinal', proof_id: randomUUID(), idempotency_key: randomUUID(),
    })).rejects.toMatchObject({ status: 400 });
    const r = await svc.leer(periodo);
    expect(r.parejas.map((p) => p.group_key)).not.toContain('ZONA PRUEBA|vecinal');
  });

  it('explica un renglón con sus montos, y la misma llave dos veces no duplica', async () => {
    const llave = randomUUID();
    const e = {
      group_key: 'ZONA PRUEBA|ruta_directa', row_key: 'r:9901', route_code: '9901',
      suite_amount: 1500.4, typed_amount: 1200, reason_code: 'other_deduction' as const, note: 'descuenta otra nómina',
      idempotency_key: llave,
    };
    await svc.guardarExplicacion(periodo, e);
    const r = await svc.guardarExplicacion(periodo, e);
    expect(r.explicaciones).toEqual([expect.objectContaining({
      row_key: 'r:9901', suite_amount: 1500.4, typed_amount: 1200, reason_code: 'other_deduction',
    })]);
    const n = await trx.raw(
      `SELECT count(*)::int n FROM commercial.commission_request_explanations WHERE tenant_id = ? AND idempotency_key = ?`, [M, llave]);
    expect(n.rows[0].n).toBe(1);
  });

  it('cambiarla asienta otra fila y vale la última; quitarla la saca de las vigentes', async () => {
    await svc.guardarExplicacion(periodo, {
      group_key: 'ZONA PRUEBA|ruta_directa', row_key: 'r:9901', route_code: '9901', suite_amount: 1500.4, typed_amount: 1200,
      reason_code: 'typing_error', idempotency_key: randomUUID(),
    });
    expect((await svc.leer(periodo)).explicaciones[0].reason_code).toBe('typing_error');
    const r = await svc.guardarExplicacion(periodo, {
      group_key: 'ZONA PRUEBA|ruta_directa', row_key: 'r:9901', reason_code: null, idempotency_key: randomUUID(),
    });
    expect(r.explicaciones).toEqual([]);
    const n = await trx.raw(`SELECT count(*)::int n FROM commercial.commission_request_explanations WHERE period_id = ?`, [periodo]);
    expect(n.rows[0].n).toBe(3);
  });

  it('la base rechaza un motivo inventado aunque se salte el servicio (CHECK)', async () => {
    await expect(trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      await sp.raw(
        `INSERT INTO commercial.commission_request_explanations
           (tenant_id, period_id, group_key, row_key, reason_code, idempotency_key, created_by)
         VALUES (?, ?, 'ZONA PRUEBA|ruta_directa', 'r:9902', 'porque_si', ?, ?)`, [M, periodo, randomUUID(), quien]);
    })).rejects.toMatchObject({ code: '23514' });
  });

  it('la app no puede editar ni borrar lo asentado (42501)', async () => {
    for (const sql of [
      `UPDATE commercial.commission_request_explanations SET reason_code = 'rounding' WHERE period_id = ?`,
      `DELETE FROM commercial.commission_request_pairings WHERE period_id = ?`,
    ]) {
      await expect(trx.transaction(async (sp) => {
        await sp.raw(`SET LOCAL ROLE app_runtime`);
        await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
        await sp.raw(sql, [periodo]);
      })).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('otro tenant no ve el cotejo de éste', async () => {
    tenantDeLaLlamada = OTRO;
    try {
      const r = await svc.leer(periodo);
      expect(r).toEqual({ parejas: [], explicaciones: [] });
    } finally {
      tenantDeLaLlamada = M;
    }
  });
});
