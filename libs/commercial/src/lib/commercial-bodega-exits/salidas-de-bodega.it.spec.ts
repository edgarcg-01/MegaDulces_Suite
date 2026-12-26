/**
 * `[SDB.1]` — **Salidas de bodega, contra Postgres real** (ley 6: un endpoint que escribe no está probado hasta que
 * corrió contra una base real, con el rol de la app y con lo que manda la pantalla). Corre `SalidasDeBodegaService` y
 * la búsqueda de la recepción de verdad, cada llamada como `app_runtime` y con su tenant, dentro de UNA transacción que
 * se revierte: no deja nada.
 *
 * Sólo corre con `TP_IT_DB` apuntando a una base LOCAL; nunca contra prod.
 * ⛔ Producto, claves e importes INVENTADOS: el repo es público.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import { randomUUID } from 'node:crypto';
import knexFactory, { type Knex } from 'knex';
import type { RegistrarSalidaDeBodegaRequest } from '@megadulces/contracts';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';
import { ReceivingBoxesService } from '../commercial-receiving/receiving-boxes.service';
import { SalidasDeBodegaService } from './salidas-de-bodega.service';

const { medir, URL } = baseRealDisponible('las salidas de bodega no se prueban contra la base', '[SDB.1]');
const suite = medir ? describe : describe.skip;
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const OTRO = '00000000-0000-0000-0000-0000000e1a01';
const SUC = '98';
const SKU = 'ZZSB01';
const SKU_SIN = 'ZZSB02';
const MIG = '20261220143438_sdb1_salidas_de_bodega';
const mig = (n: string) => createRequire(__filename)(resolvePath(__dirname, '../../../../../database/migrations-newdb', `${n}.js`)) as { up: (k: Knex) => Promise<void> };

suite('[SDB.1] salidas de bodega (Postgres real, como app_runtime, transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let svc: SalidasDeBodegaService;
  let tenantDeLaLlamada = M;
  let escribe = true;
  const salida = (o: Partial<RegistrarSalidaDeBodegaRequest> = {}): RegistrarSalidaDeBodegaRequest => ({
    request_key: randomUUID(), sucursal: SUC, sku: SKU, codigo_escaneado: '7500000000017', unidad: 'CJA', cantidad: 2,
    caducidad: '2031-03-31', sin_caducidad: false, ...o,
  });

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    if (!(await trx.raw(`SELECT to_regclass('commercial.bodega_exits') AS t`)).rows[0].t) await mig(MIG).up(trx);

    // Dos productos inventados en la ficha de Kepler de una sucursal que no existe (98): uno con caja de 24 y paquete
    // de 6, confirmados por el costo (el testigo de `factorDeLaEscalera`); otro con caja SIN testigo de costo.
    await trx.raw(
      `INSERT INTO kepler_ods.kdii (sucursal, c1, c2, c7, c11, c80, c81, c83, c84, c77, c78, c79)
       VALUES (?, ?, 'DULCE DE PRUEBA SALIDAS', '7500000000017', 'PZA', 'PAQ', 6, 'CJA', 24, '1.00', 6.00, 24.00),
              (?, ?, 'DULCE SIN TESTIGO', '7500000000024', 'PZA', NULL, NULL, 'CJA', 12, NULL, NULL, NULL)`,
      [SUC, SKU, SUC, SKU_SIN],
    );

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
      get: () => ({ tenantId: tenantDeLaLlamada, userId: 'u-prueba', username: 'almacen_prueba' }),
    };
    const negar = () => { throw Object.assign(new Error('Fuera de tu alcance'), { status: 403 }); };
    const scope = {
      current: async () => ({}),
      canRead: () => true,
      canWrite: () => escribe,
      assertCanRead: async () => undefined,
      assertCanWrite: async () => { if (!escribe) negar(); },
    };
    const cajas = new ReceivingBoxesService(tk as never, ctx as never, scope as never);
    svc = new SalidasDeBodegaService(tk as never, ctx as never, scope as never, cajas);
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('busca por código y da las tres unidades con su factor, de la más grande a la base', async () => {
    const r = await svc.buscarProducto(SUC, '7500000000017');
    expect(r.por).toBe('codigo');
    expect(r.productos).toHaveLength(1);
    expect(r.productos[0]).toMatchObject({ sku: SKU, nombre: 'DULCE DE PRUEBA SALIDAS', unidad_base: 'PZA' });
    expect(r.productos[0].unidades).toEqual([
      { unidad: 'CJA', factor: 24, base: false },
      { unidad: 'PAQ', factor: 6, base: false },
      { unidad: 'PZA', factor: 1, base: true },
    ]);
  });

  it('registra 2 cajas de 24 = 48 piezas, con la caducidad y quién', async () => {
    const r = await svc.registrar(salida());
    expect(r.repetido).toBe(false);
    expect(r.salida).toMatchObject({
      sucursal: SUC, sku: SKU, unidad: 'CJA', factor: 24, cantidad: 2, piezas: 48, caducidad: '2031-03-31',
      sin_caducidad: false, estado: 'registrada', registrada_por: 'almacen_prueba',
    });
  });

  it('la misma llave dos veces no duplica (doble toque, red que reintenta)', async () => {
    const llave = randomUUID();
    const uno = await svc.registrar(salida({ request_key: llave, unidad: 'PAQ', cantidad: 3 }));
    const dos = await svc.registrar(salida({ request_key: llave, unidad: 'PAQ', cantidad: 3 }));
    expect(dos).toMatchObject({ repetido: true, salida: { id: uno.salida.id, piezas: 18 } });
    const { rows } = await trx.raw(`SELECT count(*)::int AS n FROM commercial.bodega_exits WHERE request_key = ?`, [llave]);
    expect(rows[0].n).toBe(1);
  });

  it('sin fecha se registra y se declara; con fecha a medias o inexistente, no', async () => {
    const r = await svc.registrar(salida({ caducidad: null, sin_caducidad: true, unidad: 'PZA', cantidad: 5 }));
    expect(r.salida).toMatchObject({ caducidad: null, sin_caducidad: true, piezas: 5 });
    await expect(svc.registrar(salida({ caducidad: null }))).rejects.toThrow(/caducidad o marca «Sin fecha»/);
    await expect(svc.registrar(salida({ caducidad: '2031-02-30' }))).rejects.toThrow(/caducidad/);
    await expect(svc.registrar(salida({ caducidad: '2031-03-31', sin_caducidad: true }))).rejects.toThrow(/sin fecha/);
  });

  it('una unidad sin testigo de costo se registra con las piezas NO calculadas, nunca inventadas', async () => {
    const r = await svc.registrar(salida({ sku: SKU_SIN, codigo_escaneado: null, unidad: 'CJA', cantidad: 1 }));
    expect(r.salida).toMatchObject({ unidad: 'CJA', factor: null, piezas: null });
  });

  it('rechaza una unidad que el producto no maneja, la cantidad en cero y el producto que no existe', async () => {
    await expect(svc.registrar(salida({ unidad: 'BOL' }))).rejects.toThrow(/no se maneja en BOL/);
    await expect(svc.registrar(salida({ cantidad: 0 }))).rejects.toThrow(/más de cero/);
    await expect(svc.registrar(salida({ sku: 'ZZNOEXISTE' }))).rejects.toThrow(/no está en la ficha/);
  });

  it('sin alcance de escritura en la sucursal no registra ni cancela', async () => {
    const r = await svc.registrar(salida());
    escribe = false;
    try {
      await expect(svc.registrar(salida())).rejects.toThrow(/alcance/);
      await expect(svc.cancelar(r.salida.id, 'no debía')).rejects.toThrow(/alcance/);
    } finally {
      escribe = true;
    }
  });

  it('cancelar pide motivo, deja quién y por qué, y una segunda vez no hace nada', async () => {
    const r = await svc.registrar(salida());
    await expect(svc.cancelar(r.salida.id, '  ')).rejects.toThrow(/por qué/);
    const c = await svc.cancelar(r.salida.id, 'Era otro producto');
    expect(c).toMatchObject({ estado: 'cancelada', cancelada_por: 'almacen_prueba', motivo_cancelacion: 'Era otro producto' });
    const otra = await svc.cancelar(r.salida.id, 'otra vez');
    expect(otra.motivo_cancelacion).toBe('Era otro producto');
  });

  it('la lista del día trae todo, cuenta sólo las registradas y las sin fecha', async () => {
    const r = await svc.delDia(SUC);
    const vivas = r.salidas.filter((s) => s.estado === 'registrada');
    expect(r.registradas).toBe(vivas.length);
    expect(r.sin_caducidad).toBe(vivas.filter((s) => s.sin_caducidad).length);
    expect(r.salidas.some((s) => s.estado === 'cancelada')).toBe(true);
    expect(r.has_more).toBe(false);
  });

  it('otro tenant no ve las salidas de éste', async () => {
    tenantDeLaLlamada = OTRO;
    try {
      expect((await svc.delDia(SUC)).salidas).toHaveLength(0);
    } finally {
      tenantDeLaLlamada = M;
    }
    expect((await svc.delDia(SUC)).salidas.length).toBeGreaterThan(0);
  });

  it('la app no puede editar lo registrado ni borrarlo: sólo cancelarlo', async () => {
    const r = await svc.registrar(salida());
    const como = (sql: string) => trx.transaction(async (sp) => {
      await sp.raw(`SET LOCAL ROLE app_runtime`);
      await sp.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
      await sp.raw(sql, [r.salida.id]);
    });
    await expect(como(`UPDATE commercial.bodega_exits SET cantidad = 99 WHERE id = ?`)).rejects.toThrow(/permission denied|permiso denegado/);
    await expect(como(`DELETE FROM commercial.bodega_exits WHERE id = ?`)).rejects.toThrow(/permission denied|permiso denegado/);
  });
});
