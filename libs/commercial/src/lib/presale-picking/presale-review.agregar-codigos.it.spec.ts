/**
 * `[MCP.77]` D2 «Agregar un producto» desde el escáner — los códigos de Kepler llegan con lo que trae cada uno.
 *
 * Contra Postgres real, como `app_runtime` (RLS): siembra una ficha de `kepler_ods.kdii` de la sucursal del pedido y
 * pide los códigos con la MISMA lectura que usa `productosParaAgregar`. Lo que se prueba: cada código trae su factor
 * (pieza = 1, paquete = c81, caja = c84 y la etiqueta `C`+clave), una ficha de OTRA sucursal no se cuela, y un SKU sin
 * ficha sale con la lista vacía (la pantalla pide teclear la cantidad). Todo va en UNA transacción que se revierte.
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a localhost y NO a prod (se compara el `system_identifier`).
 */
import knexFactory, { type Knex } from 'knex';

import { PresalePickingService } from './presale-picking.service';
import { baseRealDisponible } from '@megadulces/contracts/testing/suite-contra-base-real';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';

const suite = baseRealDisponible('Los códigos de «Agregar un producto» no corren contra base real', '[MCP.77]').medir ? describe : describe.skip;

type Leer = { codigosParaAgregar(trx: Knex.Transaction, w: string, skus: string[]): Promise<Map<string, Array<{ code: string; factor: number | null }>> | null> };

suite('[MCP.77] D2 · los códigos de Kepler del producto que se agrega (base real)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let almacen = '';

  const tk = { run: <T>(f: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => f(sp)) };
  const scope = { readParam: async () => null, warehouseIds: async () => null, current: async () => ({}), assertCanWrite: async () => undefined };
  const ctx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId: null }) };
  const svc = (): Leer => new PresalePickingService(tk as never, ctx as never, scope as never, {} as never, {} as never,
    { emitTo: () => undefined } as never, { sendToUser: async () => undefined } as never) as unknown as Leer;

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: 'S77', name: 'SIM D2', kepler_code: 'S77' }).returning('id');
    almacen = w.id as string;
    await trx('kepler_ods.kdii').insert([
      // Pieza 7501, paquete de 6 (7502), caja de 24 (7503).
      { sucursal: 'S77', c1: 'SIMD277', c2: 'SIM GOMITA D2', c11: 'PZA', c7: '7501000000077', c80: 'PAQ', c81: 6, c82: '7502000000077', c83: 'CJA', c84: 24, c85: '7503000000077' },
      // Misma clave en OTRA sucursal, con otra caja: no debe colarse.
      { sucursal: 'S78', c1: 'SIMD277', c2: 'SIM GOMITA D2', c11: 'PZA', c7: '7509000000077', c83: 'CJA', c84: 99, c85: '7508000000077' },
    ]);
    await trx.raw('SET LOCAL ROLE app_runtime');
  }, 120_000);

  afterAll(async () => {
    await trx?.rollback().catch(() => undefined);
    await knex?.destroy();
  });

  it('1 · cada código de la sucursal del pedido llega con lo que trae; la otra sucursal no se cuela', async () => {
    const m = await svc().codigosParaAgregar(trx, almacen, ['SIMD277']);
    expect(m).not.toBeNull();
    expect(m!.get('SIMD277')).toEqual([
      { code: '7501000000077', factor: 1 },
      { code: '7502000000077', factor: 6 },
      { code: '7503000000077', factor: 24 },
      { code: 'CSIMD277', factor: 24 },
    ]);
  });

  it('2 · un SKU sin ficha en la sucursal no trae códigos (la cantidad se teclea)', async () => {
    const m = await svc().codigosParaAgregar(trx, almacen, ['SINFICHA77']);
    expect(m!.get('SINFICHA77') ?? []).toEqual([]);
  });
});
