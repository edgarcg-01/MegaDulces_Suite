/**
 * `[GP.ST.1]` `[GP.ST.2]` Prueba de INTEGRACIÓN: la lista del surtidor, tomar un pedido escogido y el
 * motivo del renglón, con el servicio real contra Postgres real (regla 13: lo que escribe se prueba
 * contra una base real, con el cuerpo que manda la pantalla).
 *
 * ⛔ Sólo corre con `TP_IT_DB` apuntando a una base LOCAL que NO sea prod (se compara el
 * `system_identifier`). Sin la variable se salta y lo DICE. TODO dentro de una transacción que se revierte:
 * el pedido de Kepler, el almacén y el vendedor son de prueba y no quedan en la base.
 */
import { createRequire } from 'node:module';
import { resolve as resolvePath } from 'node:path';
import knexFactory, { type Knex } from 'knex';
import { PickingService } from './picking.service';

const URL = process.env.TP_IT_DB ?? '';
const PROD_SYSTEM_ID = '7688376744939610156';
const M = '00000000-0000-0000-0000-00000000d01c';
const SUC = '97';
const FOLIO = '0099001';
const MIG_MOTIVO = '../../../../../database/migrations-newdb/20261209110108_gp_st2_motivo_del_renglon_surtido.js';

const local = /@(localhost|127\.0\.0\.1):\d+\//.test(URL);
const suite = URL && local ? describe : describe.skip;
if (!URL) console.log('[GP.ST] NO MEDIDO: sin TP_IT_DB la prueba de integración de la lista del surtidor no corre.');

