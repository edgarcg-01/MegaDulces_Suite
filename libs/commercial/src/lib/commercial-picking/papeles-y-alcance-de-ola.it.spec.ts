/**
 * `[GP.ST.13]` `[GP.15.4]` `[GP.3c.4]` Prueba de INTEGRACIÓN contra Postgres real, en transacciones que se revierten.
 *
 *  1. La migración `20261214235847` (rol `cargador`, su alcance, su puesto y el reparto de `ALMACEN_EMBARQUE_GESTIONAR`):
 *     lo que deja, que correrla dos veces no duplica, que no pisa una clave puesta en `false` a mano, que no toca los
 *     roles compartidos y que su `down` deja todo como estaba.
 *  2. `POST reparto/surtido/waves/:id/assign` y `/cancel` con el `ScopeService` REAL (lee `role_scopes` del rol
 *     `surtidor`: su sucursal) y como `app_runtime` (RLS vigente): el de otra sucursal recibe 403 y la ola no cambia;
 *     el de la sucursal de la ola, sí.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el `system_identifier`). Sin la
 * variable se salta y lo DICE.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { ScopeService } from '@megadulces/platform-core';
import { PickingService } from './picking.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const CLAVE = 'ALMACEN_EMBARQUE_GESTIONAR';
const MIG = resolvePath(__dirname, '../../../../../database/migrations-newdb/20261214235847_gp_st13_rol_cargador_y_reparto_embarque.js');

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.ST.13][GP.3c.4] NO MEDIDO: sin TP_IT_DB la prueba de integración no corre.');

type Mig = { up: (k: Knex) => Promise<void>; down: (k: Knex) => Promise<void> };
const mig = (): Mig => createRequire(__filename)(MIG) as Mig;

async function abrir(): Promise<{ knex: Knex; trx: Knex.Transaction }> {
  const knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
  const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
  if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
  const trx = await knex.transaction();
  await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
  return { knex, trx };
}

/** El status HTTP de una excepción de Nest; `null` si no falló. */
async function status(p: Promise<unknown>): Promise<number | null> {
  try {
    await p;
    return null;
  } catch (e) {
    return (e as { getStatus?: () => number }).getStatus?.() ?? -1;
  }
}

