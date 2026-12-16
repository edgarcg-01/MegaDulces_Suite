import { randomUUID } from 'node:crypto';
import knexFactory, { Knex } from 'knex';
import { HttpException } from '@nestjs/common';
import { TenantContextService, TenantKnexService, ScopeService } from '@megadulces/platform-core';
import { ExpenseComprobacionesService, type ScopeUser } from './expense-comprobaciones.service';

/**
 * ⛔ `[GZ.3]` — **El alcance por sucursal de Gastos, contra Postgres y con el payload de la
 * pantalla (regla 13).** Un endpoint que ESCRIBE no está probado hasta que una prueba lo
 * ejerció contra una base real: acá se siembran dos vales —uno de Canindo (06) y uno de
 * Morelia Abastos (08)—, se lista con el alcance de alguien de la 06 y se intenta **validar
 * el vale de la 08 sabiéndose su id**, que es exactamente el ataque que el filtro de la lista
 * no detiene.
 *
 *     CAJA_TEST_DB_URL=postgresql://app_runtime:app_runtime@127.0.0.1:5432/postgres_platform \
 *       npx vitest run --config libs/finance/vitest.config.ts \
 *       libs/finance/src/lib/expense-comprobaciones/alcance-gastos.servicio-real.spec.ts
 *
 * ⚠️ Lo que NO se sustituye: el servicio, sus queries y su enforce son los que corren en prod.
 * Lo que sí: `ScopeService.current()`, porque resolver el alcance pide `identity.role_scopes`
 * + la ficha del usuario y eso ya tiene sus propias pruebas (`[ID.2]`); acá se fija el alcance
 * para medir **qué hace Gastos con él**. El almacenamiento de archivos se sustituye por uno
 * que no firma nada.
 *
 * Empresa (tenant) al azar por corrida: lo escrito se queda en la base de prueba.
 */
const URL = process.env['CAJA_TEST_DB_URL'];
const T = randomUUID();
const MIA = '06';
const AJENA = '08';

if (!URL) {
  // eslint-disable-next-line no-console
  console.warn('[GZ.3] NO MEDIDO: sin CAJA_TEST_DB_URL no se ejerce el alcance contra una base real.');
}

/** El alcance que `ScopeService` resolvería para alguien atado a UNA sucursal. */
const scopeDe = (mode: string, values: string[] = []) =>
  ({
    current: async () => ({
      tenantId: T, userId: randomUUID(), roleName: 'encargado_tienda',
      dims: { warehouse: { mode, values, modeWrite: mode, valuesWrite: values } },
    }),
  }) as unknown as ScopeService;