suite('[GP.ST] Lista del surtidor y tomar un pedido, contra Postgres real (transacción revertida)', () => {
  let knex: Knex;
  let trx: Knex.Transaction;
  let warehouseId = '';
  let yo = '';
  let otro = '';
  let nombreYo = '';
  let svcYo: PickingService;
  let svcOtro: PickingService;

  const servicio = (userId: string) => {
    const tk = { run: <T>(fn: (t: Knex.Transaction) => Promise<T>) => trx.transaction((sp) => fn(sp)) };
    const tenantCtx = { requireTenantId: () => M, get: () => ({ tenantId: M, userId }) };
    return new PickingService(tk as never, tenantCtx as never, {} as never);
  };

  beforeAll(async () => {
    knex = knexFactory({ client: 'pg', connection: URL, pool: { min: 1, max: 1 } });
    const { rows } = await knex.raw('SELECT system_identifier::text AS id FROM pg_control_system()');
    if (rows[0].id === PROD_SYSTEM_ID) throw new Error('TP_IT_DB es PRODUCCIÓN. Me niego.');
    trx = await knex.transaction();
    await trx.raw(`SELECT set_config('app.tenant_id', ?, true)`, [M]);
    const m = createRequire(__filename)(resolvePath(__dirname, MIG_MOTIVO)) as { up: (k: Knex) => Promise<void> };
    await m.up(trx);

    const users = (await trx.raw(
      `SELECT id, COALESCE(NULLIF(btrim(nombre), ''), username) AS nombre FROM identity.users
        WHERE tenant_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 2`, [M],
    )).rows as Array<{ id: string; nombre: string }>;
    if (users.length < 2) throw new Error('NO MEDIDO: la base local necesita dos usuarios del tenant.');
    [yo, otro] = [users[0].id, users[1].id];
    nombreYo = users[0].nombre;

    const sku = (await trx.raw(
      `SELECT sku FROM catalog.products WHERE tenant_id = ? AND deleted_at IS NULL AND sku IS NOT NULL ORDER BY sku LIMIT 2`, [M],
    )).rows.map((r: { sku: string }) => r.sku) as string[];
    if (sku.length < 2) throw new Error('NO MEDIDO: la base local necesita dos productos en el catálogo.');

    const [w] = await trx('commercial.warehouses').insert({ tenant_id: M, code: SUC, name: 'GPIT sucursal', kepler_code: SUC }).returning('id');
    warehouseId = w.id;

    const hoy = (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d;
    await trx('kepler_ods.kdm1').insert({
      sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: '1', c6: FOLIO, c9: hoy, c10: 'GPIT-C1', c11: 'AUTORIZADO',
      c12: 'GPITV', c16: '300.00', c27: 'TELEMARK', c32: 'GPIT Abarrotes de prueba', c62: '09:30',
    });
    await trx('kepler_ods.kdm2').insert(sku.map((s, i) => ({
      sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: '1', c6: FOLIO, c7: String(i + 1), c8: s,
      c9: '24', c10: `GPIT producto ${i + 1}`, c11: 'PZA', c12: '10.000000', c13: '240.00', c55: 'CJA', c56: '1', c57: '240.00', c58: '24',
    })));
    await trx('kepler_ods.kduv').insert({ sucursal: SUC, c1: '', c2: 'GPITV', c3: 'GPIT Vendedora de prueba' });

    svcYo = servicio(yo);
    svcOtro = servicio(otro);
  });

  afterAll(async () => {
    await trx?.rollback();
    await knex?.destroy();
  });

  it('la lista ofrece el pedido libre, con su cliente y su vendedora de Kepler', async () => {
    const r = await svcYo.listaSurtidor({ warehouse_id: warehouseId, origen: 'TELEMARK' });
    const p = r.data.find((x) => x.folio === FOLIO);
    expect(p?.estado).toBe('libre');
    expect(p?.customer_name).toBe('GPIT Abarrotes de prueba');
    expect(p?.vendedor_nombre).toBe('GPIT Vendedora de prueba');
    expect(p?.lines).toBe(2);
  });

  it('yo lo tomo (el cuerpo que manda la pantalla) y arranca con sus renglones', async () => {
    const r = await svcYo.tomarPedido({ warehouse_id: warehouseId, sucursal: SUC, serie: 1, folio: FOLIO, origen: 'TELEMARK' });
    expect(r.estado).toBe('asignada');
    if (r.estado !== 'asignada') return;
    expect(r.ya_era_tuya).toBe(false);
    expect(r.ola.status).toBe('en_surtido');
    expect(r.ola.lines.length).toBe(2);
  });

  it('para la otra persona el pedido sale «tomado», con mi nombre', async () => {
    const r = await svcOtro.listaSurtidor({ warehouse_id: warehouseId, origen: 'TELEMARK' });
    const p = r.data.find((x) => x.folio === FOLIO);
    expect(p?.estado).toBe('tomado');
    expect(p?.tomado_por).toBe(nombreYo);
  });

  it('si la otra persona intenta tomarlo, 409 y no se lo lleva', async () => {
    await expect(
      svcOtro.tomarPedido({ warehouse_id: warehouseId, sucursal: SUC, serie: 1, folio: FOLIO, origen: 'TELEMARK' }),
    ).rejects.toThrow(/lo surte/);
    const w = await trx('commercial.picking_waves as pw')
      .join('commercial.wave_orders as wo', 'wo.wave_id', 'pw.id')
      .where({ 'wo.kepler_folio': FOLIO })
      .first('pw.assigned_to');
    expect(w?.assigned_to).toBe(yo);
  });

  it('volver a tomarlo yo es idempotente: me regresa la misma ola', async () => {
    const r = await svcYo.tomarPedido({ warehouse_id: warehouseId, sucursal: SUC, serie: 1, folio: FOLIO, origen: 'TELEMARK' });
    expect(r.estado === 'asignada' && r.ya_era_tuya).toBe(true);
  });

  it('un renglón incompleto sin motivo se rechaza en Telemarketing; con motivo se guarda', async () => {
    const r = await svcYo.tomarPedido({ warehouse_id: warehouseId, sucursal: SUC, serie: 1, folio: FOLIO, origen: 'TELEMARK' });
    if (r.estado !== 'asignada') throw new Error('sin ola');
    const linea = r.ola.lines[0];
    await expect(svcYo.pickLine(r.ola.id, linea.id, { qty_picked: 0 })).rejects.toThrow(/Elige por qué/);
    await expect(svcYo.pickLine(r.ola.id, linea.id, { qty_picked: 0, reason_code: 'no_existe' })).rejects.toThrow(/no está en la lista/);
    const ok = await svcYo.pickLine(r.ola.id, linea.id, { qty_picked: 0, reason_code: 'sin_existencia' });
    expect(ok.status).toBe('agotado');
    expect(ok.reason_code).toBe('sin_existencia');
    // Corregirlo a completo borra el motivo.
    const completo = await svcYo.pickLine(r.ola.id, linea.id, { qty_picked: Number(linea.qty_requested) });
    expect(completo.status).toBe('surtido');
    expect(completo.reason_code).toBeNull();
  });

  it('con un pedido ya en curso, tomar otro da 409 diciendo cuál traes', async () => {
    await trx('kepler_ods.kdm1').insert({
      sucursal: SUC, c1: SUC, c2: 'U', c3: 'D', c4: '40', c5: '1', c6: '0099002',
      c9: (await trx.raw(`SELECT (now() AT TIME ZONE 'America/Mexico_City')::date::text AS d`)).rows[0].d,
      c11: 'AUTORIZADO', c27: 'TELEMARK', c32: 'GPIT Otro cliente', c16: '10.00',
    });
    await expect(
      svcYo.tomarPedido({ warehouse_id: warehouseId, sucursal: SUC, serie: 1, folio: '0099002', origen: 'TELEMARK' }),
    ).rejects.toThrow(/Ya traes el surtido/);
  });
});