suite('[GP.ST.13][GP.15.4] Migración del rol cargador y el reparto de la clave de embarque (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let otroTenant: string;
  const log: string[] = [];
  const original = console.log;

  /** Las claves de un rol en el tenant M (o `null` si el rol no existe). */
  const permisos = async (rol: string, tenant = M): Promise<Record<string, unknown> | null> =>
    ((await trx('identity.role_permissions').where({ tenant_id: tenant, role_name: rol }).first('permissions'))?.permissions ?? null) as Record<string, unknown> | null;
  /** Foto de lo que la migración puede tocar, para comparar antes y después del `down`. */
  const foto = async () => ({
    roles: (await trx.raw(
      `SELECT tenant_id, role_name, permissions FROM identity.role_permissions
        WHERE role_name IN ('cargador', 'encargado_bodega', 'encargado_tienda', 'supervisor_ventas', 'almacenista', 'coordinador_embarques')
        ORDER BY 1, 2`)).rows,
    alcance: (await trx.raw(`SELECT tenant_id, dimension, mode FROM identity.role_scopes WHERE role_name = 'cargador' ORDER BY 1, 2`)).rows,
    puestos: (await trx.raw(`SELECT tenant_id, code FROM identity.positions WHERE code = 'cargador_unidades' ORDER BY 1`)).rows,
  });

  let antes: Awaited<ReturnType<typeof foto>>;

  beforeAll(async () => {
    ({ knex, trx } = await abrir());
    // Lo que en prod ya existe y la base local puede no traer: el puesto de Embarques (jefe del puesto nuevo) y el
    // rol `encargado_bodega`. En OTRO tenant, `encargado_bodega` con la clave en `false` (alguien se la quitó a mano).
    if (!(await trx('identity.positions').where({ tenant_id: M, code: 'embarques' }).first())) {
      await trx('identity.positions').insert({ tenant_id: M, code: 'embarques', name: 'Embarques', department_code: 'almacen', orden: 760 });
    }
    await trx.raw(
      `INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'encargado_bodega', '{}'::jsonb)
       ON CONFLICT (tenant_id, role_name) DO UPDATE SET permissions = role_permissions.permissions - ?::text`,
      [M, CLAVE],
    );
    const otro = (await trx.raw(`SELECT id FROM identity.tenants WHERE deleted_at IS NULL AND id <> ? ORDER BY slug LIMIT 1`, [M])).rows[0];
    if (!otro) throw new Error('NO MEDIDO: la base local necesita un segundo tenant.');
    otroTenant = otro.id;
    await trx.raw(
      `INSERT INTO identity.role_permissions (tenant_id, role_name, permissions) VALUES (?, 'encargado_bodega', jsonb_build_object(?::text, false))
       ON CONFLICT (tenant_id, role_name) DO UPDATE SET permissions = role_permissions.permissions || jsonb_build_object(?::text, false)`,
      [otroTenant, CLAVE, CLAVE],
    );
    antes = await foto();
    console.log = (...a: unknown[]) => { log.push(a.map(String).join(' ')); };
    try {
      await mig().up(trx);
      await mig().up(trx); // idempotente: la segunda no truena ni duplica
    } finally {
      console.log = original;
    }
    original('[GP.ST.13] lo que imprimió la migración (dos corridas):\n' + log.join('\n'));
  }, 120_000);

  afterAll(async () => {
    console.log = original;
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  it('el rol cargador carga y reporta; NO checa ni surte', async () => {
    const p = await permisos('cargador');
    expect(p?.[CLAVE]).toBe(true);
    expect(p?.['SERVICIO_REPORTAR']).toBe(true);
    expect(p?.['ALMACEN_CHECADO_GESTIONAR']).toBeUndefined();
    expect(p?.['COMMERCIAL_PICKING_GESTIONAR']).toBeUndefined();
  });

  it('⭐ el alcance del cargador es su sucursal y su zona, nada abierto (fail-closed sin esto)', async () => {
    const { rows } = await trx.raw(`SELECT dimension, mode FROM identity.role_scopes WHERE tenant_id = ? AND role_name = 'cargador' AND area = '*' ORDER BY 1`, [M]);
    expect(rows).toEqual([
      { dimension: 'brand', mode: 'none' },
      { dimension: 'customer', mode: 'none' },
      { dimension: 'expense_area', mode: 'none' },
      { dimension: 'route', mode: 'none' },
      { dimension: 'warehouse', mode: 'own' },
      { dimension: 'zone', mode: 'own' },
    ]);
  });

  it('el puesto «Cargador de Unidades» propone cargador, bajo Embarques, una sola vez y sin personas', async () => {
    const { rows } = await trx.raw(`SELECT name, default_role, department_code, reports_to_position_code FROM identity.positions WHERE tenant_id = ? AND code = 'cargador_unidades'`, [M]);
    expect(rows).toEqual([{ name: 'Cargador de Unidades', default_role: 'cargador', department_code: 'almacen', reports_to_position_code: 'embarques' }]);
    const { rows: gente } = await trx.raw(`SELECT count(*)::int AS n FROM identity.users WHERE tenant_id = ? AND (role_name = 'cargador' OR position_code = 'cargador_unidades')`, [M]);
    expect(gente[0].n).toBe(0);
  });

  it('[GP.15.4] encargado_bodega recibe la clave; ⭐ NEGATIVA: donde la pusieron en false a mano, se queda en false', async () => {
    expect((await permisos('encargado_bodega'))?.[CLAVE]).toBe(true);
    expect((await permisos('encargado_bodega', otroTenant))?.[CLAVE]).toBe(false);
  });

  it('⭐ NEGATIVA: los roles compartidos (encargado_tienda, supervisor_ventas = jefe de zona) no reciben la clave', async () => {
    for (const rol of ['encargado_tienda', 'supervisor_ventas']) {
      const p = await permisos(rol);
      if (p) expect(p[CLAVE]).toBeUndefined();
    }
  });

  it('dos corridas: 6 reglas de alcance y 1 puesto por tenant, no 12 ni 2', async () => {
    const { rows } = await trx.raw(
      `SELECT (SELECT count(*) FROM identity.role_scopes WHERE tenant_id = ? AND role_name = 'cargador')::int AS alcance,
              (SELECT count(*) FROM identity.positions WHERE tenant_id = ? AND code = 'cargador_unidades')::int AS puestos`,
      [M, M],
    );
    expect(rows[0]).toEqual({ alcance: 6, puestos: 1 });
  });

  it('el down deja todo como estaba antes del up (rol, alcance, puesto y la clave de encargado_bodega)', async () => {
    console.log = (...a: unknown[]) => { log.push(a.map(String).join(' ')); };
    try {
      await mig().down(trx);
    } finally {
      console.log = original;
    }
    expect(await foto()).toEqual(antes);
  });
});

suite('[GP.3c.4] Asignar y cancelar una ola desde Reparto, con el alcance REAL, como app_runtime (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: PickingService;
  let quien = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    ({ knex, trx } = await abrir());
    // Dos sucursales de prueba y una ola abierta (con un pedido) en la 96.
    const [w96] = await trx('commercial.warehouses').insert({ tenant_id: M, code: '96', name: 'GPIT 96', kepler_code: '96' }).returning('id');
    const [w95] = await trx('commercial.warehouses').insert({ tenant_id: M, code: '95', name: 'GPIT 95', kepler_code: '95' }).returning('id');
    ids['w96'] = w96.id;
    ids['w95'] = w95.id;
    // Dos surtidores (rol `surtidor`: alcance `warehouse: own`), uno de cada sucursal. Sin reglas por persona, para
    // que decida el rol.
    const users = (await trx.raw(`SELECT id FROM identity.users WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 3`, [M])).rows as Array<{ id: string }>;
    if (users.length < 3) throw new Error('NO MEDIDO: la base local necesita tres usuarios del tenant.');
    [ids['de96'], ids['de95'], ids['destino']] = users.map((u) => u.id);
    const { rows: sc } = await trx.raw(`SELECT count(*)::int AS n FROM identity.role_scopes WHERE tenant_id = ? AND role_name = 'surtidor' AND dimension = 'warehouse' AND mode = 'own'`, [M]);
    if (sc[0].n !== 1) throw new Error('NO MEDIDO: la base local no trae el alcance del rol surtidor (mig 20261008035511).');
    await trx('identity.user_scopes').whereIn('user_id', [ids['de96'], ids['de95']]).del();
    await trx('identity.users').where({ id: ids['de96'] }).update({ role_name: 'surtidor', warehouse_code: '96' });
    await trx('identity.users').where({ id: ids['de95'] }).update({ role_name: 'surtidor', warehouse_code: '95' });
    const [wave] = await trx('commercial.picking_waves').insert({ tenant_id: M, code: 'GPIT-3C4', warehouse_id: ids['w96'], status: 'abierta' }).returning('id');
    ids['wave'] = wave.id;
    await trx('commercial.wave_orders').insert({ tenant_id: M, wave_id: ids['wave'], order_id: (await trx.raw('SELECT gen_random_uuid() AS u')).rows[0].u });

    // De aquí en adelante, como la app: RLS vigente y sin superusuario. El alcance lo resuelve el ScopeService REAL.
    await trx.raw('SET LOCAL ROLE app_runtime');
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: quien, roleName: 'surtidor' }) };
    const scope = new ScopeService(trx as never, tenantCtx as never);
    svc = new PickingService(tk as never, tenantCtx as never, scope);
  }, 120_000);

  afterAll(async () => {
    if (trx && !trx.isCompleted()) await trx.rollback();
    if (knex) await knex.destroy();
  });

  const ola = async () => trx('commercial.picking_waves').where({ id: ids['wave'] }).first('status', 'assigned_to');
  const pedidos = async () => Number((await trx('commercial.wave_orders').where({ wave_id: ids['wave'] }).count<{ n: string }[]>({ n: '*' }))[0].n);

  it('⭐ NEGATIVA: el surtidor de OTRA sucursal no la asigna (403) y la ola no cambia', async () => {
    quien = ids['de95'];
    expect(await status(svc.assign(ids['wave'], ids['destino']))).toBe(403);
    expect(await ola()).toEqual({ status: 'abierta', assigned_to: null });
  });

  it('⭐ NEGATIVA: el surtidor de OTRA sucursal no la cancela (403); la ola sigue abierta y con su pedido', async () => {
    quien = ids['de95'];
    expect(await status(svc.cancelWaveEnAlcance(ids['wave'], 'GPIT'))).toBe(403);
    expect(await ola()).toEqual({ status: 'abierta', assigned_to: null });
    expect(await pedidos()).toBe(1);
  });

  it('una ola que no existe: 404, no 403', async () => {
    quien = ids['de95'];
    expect(await status(svc.cancelWaveEnAlcance('00000000-0000-4000-8000-000000000000', 'GPIT'))).toBe(404);
  });

  it('el de la sucursal de la ola SÍ la asigna', async () => {
    quien = ids['de96'];
    expect(await status(svc.assign(ids['wave'], ids['destino']))).toBeNull();
    expect(await ola()).toEqual({ status: 'abierta', assigned_to: ids['destino'] });
  });

  it('el de la sucursal de la ola SÍ la cancela, y sus pedidos vuelven al pool', async () => {
    quien = ids['de96'];
    expect(await status(svc.cancelWaveEnAlcance(ids['wave'], 'GPIT'))).toBeNull();
    expect((await ola())?.status).toBe('cancelada');
    expect(await pedidos()).toBe(0);
  });
});