describe.skipIf(!URL)('[GZ.3] Gastos sólo muestra y deja tocar las sucursales que la persona alcanza', () => {
  let knex: Knex;
  let ctx: TenantContextService;
  const ids: Record<string, string> = {};

  /** Un usuario sin la llave «ver los gastos de todos»: el caso que se quiere acotar. */
  const encargado: ScopeUser = { sub: randomUUID(), role_name: 'encargado_tienda', permissions: {} };

  const svc = (scope: ScopeService) =>
    new ExpenseComprobacionesService(
      new TenantKnexService(knex, ctx), ctx,
      null as never, { signFiles: async (f: unknown[]) => f } as never, null as never,
      scope,
    );

  /**
   * El estado como quedó en la base. Va en transacción con `app.tenant_id` seteado: el RLS de
   * la tabla, leído sin él, devuelve CERO filas — y un `undefined` se lee igual que «no
   * cambió», o sea que la comprobación se pondría verde sin haber comprobado nada.
   */
  const estadoDe = (id: string): Promise<string> => knex.transaction(async (trx) => {
    await trx.raw('SELECT set_config(?, ?, true)', ['app.tenant_id', T]);
    return (await trx('finance.expense_comprobaciones').where({ tenant_id: T, id }).first('status'))?.status;
  });

  /** El rechazo, como lo vería la pantalla. */
  const rechazo = async (p: Promise<unknown>): Promise<{ status: number; texto: string }> => {
    try { await p; } catch (e) {
      if (e instanceof HttpException) {
        const r = e.getResponse();
        return { status: e.getStatus(), texto: typeof r === 'string' ? r : String((r as { message?: unknown }).message ?? '') };
      }
      throw e;
    }
    throw new Error('se esperaba un rechazo y la operación pasó');
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL as string, pool: { min: 0, max: 4 } });
    /**
     * ⛔⛔ Si la tabla no está, esto REVIENTA con su frase. Antes avisaba por `console.warn` y
     * hacía `return`: `listo` no la leía ninguna prueba, así que las seis corrían igual con
     * `ctx` en `undefined` y salían con «Cannot read properties of undefined (reading
     * 'requireTenantId')» — un error que no nombra la causa. Medido el 2026-12-16: 6 de las 26
     * rojas del job `CGP-D.1` eran eso, y el aviso que lo explicaba estaba enterrado en el log.
     */
    const hayTabla = (await knex.raw(`SELECT to_regclass('finance.expense_comprobaciones') IS NOT NULL AS ok`)).rows[0].ok === true;
    if (!hayTabla) {
      throw new Error('[GZ.3] la base de prueba no tiene finance.expense_comprobaciones: agregala a LEE_EL_SERVICIO en database/tests/caja/preparar-base-caja.js.');
    }
    ctx = { requireTenantId: () => T, get: () => ({ tenantId: T, userId: encargado.sub, roleName: 'encargado_tienda' }) } as unknown as TenantContextService;
    const tk = new TenantKnexService(knex, ctx);
    await tk.run(async (trx) => {
      /**
       * ⭐ **El eje ÁREA se abre a propósito, y el hallazgo es que hace falta abrirlo.**
       * La primera corrida de este spec dio 403 en los tres caminos de escritura y una lista
       * vacía… por el filtro de área, no por el de sucursal: `allowedAreaKeys` devuelve lista
       * vacía (= no ve nada) a quien no tiene `users.finance_expense_area_ids`, y en prod eso
       * son **290 de 290** usuarios. Los dos ejes se exigen JUNTOS (área ∧ sucursal), así que
       * sin repartir áreas la pantalla de `[GZ.5]` no le mostraría nada a nadie que no tenga
       * `FINANCE_EXPENSES_VER_ALL`. Acá se le da su área para poder medir el OTRO eje; que en
       * prod haya que repartirla es trabajo de `[GZ.6]`, y esta prueba es su evidencia.
       */
      // La empresa de la corrida (los usuarios cuelgan de ella por llave foránea).
      await trx('identity.tenants').insert({ id: T, slug: `gz3-${T.slice(0, 8)}`, nombre: 'GZ3 pruebas' });
      // `fk_users_tenant_role`: el rol tiene que existir EN ESTA empresa. Nace con la llave de
      // capturar y SIN `FINANCE_EXPENSES_VER_ALL`, que es el caso que se quiere acotar.
      await trx('identity.role_permissions').insert({
        tenant_id: T, role_name: 'encargado_tienda',
        permissions: JSON.stringify({ FINANCE_EXPENSES_CAPTURAR: true, FINANCE_EXPENSES_COMPROBAR: true }),
      });
      const [area] = await trx('finance.expense_areas')
        .insert({ tenant_id: T, name: 'MANTENIMIENTO' }).returning('id');
      await trx('users').insert({
        id: encargado.sub, tenant_id: T, username: `gz3-${Date.now().toString(36)}`,
        role_name: 'encargado_tienda', warehouse_code: MIA,
        // `users_hash_solo_falta_si_corresponde`: sin contraseña sólo se admite un usuario
        // invitado, de servicio o dado de baja. Nace invitado — nadie firma con él.
        status: 'invited',
        finance_expense_area_ids: [typeof area === 'string' ? area : area.id],
      });
      for (const sucursal of [MIA, AJENA]) {
        const [row] = await trx('finance.expense_comprobaciones')
          .insert({
            tenant_id: T, solicitante: 'PRUEBA GZ3', departamento: 'MANTENIMIENTO', sucursal,
            folio_gasto: `GZ3-${sucursal}`, proveedor: `PROVEEDOR ${sucursal}`, importe: 1234.56,
            files: JSON.stringify([]), status: 'recibida', created_by: 'gz3',
          })
          .returning('id');
        ids[sucursal] = typeof row === 'string' ? row : row.id;
      }
    });
  });

  afterAll(async () => { if (knex) await knex.destroy(); });

  it('⭐ la lista trae SÓLO la sucursal que alcanza, y los KPIs cuentan lo mismo', async () => {
    const r = await svc(scopeDe('own', [MIA])).list({ limit: 500 } as never, encargado);
    const sucursales = [...new Set(r.rows.map((x: { sucursal: string }) => x.sucursal))];
    expect(sucursales).toEqual([MIA]);
    // El KPI sale de otra consulta: si sólo se filtrara la lista, acá contaría las dos.
    expect(r.kpis.recibidas).toBe(r.rows.filter((x: { status: string }) => x.status === 'recibida').length);
  });

  it('⛔ validar el vale de OTRA sucursal, sabiéndose su id, se rechaza con 403', async () => {
    const { status, texto } = await rechazo(
      svc(scopeDe('own', [MIA])).validate(ids[AJENA], 'gz3', encargado),
    );
    expect(status).toBe(403);
    expect(texto).toContain(AJENA);
    // Y el vale sigue intacto: el rechazo es ANTES de escribir.
    expect(await estadoDe(ids[AJENA])).toBe('recibida');
  });

  it('⛔ rechazar y pedir corrección en otra sucursal: los tres caminos de escritura, no sólo uno', async () => {
    const s = svc(scopeDe('own', [MIA]));
    expect((await rechazo(s.reject(ids[AJENA], 'gz3', 'no', encargado))).status).toBe(403);
    expect((await rechazo(s.requestCorrection(ids[AJENA], 'gz3', 'corrige', encargado))).status).toBe(403);
  });

  it('⛔ quien no alcanza NINGUNA sucursal no ve ni toca nada (fail-closed)', async () => {
    const s = svc(scopeDe('none'));
    expect((await s.list({ limit: 500 } as never, encargado)).rows).toHaveLength(0);
    expect((await rechazo(s.validate(ids[MIA], 'gz3', encargado))).status).toBe(403);
  });

  it('⛔ si el alcance NO se puede resolver, tampoco se abre la empresa entera', async () => {
    // Lo agregó un mutante que sobrevivió: con el `catch` devolviendo «todas», las cinco
    // pruebas seguían verdes porque ninguna ejercía ese camino. Es el peor de todos — se
    // dispara justo cuando algo falla, y falla hacia afuera.
    const roto = { current: async () => { throw new Error('sin contexto de usuario'); } } as unknown as ScopeService;
    const s = svc(roto);
    expect((await s.list({ limit: 500 } as never, encargado)).rows).toHaveLength(0);
    expect((await rechazo(s.validate(ids[MIA], 'gz3', encargado))).status).toBe(403);
  });

  it('✅ y en SU sucursal sí puede: el candado acota, no bloquea', async () => {
    const r = await svc(scopeDe('own', [MIA])).validate(ids[MIA], 'gz3', encargado);
    expect(r).toBeTruthy();
    expect(await estadoDe(ids[MIA])).toBe('validada');
  });
});
